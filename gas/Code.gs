/**
 * 中央排程器（Google Apps Script）
 * 維護方式：原始碼由 lab-google/Scheduler 管理，GitHub Actions 同步至此專案。
 * 以 GitHub REST API workflow_dispatch 取代 GitHub Actions 原生 CRON 排程。
 *
 * 時區：Asia/Taipei
 * 每日 06:00：工商時報機器人、FRT 爬蟲、FR 爬蟲
 * 每日 18:00：FRT 爬蟲、FR 爬蟲
 */

const TIMEZONE = 'Asia/Taipei';
const LOG_SPREADSHEET_TITLE = '中央排程器執行紀錄';
const LOG_SHEET_NAME = '執行紀錄';
const MAX_DISPATCH_ATTEMPTS = 3;
const MAX_QUERY_ATTEMPTS = 3;

const PROP_KEYS = {
  TOKEN_HUB_GOOGLE: 'GITHUB_TOKEN_HUB_GOOGLE',
  TOKEN_FAFAGOBACK: 'GITHUB_TOKEN_FAFAGOBACK',
  LOG_SPREADSHEET_ID: 'LOG_SPREADSHEET_ID',
  ALERT_EMAIL: 'ALERT_EMAIL'
};

const PROJECTS = {
  CTEE: {
    key: 'CTEE',
    name: '工商時報',
    owner: 'lab-google',
    repo: 'ctee-line-bot',
    branch: 'master',
    workflow: 'daily_ctee.yml',
    inputs: { mode: '正常爬蟲及發送' },
    tokenProp: PROP_KEYS.TOKEN_HUB_GOOGLE
  },
  FRT: {
    key: 'FRT',
    name: 'FRT',
    owner: 'fafagoback',
    repo: 'FoodRadar-TW',
    branch: 'main',
    workflow: 'crawl.yml',
    inputs: { mode: 'crawl' },
    tokenProp: PROP_KEYS.TOKEN_FAFAGOBACK
  },
  FR: {
    key: 'FR',
    name: 'FR',
    owner: 'fafagoback',
    repo: 'FoodRadar',
    branch: 'main',
    workflow: 'crawl.yml',
    inputs: { mode: 'crawl' },
    tokenProp: PROP_KEYS.TOKEN_FAFAGOBACK
  }
};

/**
 * 每日早上 06:00 定時觸發入口：工商時報機器人、FRT 爬蟲、FR 爬蟲
 */
function runMorningSchedule() {
  return executeScheduleSlot_('06:00', [PROJECTS.CTEE, PROJECTS.FRT, PROJECTS.FR]);
}

/**
 * 每日下午 18:00 定時觸發入口：FRT 爬蟲、FR 爬蟲
 */
function runEveningSchedule() {
  return executeScheduleSlot_('18:00', [PROJECTS.FRT, PROJECTS.FR]);
}

/**
 * 系統初始化與部署函式：
 * 1. 建立或確認 Google Sheet 執行紀錄試算表
 * 2. 設定預設告警通知信箱
 * 3. 清除舊有觸發器並建立唯一兩個每日 nearMinute(0) 定時觸發器
 * 4. 檢查指令碼屬性與系統狀態
 */
function setupScheduler() {
  const props = PropertiesService.getScriptProperties();
  const ss = ensureLogSpreadsheet_();

  let alertEmail = props.getProperty(PROP_KEYS.ALERT_EMAIL);
  if (!alertEmail) {
    const currentEmail = Session.getEffectiveUser().getEmail();
    if (currentEmail) {
      alertEmail = currentEmail;
      props.setProperty(PROP_KEYS.ALERT_EMAIL, alertEmail);
    }
  }

  const triggerInfo = installDailyTriggers_();
  const status = checkConfigurationStatus();

  console.log('=== 中央排程器初始化完成 ===');
  console.log('紀錄試算表網址：' + ss.getUrl());
  console.log('已安裝觸發器數量：' + triggerInfo.length);
  return status;
}

