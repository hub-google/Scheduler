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

## 首次授權（沿用既有 clasp / gh）

Scheduler 保持 public。憑證僅存 GitHub Actions Secrets，不得提交到 Git、貼進聊天或印入日誌。請限制 main 的寫入權限。

若 Windows 電腦已登入 clasp 與 GitHub CLI，可直接執行以下 PowerShell（請先確認登入帳號為 GAS 所有者以及有 Scheduler 管理權的 GitHub 帳號）：

```powershell
Get-Content -Raw "$HOME/.clasprc.json" | gh secret set GAS_CLASPRC_JSON -R hub-google/Scheduler
if ($LASTEXITCODE -ne 0) { throw "設定 Google 授權失敗" }
'16oe3TdHYRk8X22kDD-k8WdVPSGcmISdHGIjV_iPIgstjpqiDDU8cowwJ' | gh secret set GAS_SCRIPT_ID -R hub-google/Scheduler
if ($LASTEXITCODE -ne 0) { throw "設定 Script ID 失敗" }
gh secret list -R hub-google/Scheduler
gh workflow run deploy-gas.yml -R hub-google/Scheduler --ref main -f apply=false
```

若尚未登入，先執行 `clasp login`、`gh auth login`，並開啟 [Google Apps Script API](https://script.google.com/home/usersettings)。不需要新建 OAuth Client。使用現有授權前請確認其帳號與 scope 適合本專案。

在 [Actions](https://github.com/hub-google/Scheduler/actions) 確認上述唯讀檢查成功，並檢視是否有程式差異後，再啟用自動部署：

```powershell
gh variable set GAS_DEPLOY_ENABLED --body true -R hub-google/Scheduler
gh workflow run deploy-gas.yml -R hub-google/Scheduler --ref main -f apply=true
```

首次正式同步成功後，只需要更新 main。若 Google 授權過期或撤銷，重新登入 clasp 並更新 Secret 即可。

## 日常維護

只在 GitHub 更新排程程式，不要同時修改 GAS 編輯器。部署不重新執行 setupScheduler、不刪除或新增觸發器、不修改原有 Script Properties、不啟動 FR/FRT/工商時報，也不需要新建 GAS 專案。現行 manifest 不由 GitHub 管理，保持原狀；若未來新增 Google OAuth scope、修改入口或改排程時段，需要另行檢查授權及重新設定觸發器。回退程式可將 main 還原到以前的程式版本再同步。Google API 寫入的是 HEAD，既有時間觸發器使用 HEAD 程式。

目前狀態：原始碼已匯入，正式 GAS 尚待首次 OAuth 授權及部署回讀驗證。

官方文件：[Apps Script API 授權](https://developers.google.com/apps-script/api/how-tos/enable)｜[更新專案內容](https://developers.google.com/apps-script/api/reference/rest/v1/projects/updateContent)
