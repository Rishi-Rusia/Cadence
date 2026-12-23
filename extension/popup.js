// Cadence Guard v1.2.0 — Extension Popup Controller
let currentState = null;
let holdInterval = null;
let holdStartMs = 0;

function sendMsg(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => resolve(res || { ok: false }));
  });
}

function format12h(h, m) {
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ap}`;
}

// Tab switching
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    const target = document.getElementById(`panel-${btn.dataset.tab}`);
    if (target) target.classList.add('active');
  });
});

document.getElementById('openCmdBtn').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('newtab.html') });
});

document.getElementById('fixIncogBtn').addEventListener('click', () => {
  const scheme = navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome';
  chrome.tabs.create({ url: `${scheme}://extensions/?id=${chrome.runtime.id}` });
});

function formatMinsLeft(endAt) {
  const diff = Math.max(0, Math.ceil((endAt - Date.now()) / 60000));
  return `${diff}m left`;
}

function renderAll(data) {
  currentState = data;
  const {
    config,
    sheetSnapshot,
    siteStatuses = [],
    localStudyLock,
    usage,
    lastSyncAt,
    lastSyncError,
    incognitoAllowed,
  } = data;
  const st = sheetSnapshot?.state;

  // Incognito warning banner
  document.getElementById('incogWarn').style.display = incognitoAllowed ? 'none' : 'flex';

  // Header sync status
  const syncSub = document.getElementById('syncSubtitle');
  if (lastSyncError) {
    syncSub.textContent = `Sync err: ${lastSyncError.slice(0, 32)}`;
    syncSub.style.color = '#FCA5A5';
  } else if (lastSyncAt) {
    const secsAgo = Math.floor((Date.now() - lastSyncAt) / 1000);
    syncSub.textContent =
      secsAgo < 60 ? `Live · synced ${secsAgo}s ago` : `Synced ${Math.floor(secsAgo / 60)}m ago`;
    syncSub.style.color = '';
  } else {
    syncSub.textContent = 'Syncing…';
  }

  // Guard badge
  const guardBadge = document.getElementById('guardBadge');
  guardBadge.textContent = config.enabled ? 'Guard On' : 'Paused';
  guardBadge.className = config.enabled ? 'pill pill-ok' : 'pill pill-strict';

  // Status tiles
  document.getElementById('stMorning').textContent = st ? (st.morningDone ? 'Done ✓' : 'Pending') : '—';
  document.getElementById('stLaunchpad').textContent = st
    ? st.launchpadDone
      ? 'Done ✓'
      : 'Pending'
    : '—';
  document.getElementById('stStudy').textContent = `${st?.todayStudyMins || 0}m`;
  const strikes = Math.max(Number(usage?.strikes || 0), Number(st?.laptopMeta?.strikes || 0));
  document.getElementById('stStrikes').textContent = String(strikes);

  // Granular Launchpad Step Badges
  const lpRow = document.getElementById('launchpadStepsRow');
  lpRow.innerHTML = '';
  const lp = st?.meta?.launchpad;
  if (lp) {
    const steps = lp.lowBatteryMode
      ? [
          { label: 'Rinse', done: Boolean(lp.lowBatteryRinse) },
          { label: 'Weight', done: Boolean(lp.lowBatteryWeight) },
        ]
      : [
          { label: 'Shower', done: Boolean(lp.brushShower) },
          { label: 'Clothes', done: Boolean(lp.freshClothes) },
          { label: 'Bed', done: Boolean(lp.makeBed) },
          { label: 'Office', done: Boolean(lp.leftForOffice) },
        ];
    steps.forEach((step) => {
      const span = document.createElement('span');
      span.className = `lp-badge ${step.done ? 'done' : ''}`;
      span.textContent = `${step.done ? '✓' : '☐'} ${step.label}`;
      lpRow.appendChild(span);
    });
  }

  // Study lock controls
  const studyActive = Boolean(localStudyLock?.active && localStudyLock.endAt > Date.now());
  const phoneStudyActive = Boolean(
    st?.focusLockActive && (st.focusLockEndAt === 0 || st.focusLockEndAt > Date.now())
  );
  const studyCountdown = document.getElementById('studyCountdown');
  const startWrap = document.getElementById('studyStartControls');
  const activeWrap = document.getElementById('studyActiveControls');

  if (studyActive) {
    studyCountdown.textContent = `Active · ${formatMinsLeft(localStudyLock.endAt)}`;
    startWrap.style.display = 'none';
    activeWrap.style.display = 'block';
  } else if (phoneStudyActive) {
    studyCountdown.textContent =
      st.focusLockEndAt > 0
        ? `Phone Lock · ${formatMinsLeft(st.focusLockEndAt)}`
        : 'Phone Lock Active';
    startWrap.style.display = 'none';
    activeWrap.style.display = 'none';
  } else {
    studyCountdown.textContent = 'Off';
    startWrap.style.display = 'block';
    activeWrap.style.display = 'none';
  }

  // Pending To-Dos (interactive!)
  const pendingTodos = sheetSnapshot?.pendingTodos || [];
  const todosCard = document.getElementById('popupTodosCard');
  const todosListEl = document.getElementById('popupTodosList');
  if (pendingTodos.length > 0) {
    todosCard.style.display = 'block';
    todosListEl.innerHTML = '';
    pendingTodos.slice(0, 5).forEach((t) => {
      const item = document.createElement('div');
      item.className = 'todo-mini';
      item.innerHTML = `<span class="todo-dot"></span><span>${t.title.replace(/</g, '&lt;')}</span>`;
      item.addEventListener('click', async () => {
        item.style.opacity = '0.45';
        await sendMsg({ type: 'TOGGLE_TODO', id: t.id });
        await refresh(true);
      });
      todosListEl.appendChild(item);
    });
  } else {
    todosCard.style.display = 'none';
  }

  // Status sites list
  const statusSitesEl = document.getElementById('statusSitesList');
  statusSitesEl.innerHTML = '';
  siteStatuses
    .filter((s) => s.enabled)
    .forEach((s) => {
      const info = s.lockInfo || {};
      const locked = Boolean(info.locked);
      const usageLine =
        info.phoneMins > 0 && config.combinePhoneUsage
          ? `${info.combinedMins}m / ${s.limitMinutes || '∞'}m (Phone ${info.phoneMins}m + PC ${info.laptopMins}m)`
          : `${info.combinedMins || 0}m / ${s.limitMinutes || '∞'}m`;
      const div = document.createElement('div');
      div.className = 'site-row';
      div.innerHTML = `
        <div style="min-width:0;flex:1;">
          <div class="site-name">${s.label || s.domain}</div>
          <div class="site-meta tabular">${usageLine}</div>
          ${locked && info.title ? `<div class="site-why">↳ ${info.title}</div>` : ''}
        </div>
        <span class="pill ${locked ? 'pill-strict' : 'pill-ok'}">${locked ? 'LOCKED' : 'Open'}</span>
      `;
      statusSitesEl.appendChild(div);
    });

  // Manage sites list
  const manageEl = document.getElementById('manageSitesList');
  manageEl.innerHTML = '';
  config.sites.forEach((s, idx) => {
    const row = document.createElement('div');
    row.className = 'site-row';
    row.innerHTML = `
      <div>
        <div class="site-name">${s.domain}</div>
        <div class="site-meta tabular">${s.limitMinutes || 0}m cap · ${s.strict ? 'Hard Lock' : 'Soft'}</div>
      </div>
      <div style="display:flex;gap:5px;align-items:center;">
        <button class="btn btn-secondary btn-sm toggle-site" data-idx="${idx}">${s.enabled ? 'On' : 'Off'}</button>
        <button class="btn btn-danger btn-sm del-site" data-idx="${idx}">×</button>
      </div>
    `;
    manageEl.appendChild(row);
  });

  manageEl.querySelectorAll('.toggle-site').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.idx);
      const nextSites = config.sites.map((s, i) =>
        i === idx ? { ...s, enabled: !s.enabled } : s
      );
      await sendMsg({ type: 'UPDATE_CONFIG', patch: { sites: nextSites } });
      await refresh(false);
    });
  });

  manageEl.querySelectorAll('.del-site').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.idx);
      const nextSites = config.sites.filter((_, i) => i !== idx);
      await sendMsg({ type: 'UPDATE_CONFIG', patch: { sites: nextSites } });
      await refresh(false);
    });
  });

  // Phrase bank list
  const phrases = Array.isArray(sheetSnapshot?.phrases) ? sheetSnapshot.phrases : [];
  const phrasesEl = document.getElementById('phrasesList');
  document.getElementById('phraseCountLbl').textContent = `${phrases.length} loaded`;
  phrasesEl.innerHTML = '';
  if (phrases.length === 0) {
    phrasesEl.innerHTML = `<div class="site-meta">No phrases loaded yet — tap Sync ↻ above to pull your Phrase Bank from Google Sheets.</div>`;
  } else {
    phrases.forEach((p) => {
      const box = document.createElement('div');
      box.className = 'phrase-item';
      const text = p.pokePhrase || p.incident || p.title || '';
      const title = p.title || 'Trigger';
      box.innerHTML = `<div class="phrase-title">${title.replace(/</g, '&lt;')}</div><div>“${text.replace(/</g, '&lt;')}”</div>`;
      phrasesEl.appendChild(box);
    });
  }

  // Config inputs
  document.getElementById('blockModeSelect').value = config.blockActionMode || 'shield';
  document.getElementById('workUrlInput').value = config.workRedirectUrl || 'https://github.com';
  document.getElementById('cfgEnabled').checked = Boolean(config.enabled);
  document.getElementById('cfgMorningGate').checked = Boolean(config.morningGateEnabled);
  document.getElementById('cfgNightLock').checked = Boolean(config.nightLockEnabled);
  document.getElementById('cfgCombineUsage').checked = config.combinePhoneUsage !== false;
  document.getElementById('cfgFloatingTimer').checked = config.floatingTimerEnabled !== false;
  document.getElementById('cfgSurgicalYt').checked = config.surgicalYoutubeEnabled !== false;
  document.getElementById('cfgAllowStudyYt').checked = config.allowStudyYoutubeDuringLock !== false;
  document.getElementById('cfgSurgicalReddit').checked = config.surgicalRedditEnabled !== false;
  document.getElementById('cfgDesktopRc').checked = Boolean(config.desktopRealityChecksEnabled);
  document.getElementById('cfgRcInterval').value = String(config.realityCheckIntervalMinutes || 30);
  document.getElementById('cfgWebhookUrl').value = config.webhookUrl || '';
  document.getElementById('cfgSecret').value = config.secretToken || '';

  // Custom desktop reminders
  const remEl = document.getElementById('customRemindersList');
  remEl.innerHTML = '';
  (config.customReminders || []).forEach((r, idx) => {
    const row = document.createElement('div');
    row.className = 'rem-row';
    row.innerHTML = `
      <span><strong>${format12h(r.hour, r.minute)}</strong> · ${r.label.replace(/</g, '&lt;')}</span>
      <div style="display:flex;gap:4px;">
        <button class="btn btn-secondary btn-sm toggle-rem" data-idx="${idx}">${r.enabled ? 'On' : 'Off'}</button>
        <button class="btn btn-danger btn-sm del-rem" data-idx="${idx}">×</button>
      </div>
    `;
    remEl.appendChild(row);
  });

  remEl.querySelectorAll('.toggle-rem').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.idx);
      const next = (config.customReminders || []).map((r, i) =>
        i === idx ? { ...r, enabled: !r.enabled } : r
      );
      await sendMsg({ type: 'UPDATE_CONFIG', patch: { customReminders: next } });
      await refresh(false);
    });
  });

  remEl.querySelectorAll('.del-rem').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.idx);
      const next = (config.customReminders || []).filter((_, i) => i !== idx);
      await sendMsg({ type: 'UPDATE_CONFIG', patch: { customReminders: next } });
      await refresh(false);
    });
  });
}