/**
 * 唯讀狀態與 Token 權限檢查（不會發動任何 GitHub Workflow Run）
 */
function checkConfigurationStatus() {
  const props = PropertiesService.getScriptProperties();
  const ss = ensureLogSpreadsheet_();
  const triggers = ScriptApp.getProjectTriggers().map(function (t) {
    return {
      id: t.getUniqueId(),
      handler: t.getHandlerFunction(),
      eventType: String(t.getEventType()),
      source: String(t.getTriggerSource())
    };
  });

  const tokenChecks = {};
  [PROJECTS.CTEE, PROJECTS.FRT, PROJECTS.FR].forEach(function (project) {
    const token = (props.getProperty(project.tokenProp) || '').trim();
    if (!token) {
      tokenChecks[project.name] = '尚未設定指令碼屬性 ' + project.tokenProp;
      return;
    }
    try {
      const url =
        'https://api.github.com/repos/' +
        project.owner +
        '/' +
        project.repo +
        '/actions/workflows/' +
        project.workflow;
      const resp = UrlFetchApp.fetch(url, {
        method: 'get',
        headers: buildGithubHeaders_(token),
        muteHttpExceptions: true
      });
      const code = resp.getResponseCode();
      if (code === 200) {
        const wf = JSON.parse(resp.getContentText());
        tokenChecks[project.name] = '連線正常（Workflow：' + wf.name + '，狀態：' + wf.state + '）';
      } else {
        tokenChecks[project.name] = '驗證失敗：' + formatGithubHttpError_(code, resp.getContentText());
      }
    } catch (e) {
      tokenChecks[project.name] = '連線異常：' + (e && e.message ? e.message : String(e));
    }
  });

  const summary = {
    scriptTimeZone: Session.getScriptTimeZone(),
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    alertEmail: props.getProperty(PROP_KEYS.ALERT_EMAIL) || Session.getEffectiveUser().getEmail() || '未設定',
    triggerCount: triggers.length,
    triggers: triggers,
    tokenChecks: tokenChecks
  };

  console.log('=== 中央排程器設定檢查結果 ===');
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

/**
 * 重新安裝兩個每日定時觸發器（06:00 與 18:00，使用 nearMinute(0) 及 Asia/Taipei 時區）
 */
function installDailyTriggers_() {
  const existing = ScriptApp.getProjectTriggers();
  existing.forEach(function (trigger) {
    ScriptApp.deleteTrigger(trigger);
  });

  const morningTrigger = ScriptApp.newTrigger('runMorningSchedule')
    .timeBased()
    .everyDays(1)
    .atHour(6)
    .nearMinute(0)
    .inTimezone(TIMEZONE)
    .create();

  const eveningTrigger = ScriptApp.newTrigger('runEveningSchedule')
    .timeBased()
    .everyDays(1)
    .atHour(18)
    .nearMinute(0)
    .inTimezone(TIMEZONE)
    .create();

  const installed = [
    { handler: 'runMorningSchedule', hour: 6, triggerId: morningTrigger.getUniqueId() },
    { handler: 'runEveningSchedule', hour: 18, triggerId: eveningTrigger.getUniqueId() }
  ];

  console.log('已建立兩個每日定時觸發器（時區：' + TIMEZONE + '，nearMinute(0)）：' + JSON.stringify(installed));
  return installed;
}

/**
 * 執行指定排程時段的專案批次觸發
 */
function executeScheduleSlot_(slotTime, projectList) {
  const now = new Date();
  const dateStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
  const slotLabel = dateStr + ' ' + slotTime;
  const scheduledEpochMs = new Date(dateStr + 'T' + slotTime + ':00+08:00').getTime();

  console.log('開始執行排程批次：' + slotLabel + '，目標專案數：' + projectList.length);

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    const lockTimeStr = formatTaipeiTime_(new Date());
    const lockReason = '排程執行鎖定中，已有另一個排程實例正在運作，為防止並發重複觸發已跳過本次執行';
    console.warn(lockReason);
    projectList.forEach(function (project) {
      safeAppendLogRow_(slotLabel, lockTimeStr, project.name, '跳過（排程鎖定中）', '', lockReason);
    });
    return { slotLabel: slotLabel, status: 'LOCKED' };
  }

  const results = [];
  const failures = [];

  try {
    projectList.forEach(function (project) {
      const actualTimeStr = formatTaipeiTime_(new Date());
      try {
        const res = dispatchProjectForSlot_(project, slotLabel, scheduledEpochMs, actualTimeStr);
        results.push(res);
      } catch (err) {
        const errReason = err && err.message ? String(err.message) : String(err);
        console.error('[' + project.name + '] 觸發最終失敗：' + errReason);
        safeAppendLogRow_(slotLabel, actualTimeStr, project.name, '失敗', '', errReason);
        failures.push({
          projectName: project.name,
          repository: project.owner + '/' + project.repo,
          branch: project.branch,
          workflow: project.workflow,
          slotLabel: slotLabel,
          actualTime: actualTimeStr,
          reason: errReason
        });
        results.push({
          project: project.name,
          outcome: 'FAILED',
          runId: '',
          reason: errReason
        });
      }
    });
  } finally {
    lock.releaseLock();
  }

  if (failures.length > 0) {
    sendFailureNotificationEmail_(slotLabel, failures);
  }

  console.log('排程批次執行完畢（' + slotLabel + '）：' + JSON.stringify(results));
  return {
    slotLabel: slotLabel,
    results: results,
    failureCount: failures.length
  };
}

