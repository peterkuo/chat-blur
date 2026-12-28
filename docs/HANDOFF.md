# chat-blur 接手紀錄

## 施工前查核與適用條件

- **查核日期**：2026-12-25（依授權自動化建立 `v001 · Beta`）
- **已讀規範**：`webApp/AGENTS.md`、`webapp-kit/AGENTS.md`、`webapp-kit/START.md`、`webapp-kit/docs/TASTE.md`、`webapp-kit/publishing.md`、`webapp-kit/design.md`、`webapp-kit/languages.md`、`webapp-kit/legal.md`。
- **主要裝置與情境**：一般全裝置工具（行動裝置優先，支援桌機拖放與滑鼠精準畫框）；主要用於 LINE / Threads / IG 對話截圖打碼與拼長圖。
- **不適用項目**：Siri 捷徑、多份安裝獨立紀錄（本工具不將截圖保存至本機儲存）、模擬實物（非擬真硬體工具）。
- **R053 分享歸類**：純個人即時隱私處理工具 → 分享按鈕置於「？」說明頁頂端，只分享乾淨正式網址，不含任何圖片或私人參數。
- **Beta 標記**：`version.js` 維持 `v001`；頁首以低調純文字顯示 `v001 · Beta` 與 `by TaiOne`（整組 `dir="ltr"`、不可點擊）。

## 預覽編號

- 前版 `v003`（2026-12-27 Wave 3 底線修繕：將清空工作區的原生 `confirm()` 改為內嵌 `#confirmClearDialog`〔R099/R143〕；`verify.mjs` 19/19 PASS、`stability-lint` 0 error / 3 warn、`stability-smoke` 8/8 gates PASS）。
- `v002`（2026-12-26 依 `docs/REVIEW.md` 完成 Top 3 與關鍵 Bug 修繕，並由 `node tools/prepare-preview.mjs` 升版且同步重建 `offline.html`）。
- 首版 `v001`（2026-12-25 初始上線）。

## v002 修繕摘要（2026-12-26，依 `docs/REVIEW.md`）

- **修正馬賽克等比縮放漏洞**：`applyMaskRect()` 依目標畫布寬度（`canvasWidth / 640`）等比計算馬賽克塊大小，確保 `1080px`/`1440px` 匯出顆粒度與 `640px` 預覽完全一致，消除高解析度匯出漏碼風險。
- **預覽區黏滯固定**：桌機 `.preview-pane` 加上 `position: sticky; top: 14px;`（畫布高度自適應 `calc(100dvh - 150px)`），手機版 `.preview-pane` 釘頂固定（`max-height: 40dvh`）搭配下方控制區獨立捲動，消除調接縫與滑桿時的盲調體驗。
- **補齊快流與狀態潔淨**：支援 `Ctrl+V` / `⌘+V` 剪貼簿貼圖、進入編輯區後直接拖放補圖、`Delete` / `Backspace` 刪除選取手動框；「試試範例對話」改為記憶體暫態（`isSampleSession`），不再污染使用者 `localStorage` 偏好；批次打碼全控件（風格、馬賽克大小、4 色票、頭像／頂列滑桿、套用全部）皆補齊 `Undo`。
- **分段匯出接縫對齊與防攔截**：`Auto-split` 優先於截圖接縫處分頁、不橫切文字行，多檔下載改為間隔 `220ms` 依序觸發。
- **80/20 介面減法與熱區升級（R098 / R100）**：合併「截圖順序」與「接縫裁切」為單一整合卡片流 `#seamFlow`（僅 1 張圖時自動隱藏接縫說明與虛線開關）；將 `.mini-btn`、`.nudge-btn`、`.seg-btn`、`.icon-text-btn`、`.chip-btn` 全部放大至 `≥44×44px` 且拉開刪除鍵間距；將低頻輸出寬度與分段選項收進 `<details id="exportAdvanced">`（18 語系補齊 `exportAdvanced`）；Toast 升級 `popover="manual"` Top Layer 顯示。

## 歷史版本

- 「？」→「歷史版本」按需讀取 `history/index.json`。首版為空陣列 `[]`。
- 往後發布由 `tools/publish.mjs` 依遠端已部署提交封存舊版單檔並保持儲存隔離。

## 正式站瀏覽統計

