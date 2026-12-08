# Scheduler｜中央排程器

GitHub 是原始碼管理端，Google Apps Script（GAS）是正式排程執行端。原始碼以使用者提供的既有中央排程器為基準，未改動其排程邏輯。

## 每日排程（台灣時間）

| 時段 | 工商時報 | FRT | FR |
|---|---|---|---|
| 06:00 | 啟動 | 啟動 | 啟動 |
| 18:00 | — | 啟動 | 啟動 |

GAS 每天只有兩個定時觸發器，無全天輪詢。原有執行鎖、防重複、重試、Google Sheet 紀錄和觸發失敗 Email 保留。GitHub 部署 workflow 僅在程式變更或手動執行時啟動，沒有 CRON。

## 檔案

- `gas/Code.gs`：正式排程器原始碼。
- `scripts/deploy_gas.py`：透過 Apps Script API 同步至原有專案，先讀取完整線上檔案、唯一辨識排程器、保留其他程式及 manifest，更新後再回讀驗證。
- `.github/workflows/deploy-gas.yml`：main 有關變更時檢查及部署；首次需啟用授權。

## 首次授權（只做一次）

目前 Repository 為 public；建議先改為 private 並限制 main 寫入權限，尤其部署憑證可修改該 Google 帳號能管理的 Apps Script 專案。不要將任何 Token、OAuth JSON 或密鑰提交到 Git。

1. 打開 [Google Apps Script 使用者設定](https://script.google.com/home/usersettings)，開啟 Google Apps Script API。
2. 在 [Google Cloud Console](https://console.cloud.google.com/) 建立專用 OAuth 專案並啟用 [Google Apps Script API](https://console.cloud.google.com/apis/library/script.googleapis.com)。設定 Google Auth Platform（個人使用可選 Personal mode，如可用；否則使用符合需求的正式發布狀態）。External Testing 的 refresh token 通常只有七天效期。
3. 建立 Web application OAuth Client，允許的重新導向 URI 設為 `https://developers.google.com/oauthplayground`。
4. 打開 [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/)，設定（齒輪）選 Use your own OAuth credentials，填入自己的 Client ID、Client Secret，Access type 選 Offline。授權 scope：`https://www.googleapis.com/auth/script.projects`，以既有 GAS 專案擁有者登入並同意授權，再交換取得 refresh token。不要使用 Playground 預設 client 取得長期部署憑證。
5. 直接在 [GitHub Actions Secrets](https://github.com/hub-google/Scheduler/settings/secrets/actions) 新增下列 Repository secrets（不要貼到聊天或原始碼）。

| Secret | 值 |
|---|---|
| GAS_SCRIPT_ID | 既有中央排程器的 Script ID（GAS 專案設定可查） |
| GAS_CLIENT_ID | OAuth Client ID |
| GAS_CLIENT_SECRET | OAuth Client Secret |
| GAS_REFRESH_TOKEN | 以專案擁有者取得的 Refresh Token |

6. 在 [Actions](https://github.com/hub-google/Scheduler/actions) 選擇「更新 Google Apps Script」，手動 Run workflow，不勾選寫入選項。確認 Google OAuth 成功且能辨識原排程器。若有差異，先確認 GitHub 原始碼是否為正確版本。
7. 再到 [Actions Variables](https://github.com/hub-google/Scheduler/settings/variables/actions) 建立 Repository variable `GAS_DEPLOY_ENABLED=true`。之後 main 的排程原始碼更新會自動同步；也可以手動執行 workflow 並勾選寫入。

## 日常維護

只在 GitHub 更新排程程式，不要同時修改 GAS 編輯器。部署不重新執行 setupScheduler、不刪除或新增觸發器、不修改原有 Script Properties、不啟動 FR/FRT/工商時報，也不需要新建 GAS 專案。現行 manifest 不由 GitHub 管理，保持原狀；若未來新增 Google OAuth scope、修改入口或改排程時段，需要另行檢查授權及重新設定觸發器。回退程式可將 main 還原到以前的程式版本再同步。Google API 寫入的是 HEAD，既有時間觸發器使用 HEAD 程式。

目前狀態：原始碼已匯入，正式 GAS 尚待首次 OAuth 授權及部署回讀驗證。

官方文件：[Apps Script API 授權](https://developers.google.com/apps-script/api/how-tos/enable)｜[更新專案內容](https://developers.google.com/apps-script/api/reference/rest/v1/projects/updateContent)