/**
 * 針對單一專案執行安全檢查、防重複、未完成檢查與重試觸發
 */
function dispatchProjectForSlot_(project, slotLabel, scheduledEpochMs, actualTimeStr) {
  const props = PropertiesService.getScriptProperties();
  const token = (props.getProperty(project.tokenProp) || '').trim();
  if (!token) {
    throw new Error('缺少 GitHub Token 指令碼屬性「' + project.tokenProp + '」，請於專案設定中配置授權權杖');
  }

  const slotPropKey = 'LAST_DISPATCH_' + project.key;
  const savedRaw = props.getProperty(slotPropKey);
  if (savedRaw) {
    try {
      const saved = JSON.parse(savedRaw);
      if (saved && saved.slotKey === slotLabel) {
        const dupReason =
          '同一排程時段（' +
          slotLabel +
          '）已成功觸發過' +
          (saved.runId ? '（既有 Run ID：' + saved.runId + '）' : '') +
          '，略過重複發動';
        console.log('[' + project.name + '] ' + dupReason);
        safeAppendLogRow_(slotLabel, actualTimeStr, project.name, '跳過（同一時段已觸發）', saved.runId || '', dupReason);
        return {
          project: project.name,
          outcome: 'SKIPPED_DUPLICATE_SLOT',
          runId: saved.runId || '',
          reason: dupReason
        };
      }
    } catch (parseErr) {
      console.warn('[' + project.name + '] 解析歷史排程狀態失敗，將以 GitHub 即時狀態為準：' + parseErr);
    }
  }

  // 1. 觸發前先查詢 GitHub 目前 Workflow 執行狀態
  const preRuns = fetchWorkflowRunsWithRetry_(project, token);

  // 1a. 檢查同一專案上一輪爬蟲／任務是否尚未完成
  const activeRun = findActiveRun_(preRuns, project.branch);
  if (activeRun) {
    const activeReason =
      '上一輪任務尚未完成（目前狀態：' +
      translateGithubStatus_(activeRun.status) +
      '，既有 Run ID：' +
      activeRun.id +
      '），跳過本次觸發';
    console.log('[' + project.name + '] ' + activeReason);
    safeAppendLogRow_(slotLabel, actualTimeStr, project.name, '跳過（上一輪未完成）', String(activeRun.id), activeReason);
    return {
      project: project.name,
      outcome: 'SKIPPED_ACTIVE_RUN',
      runId: String(activeRun.id),
      reason: activeReason
    };
  }

  // 1b. 若處於實際定時排程視窗（±30 分鐘內），額外比對 GitHub 是否已有該時段 workflow_dispatch 紀錄
  if (!isNaN(scheduledEpochMs) && Math.abs(Date.now() - scheduledEpochMs) <= 30 * 60 * 1000) {
    const windowRun = findSlotWindowDispatchRun_(preRuns, project.branch, scheduledEpochMs);
    if (windowRun) {
      const windowRunId = String(windowRun.id);
      saveLastDispatchSlot_(props, slotPropKey, slotLabel, windowRunId, actualTimeStr);
      const windowReason =
        'GitHub 顯示本排程時段視窗內已存在觸發紀錄（既有 Run ID：' + windowRunId + '），略過重複發動';
      console.log('[' + project.name + '] ' + windowReason);
      safeAppendLogRow_(slotLabel, actualTimeStr, project.name, '跳過（同一時段已觸發）', windowRunId, windowReason);
      return {
        project: project.name,
        outcome: 'SKIPPED_WINDOW_DUPLICATE',
        runId: windowRunId,
        reason: windowReason
      };
    }
  }

  // 記錄觸發前已知 Run ID 集合與基準時間，供重試前狀態核對與 Run ID 反查使用
  const knownRunIds = {};
  preRuns.forEach(function (r) {
    if (r && r.id) {
      knownRunIds[String(r.id)] = true;
    }
  });
  const preDispatchMs = Date.now();

  const dispatchUrl =
    'https://api.github.com/repos/' +
    project.owner +
    '/' +
    project.repo +
    '/actions/workflows/' +
    project.workflow +
    '/dispatches';

  const payload = JSON.stringify({
    ref: project.branch,
    inputs: project.inputs,
    return_run_details: true
  });

  let lastAttemptUncertain = false;
  let lastErrorMsg = '';

  for (let attempt = 1; attempt <= MAX_DISPATCH_ATTEMPTS; attempt++) {
    if (attempt > 1) {
      if (lastAttemptUncertain) {
        console.warn(
          '[' +
            project.name +
            '] 第 ' +
            (attempt - 1) +
            ' 次觸發回應異常（' +
            lastErrorMsg +
            '），重試前先查詢 GitHub 狀態以避免重複發送...'
        );
        Utilities.sleep(4000);
        let checkRuns;
        try {
          checkRuns = fetchWorkflowRunsWithRetry_(project, token);
        } catch (verifyErr) {
          throw new Error(
            '已送出觸發請求但回應異常（' +
              lastErrorMsg +
              '），且後續無法查詢 GitHub 狀態確認是否已建立 Run（' +
              (verifyErr && verifyErr.message ? verifyErr.message : String(verifyErr)) +
              '）；為避免重複發動已停止重試，請人工確認'
          );
        }

        const confirmedRun = findNewlyDispatchedRun_(checkRuns, project.branch, knownRunIds, preDispatchMs);
        if (confirmedRun) {
          const confirmedId = String(confirmedRun.id);
          saveLastDispatchSlot_(props, slotPropKey, slotLabel, confirmedId, actualTimeStr);
          console.log('[' + project.name + '] 經查詢 GitHub 狀態確認前次請求已成功建立 Run ID：' + confirmedId);
          safeAppendLogRow_(slotLabel, actualTimeStr, project.name, '成功', confirmedId, '');
          return {
            project: project.name,
            outcome: 'SUCCESS',
            runId: confirmedId,
            reason: ''
          };
        }

        const nowActive = findActiveRun_(checkRuns, project.branch);
        if (nowActive) {
          const activeId = String(nowActive.id);
          const nowActiveReason =
            '重試前查詢發現已有執行中任務（狀態：' +
            translateGithubStatus_(nowActive.status) +
            '，Run ID：' +
            activeId +
            '），停止重試以避免重複發送';
          console.log('[' + project.name + '] ' + nowActiveReason);
          safeAppendLogRow_(slotLabel, actualTimeStr, project.name, '跳過（上一輪未完成）', activeId, nowActiveReason);
          return {
            project: project.name,
            outcome: 'SKIPPED_ACTIVE_RUN',
            runId: activeId,
            reason: nowActiveReason
          };
        }
      } else {
        Utilities.sleep(attempt * 3000);
      }
    }

    let resp;
    try {
      resp = UrlFetchApp.fetch(dispatchUrl, {
        method: 'post',
        contentType: 'application/json',
        headers: buildGithubHeaders_(token),
        payload: payload,
        muteHttpExceptions: true
      });
    } catch (fetchErr) {
      lastAttemptUncertain = true;
      lastErrorMsg = '網路請求異常：' + (fetchErr && fetchErr.message ? fetchErr.message : String(fetchErr));
      console.warn('[' + project.name + '] 第 ' + attempt + ' 次呼叫例外：' + lastErrorMsg);
      continue;
    }

    const code = resp.getResponseCode();
    const bodyText = resp.getContentText() || '';

    if (code === 200 || code === 204) {
      let runId = '';
      if (code === 200 && bodyText) {
        try {
          const parsed = JSON.parse(bodyText);
          if (parsed && parsed.workflow_run_id) {
            runId = String(parsed.workflow_run_id);
          }
        } catch (jsonErr) {
          console.warn('[' + project.name + '] 解析 200 回應 JSON 失敗，改由查詢 API 取得 Run ID：' + jsonErr);
        }
      }

      if (!runId) {
        runId = pollForNewRunId_(project, token, knownRunIds, preDispatchMs);
      }

      saveLastDispatchSlot_(props, slotPropKey, slotLabel, runId, actualTimeStr);
      console.log('[' + project.name + '] 成功觸發 Workflow，Run ID：' + (runId || '（建立中）'));
      safeAppendLogRow_(slotLabel, actualTimeStr, project.name, '成功', runId, '');
      return {
        project: project.name,
        outcome: 'SUCCESS',
        runId: runId,
        reason: ''
      };
    }

    // 判斷錯誤是否屬於可重試類型
    const headers = resp.getHeaders() || {};
    const rateRemaining = headers['x-ratelimit-remaining'] || headers['X-RateLimit-Remaining'];
    const isRateLimited = code === 429 || (code === 403 && String(rateRemaining) === '0');

    if (isRateLimited) {
      lastAttemptUncertain = false;
      lastErrorMsg = formatGithubHttpError_(code, bodyText);
      console.warn('[' + project.name + '] 第 ' + attempt + ' 次觸發遭遇速率限制：' + lastErrorMsg);
      continue;
    }

    if (code >= 500) {
      lastAttemptUncertain = true;
      lastErrorMsg = formatGithubHttpError_(code, bodyText);
      console.warn('[' + project.name + '] 第 ' + attempt + ' 次觸發遭遇 GitHub 伺服器錯誤：' + lastErrorMsg);
      continue;
    }

    // 400 / 401 / 403（權限不足） / 404 / 422 等明確拒絕錯誤，不重試直接回報原因
    throw new Error(formatGithubHttpError_(code, bodyText));
  }

  // 若最後一次嘗試屬於結果不確定（例如逾時或 5xx），結束前再做一次最終狀態核對
  if (lastAttemptUncertain) {
    Utilities.sleep(4000);
    try {
      const finalRuns = fetchWorkflowRunsWithRetry_(project, token);
      const finalConfirmed = findNewlyDispatchedRun_(finalRuns, project.branch, knownRunIds, preDispatchMs);
      if (finalConfirmed) {
        const finalId = String(finalConfirmed.id);
        saveLastDispatchSlot_(props, slotPropKey, slotLabel, finalId, actualTimeStr);
        console.log('[' + project.name + '] 最終核對確認 GitHub 已成功建立 Run ID：' + finalId);
        safeAppendLogRow_(slotLabel, actualTimeStr, project.name, '成功', finalId, '');
        return {
          project: project.name,
          outcome: 'SUCCESS',
          runId: finalId,
          reason: ''
        };
      }
    } catch (finalCheckErr) {
      throw new Error(
        '重試 ' +
          MAX_DISPATCH_ATTEMPTS +
          ' 次後仍未確認成功（最後錯誤：' +
          lastErrorMsg +
          '），且最終狀態查詢失敗（' +
          (finalCheckErr && finalCheckErr.message ? finalCheckErr.message : String(finalCheckErr)) +
          '），請人工確認 GitHub Actions 狀態'
      );
    }
  }

  throw new Error('重試 ' + MAX_DISPATCH_ATTEMPTS + ' 次後仍觸發失敗：' + lastErrorMsg);
}

