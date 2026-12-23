// Cadence Guard v1.1.0 — Espresso Shield Page Controller
// Pulls live Phrase Bank & exact lock reasons directly from Google Sheets + background worker,
// auto-unlocks the moment your phone completes the blocking step!

const FALLBACK_PHRASES = [
  {
    id: 'fb-1',
    title: 'Cadence',
    pokePhrase:
      'You have a hard life and nobody is coming to save you from it. Close this tab and build your future.',
    incident: '',
    tags: ['Anytime'],
  },
];

const params = new URLSearchParams(window.location.search);
const domain = (params.get('domain') || '').toLowerCase().replace(/^www\./, '');
const label = params.get('label') || domain || 'This site';

const reasonPill = document.getElementById('reasonPill');
const headline = document.getElementById('headline');
const countdownPill = document.getElementById('countdownPill');
const quoteText = document.getElementById('quoteText');
const quoteIncident = document.getElementById('quoteIncident');
const quoteSource = document.getElementById('quoteSource');
const nextPhraseBtn = document.getElementById('nextPhraseBtn');
const whyReasonsEl = document.getElementById('whyReasons');
const recheckBtn = document.getElementById('recheckBtn');
const todosBox = document.getElementById('todosBox');
const todosList = document.getElementById('todosList');
const workBtn = document.getElementById('workBtn');
const closeBtn = document.getElementById('closeBtn');
const autoBarWrap = document.getElementById('autoBarWrap');
const autoBarFill = document.getElementById('autoBarFill');
const autoBarText = document.getElementById('autoBarText');

let phrases = [];
let phraseIdx = 0;
let currentUnlockAtMs = 0;
let currentDetailText = '';
let workUrl = 'https://github.com';
let autoTimerStarted = false;

function sendMsg(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => resolve(res || { ok: false }));
  });
}