async function refresh(pullRemote = false) {
  const res = await sendMsg({ type: pullRemote ? 'SYNC_NOW' : 'GET_STATE' });
  if (res && res.ok) renderAll(res);
}

// Sync button
document.getElementById('syncBtn').addEventListener('click', async () => {
  const btn = document.getElementById('syncBtn');
  btn.textContent = 'Syncing…';
  await refresh(true);
  btn.textContent = 'Sync ↻';
});

// Study lock presets
document.querySelectorAll('.study-preset').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const mins = Number(btn.dataset.mins) || 60;
    const topic = document.getElementById('studyTopicInput').value.trim() || 'Deep Work';
    await sendMsg({ type: 'START_STUDY_LOCK', minutes: mins, label: topic });
    await refresh(false);
  });
});

// 15-Second Hold Emergency Exit for Study Lock (Anti-Bypass Hardening!)
const stopBtn = document.getElementById('stopStudyBtn');
const holdFill = document.getElementById('studyHoldFill');
const HOLD_MS = 15_000;

function cancelHold() {
  if (holdInterval) {
    clearInterval(holdInterval);
    holdInterval = null;
  }
  holdFill.style.width = '0%';
  stopBtn.textContent = 'Hold 15s for Emergency Exit (+1 Strike)';
}

stopBtn.addEventListener('pointerdown', () => {
  holdStartMs = Date.now();
  holdInterval = setInterval(async () => {
    const elapsed = Date.now() - holdStartMs;
    holdFill.style.width = `${Math.min(100, (elapsed / HOLD_MS) * 100)}%`;
    const left = Math.ceil((HOLD_MS - elapsed) / 1000);
    stopBtn.textContent = left > 0 ? `Keep holding… ${left}s (+1 Strike)` : 'Ending lock…';
    if (elapsed >= HOLD_MS) {
      cancelHold();
      await sendMsg({ type: 'STOP_STUDY_LOCK', emergencyConfirmed: true });
      await refresh(true);
    }
  }, 60);
});
stopBtn.addEventListener('pointerup', cancelHold);
stopBtn.addEventListener('pointerleave', cancelHold);
stopBtn.addEventListener('pointercancel', cancelHold);