/**
 * 查詢指定專案之最近 Workflow Runs（含重試機制）
 */
function fetchWorkflowRunsWithRetry_(project, token) {
  const url =
    'https://api.github.com/repos/' +
    project.owner +
    '/' +
    project.repo +
    '/actions/workflows/' +
    project.workflow +
    '/runs?per_page=15';

  let lastErr = '';
  for (let i = 1; i <= MAX_QUERY_ATTEMPTS; i++) {
    if (i > 1) {
      Utilities.sleep(i * 2000);
    }
    try {
      const resp = UrlFetchApp.fetch(url, {
        method: 'get',
        headers: buildGithubHeaders_(token),
        muteHttpExceptions: true
      });
      const code = resp.getResponseCode();
      const body = resp.getContentText() || '';
      if (code === 200) {
        const parsed = JSON.parse(body);
        return parsed && Array.isArray(parsed.workflow_runs) ? parsed.workflow_runs : [];
      }
      if (code === 429 || code >= 500) {
        lastErr = formatGithubHttpError_(code, body);
        continue;
      }
      throw new Error('查詢 GitHub 執行狀態失敗（' + formatGithubHttpError_(code, body) + '）');
    } catch (e) {
      if (e && String(e.message || '').indexOf('查詢 GitHub 執行狀態失敗') === 0) {
        throw e;
      }
      lastErr = e && e.message ? e.message : String(e);
    }
  }
  throw new Error('查詢 GitHub 執行狀態重試 ' + MAX_QUERY_ATTEMPTS + ' 次仍失敗：' + lastErr);
}