function formatRemaining(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function formatDeadline(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  const timeMatch = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  if (s.includes('1899') && timeMatch) {
    let h = parseInt(timeMatch[1], 10);
    const m = timeMatch[2];
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 === 0 ? 12 : h % 12;
    return `${h}:${m} ${ap}`;
  }
  return s;
}

function closeCurrentTab() {
  chrome.tabs.getCurrent((tab) => {
    if (tab && tab.id) {
      chrome.tabs.remove(tab.id);
    } else {
      window.close();
    }
  });
}

function renderPhrase() {
  const list = phrases.length > 0 ? phrases : FALLBACK_PHRASES;
  const item = list[phraseIdx % list.length] || FALLBACK_PHRASES[0];
  const text = item.pokePhrase || item.incident || item.title || FALLBACK_PHRASES[0].pokePhrase;
  quoteText.textContent = `“${text}”`;
  if (item.incident && item.incident.trim() && item.incident.trim() !== text.trim()) {
    quoteIncident.textContent = item.incident.trim();
    quoteIncident.style.display = 'block';
  } else {
    quoteIncident.style.display = 'none';
  }
  const idxInfo = phrases.length > 0 ? ` (${(phraseIdx % phrases.length) + 1}/${phrases.length})` : '';
  quoteSource.textContent = item.title
    ? `Your Phrase Bank · ${item.title}${idxInfo}`
    : `Your Phrase Bank${idxInfo}`;
}

async function pickInitialPhrase(remotePhrases, preferredTag) {
  if (!Array.isArray(remotePhrases) || remotePhrases.length === 0) {
    phrases = [];
    renderPhrase();
    return;
  }
  phrases = remotePhrases;
  const { lastShieldPhraseId } = await chrome.storage.local.get(['lastShieldPhraseId']);
  // Prefer matching tag when available, else all real user phrases
  let pool = phrases;
  if (preferredTag) {
    const tagged = phrases.filter(
      (p) => Array.isArray(p.tags) && (p.tags.includes(preferredTag) || p.tags.includes('Anytime'))
    );
    if (tagged.length > 0) pool = tagged;
  }
  const nonRepeat = pool.filter((p) => p.id !== lastShieldPhraseId);
  const candidates = nonRepeat.length > 0 ? nonRepeat : pool;
  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
  const foundIdx = phrases.findIndex((p) => p.id === chosen.id);
  phraseIdx = foundIdx >= 0 ? foundIdx : 0;
  chrome.storage.local.set({ lastShieldPhraseId: chosen.id }).catch(() => {});
  renderPhrase();
}

nextPhraseBtn.addEventListener('click', () => {
  if (phrases.length === 0) return;
  phraseIdx = (phraseIdx + 1) % phrases.length;
  chrome.storage.local.set({ lastShieldPhraseId: phrases[phraseIdx]?.id }).catch(() => {});
  renderPhrase();
});

workBtn.addEventListener('click', () => {
  const target = /^https?:\/\//i.test(workUrl) ? workUrl : `https://${workUrl}`;
  window.location.href = target;
});

closeBtn.addEventListener('click', closeCurrentTab);

function updateCountdown() {
  if (currentUnlockAtMs > 0) {
    const diff = currentUnlockAtMs - Date.now();
    if (diff <= 0) {
      countdownPill.textContent = 'Lock expired — unlocking…';
      if (domain) window.location.href = `https://${domain}`;
      return;
    }
    countdownPill.textContent = `Unlocks in ${formatRemaining(diff)}`;
  } else if (currentDetailText) {
    countdownPill.textContent = currentDetailText;
  }
}
setInterval(updateCountdown, 1000);

function renderLiveState(res, allowAutoUnlock = true) {
  if (!res || !res.ok) return;

  if (res.config?.workRedirectUrl) {
    workUrl = res.config.workRedirectUrl;
    try {
      const host = new URL(
        /^https?:\/\//i.test(workUrl) ? workUrl : `https://${workUrl}`
      ).hostname.replace(/^www\./, '');
      workBtn.textContent = `Go to ${host} →`;
    } catch {
      workBtn.textContent = 'Back to Work →';
    }
  }

  // Find matching site status
  const matched = (res.siteStatuses || []).find(
    (s) => s.domain.toLowerCase().replace(/^www\./, '') === domain
  );
  const lockInfo = matched?.lockInfo;

  const urlMode = params.get('mode') || '';

  // If the lock has been CLEARED on the phone, auto-unlock straight back to the site!
  if (allowAutoUnlock && urlMode !== 'surgical' && matched && lockInfo && !lockInfo.locked && domain) {
    reasonPill.textContent = 'UNLOCKED ✓';
    reasonPill.className = 'pill pill-ok';
    headline.textContent = `${label} is unlocked — redirecting…`;
    countdownPill.textContent = 'All requirements complete!';
    setTimeout(() => {
      window.location.href = `https://${domain}`;
    }, 650);
    return;
  }

  const isStrict = urlMode === 'surgical' || Boolean(lockInfo?.strict);
  document.body.classList.toggle('strict-mode', isStrict);
  reasonPill.textContent =
    urlMode === 'surgical'
      ? 'SURGICAL MODE · SHORTS BLOCKED'
      : lockInfo?.reason || params.get('reason') || 'SITE LOCKED';
  reasonPill.className = isStrict ? 'pill pill-strict' : 'pill';
  headline.textContent =
    urlMode === 'surgical'
      ? 'YouTube Shorts is shut down'
      : isStrict
        ? `${label} is shut down`
        : `${label} is paused`;

  currentUnlockAtMs = urlMode === 'surgical' ? 0 : lockInfo?.unlockAtMs || 0;
  currentDetailText =
    urlMode === 'surgical'
      ? 'Direct /watch tutorial videos remain accessible — Shorts stay dead.'
      : lockInfo?.title || 'Complete your Cadence requirement to unlock';
  updateCountdown();

  // Render EXACT "Why This Site Is Locked" breakdown
  whyReasonsEl.innerHTML = '';
  const reasons =
    urlMode === 'surgical'
      ? [
          {
            code: 'surgical',
            title: 'Surgical YouTube Mode blocked YouTube Shorts',
            explanation:
              'Short-form dopamine feeds are hard-blocked to protect your attention. Open a specific tutorial video directly (/watch?v=...) or go back to work.',
          },
        ]
      : lockInfo?.reasons || [];
  const state = res.sheetSnapshot?.state;
  const lp = state?.meta?.launchpad;

  if (reasons.length === 0) {
    whyReasonsEl.innerHTML = `
      <div class="why-reason-item">
        <div class="why-reason-title">Waiting for fresh sync from your phone…</div>
        <div class="why-reason-desc">Open Cadence on your phone or click “Re-Check Phone Status ↻” above.</div>
      </div>
    `;
  } else {
    reasons.forEach((r) => {
      const box = document.createElement('div');
      box.className = 'why-reason-item';
      let extraHtml = '';
      if (r.code === 'morning' && state) {
        const steps = [
          { label: 'Morning Check-In', done: Boolean(state.morningDone) },
          ...(lp
            ? lp.lowBatteryMode
              ? [
                  { label: 'Rinse / Wash', done: Boolean(lp.lowBatteryRinse) },
                  { label: 'Log Weight', done: Boolean(lp.lowBatteryWeight) },
                ]
              : [
                  { label: 'Brush & Shower', done: Boolean(lp.brushShower) },
                  { label: 'Fresh Clothes', done: Boolean(lp.freshClothes) },
                  { label: 'Make Bed', done: Boolean(lp.makeBed) },
                  { label: 'Head to Office', done: Boolean(lp.leftForOffice) },
                ]
            : [{ label: 'Morning Launchpad (4 steps)', done: Boolean(state.launchpadDone) }]),
        ];
        extraHtml = `<div class="lp-chips">${steps
          .map(
            (st) =>
              `<span class="lp-chip ${st.done ? 'done' : ''}">${st.done ? '✓' : '☐'} ${st.label}</span>`
          )
          .join('')}</div>`;
      }
      box.innerHTML = `
        <div class="why-reason-title">${r.title}</div>
        <div class="why-reason-desc">${r.explanation}</div>
        ${extraHtml}
      `;
      whyReasonsEl.appendChild(box);
    });
  }

  // Render real Phrase Bank (only replace if not already loaded with real phrases)
  const remotePhrases = res.sheetSnapshot?.phrases;
  if (Array.isArray(remotePhrases) && remotePhrases.length > 0 && phrases.length === 0) {
    pickInitialPhrase(remotePhrases, lockInfo?.tag);
  } else if (phrases.length === 0) {
    renderPhrase();
  }

  // Render interactive pending To-Dos
  const pendingTodos = res.sheetSnapshot?.pendingTodos || [];
  if (pendingTodos.length > 0) {
    todosBox.style.display = 'block';
    todosList.innerHTML = '';
    pendingTodos.slice(0, 5).forEach((t) => {
      const row = document.createElement('div');
      row.className = 'todo-item';
      const dl = formatDeadline(t.deadline);
      row.innerHTML = `<span class="todo-box"></span><span>${t.title.replace(/</g, '&lt;')}${
        dl ? ` <span style="opacity:0.65;font-size:11.5px;">(by ${dl})</span>` : ''
      }</span>`;
      row.addEventListener('click', async () => {
        row.style.opacity = '0.45';
        await sendMsg({ type: 'TOGGLE_TODO', id: t.id });
        const fresh = await sendMsg({ type: 'SYNC_NOW' });
        renderLiveState(fresh, true);
      });
      todosList.appendChild(row);
    });
  } else {
    todosBox.style.display = 'none';
  }

  // Optional 5s auto-close / redirect to work mode
  const actionMode = res.config?.blockActionMode || 'shield';
  if (!autoTimerStarted && (actionMode === 'auto_close_5s' || actionMode === 'redirect_work_5s')) {
    autoTimerStarted = true;
    autoBarWrap.style.display = 'flex';
    const totalMs = 5000;
    const startMs = Date.now();
    const timer = setInterval(() => {
      const leftMs = Math.max(0, totalMs - (Date.now() - startMs));
      autoBarFill.style.width = `${(leftMs / totalMs) * 100}%`;
      const leftSec = Math.ceil(leftMs / 1000);
      autoBarText.textContent =
        actionMode === 'auto_close_5s'
          ? `Closing tab automatically in ${leftSec}s…`
          : `Redirecting to your Work URL in ${leftSec}s…`;
      if (leftMs <= 0) {
        clearInterval(timer);
        if (actionMode === 'auto_close_5s') {
          closeCurrentTab();
        } else {
          const target = /^https?:\/\//i.test(workUrl) ? workUrl : `https://${workUrl}`;
          window.location.href = target;
        }
      }
    }, 80);
  }
}

recheckBtn.addEventListener('click', async () => {
  recheckBtn.textContent = 'Syncing…';
  const fresh = await sendMsg({ type: 'SYNC_NOW' });
  recheckBtn.textContent = 'Re-Check Phone Status ↻';
  renderLiveState(fresh, true);
});

// Boot: render cached state immediately (<10ms), then immediately pull live Sheet snapshot!
(async () => {
  const cached = await sendMsg({ type: 'GET_STATE' });
  renderLiveState(cached, false);
  const fresh = await sendMsg({ type: 'SYNC_NOW' });
  renderLiveState(fresh, true);
})();

// Auto-poll every 15s while shield tab is open so completing Launchpad on phone unlocks automatically!
setInterval(async () => {
  const fresh = await sendMsg({ type: 'SYNC_NOW' });
  renderLiveState(fresh, true);
}, 15_000);
