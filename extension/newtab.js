// Cadence Guard v1.2.1 — Clean Google-Style New Tab Controller (Flat Solid Colors)

const THEMES = ['dark', 'light', 'espresso'];
const THEME_LABELS = { dark: 'Dark', light: 'Light', espresso: 'Espresso' };

let phrases = [];
let phraseIdx = 0;
let activeStudyEndAt = 0;
let holdInterval = null;
let holdStartMs = 0;
let currentTheme = 'dark';

function sendMsg(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => resolve(res || { ok: false }));
  });
}

// Theme management (100% solid flat colors)
function applyTheme(theme) {
  currentTheme = THEMES.includes(theme) ? theme : 'dark';
  document.body.setAttribute('data-theme', currentTheme);
  document.getElementById('themeCycleBtn').textContent = `Theme: ${THEME_LABELS[currentTheme]}`;
  try {
    localStorage.setItem('cadence_nt_theme', currentTheme);
  } catch {
    // Ignore
  }
}

try {
  applyTheme(localStorage.getItem('cadence_nt_theme') || 'dark');
} catch {
  applyTheme('dark');
}

document.getElementById('themeCycleBtn').addEventListener('click', () => {
  const next = THEMES[(THEMES.indexOf(currentTheme) + 1) % THEMES.length];
  applyTheme(next);
});

// Minimal clock + study countdown
function updateClock() {
  const now = new Date();
  const h = now.getHours();
  const m = String(now.getMinutes()).padStart(2, '0');
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  document.getElementById('clock').textContent = `${h12}:${m} ${ap}`;
  document.getElementById('dateSub').textContent = now.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  if (activeStudyEndAt > Date.now()) {
    const sec = Math.max(0, Math.floor((activeStudyEndAt - Date.now()) / 1000));
    const mm = Math.floor(sec / 60);
    const ss = sec % 60;
    const fmt = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    document.getElementById('ntStudyClock').textContent = fmt;
    const qf = document.getElementById('quickFocusBtn');
    qf.textContent = `Study Lock · ${fmt}`;
    qf.classList.add('active-lock');
  }
}
updateClock();
setInterval(updateClock, 1000);

// Drawer open/close
const drawer = document.getElementById('drawer');
const backdrop = document.getElementById('drawerBackdrop');

function openDrawer() {
  drawer.classList.add('open');
  backdrop.classList.add('open');
}
function closeDrawer() {
  drawer.classList.remove('open');
  backdrop.classList.remove('open');
}

document.getElementById('openDrawerBtn').addEventListener('click', openDrawer);
document.getElementById('footSummaryBtn').addEventListener('click', openDrawer);
document.getElementById('closeDrawerBtn').addEventListener('click', closeDrawer);
backdrop.addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeDrawer();
});

// Smart Google search or direct URL navigation
document.getElementById('searchForm').addEventListener('submit', (e) => {
  const q = document.getElementById('searchInput').value.trim();
  if (!q) {
    e.preventDefault();
    return;
  }
  if (/^https?:\/\//i.test(q)) {
    e.preventDefault();
    window.location.href = q;
  } else if (/^[a-z0-9-]+\.[a-z]{2,}(\/.*)?$/i.test(q)) {
    e.preventDefault();
    window.location.href = `https://${q}`;
  }
});

// Quiet single-line Phrase Bank
function renderPhrase() {
  const el = document.getElementById('phraseLine');
  if (phrases.length === 0) {
    el.textContent = '';
    return;
  }
  const p = phrases[phraseIdx % phrases.length];
  el.textContent = p.pokePhrase || p.incident || p.title || '';
}

document.getElementById('phraseLine').addEventListener('click', () => {
  if (phrases.length === 0) return;
  phraseIdx = (phraseIdx + 1) % phrases.length;
  renderPhrase();
});

const openExt = () => {
  const scheme = navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome';
  chrome.tabs.create({ url: `${scheme}://extensions/?id=${chrome.runtime.id}` });
};
document.getElementById('openExtBtn').addEventListener('click', openExt);
document.getElementById('footIncogBtn').addEventListener('click', openExt);

