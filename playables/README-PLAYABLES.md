# 小朋友下樓梯 / Downstairs Dash — YouTube Playables 版

這是從原遊戲 `public/` 額外整理出的獨立 Playables 版；原網站版與 GitHub repo 未被修改。
英文名使用原創名 **Downstairs Dash**（待確認，未做商標檢索），不使用經典同名遊戲的英文名；
中文名沿用「小朋友下樓梯」，是否需改名待確認。

## 保留的玩法

- 單人深度挑戰：幼幼班／簡單／普通／困難／神話難度，六種階梯、六個世界循環、紀錄與成就。
- 跟電腦對戰：共用樓梯、互相推擠、可站對手頭上，電腦強度可跟隨難度或選神話。
- 原 RWD 版面、觸控左右鍵、鍵盤 ←／→ 或 A／D、Esc 暫停選單、設定彈窗皆沿用，未大改玩法。
- 語言：繁體中文／简体中文／English，由 SDK `getLanguage()` 決定（本機 fallback 用瀏覽器語言）；
  玩家可在本次遊玩中手動切換，但語言不保存、不寫入雲端存檔。

## 主要修改

- `index.html` 位於 ZIP 根目錄，YouTube Playables SDK script
  （`https://www.youtube.com/game_api/v1`）放在 `<head>` 最前面、任何遊戲程式之前；
  它是全包唯一的外部 script，所有遊戲資源皆為相對路徑。
- 新增 `js/playables.js` bridge（classic script 版，比照水管接通的整合方式），集中處理：
  - `firstFrameReady()`：載入畫面可見後呼叫；`gameReady()`：雲端存檔載入完成、
    主畫面 render 完成且可互動後呼叫（啟動順序 firstFrameReady → await loadData → 初始化 → gameReady）。
  - `loadData()` / `saveData()`：啟動時先 await 載入，之後才允許儲存；連續儲存節流 250ms、
    只保留最新資料，`onPause` 時立即 flush。存檔為版本化 JSON：
    `{ "version": 1, "data": { "store": {...}, "records": {...} } }`
    （設定／最佳紀錄與對局紀錄／成就合併在同一份雲端存檔）；解析失敗或格式異常時回到預設值。
  - `onPause` / `onResume`：暫停時保存進度、停物理與計時（遊戲暫停）、停動畫迴圈
    （cancelAnimationFrame）、停音樂並 suspend AudioContext；恢復時重啟迴圈且計時歸零不跳幀。
    玩家原本用 Esc 暫停時，SDK resume 不會替他取消暫停。不使用 Page Visibility API。
  - `isAudioEnabled()` / `onAudioEnabledChange`：YouTube 靜音時 BGM 與音效都不能輸出
    （含延遲觸發的音效）；恢復時只在系統音訊開啟時才繼續。
  - `getLanguage()`：映射到繁體中文／简体中文／English；語言不寫入雲端存檔。
- 不使用 `localStorage`、`sessionStorage` 或 IndexedDB。本機直接開啟且不在 Playables
  環境時，存檔只保留在記憶體，重新整理後不會保留。
- 移除：Google Analytics、回遊戲大廳、Portaly 贊助、結果分享與 `navigator.share`、
  html2canvas、SEO/canonical/OG/Twitter/JSON-LD、robots/sitemap、未引用的 cover/seo 圖片。
- 移除線上多人全部入口與程式：線上大廳、房間、邀請連結、觀戰、聊天（房間與對局中）、
  WebSocket 連線（net/online/lobby-chat）、伺服器 config、延遲顯示、伺服器中斷提示；
  相關畫面、字典條目與 CSS 一併刪除，首頁「跟電腦對戰」直接進電腦對戰流程。
  線上首勝成就與線上勝敗統計一併移除（成就由 12 個變 11 個）。
- 無 `fetch`／WebSocket 到外部；唯一外部 URL 是官方 SDK（另有 SVG namespace 字串，非連線）。

## 本機測試

在這個目錄啟動任一靜態伺服器，例如：

```sh
python3 -m http.server 8000
```

再開啟 `http://127.0.0.1:8000/`。本機模式可遊玩，但進度只存在記憶體。
注意：正式 ZIP 會載入官方 SDK script；若本機沒有網路，SDK 載入失敗時遊戲仍會以 fallback 啟動。

## ZIP 內容

ZIP 根目錄直接包含 `index.html`，以及 `css/`、`js/`、`icons/`、favicon 檔案與本 README；
不包含原 repo 的 server、scripts、tests、SEO 檔案或 cover/seo 圖片。

## 已做驗證

- 靜態掃描外部 URL、fetch、WebSocket、瀏覽器持久化儲存、Page Visibility、分享 API、
  html2canvas、GA、外部連結：只剩官方 SDK URL 與 SVG namespace。
- 全部 JavaScript 通過 `node --check`。
- DOM 完整性檢查：app.js 引用的元素 id 全部存在於 index.html；data-i18n 與 `T()` 使用的
  字典 key 在繁／简／英三語系齊全（各 241 個 key，無缺漏）。
- 以自寫 ytgame stub 驗證：firstFrameReady → loadData → gameReady 順序、雲端存檔載入、
  節流合併存檔（3 次連續 queue 只送 1 次且為最新資料）、onPause 立即 flush、
  重複 pause 忽略、resume、audio toggle 與暫停時音訊關閉、語言讀取且不入存檔、
  損壞存檔回到預設值、本機記憶體 fallback。
- 核心玩法邏輯測試：單人開局倒數→進行、左右移動、深度推進至結算；電腦對戰 AI 產生
  移動輸入並推進對局；幼幼班手動結束；設定／紀錄經 bridge 合併寫入同一份雲端存檔、
  成就解鎖。
- 以本機靜態伺服器確認全部遊戲檔案（26 個）皆回 200。

## 尚未驗證／已知限制

- 尚未在 YouTube Playables Developer Portal 或官方 Test Suite 驗證，也未上傳、未發布。
- 尚未在 YouTube Android、iOS、行動版網站與電腦版網站實機測試。
- 本環境沒有 headless 瀏覽器，未做瀏覽器實際啟動與視覺截圖驗證；送審前仍需在官方
  Test Suite 與實機確認畫面、RWD、效能與音訊。
- 英文名 Downstairs Dash 為自擬原創名，未做商標／重名檢索，待確認；中文名是否需改名待確認。
- 本包不代表已通過 YouTube 審查。