/**
 * 找出目標分支上尚未完成的爬蟲／排程任務（排除單純程式碼 push 驗證）
 */
function findActiveRun_(runs, targetBranch) {
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (!r) continue;
    if (r.head_branch === targetBranch && r.status !== 'completed' && r.event !== 'push') {
      return r;
    }
  }
  return null;
}

/**
 * 找出排程時段視窗（±25 分鐘）內已建立的 workflow_dispatch Run
 */
function findSlotWindowDispatchRun_(runs, targetBranch, scheduledEpochMs) {
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (!r) continue;
    if (r.head_branch === targetBranch && r.event === 'workflow_dispatch' && r.created_at) {
      const createdMs = Date.parse(r.created_at);
      if (!isNaN(createdMs) && Math.abs(createdMs - scheduledEpochMs) <= 25 * 60 * 1000) {
        return r;
      }
    }
  }
  return null;
}

/**
 * 找出本次觸發請求送出後新產生的 workflow_dispatch Run
 */
function findNewlyDispatchedRun_(runs, targetBranch, knownRunIds, preDispatchMs) {
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (!r || !r.id) continue;
    const idStr = String(r.id);
    if (knownRunIds[idStr]) continue;
    if (r.head_branch !== targetBranch || r.event !== 'workflow_dispatch') continue;
    const createdMs = r.created_at ? Date.parse(r.created_at) : preDispatchMs;
    if (isNaN(createdMs) || createdMs >= preDispatchMs - 15000) {
      return r;
    }
  }
  return null;
}