function renderDashboard(data) {
  if (!data || !data.ok) return;
  const { config, sheetSnapshot, siteStatuses = [], localStudyLock, usage, lastSyncAt, incognitoAllowed } = data;
  const st = sheetSnapshot?.state;

  // Incognito subtle indicator
  document.getElementById('incogNote').style.display = incognitoAllowed ? 'none' : 'flex';
  document.getElementById('footIncogBtn').style.display = incognitoAllowed ? 'none' : 'inline';

  const syncLine = document.getElementById('syncLine');
  if (lastSyncAt) {
    const s = Math.floor((Date.now() - lastSyncAt) / 1000);
    syncLine.textContent = s < 60 ? `Synced ${s}s ago` : `Synced ${Math.floor(s / 60)}m ago`;
  }

  // Real Phrase Bank
  const remotePhrases = sheetSnapshot?.phrases;
  if (Array.isArray(remotePhrases) && remotePhrases.length > 0 && phrases.length === 0) {
    phrases = remotePhrases;
    phraseIdx = Math.floor(Math.random() * phrases.length);
  }
  renderPhrase();

  const pendingTodos = sheetSnapshot?.pendingTodos || [];
  const studyMins = st?.todayStudyMins || 0;
  const strikes = Math.max(Number(usage?.strikes || 0), Number(st?.laptopMeta?.strikes || 0));
  const discordSite = siteStatuses.find((s) => s.domain === 'discord.com');
  const discordMins = discordSite?.lockInfo?.combinedMins || 0;
  const discordLim = discordSite?.limitMinutes || 180;

  // Quiet single-line footer summary
  const summaryParts = [];
  if (st) {
    summaryParts.push(st.launchpadDone ? 'Launchpad ✓' : 'Launchpad pending');
  }
  summaryParts.push(`${pendingTodos.length} To-Do${pendingTodos.length === 1 ? '' : 's'}`);
  summaryParts.push(`${studyMins}m study`);
  if (discordSite) summaryParts.push(`Discord ${discordMins}/${discordLim}m`);
  if (strikes > 0) summaryParts.push(`${strikes} strike${strikes === 1 ? '' : 's'}`);
  document.getElementById('footSummaryBtn').textContent = summaryParts.join('  ·  ');

  // Subtle top-right button dot
  const anyLocked = siteStatuses.some((s) => s.enabled && s.lockInfo?.locked);
  const dot = document.getElementById('statusDot');
  dot.classList.toggle('warn', anyLocked || pendingTodos.length > 0);
  document.getElementById('drawerBtnLabel').textContent =
    pendingTodos.length > 0 ? `Cadence (${pendingTodos.length})` : 'Cadence';

  // Drawer chips: Morning, Launchpad steps, Study, Strikes
  const chipsEl = document.getElementById('ntSummaryChips');
  chipsEl.innerHTML = '';
  const chips = [
    { label: st?.morningDone ? '✓ Morning' : '☐ Morning', done: Boolean(st?.morningDone) },
  ];
  const lp = st?.meta?.launchpad;
  if (lp) {
    if (lp.lowBatteryMode) {
      chips.push({ label: `${lp.lowBatteryRinse ? '✓' : '☐'} Rinse`, done: Boolean(lp.lowBatteryRinse) });
      chips.push({ label: `${lp.lowBatteryWeight ? '✓' : '☐'} Weight`, done: Boolean(lp.lowBatteryWeight) });
    } else {
      chips.push({ label: `${lp.brushShower ? '✓' : '☐'} Shower`, done: Boolean(lp.brushShower) });
      chips.push({ label: `${lp.freshClothes ? '✓' : '☐'} Clothes`, done: Boolean(lp.freshClothes) });
      chips.push({ label: `${lp.makeBed ? '✓' : '☐'} Bed`, done: Boolean(lp.makeBed) });
      chips.push({ label: `${lp.leftForOffice ? '✓' : '☐'} Office`, done: Boolean(lp.leftForOffice) });
    }
  } else {
    chips.push({ label: st?.launchpadDone ? '✓ Launchpad' : '☐ Launchpad', done: Boolean(st?.launchpadDone) });
  }
  chips.push({ label: `${studyMins}m Study`, done: studyMins > 0 });
  chips.forEach((c) => {
    const s = document.createElement('span');
    s.className = `chip ${c.done ? 'done' : ''}`;
    s.textContent = c.label;
    chipsEl.appendChild(s);
  });

  // Drawer interactive To-Dos
  document.getElementById('ntTodoHeader').textContent = `TO-DOS (${pendingTodos.length})`;
  const todosEl = document.getElementById('ntTodosList');
  todosEl.innerHTML = '';
  if (pendingTodos.length === 0) {
    todosEl.innerHTML = `<div style="font-size:12px;color:var(--text-muted);">All done for today.</div>`;
  } else {
    pendingTodos.slice(0, 8).forEach((t) => {
      const row = document.createElement('div');
      row.className = 'todo-row';
      row.innerHTML = `<span class="todo-check"></span><span style="flex:1;">${t.title.replace(/</g, '&lt;')}</span>${
        t.deadline ? `<span style="font-size:11px;color:var(--text-muted);">${t.deadline}</span>` : ''
      }`;
      row.addEventListener('click', async () => {
        row.style.opacity = '0.45';
        await sendMsg({ type: 'TOGGLE_TODO', id: t.id });
        const fresh = await sendMsg({ type: 'SYNC_NOW' });
        renderDashboard(fresh);
      });
      todosEl.appendChild(row);
    });
  }

  // Study Lock state
  const localActive = Boolean(localStudyLock?.active && localStudyLock.endAt > Date.now());
  const phoneActive = Boolean(st?.focusLockActive && (st.focusLockEndAt === 0 || st.focusLockEndAt > Date.now()));
  const qf = document.getElementById('quickFocusBtn');

  if (localActive) {
    activeStudyEndAt = localStudyLock.endAt;
    document.getElementById('ntStudyHeader').textContent = `STUDY LOCK · ${localStudyLock.label || 'ACTIVE'}`;
    document.getElementById('ntStudyStart').style.display = 'none';
    document.getElementById('ntStudyActive').style.display = 'block';
    updateClock();
  } else if (phoneActive) {
    activeStudyEndAt = st.focusLockEndAt || 0;
    document.getElementById('ntStudyHeader').textContent = `PHONE STUDY LOCK · ${st.focusLockLabel || 'ACTIVE'}`;
    document.getElementById('ntStudyStart').style.display = 'none';
    document.getElementById('ntStudyActive').style.display = 'none';
    qf.textContent = 'Phone Study Lock';
    qf.classList.add('active-lock');
  } else {
    activeStudyEndAt = 0;
    document.getElementById('ntStudyHeader').textContent = 'STUDY LOCK (LOGS TO SHEET)';
    document.getElementById('ntStudyStart').style.display = 'block';
    document.getElementById('ntStudyActive').style.display = 'none';
    qf.textContent = 'Focus 60m';
    qf.classList.remove('active-lock');
  }

  // Drawer combined caps
  const budgetsEl = document.getElementById('ntBudgets');
  budgetsEl.innerHTML = '';
  siteStatuses
    .filter((s) => s.enabled)
    .forEach((s) => {
      const info = s.lockInfo || {};
      const used = Number(info.combinedMins || 0);
      const limit = Number(s.limitMinutes || 0);
      const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
      const isDanger = Boolean(info.locked || pct >= 85);
      const split =
        info.phoneMins > 0 && config.combinePhoneUsage
          ? `${used}/${limit || '∞'}m (Ph ${info.phoneMins} + PC ${info.laptopMins})`
          : `${used}/${limit || '∞'}m`;
      const row = document.createElement('div');
      row.className = 'cap-row';
      row.innerHTML = `
        <div class="cap-head">
          <span>${s.label || s.domain}${info.locked ? ' · Locked' : ''}</span>
          <span class="tabular" style="color:var(--text-muted);">${split}</span>
        </div>
        <div class="cap-track"><div class="cap-fill ${isDanger ? 'danger' : ''}" style="width:${info.locked ? 100 : pct}%"></div></div>
      `;
      budgetsEl.appendChild(row);
    });
}

