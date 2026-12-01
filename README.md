# 特戰造型

繁體中文 VALORANT 武器造型圖鑑網站。造型清單、圖片與展示影片從 [Valorant-API](https://valorant-api.com/) 載入；DailyVAL 僅作目錄參照，不使用其評分。

## 本機啟動

```sh
npm install
npm run dev
```

## 發布

```sh
npm run build
```

將 `dist/` 發布到任一靜態網站主機（例如 Vercel、Netlify 或 GitHub Pages）。需要訪客瀏覽器可連線至公開 Valorant-API；Google Fonts 目前提供字型，離線時會退回系統字型。

## 每日 08:00 LINE 商店推播

專案內建 GitHub Actions 排程（`.github/workflows/daily-store-line.yml` 與 `scripts/daily-store-line.mjs`），會在每天台灣時間早上 `08:00`（UTC `00:00`）自動查詢你的 VALORANT 每日商店，並以圖文卡片推播到你的 LINE。

### 設定步驟

1. **建立 LINE Messaging API**：
   - 前往 [LINE Developers](https://developers.line.biz/) 建立 Provider 與 Messaging API Channel，並加入該官方帳號為好友。
   - 在 **Messaging API** 分頁發行 `Channel access token`（即 `LINE_CHANNEL_ACCESS_TOKEN`）。
   - 在 **Basic settings** 分頁找到 `Your user ID`（`U` 開頭的字串，即 `LINE_USER_ID`）。
2. **取得 Riot `ssid` Cookie**：
   - 在瀏覽器登入 [Riot Account](https://account.riotgames.com/)，打開開發者工具（`F12`）→ **Application / 應用程式** → **Cookies** → `https://auth.riotgames.com`（或 `https://account.riotgames.com`），複製名稱為 `ssid` 的 Cookie 值（即 `RIOT_SSID`）。
   - 若未來 Cookie 過期，機器人會傳 LINE 通知提醒你更新。
3. **設定 GitHub Repository Secrets**：
   - 到 GitHub 專案的 **Settings → Secrets and variables → Actions** 新增以下 Secrets：
     - `LINE_CHANNEL_ACCESS_TOKEN`
     - `LINE_USER_ID`
     - `RIOT_SSID`
     - `RIOT_SHARD`（選填，台灣／亞太區預設為 `ap`，其他區可填 `na`、`eu`、`kr`）
4. **測試執行**：
   - 到 GitHub 專案的 **Actions → Daily VALORANT Store to LINE → Run workflow** 即可立即手動測試推播。

## 評分說明

各款造型顯示的 10 分制為可重複的資料代理估分：內容層級 45%、升級與變體等展示資料 35%、價格層級性價比 20%。此分數不是 DailyVAL 星等，也不是完整的人工作品視聽測試。Premate 社群榜單與 VALORANT 社群討論作為外部口碑脈絡參考；公開資料不足以支持逐款全量口碑平均，因此不宣稱它是玩家共識分。

VALORANT、Riot Games 及相關素材屬其權利人。本專案為非官方粉絲作品，沒有獲得 Riot Games 背書。使用或再發布素材前請確認各來源的條款。