- 使用 `taione` 的 GoatCounter，限定 `https://peterkuo.github.io/chat-blur/` 與 `/chat-blur/index.html`。
- 線上頂層頁面可見時只計一次，固定路徑 `/chat-blur/`、固定標題 `chat-blur`、隨機防快取值，排除網址參數與任何圖片資料。

## 共用測試清單與 GitHub 公開目錄

- **Local 測試清單**：已於 `webapp-kit/catalog.local` 登記 `"chat-blur": "對話打碼拼長圖"`（2026-12-25；執行 `catalog.mjs --refresh` 時因本機 4417 清單服務未啟動而逾時，啟動服務後可自動刷新）。
- **公開目錄 `webApps`**：`tools/directory-names.json` 已填妥 18 語系當地名稱；已投遞至佇列 `directory-queue.mjs`（`id: 26`, `appKey: "chat-blur"`, `version: "v001"`, `sha: "047d70eba394a5f9077977fa2731c7c3e55f8c55"`, `status: "pending"`），待 `webApps` 總排程統一 `flush`。

## 核心規格與實作摘要

- 1～6 張截圖匯入（支援點選、拖曳與內建 3 張虛構範例對話）。
- 批次打碼：左側頭像欄寬滑桿（`0%–28%`）、頂部名稱列高度滑桿（`0%–22%`，可切換僅第 1 張或全部），支援「馬賽克（像素化不可逆）」與「純色遮罩（4 色）」。
- 手動畫額外遮罩框：`捲動 / 畫遮罩框` 明確模式切換、點擊既有遮罩框移除、支援 Undo（最多 30 步）。
- 上下重疊裁切線：順序上移／下移／移除、每張頂部／底部裁切百分比微調（含 `−0.5% / +0.5%`）、預覽接縫虛線開關（匯出絕不含虛線）。
- 安全降採樣匯出：匯入端寬度上限 `1440px`；匯出端預設 `1080px`（可選 `720 / 1080 / 1440`），強制限制 `12 MP` 與 `14,000 px` 高度，提供單張自動等比縮放與安全分段輸出兩種模式，完成後釋放暫存 Canvas。
- 18 語系完整翻譯（`locales.js`，含 `ar` RTL 與 `de` 長字串排版檢查）、`try/catch` `localStorage` 包裝、`schemaVersion: 1`、全域錯誤逃生列、零外部執行期 CDN。

## 本機預覽、測試、建置及發布指令

```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

## GitHub 儲存庫、分支、Pages 來源、正式網址

- **儲存庫**：`https://github.com/peterkuo/chat-blur`（公開，`main` 根目錄 Pages）
- **正式網址**：`https://peterkuo.github.io/chat-blur/`（`https_enforced: true`）
- **初始發布提交 SHA**：`047d70eba394a5f9077977fa2731c7c3e55f8c55`（`origin/main` 已比對一致）
- **About / Website**：英文簡介與 Website `https://peterkuo.github.io/chat-blur/` 已設定。
- **Pages 部署驗證**：GitHub API `pages/builds/latest` 回報 `status: "built"`、`commit: "047d70eba394a5f9077977fa2731c7c3e55f8c55"`、`error: null`（`2026-12-25T09:55:35Z`）。
- **線上 HTTP 直連驗證（受本機網路環境限制）**：本機 DNS 將 `peterkuo.github.io` 解析至 `202.39.62.156` / `2001:b000:1a0:3505:202:39:62:15d` 並於 443 埠逾時，未能直接從本機測得 HTTP 200；請於手機或正常可連 GitHub Pages 網路環境開啟複核。
- **目錄佇列狀態**：`directory-queue` `id: 26`、`status: "pending"`。
- **備註**：目前 GitHub CLI token 含 `repo` 權限但缺少 `workflow` scope，因此首次推送先移除範本 `.github/workflows/verify.yml`；所有靜態檢查與 Playwright 驗收已於本機通過，待日後補授 `workflow` scope 再補回 GitHub Actions 檔。

## 已測項目與結果、實機待測項目

- **v002 自動化測試與品質驗收（2026-12-26）**：
  - `node tools/prepare-preview.mjs`：自動升版 `v002` 並重建單檔 `offline.html`。
  - `node --test tools/verify.mjs`：PASS `19/19`（含 18 語系完整鍵值、離線單檔一致性、快取與 manifest、GoatCounter 隱私隔離、歷史版本隔離、孤兒控件掃描）。
  - `node ..\webapp-kit\tools\stability-lint.mjs chat-blur`：PASS `0 error(s), 0 warn(s)`。
  - `node ..\webapp-kit\tools\stability-smoke.mjs chat-blur`：PASS `5/5 gates`（無頭 Chromium 實測啟動、零錯誤、DOM／排版／互動閘門全過）。
