/* ===== playables.js — YouTube Playables SDK bridge =====
 * Playables 環境只透過 ytgame 存檔；本機開啟時使用記憶體 fallback，
 * 不使用任何瀏覽器持久化儲存，避免與 Playables 審查要求混淆。
 * 存檔格式：{ "version": 1, "data": { "store": {...}, "records": {...} } }
 * 語言由 SDK getLanguage() 決定，永遠不寫入雲端存檔。
 */
(function (root) {
  'use strict';

  var SAVE_VERSION = 1;
  var SAVE_DELAY_MS = 250;

  var initialized = false;
  var firstFrameSent = false;
  var gameReadySent = false;
  var paused = false;
  var audioEnabled = true;
  var loadCompleted = false;
  var loadPromise = null;
  var memorySave = '';
  var saveParts = {};
  var pendingSave = null;
  var saveTimer = 0;
  var saveChain = Promise.resolve();
  var pauseHandlers = [];
  var resumeHandlers = [];
  var audioHandlers = [];

  function sdk() {
    return root && root.ytgame ? root.ytgame : undefined;
  }

  function inPlayables() {
    var api = sdk();
    return !!api && api.IN_PLAYABLES_ENV !== false;
  }

  function call(fn) {
    try {
      return fn();
    } catch (err) {
      if (root.console) root.console.warn('Playables SDK call failed', err);
      return undefined;
    }
  }

  function init(opts) {
    opts = opts || {};
    if (opts.onPause) pauseHandlers.push(opts.onPause);
    if (opts.onResume) resumeHandlers.push(opts.onResume);
    if (opts.onAudioEnabledChange) audioHandlers.push(opts.onAudioEnabledChange);
    if (initialized) return;
    initialized = true;
    if (!inPlayables()) return;
    var api = sdk();
    audioEnabled = call(function () { return api.system.isAudioEnabled(); }) !== false;
    call(function () {
      api.system.onPause(function () {
        if (paused) return;
        paused = true;
        pauseHandlers.forEach(function (handler) { call(handler); });
        /* handler 會把最新狀態排入存檔佇列，之後立刻 flush，不等節流。 */
        flushSaveData();
      });
    });
    call(function () {
      api.system.onResume(function () {
        if (!paused) return;
        paused = false;
        resumeHandlers.forEach(function (handler) { call(handler); });
      });
    });
    call(function () {
      api.system.onAudioEnabledChange(function (enabled) {
        audioEnabled = !!enabled;
        audioHandlers.forEach(function (handler) {
          call(function () { handler(audioEnabled); });
        });
      });
    });
  }

  function firstFrameReady() {
    if (firstFrameSent) return;
    firstFrameSent = true;
    if (inPlayables()) call(function () { sdk().game.firstFrameReady(); });
  }

  async function sendScore(value) {
    if (!inPlayables() || !Number.isSafeInteger(value) || value < 0) return;
    try {
      await sdk().engagement.sendScore({ value });
    } catch (err) {
      console.warn('Playables sendScore failed', err);
    }
  }

  function gameReady() {
    if (gameReadySent) return;
    gameReadySent = true;
    if (inPlayables()) call(function () { sdk().game.gameReady(); });
  }

  function isPaused() {
    return paused;
  }

  function isAudioEnabled() {
    return audioEnabled && !paused;
  }

  function getLanguage() {
    if (!inPlayables()) return '';
    var value = call(function () { return sdk().system.getLanguage(); });
    return typeof value === 'string' ? value : '';
  }

  function parseSave(serialized) {
    if (!serialized || typeof serialized !== 'string') return {};
    var raw = null;
    try {
      raw = JSON.parse(serialized);
    } catch (err) {
      return {};
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    /* 相容未包裝的舊物件格式；正式格式為 { version, data }。 */
    var data = raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
      ? raw.data
      : raw;
    var parts = {};
    Object.keys(data).forEach(function (key) {
      if (key === 'lang' || key === 'language') return;
      parts[key] = data[key];
    });
    return parts;
  }

  function serializeSave() {
    var data = {};
    Object.keys(saveParts).forEach(function (key) {
      if (key === 'lang' || key === 'language') return;
      data[key] = saveParts[key];
    });
    return JSON.stringify({ version: SAVE_VERSION, data: data });
  }

  /** 必須完成 loadData 後，saveData 才會送出；重複呼叫共用同一個 promise。 */
  function loadSaveData() {
    if (loadPromise) return loadPromise;
    loadPromise = (async function () {
      var value = '';
      if (inPlayables()) {
        try {
          value = await sdk().game.loadData();
        } catch (err) {
          if (root.console) root.console.warn('Playables loadData failed; using defaults', err);
          value = '';
        }
      } else {
        value = memorySave;
      }
      var queuedParts = saveParts;
      saveParts = parseSave(typeof value === 'string' ? value : '');
      loadCompleted = true;
      if (pendingSave != null) {
        /* load 完成前排入的存檔合併到載入結果之上，再送出最新一份。 */
        Object.keys(queuedParts).forEach(function (key) { saveParts[key] = queuedParts[key]; });
        pendingSave = serializeSave();
        scheduleSave(0);
      }
      return saveParts;
    })();
    return loadPromise;
  }

  function getSavePart(name) {
    var part = saveParts[name];
    return part && typeof part === 'object' && !Array.isArray(part) ? part : null;
  }

  function scheduleSave(delay) {
    if (!loadCompleted || pendingSave == null) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      saveTimer = 0;
      flushSaveData();
    }, delay == null ? SAVE_DELAY_MS : delay);
  }

  /** 合併一份存檔（例如 { store: {...} }）；連續呼叫節流、只保留最新資料。 */
  function queueSavePart(part) {
    if (!part || typeof part !== 'object') return;
    Object.keys(part).forEach(function (key) {
      if (key === 'lang' || key === 'language') return;
      /* 深拷貝快照，避免之後的原地修改偷偷改掉已排入的存檔。 */
      saveParts[key] = JSON.parse(JSON.stringify(part[key] == null ? null : part[key]));
    });
    pendingSave = serializeSave();
    scheduleSave();
  }

  function flushSaveData() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    if (!loadCompleted || pendingSave == null) return saveChain;
    var value = pendingSave;
    pendingSave = null;
    saveChain = saveChain.then(async function () {
      if (inPlayables()) {
        try {
          await sdk().game.saveData(value);
        } catch (err) {
          if (root.console) root.console.warn('Playables saveData failed', err);
        }
      } else {
        memorySave = value;
      }
    });
    return saveChain;
  }

  var api = {
    init: init,
    inPlayables: inPlayables,
    firstFrameReady: firstFrameReady,
    gameReady: gameReady,
    sendScore: sendScore,
    isPaused: isPaused,
    isAudioEnabled: isAudioEnabled,
    getLanguage: getLanguage,
    loadSaveData: loadSaveData,
    getSavePart: getSavePart,
    queueSavePart: queueSavePart,
    flushSaveData: flushSaveData
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Playables = api;
})(typeof window !== 'undefined' ? window : globalThis);