// Add site
document.getElementById('addSiteBtn').addEventListener('click', async () => {
  if (!currentState) return;
  const raw = document.getElementById('newDomainInput').value.trim();
  const domain = raw.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  if (!domain || !domain.includes('.')) return;
  const limitMinutes = Math.max(0, parseInt(document.getElementById('newLimitInput').value, 10) || 0);
  const strict = document.getElementById('newStrictInput').checked;
  const label = domain.split('.')[0].replace(/^./, (c) => c.toUpperCase());
  const nextSites = [
    ...currentState.config.sites.filter((s) => s.domain !== domain),
    { domain, label, limitMinutes, strict, enabled: true },
  ];
  document.getElementById('newDomainInput').value = '';
  await sendMsg({ type: 'UPDATE_CONFIG', patch: { sites: nextSites } });
  await refresh(false);
});

// Add custom desktop reminder
document.getElementById('addRemBtn').addEventListener('click', async () => {
  if (!currentState) return;
  const label = document.getElementById('newRemLabel').value.trim();
  const timeStr = document.getElementById('newRemTime').value || '21:00';
  if (!label) return;
  const [hStr, mStr] = timeStr.split(':');
  const next = [
    ...(currentState.config.customReminders || []),
    {
      id: `rem-${Date.now()}`,
      label,
      hour: parseInt(hStr, 10) || 21,
      minute: parseInt(mStr, 10) || 0,
      enabled: true,
    },
  ];
  document.getElementById('newRemLabel').value = '';
  await sendMsg({ type: 'UPDATE_CONFIG', patch: { customReminders: next } });
  await refresh(false);
});