/**
 * 當 GitHub 回傳 204 No Content 時，輪詢取得剛建立的 Run ID
 */
function pollForNewRunId_(project, token, knownRunIds, preDispatchMs) {
  const delays = [2000, 3000, 5000];
  for (let i = 0; i < delays.length; i++) {
    Utilities.sleep(delays[i]);
    try {
      const runs = fetchWorkflowRunsWithRetry_(project, token);
      const found = findNewlyDispatchedRun_(runs, project.branch, knownRunIds, preDispatchMs);
      if (found && found.id) {
        return String(found.id);
      }
    } catch (e) {
      console.warn('[' + project.name + '] 反查新建 Run ID 第 ' + (i + 1) + ' 次查詢異常：' + e);
    }
  }
  return '';
}

/**
 * 儲存最近一次成功觸發的排程時段紀錄至指令碼屬性
 */
function saveLastDispatchSlot_(props, propKey, slotLabel, runId, dispatchedAt) {
  props.setProperty(
    propKey,
    JSON.stringify({
      slotKey: slotLabel,
      runId: runId || '',
      dispatchedAt: dispatchedAt
    })
  );
}

/**
 * 建立或開啟執行紀錄 Google Sheet，確保表頭與欄位格式正確
 */
function ensureLogSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  const savedId = (props.getProperty(PROP_KEYS.LOG_SPREADSHEET_ID) || '').trim();
  let ss = null;

  if (savedId) {
    try {
      ss = SpreadsheetApp.openById(savedId);
    } catch (e) {
      console.warn('無法開啟既有紀錄試算表（ID: ' + savedId + '），將重新建立新試算表：' + e);
      ss = null;
    }
  }

  if (!ss) {
    ss = SpreadsheetApp.create(LOG_SPREADSHEET_TITLE);
    props.setProperty(PROP_KEYS.LOG_SPREADSHEET_ID, ss.getId());
  }

  let sheet = ss.getSheetByName(LOG_SHEET_NAME);
  if (!sheet) {
    const sheets = ss.getSheets();
    if (sheets.length === 1 && sheets[0].getLastRow() === 0) {
      sheet = sheets[0];
      sheet.setName(LOG_SHEET_NAME);
    } else {
      sheet = ss.insertSheet(LOG_SHEET_NAME);
    }
  }

  if (sheet.getLastRow() === 0) {
    const headers = ['排程時間', '實際觸發時間', '專案', '執行結果', 'Run ID', '失敗原因'];
    sheet.appendRow(headers);
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setFontWeight('bold');
    headerRange.setBackground('#e8f0fe');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(1, 150);
    sheet.setColumnWidth(2, 170);
    sheet.setColumnWidth(3, 110);
    sheet.setColumnWidth(4, 160);
    sheet.setColumnWidth(5, 140);
    sheet.setColumnWidth(6, 420);
    sheet.getRange('A:F').setNumberFormat('@');
  }

  return ss;
}

