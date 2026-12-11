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

## 首次授權（沿用既有 clasp / gh，只需一個 Secret）

Scheduler 保持 public。憑證只存 GitHub Actions Secrets，不得提交到 Git、貼進聊天或印入日誌。請限制 main 的寫入權限。

在已登入 clasp 和 gh 的 Windows 電腦執行：

```powershell
Get-Content -Raw "$HOME/.clasprc.json" | gh secret set GAS_CLASPRC_JSON -R lab-google/Scheduler
```

請確認 clasp 登入帳號可編輯原中央排程器，且 gh 帳號有 Scheduler 的 Secrets 管理權。若尚未登入才需執行 `clasp login`、`gh auth login`，並確認 [Google Apps Script API](https://script.google.com/home/usersettings) 已啟用。

Script ID 已設定在 workflow（為專案識別碼，不是授權密鑰）。不需另外設定 Secret 或啟用變數。設定 Secret 本身不會觸發 workflow；之後 main 的相關程式碼變更會自動同步。也可在 [Actions](https://github.com/lab-google/Scheduler/actions) 手動執行唯讀檢查，確認權限與版本，再勾選寫入進行同步。授權過期或撤銷時更新同一個 Secret 即可。

## 日常維護

只在 GitHub 更新排程程式，不要同時修改 GAS 編輯器。部署不重新執行 setupScheduler、不刪除或新增觸發器、不修改原有 Script Properties、不啟動 FR/FRT/工商時報，也不需要新建 GAS 專案。現行 manifest 不由 GitHub 管理，保持原狀；若未來新增 Google OAuth scope、修改入口或改排程時段，需要另行檢查授權及重新設定觸發器。回退程式可將 main 還原到以前的程式版本再同步。Google API 寫入的是 HEAD，既有時間觸發器使用 HEAD 程式。

目前狀態：原始碼已匯入，正式 GAS 尚待首次 OAuth 授權及部署回讀驗證。

官方文件：[Apps Script API 授權](https://developers.google.com/apps-script/api/how-tos/enable)｜[更新專案內容](https://developers.google.com/apps-script/api/reference/rest/v1/projects/updateContent)