// Test Reality Check ping
document.getElementById('testRcBtn').addEventListener('click', async () => {
  await sendMsg({ type: 'TEST_REALITY_CHECK' });
});

// Add phrase to Google Sheet
document.getElementById('addPhraseBtn').addEventListener('click', async () => {
  const input = document.getElementById('newPhraseInput');
  const tag = document.getElementById('newPhraseTag').value;
  const text = input.value.trim();
  if (!text) return;
  const btn = document.getElementById('addPhraseBtn');
  btn.textContent = 'Saving…';
  const res = await sendMsg({ type: 'ADD_PHRASE_TO_SHEET', text, tag, title: 'Laptop Trigger' });
  btn.textContent = res.ok ? 'Saved ✓' : 'Retry';
  if (res.ok) input.value = '';
  setTimeout(() => {
    btn.textContent = 'Save to Sheet';
  }, 1600);
  await refresh(false);
});

// Save config
document.getElementById('saveCfgBtn').addEventListener('click', async () => {
  const patch = {
    blockActionMode: document.getElementById('blockModeSelect').value,
    workRedirectUrl: document.getElementById('workUrlInput').value.trim() || 'https://github.com',
    enabled: document.getElementById('cfgEnabled').checked,
    morningGateEnabled: document.getElementById('cfgMorningGate').checked,
    nightLockEnabled: document.getElementById('cfgNightLock').checked,
    combinePhoneUsage: document.getElementById('cfgCombineUsage').checked,
    floatingTimerEnabled: document.getElementById('cfgFloatingTimer').checked,
    surgicalYoutubeEnabled: document.getElementById('cfgSurgicalYt').checked,
    allowStudyYoutubeDuringLock: document.getElementById('cfgAllowStudyYt').checked,
    surgicalRedditEnabled: document.getElementById('cfgSurgicalReddit').checked,
    desktopRealityChecksEnabled: document.getElementById('cfgDesktopRc').checked,
    realityCheckIntervalMinutes: parseInt(document.getElementById('cfgRcInterval').value, 10) || 30,
    webhookUrl: document.getElementById('cfgWebhookUrl').value.trim(),
    secretToken: document.getElementById('cfgSecret').value.trim(),
  };
  await sendMsg({ type: 'UPDATE_CONFIG', patch });
  const syncRes = await sendMsg({ type: 'SYNC_NOW' });
  const msg = document.getElementById('configMsg');
  msg.textContent = syncRes.ok
    ? 'Saved & synced with Google Sheets ✓'
    : `Saved locally (${syncRes.error || 'Sync failed'})`;
  if (syncRes.ok) renderAll(syncRes);
});

// Render cached immediately, then auto-sync fresh from Google Sheets on every popup open!
(async () => {
  await refresh(false);
  await refresh(true);
})();