/**
 * 安全寫入單筆中文執行紀錄至 Google Sheet
 */
function safeAppendLogRow_(slotLabel, actualTimeStr, projectName, resultText, runId, reasonText) {
  try {
    const ss = ensureLogSpreadsheet_();
    const sheet = ss.getSheetByName(LOG_SHEET_NAME);
    const nextRow = sheet.getLastRow() + 1;
    const rowValues = [
      [
        String(slotLabel || ''),
        String(actualTimeStr || ''),
        String(projectName || ''),
        String(resultText || ''),
        String(runId || ''),
        String(reasonText || '')
      ]
    ];
    const range = sheet.getRange(nextRow, 1, 1, 6);
    range.setNumberFormat('@');
    range.setValues(rowValues);
  } catch (sheetErr) {
    console.error('寫入 Google Sheet 執行紀錄失敗：' + (sheetErr && sheetErr.message ? sheetErr.message : String(sheetErr)));
  }
}

/**
 * 最終觸發失敗時發送繁體中文告警 Email
 */
function sendFailureNotificationEmail_(slotLabel, failures) {
  try {
    const props = PropertiesService.getScriptProperties();
    const recipient =
      (props.getProperty(PROP_KEYS.ALERT_EMAIL) || '').trim() ||
      Session.getEffectiveUser().getEmail();

    if (!recipient) {
      console.error('無法發送失敗通知信：找不到收件者信箱設定');
      return;
    }

    let sheetUrl = '';
    try {
      sheetUrl = ensureLogSpreadsheet_().getUrl();
    } catch (_) {}

    const subject = '【中央排程器告警】GitHub 排程觸發失敗通知（' + slotLabel + '）';
    const lines = [
      '中央排程器於排程時段「' + slotLabel + '」執行時，以下專案最終觸發失敗：',
      ''
    ];

    failures.forEach(function (f, idx) {
      lines.push((idx + 1) + '. 專案名稱：' + f.projectName);
      lines.push('   Repository：' + f.repository + '（分支：' + f.branch + '，Workflow：' + f.workflow + '）');
      lines.push('   排程時間：' + f.slotLabel);
      lines.push('   實際觸發時間：' + f.actualTime);
      lines.push('   失敗原因：' + f.reason);
      lines.push('');
    });

    if (sheetUrl) {
      lines.push('完整執行紀錄試算表：' + sheetUrl);
    }

    MailApp.sendEmail({
      to: recipient,
      subject: subject,
      body: lines.join('\n')
    });
    console.log('已發送失敗告警通知信至：' + recipient);
  } catch (mailErr) {
    console.error('發送失敗告警 Email 時發生錯誤：' + (mailErr && mailErr.message ? mailErr.message : String(mailErr)));
  }
}