- **v001 自動化單元與靜態檢查（2026-12-25）**：
  - `node --test tools/verify.mjs`：PASS `19/19`（含 18 語系、離線單檔一致性、快取與 manifest、GoatCounter 隱私隔離、歷史版本隔離、18 語系目錄名稱、孤兒控件掃描）。
  - `node ..\webapp-kit\tools\stability-lint.mjs chat-blur`：PASS `0 error(s), 0 warn(s)`。
- **無頭 Chrome（Playwright）綜合驗收（2026-12-25）**：
  - 桌面 `1280×800` 與手機 `390×844`：0 筆 `console.error` / `pageerror` / HTTP 失敗請求、零水平溢位、觸控主按鈕高度 ≥ 44px。
  - 核心互動：切換繁中顯示「對話打碼拼長圖」、載入 3 張範例對話、批次滑桿（頭像欄寬/頂部列高）、馬賽克/純色遮罩切換、拖曳手繪遮罩框＋復原＋刪除、手機「打碼/接縫/匯出」三頁籤切換、清空重置。
  - 安全上限壓測（6 張 `1440×2800`）：單張模式自動等比縮放 ≤ `12 MP` 與 ≤ `14,000 px`；分段模式自動切為 `2` 張安全 PNG。
  - 真實匯出下載：`chat-blur-20261225-1539.png`（`119,112 B`，`image/png`）。
  - 邊界與離線：損毀 `localStorage` 重整容錯正常、`de` 德文與 `ar` 阿拉伯文（RTL）無水平溢位、`file://` 實開 `offline.html` 完整可用且含 `v001 · Beta` / `by TaiOne` / MIT License。
- **實機待測項目**：iPhone / iPad Safari、Android Chrome 實機觸控捲動與畫框手感、超大截圖（6 張 3x Retina）匯出記憶體表現、加入主畫面與離線重開。

## 已知限制與下一步

- 最多同時處理 6 張截圖；複製圖片受限瀏覽器 `ClipboardItem` 支援度，下載 PNG 皆可運作。
- 待實機確認後視回饋決定是否移除 `Beta` 標記，版本依下次發行決定。

## 2026-12-28 v004 · 本機修繕交接

- [核心任務與測試範圍](../tools/test-profile.json)。沿用一般全裝置、手動打碼、六張圖片、純本機與 Beta。無舊共用快照，依產品定案、影像家族卡及生效原文核對。R219 r3、R220 r2、R221 r2、R223 r4、R225 r1、R227 r1。R204 r3 適用共用偏好，R224 r2 適用離線網址。無最佳化求解或可編輯分享草稿。
- 每次拖曳和各圖的可見範圍相交，換回原圖比例，保留裁切邊界與分段輸出。共用識別碼讓刪除與復原一次處理整框。改變順序時遮罩仍跟著各張原圖。短視窗釋放吸頂，避免預覽擋住焦點。真圖替換範例，匯出前檢視內容，馬賽克不保證無法推測原文，敏感處建議用純色。
- 偏好按欄保存，舊版整份偏好仍讀取，截圖與框只留在記憶體。語言移至說明，離線保留目錄與意見連結。v003 已封存。工具以 Chrome、禁止下載的隔離環境測試。
- 驗證指令使用 node --test tools/verify.mjs tools/regression.test.mjs、node tools/smoke.mjs（需 Playwright）、node ../webapp-kit/tools/stability-lint.mjs chat-blur 與 node ../webapp-kit/tools/stability-smoke.mjs chat-blur。單元及回歸 23 項、lint 0 錯誤 0 警告、共用 8 關通過。10 組視窗共 30 項 Chrome 模擬操作，含 2 倍像素比、中文空白路徑單檔、雙向跨縫、多圖裁切、分段 PNG、跨分頁偏好、重整與 52 次固定座標微調。
- 仍待獨立驗收。iOS、Android 實機、主畫面、系統下載與剪貼簿、極長圖片記憶體壓力仍待驗。單跳觸控注入後曾未產生刪除 click，連續移動拖曳後可刪除與復原，實機需補快速連續操作。沒有推送或發布。