// Footer quick 60m Focus toggle (or opens drawer if already locked)
document.getElementById('quickFocusBtn').addEventListener('click', async () => {
  if (activeStudyEndAt > Date.now()) {
    openDrawer();
    return;
  }
  await sendMsg({ type: 'START_STUDY_LOCK', minutes: 60, label: 'Deep Work' });
  const fresh = await sendMsg({ type: 'GET_STATE' });
  renderDashboard(fresh);
});

// Study presets in drawer
document.querySelectorAll('.nt-preset').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const mins = Number(btn.dataset.mins) || 60;
    const topic = document.getElementById('ntStudyTopic').value.trim() || 'Deep Work';
    await sendMsg({ type: 'START_STUDY_LOCK', minutes: mins, label: topic });
    const fresh = await sendMsg({ type: 'GET_STATE' });
    renderDashboard(fresh);
  });
});

// 15-Second Hold Emergency Exit
const holdBtn = document.getElementById('ntHoldExitBtn');
const holdFill = document.getElementById('ntHoldFill');
const HOLD_MS = 15_000;

function cancelHold() {
  if (holdInterval) {
    clearInterval(holdInterval);
    holdInterval = null;
  }
  holdFill.style.width = '0%';
  holdBtn.textContent = 'Hold 15s for Emergency Exit (+1 Strike)';
}

holdBtn.addEventListener('pointerdown', () => {
  holdStartMs = Date.now();
  holdInterval = setInterval(async () => {
    const elapsed = Date.now() - holdStartMs;
    holdFill.style.width = `${Math.min(100, (elapsed / HOLD_MS) * 100)}%`;
    const left = Math.ceil((HOLD_MS - elapsed) / 1000);
    holdBtn.textContent = left > 0 ? `Keep holding… ${left}s (+1 Strike)` : 'Releasing…';
    if (elapsed >= HOLD_MS) {
      cancelHold();
      await sendMsg({ type: 'STOP_STUDY_LOCK', emergencyConfirmed: true });
      const fresh = await sendMsg({ type: 'SYNC_NOW' });
      renderDashboard(fresh);
    }
  }, 60);
});
holdBtn.addEventListener('pointerup', cancelHold);
holdBtn.addEventListener('pointerleave', cancelHold);
holdBtn.addEventListener('pointercancel', cancelHold);

document.getElementById('syncNowBtn').addEventListener('click', async () => {
  const btn = document.getElementById('syncNowBtn');
  btn.textContent = '…';
  const fresh = await sendMsg({ type: 'SYNC_NOW' });
  renderDashboard(fresh);
  btn.textContent = 'Sync';
});

(async () => {
  const cached = await sendMsg({ type: 'GET_STATE' });
  renderDashboard(cached);
  const fresh = await sendMsg({ type: 'SYNC_NOW' });
  renderDashboard(fresh);
})();