/**
 * 建立 GitHub REST API 標準標頭
 */
function buildGithubHeaders_(token) {
  return {
    Authorization: 'Bearer ' + token,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'GAS-Central-Scheduler'
  };
}

/**
 * 將時間格式化為台灣時區字串（yyyy-MM-dd HH:mm:ss）
 */
function formatTaipeiTime_(dateObj) {
  return Utilities.formatDate(dateObj, TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
}

/**
 * 將 GitHub 英文狀態碼轉換為繁體中文說明
 */
function translateGithubStatus_(status) {
  const map = {
    queued: '排隊等待中（queued）',
    in_progress: '執行中（in_progress）',
    waiting: '等待審核或環境中（waiting）',
    requested: '已請求執行器（requested）',
    pending: '準備中（pending）',
    completed: '已完成（completed）'
  };
  return map[status] || ('未完成（' + status + '）');
}

/**
 * 將 GitHub HTTP 錯誤回應轉譯為繁體中文訊息
 */
function formatGithubHttpError_(code, bodyText) {
  let detail = '';
  if (bodyText) {
    try {
      const parsed = JSON.parse(bodyText);
      if (parsed && parsed.message) {
        detail = String(parsed.message);
      }
    } catch (_) {
      detail = String(bodyText).slice(0, 160);
    }
  }

  let zhDesc = '';
  if (code === 401) {
    zhDesc = 'HTTP 401 驗證失敗：GitHub Token 無效、已撤銷或已過期';
  } else if (code === 403) {
    zhDesc = 'HTTP 403 存取被拒：GitHub Token 缺少該專案的 Actions 讀寫權限，或已達 API 速率限制';
  } else if (code === 404) {
    zhDesc = 'HTTP 404 找不到資源：找不到指定的 Repository、分支、Workflow 檔案，或 Token 無權存取該專案';
  } else if (code === 422) {
    zhDesc = 'HTTP 422 參數無法處理：Workflow 輸入參數不符或該分支尚未啟用 workflow_dispatch';
  } else if (code === 429) {
    zhDesc = 'HTTP 429 請求過於頻繁：已超過 GitHub API 速率限制';
  } else if (code >= 500) {
    zhDesc = 'HTTP ' + code + ' GitHub 伺服器暫時異常';
  } else {
    zhDesc = 'HTTP ' + code + ' 呼叫失敗';
  }

  return detail ? zhDesc + '（原始訊息：' + detail + '）' : zhDesc;
}
