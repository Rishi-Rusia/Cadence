// Cadence Guard v1.2.0 — Manifest V3 Background Service Worker
// Full Phone <-> Google Sheets <-> Laptop Concurrency:
//  1. 2-Way Usage Sync (Laptop <-> Phone) + chrome.idle AFK protection
//  2. Floating Circular Timer Bubble data feed
//  3. Surgical YouTube & Reddit Mode (allow direct study videos during Study Lock, kill Shorts/Feeds)
//  4. Desktop Reality Checks & Custom Reminders (with shame button -> strike logging)
//  5. Anti-Bypass Hardening (Incognito guard check, 15s-hold Study Lock abort + strike, 0ms DNR rules)
//  6. Automatic Laptop Study Session logging into Fitness Log (Study Mins & Study Log)
//  7. New Tab Cadence Command Center support

const DEFAULT_CONFIG = {
  webhookUrl:
    'https://script.google.com/macros/s/AKfycbxbyXDJfyJZY-g2Ha-YCm-0bqBYTfBoI7xJkbtO4IJ0f6XKg0WEgH41e3eJFWG0hSY73w/exec',
  secretToken: 'rishi-fit-2027-9x4k',
  enabled: true,
  blockActionMode: 'shield', // 'shield' | 'auto_close_5s' | 'redirect_work_5s' | 'instant_close'
  workRedirectUrl: 'https://github.com',
  morningGateEnabled: true,
  nightLockEnabled: true,
  combinePhoneUsage: true,
  floatingTimerEnabled: true,
  surgicalYoutubeEnabled: true,
  surgicalRedditEnabled: true,
  allowStudyYoutubeDuringLock: true,
  newTabEnabled: true,
  desktopRealityChecksEnabled: false,
  realityCheckIntervalMinutes: 30,
  customReminders: [
    { id: 'walk-9pm', label: 'Start Evening Walk', hour: 21, minute: 0, enabled: false },
  ],
  sites: [
    { domain: 'discord.com', label: 'Discord', androidPkg: 'com.discord', limitMinutes: 180, strict: true, enabled: true },
    { domain: 'reddit.com', label: 'Reddit', androidPkg: 'com.reddit.frontpage', limitMinutes: 45, strict: false, enabled: true },
    { domain: 'youtube.com', label: 'YouTube', androidPkg: 'com.google.android.youtube', limitMinutes: 60, strict: false, enabled: true },
    { domain: 'instagram.com', label: 'Instagram', androidPkg: 'com.instagram.android', limitMinutes: 30, strict: true, enabled: true },
    { domain: 'x.com', label: 'X / Twitter', androidPkg: 'com.twitter.android', limitMinutes: 30, strict: false, enabled: true },
    { domain: 'twitter.com', label: 'Twitter', androidPkg: 'com.twitter.android', limitMinutes: 30, strict: false, enabled: true },
  ],
};

const DOMAIN_TO_ANDROID_PKGS = {
  'discord.com': ['com.discord'],
  'reddit.com': ['com.reddit.frontpage'],
  'youtube.com': ['com.google.android.youtube', 'app.revanced.android.youtube'],
  'instagram.com': ['com.instagram.android'],
  'x.com': ['com.twitter.android'],
  'twitter.com': ['com.twitter.android'],
};

const FALLBACK_PHRASES = [
  {
    id: 'fb-1',
    title: 'Hard Reality',
    pokePhrase:
      'You have a hard life and nobody is coming to save you from it. Close this tab and build your future.',
    tags: ['Anytime'],
  },
];

function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeDomain(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0];
}

function extractDomainFromUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function matchSiteConfig(hostname, sites) {
  if (!hostname || !Array.isArray(sites)) return null;
  for (const s of sites) {
    if (!s.enabled) continue;
    const d = normalizeDomain(s.domain);
    if (!d) continue;
    if (hostname === d || hostname.endsWith(`.${d}`)) {
      return s;
    }
  }
  return null;
}

function format12h(h, m) {
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

function isInNightWindow(state, now = new Date()) {
  if (!state) return false;
  const bedMin = (state.bedtimeHour ?? 0) * 60 + (state.bedtimeMinute ?? 0);
  const wakeMin = (state.morningHour ?? 9) * 60 + (state.morningMinute ?? 0);
  if (bedMin === wakeMin) return false;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  return bedMin < wakeMin
    ? nowMin >= bedMin && nowMin < wakeMin
    : nowMin >= bedMin || nowMin < wakeMin;
}

function checkIncognitoAllowed() {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(Boolean(val));
    };
    const timer = setTimeout(() => done(false), 250);
    try {
      if (!chrome.extension || typeof chrome.extension.isAllowedIncognitoAccess !== 'function') {
        clearTimeout(timer);
        done(false);
        return;
      }
      const maybePromise = chrome.extension.isAllowedIncognitoAccess((allowed) => {
        clearTimeout(timer);
        done(allowed);
      });
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise
          .then((allowed) => {
            clearTimeout(timer);
            done(allowed);
          })
          .catch(() => {
            clearTimeout(timer);
            done(false);
          });
      }
    } catch {
      clearTimeout(timer);
      done(false);
    }
  });
}

function queryIdleState(detectionIntervalSec = 60) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(val || 'active');
    };
    const timer = setTimeout(() => done('active'), 300);
    try {
      if (!chrome.idle || typeof chrome.idle.queryState !== 'function') {
        clearTimeout(timer);
        done('active');
        return;
      }
      chrome.idle.queryState(detectionIntervalSec, (state) => {
        clearTimeout(timer);
        done(state || 'active');
      });
    } catch {
      clearTimeout(timer);
      done('active');
    }
  });
}

async function getStore() {
  const data = await chrome.storage.local.get([
    'config',
    'sheetSnapshot',
    'usage',
    'localStudyLock',
    'lastSyncAt',
    'lastSyncError',
    'firedReminders',
  ]);
  const config = {
    ...DEFAULT_CONFIG,
    ...(data.config || {}),
    sites: Array.isArray(data.config?.sites) ? data.config.sites : DEFAULT_CONFIG.sites,
    customReminders: Array.isArray(data.config?.customReminders)
      ? data.config.customReminders
      : DEFAULT_CONFIG.customReminders,
  };
  const todayKey = getLocalDateKey();
  const usage =
    data.usage && data.usage.date === todayKey
      ? {
          date: todayKey,
          secondsByDomain: data.usage.secondsByDomain || {},
          strictLatched: Array.isArray(data.usage.strictLatched) ? data.usage.strictLatched : [],
          strikes: Number(data.usage.strikes || 0),
        }
      : { date: todayKey, secondsByDomain: {}, strictLatched: [], strikes: 0 };

  const localStudyLock =
    data.localStudyLock && data.localStudyLock.active
      ? data.localStudyLock
      : { active: false, endAt: 0, startedAt: 0, plannedMinutes: 0, label: '' };

  const firedReminders =
    data.firedReminders && data.firedReminders.date === todayKey
      ? data.firedReminders
      : { date: todayKey, ids: [] };

  return {
    config,
    sheetSnapshot: data.sheetSnapshot || null,
    usage,
    localStudyLock,
    lastSyncAt: data.lastSyncAt || 0,
    lastSyncError: data.lastSyncError || null,
    firedReminders,
  };
}

function getAndroidPkgsForSite(site) {
  const domain = normalizeDomain(site.domain);
  const mapped = DOMAIN_TO_ANDROID_PKGS[domain] || [];
  if (site.androidPkg && !mapped.includes(site.androidPkg)) {
    return [site.androidPkg, ...mapped];
  }
  return mapped;
}

function getPhoneUsageMinsForSite(site, state) {
  const pkgs = getAndroidPkgsForSite(site);
  if (pkgs.length === 0) return 0;
  const map = state?.meta?.phoneAppUsage;
  if (!map || typeof map !== 'object') return 0;
  return pkgs.reduce((sum, pkg) => sum + Number(map[pkg] || 0), 0);
}

function isPhoneStrictLatchedForSite(site, state) {
  const pkgs = getAndroidPkgsForSite(site);
  if (pkgs.length === 0) return false;
  const arr = state?.meta?.phoneStrictLatched;
  return Array.isArray(arr) && pkgs.some((pkg) => arr.includes(pkg));
}

function evaluateSiteLock(site, store, now = new Date()) {
  const { config, sheetSnapshot, usage, localStudyLock } = store;
  const domain = normalizeDomain(site.domain);
  const laptopMins = Math.floor((usage.secondsByDomain[domain] || 0) / 60);
  const state = sheetSnapshot?.state || null;
  const phoneMins = state ? getPhoneUsageMinsForSite(site, state) : 0;
  const combinedMins = config.combinePhoneUsage ? laptopMins + phoneMins : laptopMins;
  const limitMins = Number(site.limitMinutes || 0);

  if (!config.enabled || !site || !site.enabled) {
    return { locked: false, laptopMins, phoneMins, combinedMins, limitMins, reasons: [] };
  }

  const nowMs = now.getTime();
  const effState = state || {
    morningDone: false,
    launchpadDone: false,
    eveningDone: false,
    focusLockActive: false,
    focusLockEndAt: 0,
    focusLockLabel: '',
    bedtimeHour: 0,
    bedtimeMinute: 0,
    morningHour: 9,
    morningMinute: 0,
    nightLockEnabled: true,
    pendingMustCount: 0,
    todayStudyMins: 0,
    hasActiveSprint: false,
    meta: null,
  };

  const reasons = [];

  // 1. Active Study Lock (Laptop OR Phone!)
  const phoneStudyActive =
    Boolean(effState.focusLockActive) &&
    (effState.focusLockEndAt === 0 || effState.focusLockEndAt > nowMs);
  const localStudyActive = Boolean(localStudyLock.active && localStudyLock.endAt > nowMs);
  if (localStudyActive || phoneStudyActive) {
    const endAt = localStudyActive ? localStudyLock.endAt : effState.focusLockEndAt;
    const label = localStudyActive
      ? localStudyLock.label || 'Laptop Study Lock'
      : effState.focusLockLabel || 'Phone Study Lock';
    reasons.push({
      code: 'study',
      strict: true,
      badge: 'STUDY LOCK · ACTIVE',
      title: `Study Lock is running: “${label}”`,
      explanation:
        domain === 'youtube.com' && config.surgicalYoutubeEnabled && config.allowStudyYoutubeDuringLock
          ? 'YouTube Home & Shorts are blocked during Study Lock. Direct /watch tutorial videos remain accessible in distraction-free mode.'
          : 'All distracting sites stay locked on both phone & laptop until the study clock hits 00:00.',
      unlockAtMs: endAt,
      tag: 'Phone / Scrolling',
    });
  }

  // 2. Night Lockdown (12:00 AM – 9:00 AM)
  if (config.nightLockEnabled && effState.nightLockEnabled !== false && isInNightWindow(effState, now)) {
    const wakeDate = new Date(now);
    wakeDate.setHours(effState.morningHour ?? 9, effState.morningMinute ?? 0, 0, 0);
    if (wakeDate.getTime() <= nowMs) wakeDate.setDate(wakeDate.getDate() + 1);
    const wakeStr = format12h(effState.morningHour ?? 9, effState.morningMinute ?? 0);
    reasons.push({
      code: 'night',
      strict: Boolean(site.strict),
      badge: 'NIGHT LOCKDOWN · NO BYPASS',
      title: `Night Lockdown active until ${wakeStr}`,
      explanation: `Distracting sites shut down from ${format12h(effState.bedtimeHour ?? 0, effState.bedtimeMinute ?? 0)} to ${wakeStr} to protect your sleep.`,
      unlockAtMs: wakeDate.getTime(),
      tag: 'Late Wake-Up',
    });
  }

  // 3. Morning Gate & All-Day Morning Overdue Lock (Exact 1-to-1 parity with Android AppBlockerMonitorService 1b!)
  //    - Soft gate from (morningHour - 1) until morningDeadline (e.g. 8:00 AM - 9:20 AM)
  //    - Strict ALL-DAY Overdue Lock from morningDeadline (9:20 AM) onward until Morning Check-In & Launchpad are DONE (NO 3 PM expiry!)
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const morningStartMin = Math.max(0, (effState.morningHour ?? 9) * 60 + (effState.morningMinute ?? 0) - 60);
  const morningDeadlineMin = (effState.morningHour ?? 9) * 60 + (effState.morningMinute ?? 0) + 20;
  const eveningDeadlineMin = 21 * 60 + 50;
  const overdueLockActiveByPhone = effState.meta?.overdueLockEnabled !== false;
  const morningGateActiveByPhone = effState.meta?.morningGateLockEnabled !== false;
  const isMorningOverdue =
    overdueLockActiveByPhone && nowMin >= morningDeadlineMin && (!effState.launchpadDone || !effState.morningDone);
  const isEarlyMorningGate =
    morningGateActiveByPhone &&
    nowMin >= morningStartMin &&
    nowMin < morningDeadlineMin &&
    (!effState.launchpadDone || !effState.morningDone);

  if (config.morningGateEnabled && sheetSnapshot && (isMorningOverdue || isEarlyMorningGate)) {
    const missing = [];
    if (!effState.morningDone) missing.push('Morning Check-In (weight, sleep, finasteride)');
    if (!effState.launchpadDone) {
      const lp = effState.meta?.launchpad;
      if (lp) {
        if (lp.lowBatteryMode) {
          if (!lp.lowBatteryRinse) missing.push('Heavy-Day Rinse');
          if (!lp.lowBatteryWeight) missing.push('Heavy-Day Weight');
        } else {
          if (!lp.brushShower) missing.push('Brush & Shower');
          if (!lp.freshClothes) missing.push('Fresh Clothes');
          if (!lp.makeBed) missing.push('Make Bed');
          if (!lp.leftForOffice) missing.push('Head to Office');
        }
      } else {
        missing.push('Morning Launchpad (Brush/Shower, Clothes, Bed, Office)');
      }
    }
    reasons.push({
      code: 'morning',
      strict: Boolean(isMorningOverdue),
      badge: isMorningOverdue
        ? !effState.morningDone
          ? 'MORNING OVERDUE · LOG CHECK-IN'
          : 'MORNING OVERDUE · FINISH LAUNCHPAD'
        : 'MORNING GATE · INCOMPLETE',
      title: isMorningOverdue
        ? !effState.morningDone
          ? 'Morning Check-In is overdue'
          : 'Morning Launchpad is overdue (0 bypasses)'
        : 'Morning Launchpad / Check-In isn’t finished yet',
      explanation: `Finish on your phone to unlock immediately: ${missing.join(' · ')}.`,
      missingSteps: missing,
      unlockAtMs: 0,
      tag: 'Late Wake-Up',
    });
  }

  // 3b. Evening Overdue Lock (9:50 PM+ until Evening Wrap-Up is logged — mirrors Android 1b!)
  if (
    sheetSnapshot &&
    overdueLockActiveByPhone &&
    nowMin >= eveningDeadlineMin &&
    !effState.eveningDone
  ) {
    reasons.push({
      code: 'evening',
      strict: true,
      badge: 'EVENING OVERDUE · LOG WRAP-UP',
      title: 'Evening Wrap-Up is overdue',
      explanation: 'Log your Evening Wrap-Up on Cadence (steps, calories, protein, workout) to unlock.',
      unlockAtMs: 0,
      tag: 'Lazy / Excuses',
    });
  }

  // 4. 6 PM Unfinished Must-Do Tasks / Active Sprint Lock
  const taskLockEnabled = effState.meta?.taskLockEnabled !== false;
  const taskLockHour = effState.meta?.taskLockHour ?? 18;
  if (
    sheetSnapshot &&
    taskLockEnabled &&
    !effState.eveningDone &&
    nowMin >= taskLockHour * 60 &&
    nowMin < eveningDeadlineMin &&
    (effState.pendingMustCount > 0 || (effState.hasActiveSprint && effState.todayStudyMins === 0))
  ) {
    const title =
      effState.pendingMustCount > 0
        ? `${effState.pendingMustCount} Must-Do task${effState.pendingMustCount === 1 ? '' : 's'} still unfinished after ${format12h(taskLockHour, 0)}`
        : `0m studied on your active Sprint after ${format12h(taskLockHour, 0)}`;
    reasons.push({
      code: 'tasks',
      strict: true,
      badge: 'TASKS UNFINISHED · LOCKED',
      title,
      explanation: 'Check off your Must-Do tasks below (or complete Evening Wrap-Up on your phone) to unlock.',
      unlockAtMs: 0,
      tag: 'Lazy / Excuses',
    });
  }

  // 5. Daily Cap / Hard Lock (Combined Phone + Laptop OR Phone Strict Latch)
  const localLatched = Array.isArray(usage.strictLatched) && usage.strictLatched.includes(domain);
  const phoneLatched = isPhoneStrictLatchedForSite(site, effState);
  if (localLatched || phoneLatched || (limitMins > 0 && combinedMins >= limitMins)) {
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
    const split =
      phoneMins > 0 && config.combinePhoneUsage
        ? `Phone ${phoneMins}m + Laptop ${laptopMins}m = ${combinedMins}m / ${limitMins}m`
        : `${combinedMins}m / ${limitMins}m used today`;
    reasons.push({
      code: 'cap',
      strict: Boolean(site.strict || phoneLatched),
      badge: site.strict || phoneLatched ? 'HARD LOCK · UNTIL 12:00 AM' : 'DAILY LIMIT REACHED',
      title: `${site.label || domain} daily limit hit (${split})`,
      explanation:
        site.strict || phoneLatched
          ? 'Hard Lock is active with zero bypass. Resets automatically at 12:00 AM.'
          : 'You hit today’s time budget for this site.',
      unlockAtMs: midnight.getTime(),
      tag: 'Phone / Scrolling',
    });
  }

  // 5b. Phone Daily Total Screen Time Cap (mirrors Android 4h total cap)
  const dailyCapEnabled = effState.meta?.dailyCapLockEnabled !== false;
  const dailyCapHours = Number(effState.meta?.dailyCapHours || 4);
  const phoneScreenHours = effState.meta?.todayScreenTimeHours;
  if (
    sheetSnapshot &&
    dailyCapEnabled &&
    typeof phoneScreenHours === 'number' &&
    dailyCapHours > 0 &&
    phoneScreenHours >= dailyCapHours
  ) {
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
    reasons.push({
      code: 'daily_cap',
      strict: Boolean(site.strict),
      badge: 'DAILY SCREEN CAP REACHED',
      title: `Phone daily screen cap hit (${phoneScreenHours}h / ${dailyCapHours}h)`,
      explanation: 'Your daily total screen-time cap on Cadence was reached. Distracting sites stay locked until 12:00 AM.',
      unlockAtMs: midnight.getTime(),
      tag: 'Phone / Scrolling',
    });
  }

  if (reasons.length === 0) {
    return { locked: false, laptopMins, phoneMins, combinedMins, limitMins, reasons: [] };
  }

  const primary = reasons[0];
  return {
    locked: true,
    strict: reasons.some((r) => r.strict),
    reason: primary.badge,
    title: primary.title,
    detail: primary.explanation,
    unlockAtMs: primary.unlockAtMs || 0,
    mode: primary.code,
    tag: primary.tag,
    reasons,
    laptopMins,
    phoneMins,
    combinedMins,
    limitMins,
  };
}

/**
 * Surgical YouTube & Reddit Mode:
 * - On YouTube during Study Lock ONLY (not night/cap/morning), allow direct `/watch?v=` study videos while blocking Home & Shorts.
 * - On Reddit during Study Lock ONLY, allow direct `/r/.../comments/...` technical solution links while blocking feeds.
 */
function isStudySurgicalAllowed(url, site, lockInfo, config) {
  if (!url || !lockInfo?.locked) return false;
  const onlyStudyLock =
    Array.isArray(lockInfo.reasons) &&
    lockInfo.reasons.length === 1 &&
    lockInfo.reasons[0].code === 'study';
  if (!onlyStudyLock) return false;

  const domain = normalizeDomain(site.domain);
  try {
    const u = new URL(url);
    if (domain === 'youtube.com' && config.surgicalYoutubeEnabled && config.allowStudyYoutubeDuringLock) {
      return u.pathname === '/watch' && u.searchParams.has('v');
    }
    if (domain === 'reddit.com' && config.surgicalRedditEnabled) {
      return /^\/r\/[^/]+\/comments\//i.test(u.pathname);
    }
  } catch {
    return false;
  }
  return false;
}

function buildShieldUrl(domain, label, lockInfo) {
  const base = chrome.runtime.getURL('shield.html');
  const params = new URLSearchParams({
    domain,
    label: label || domain,
    reason: lockInfo.reason || 'BLOCKED',
    strict: lockInfo.strict ? '1' : '0',
    mode: lockInfo.mode || 'cap',
  });
  return `${base}?${params.toString()}`;
}

let dnrSyncQueue = Promise.resolve();

function syncDynamicBlockRules(store) {
  dnrSyncQueue = dnrSyncQueue
    .catch(() => {})
    .then(() => syncDynamicBlockRulesInner(store));
  return dnrSyncQueue;
}

async function syncDynamicBlockRulesInner(store) {
  try {
    const existing = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existing.map((r) => r.id);
    const addRules = [];

    if (store.config.enabled && store.config.blockActionMode !== 'instant_close') {
      let ruleId = 1001;
      for (const site of store.config.sites) {
        if (!site.enabled) continue;
        const domain = normalizeDomain(site.domain);
        if (!domain) continue;
        const lockInfo = evaluateSiteLock(site, store);

        // Always block YouTube Shorts instantly when Surgical YouTube Mode is ON
        if (domain === 'youtube.com' && store.config.surgicalYoutubeEnabled) {
          addRules.push({
            id: ruleId++,
            priority: 2,
            action: {
              type: 'redirect',
              redirect: {
                url: buildShieldUrl('youtube.com', 'YouTube Shorts', {
                  reason: 'SURGICAL MODE · SHORTS BLOCKED',
                  strict: true,
                  mode: 'surgical',
                }),
              },
            },
            condition: {
              urlFilter: '||youtube.com/shorts',
              resourceTypes: ['main_frame'],
            },
          });
        }

        if (!lockInfo.locked) continue;

        const onlyStudyLock =
          Array.isArray(lockInfo.reasons) &&
          lockInfo.reasons.length === 1 &&
          lockInfo.reasons[0].code === 'study';

        // If Study-only lock + Surgical Mode allows direct study videos/threads, let enforceTab handle route-level check
        if (
          onlyStudyLock &&
          ((domain === 'youtube.com' &&
            store.config.surgicalYoutubeEnabled &&
            store.config.allowStudyYoutubeDuringLock) ||
            (domain === 'reddit.com' && store.config.surgicalRedditEnabled))
        ) {
          continue;
        }

        // 0ms DNR redirect for full site blocks (zero flash!)
        addRules.push({
          id: ruleId++,
          priority: 1,
          action: {
            type: 'redirect',
            redirect: {
              url: buildShieldUrl(domain, site.label, lockInfo),
            },
          },
          condition: {
            urlFilter: `||${domain}`,
            resourceTypes: ['main_frame'],
          },
        });
      }
    }

    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds,
      addRules,
    });
  } catch (err) {
    console.warn('Cadence Guard DNR sync warning:', err);
  }
}

async function enforceTab(tab, store) {
  if (!tab || !tab.id || !tab.url) return;
  if (tab.url.startsWith(chrome.runtime.getURL(''))) return;
  const host = extractDomainFromUrl(tab.url);
  if (!host) return;
  const site = matchSiteConfig(host, store.config.sites);
  if (!site) return;

  const domain = normalizeDomain(site.domain);

  // Surgical YouTube: always kill /shorts even when site is otherwise open
  if (domain === 'youtube.com' && store.config.surgicalYoutubeEnabled) {
    try {
      const u = new URL(tab.url);
      if (u.pathname.startsWith('/shorts')) {
        const targetUrl = buildShieldUrl('youtube.com', 'YouTube Shorts', {
          reason: 'SURGICAL MODE · SHORTS BLOCKED',
          strict: true,
          mode: 'surgical',
        });
        chrome.tabs.update(tab.id, { url: targetUrl }).catch(() => {});
        return;
      }
    } catch {
      // Ignore
    }
  }

  const lockInfo = evaluateSiteLock(site, store);
  if (!lockInfo.locked) return;

  // Surgical Study Exception (direct /watch tutorial video or direct Reddit thread during Study Lock)
  if (isStudySurgicalAllowed(tab.url, site, lockInfo, store.config)) return;

  if (store.config.blockActionMode === 'instant_close') {
    chrome.tabs.remove(tab.id).catch(() => {});
  } else {
    const targetUrl = buildShieldUrl(domain, site.label, lockInfo);
    chrome.tabs.update(tab.id, { url: targetUrl }).catch(() => {});
  }
}

async function enforceAllOpenTabs(store) {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      await enforceTab(tab, store);
    }
  } catch {
    // Ignore
  }
}

async function postToSheet(payload) {
  const store = await getStore();
  const { webhookUrl, secretToken } = store.config;
  if (!webhookUrl || !secretToken) return { ok: false, error: 'Not configured' };
  try {
    const resp = await fetch(webhookUrl.trim(), {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, secret: secretToken.trim() }),
    });
    const text = await resp.text();
    return JSON.parse(text);
  } catch (e) {
    return { ok: false, error: e?.message || 'Network error' };
  }
}

async function pushLaptopUsageToSheet(store) {
  const usageByDomain = {};
  const usageByPkg = {};
  const strictLatchedPkgs = [];

  for (const [domain, secs] of Object.entries(store.usage.secondsByDomain || {})) {
    const mins = Math.floor(Number(secs || 0) / 60);
    if (mins > 0) {
      usageByDomain[domain] = mins;
      const pkgs = DOMAIN_TO_ANDROID_PKGS[domain] || [];
      for (const pkg of pkgs) {
        usageByPkg[pkg] = (usageByPkg[pkg] || 0) + mins;
      }
    }
  }
  for (const domain of store.usage.strictLatched || []) {
    const pkgs = DOMAIN_TO_ANDROID_PKGS[domain] || [];
    for (const pkg of pkgs) {
      if (!strictLatchedPkgs.includes(pkg)) {
        strictLatchedPkgs.push(pkg);
      }
    }
  }

  return postToSheet({
    action: 'syncLaptopUsage',
    date: store.usage.date,
    usageByPkg,
    usageByDomain,
    strictLatchedPkgs,
    strikes: store.usage.strikes || 0,
  });
}

async function pullGoogleSheetSnapshot() {
  const store = await getStore();
  const { webhookUrl, secretToken } = store.config;
  if (!webhookUrl || !secretToken) {
    return { ok: false, error: 'Webhook URL or Secret Token missing.' };
  }

  try {
    const sep = webhookUrl.includes('?') ? '&' : '?';
    const url = `${webhookUrl.trim()}${sep}action=extensionSnapshot&secret=${encodeURIComponent(
      secretToken.trim()
    )}&t=${Date.now()}`;

    const resp = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
    });
    const text = await resp.text();
    const json = JSON.parse(text);
    if (!json || !json.ok) {
      const errMsg = json?.error || 'Apps Script returned error.';
      await chrome.storage.local.set({ lastSyncError: errMsg });
      return { ok: false, error: errMsg };
    }

    await chrome.storage.local.set({
      sheetSnapshot: json,
      lastSyncAt: Date.now(),
      lastSyncError: null,
    });

    const freshStore = await getStore();
    await syncDynamicBlockRules(freshStore);
    await enforceAllOpenTabs(freshStore);
    return { ok: true, snapshot: json };
  } catch (err) {
    const errMsg = err?.message || 'Network error syncing Google Sheets.';
    await chrome.storage.local.set({ lastSyncError: errMsg });
    return { ok: false, error: errMsg };
  }
}

async function maybeFireCustomReminders(store, now) {
  if (!store.config.desktopRealityChecksEnabled) return;
  const curH = now.getHours();
  const curM = now.getMinutes();
  const reminders = Array.isArray(store.config.customReminders) ? store.config.customReminders : [];
  const firedIds = new Set(store.firedReminders?.ids || []);
  let changed = false;

  for (const r of reminders) {
    if (!r.enabled) continue;
    if (Number(r.hour) === curH && Number(r.minute) === curM && !firedIds.has(r.id)) {
      firedIds.add(r.id);
      changed = true;
      const phrases =
        Array.isArray(store.sheetSnapshot?.phrases) && store.sheetSnapshot.phrases.length > 0
          ? store.sheetSnapshot.phrases
          : FALLBACK_PHRASES;
      const picked = phrases[Math.floor(Math.random() * phrases.length)];
      const quote = picked.pokePhrase || picked.incident || picked.title;

      chrome.notifications.create(`cadence-custom-${r.id}-${Date.now()}`, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: `Cadence · ${r.label} (${format12h(curH, curM)})`,
        message: quote,
        priority: 2,
        requireInteraction: true,
        buttons: [
          { title: 'Starting now ✓' },
          { title: 'Ignoring my own rule (+1 strike)' },
        ],
      });
    }
  }

  if (changed) {
    await chrome.storage.local.set({
      firedReminders: { date: getLocalDateKey(now), ids: Array.from(firedIds) },
    });
  }
}

async function tickUsageAndGuard() {
  const store = await getStore();
  const now = new Date();
  const state = store.sheetSnapshot?.state;
  const inNight =
    store.config.nightLockEnabled &&
    state?.nightLockEnabled !== false &&
    isInNightWindow(state || { bedtimeHour: 0, bedtimeMinute: 0, morningHour: 9, morningMinute: 0 }, now);

  // Check Windows/Browser AFK state so walking away NEVER burns daily cap!
  const idleState = await queryIdleState(60);
  let usageChanged = false;

  if (idleState === 'active') {
    try {
      const activeTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const tab = activeTabs[0];
      if (tab && tab.url && !inNight) {
        const host = extractDomainFromUrl(tab.url);
        const site = matchSiteConfig(host, store.config.sites);
        if (site) {
          const domain = normalizeDomain(site.domain);
          const lockInfo = evaluateSiteLock(site, store, now);
          if (!lockInfo.locked) {
            store.usage.secondsByDomain[domain] = (store.usage.secondsByDomain[domain] || 0) + 60;
            usageChanged = true;
            const nextCombined =
              Math.floor(store.usage.secondsByDomain[domain] / 60) +
              (store.config.combinePhoneUsage ? getPhoneUsageMinsForSite(site, state) : 0);
            if (site.strict && site.limitMinutes > 0 && nextCombined >= site.limitMinutes) {
              if (!store.usage.strictLatched.includes(domain)) {
                store.usage.strictLatched.push(domain);
              }
            }
            await chrome.storage.local.set({ usage: store.usage });
          }
        }
      }
    } catch {
      // Ignore
    }
  }

  // Push updated Laptop usage back to Sheets -> Android phone!
  if (usageChanged) {
    pushLaptopUsageToSheet(store).catch(() => {});
  }

  // Complete expired local Study Lock & LOG MINUTES DIRECTLY INTO FITNESS LOG!
  if (store.localStudyLock.active && store.localStudyLock.endAt <= Date.now()) {
    const completedMins = Math.max(
      1,
      Number(store.localStudyLock.plannedMinutes) ||
        Math.round((store.localStudyLock.endAt - (store.localStudyLock.startedAt || store.localStudyLock.endAt - 60000)) / 60000)
    );
    const label = store.localStudyLock.label || 'Deep Work';
    await chrome.storage.local.set({
      localStudyLock: { active: false, endAt: 0, startedAt: 0, plannedMinutes: 0, label: '' },
    });
    const logRes = await postToSheet({
      action: 'logLaptopStudySession',
      minutes: completedMins,
      label,
      mode: 'Coding',
    }).catch(() => ({ ok: false }));

    chrome.notifications.create(`study-done-${Date.now()}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: `Cadence Study Complete · +${completedMins}m Logged`,
      message: logRes?.ok
        ? `Finished "${label}". Logged to Fitness Log (${logRes.totalStudyMinutes}m today).`
        : `Finished "${label}". Distracting sites unlocked.`,
      priority: 2,
    });
    pullGoogleSheetSnapshot().catch(() => {});
  }

  // Fire any scheduled Custom Desktop Reminders (e.g. 9:00 PM Evening Walk)
  await maybeFireCustomReminders(store, now);

  const latest = await getStore();
  await syncDynamicBlockRules(latest);
  await enforceAllOpenTabs(latest);
}

async function maybeFireDesktopRealityCheck() {
  const store = await getStore();
  if (!store.config.desktopRealityChecksEnabled) return;
  const now = new Date();
  if (now.getHours() < 8) return;

  const idleState = await queryIdleState(120);
  if (idleState !== 'active') return;

  const phrases =
    Array.isArray(store.sheetSnapshot?.phrases) && store.sheetSnapshot.phrases.length > 0
      ? store.sheetSnapshot.phrases
      : FALLBACK_PHRASES;
  const picked = phrases[Math.floor(Math.random() * phrases.length)];
  const quote = picked.pokePhrase || picked.incident || picked.title;
  const pendingCount = store.sheetSnapshot?.pendingTodos?.length || 0;
  const topTask = store.sheetSnapshot?.pendingTodos?.[0]?.title || '';

  chrome.notifications.create(`cadence-rc-${Date.now()}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title:
      pendingCount > 0
        ? `Cadence · ${pendingCount} Task${pendingCount === 1 ? '' : 's'} Pending`
        : `Cadence · ${format12h(now.getHours(), now.getMinutes())} Reality Check`,
    message: topTask ? `${quote}\nNext: ${topTask}` : quote,
    priority: 2,
    requireInteraction: true,
    buttons: [
      { title: "I'm locked in ✓" },
      { title: 'I choose to waste time (+1 strike)' },
    ],
  });
}

chrome.notifications.onButtonClicked.addListener(async (notifId, buttonIndex) => {
  chrome.notifications.clear(notifId).catch(() => {});
  if (buttonIndex === 1 && (notifId.startsWith('cadence-rc-') || notifId.startsWith('cadence-custom-'))) {
    const store = await getStore();
    store.usage.strikes = (store.usage.strikes || 0) + 1;
    await chrome.storage.local.set({ usage: store.usage });
    postToSheet({
      action: 'recordLaptopStrike',
      reason: notifId.startsWith('cadence-custom-')
        ? 'Ignored Custom Reminder on Laptop'
        : 'Dismissed Reality Check with Shame Button',
    }).catch(() => {});
  }
});

async function ensureAlarms() {
  const store = await getStore();
  try {
    chrome.alarms.create('cadence_tick', { periodInMinutes: 1 });
    try {
      chrome.alarms.create('cadence_sheet_sync', { periodInMinutes: 0.5 });
    } catch {
      chrome.alarms.create('cadence_sheet_sync', { periodInMinutes: 1 });
    }
    if (store.config.desktopRealityChecksEnabled) {
      const rcInterval = Math.max(15, Math.min(60, store.config.realityCheckIntervalMinutes || 30));
      chrome.alarms.create('cadence_reality_check', { periodInMinutes: rcInterval });
    } else {
      chrome.alarms.clear('cadence_reality_check').catch(() => {});
    }
  } catch (err) {
    console.warn('Cadence alarms setup warning:', err);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const data = await chrome.storage.local.get(['config', 'pcRemindersDisabledMigratedV1']);
  if (!data.pcRemindersDisabledMigratedV1) {
    const prevCfg = data.config || {};
    const prevRems = Array.isArray(prevCfg.customReminders)
      ? prevCfg.customReminders.map((r) => ({ ...r, enabled: false }))
      : DEFAULT_CONFIG.customReminders;
    await chrome.storage.local.set({
      config: {
        ...DEFAULT_CONFIG,
        ...prevCfg,
        desktopRealityChecksEnabled: false,
        customReminders: prevRems,
      },
      pcRemindersDisabledMigratedV1: true,
    });
  }
  await ensureAlarms();
  await pullGoogleSheetSnapshot();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarms();
  await pullGoogleSheetSnapshot();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'cadence_tick') {
    await tickUsageAndGuard();
  } else if (alarm.name === 'cadence_sheet_sync') {
    await pullGoogleSheetSnapshot();
  } else if (alarm.name === 'cadence_reality_check') {
    await maybeFireDesktopRealityCheck();
  }
});

chrome.tabs.onUpdated.addListener(async (_tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.status === 'loading') {
    const store = await getStore();
    if (Date.now() - store.lastSyncAt > 20_000) {
      pullGoogleSheetSnapshot().catch(() => {});
    }
    await enforceTab(tab, store);
  }
});

chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    const store = await getStore();
    await enforceTab(tab, store);
  } catch {
    // Ignore
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
    if (msg?.type === 'SYNC_NOW') {
      const res = await pullGoogleSheetSnapshot();
      const store = await getStore();
      const incognitoAllowed = await checkIncognitoAllowed();
      pushLaptopUsageToSheet(store).catch(() => {});
      const siteStatuses = store.config.sites.map((s) => ({
        ...s,
        lockInfo: evaluateSiteLock(s, store),
      }));
      sendResponse({ ...res, ...store, incognitoAllowed, siteStatuses });
      return;
    }
    if (msg?.type === 'GET_TAB_TIMER_INFO') {
      const store = await getStore();
      const url = msg.url || sender?.tab?.url || '';
      const host = extractDomainFromUrl(url);
      const site = matchSiteConfig(host, store.config.sites);
      if (!site) {
        sendResponse({ ok: true, tracked: false });
        return;
      }
      const lockInfo = evaluateSiteLock(site, store);
      const st = store.sheetSnapshot?.state;
      const studyActive = Boolean(
        (store.localStudyLock.active && store.localStudyLock.endAt > Date.now()) ||
          (st?.focusLockActive && (st.focusLockEndAt === 0 || st.focusLockEndAt > Date.now()))
      );
      sendResponse({
        ok: true,
        tracked: true,
        domain: normalizeDomain(site.domain),
        label: site.label || site.domain,
        strict: Boolean(site.strict),
        floatingTimerEnabled: store.config.floatingTimerEnabled !== false,
        surgicalYoutubeEnabled: store.config.surgicalYoutubeEnabled !== false,
        surgicalRedditEnabled: store.config.surgicalRedditEnabled !== false,
        combinedMins: lockInfo.combinedMins,
        phoneMins: lockInfo.phoneMins,
        laptopMins: lockInfo.laptopMins,
        limitMins: lockInfo.limitMins,
        locked: lockInfo.locked,
        studyActive,
      });
      return;
    }
    if (msg?.type === 'UPDATE_CONFIG') {
      const store = await getStore();
      const nextConfig = { ...store.config, ...(msg.patch || {}) };
      await chrome.storage.local.set({ config: nextConfig });
      await ensureAlarms();
      const fresh = await getStore();
      await syncDynamicBlockRules(fresh);
      await enforceAllOpenTabs(fresh);
      sendResponse({ ok: true, config: nextConfig });
      return;
    }
    if (msg?.type === 'START_STUDY_LOCK') {
      const mins = Math.max(5, Math.min(360, Number(msg.minutes) || 45));
      const nowMs = Date.now();
      const endAt = nowMs + mins * 60 * 1000;
      const label = String(msg.label || 'Deep Work').trim() || 'Deep Work';
      await chrome.storage.local.set({
        localStudyLock: { active: true, endAt, startedAt: nowMs, plannedMinutes: mins, label },
      });
      postToSheet({ action: 'setLaptopFocusLock', active: true, endAt, label }).catch(() => {});
      const fresh = await getStore();
      await syncDynamicBlockRules(fresh);
      await enforceAllOpenTabs(fresh);
      sendResponse({ ok: true, endAt });
      return;
    }
    if (msg?.type === 'STOP_STUDY_LOCK') {
      const store = await getStore();
      const wasActive = Boolean(store.localStudyLock.active && store.localStudyLock.endAt > Date.now());
      await chrome.storage.local.set({
        localStudyLock: { active: false, endAt: 0, startedAt: 0, plannedMinutes: 0, label: '' },
      });
      postToSheet({ action: 'setLaptopFocusLock', active: false, endAt: 0, label: '' }).catch(() => {});
      if (wasActive && msg.emergencyConfirmed) {
        store.usage.strikes = (store.usage.strikes || 0) + 1;
        await chrome.storage.local.set({ usage: store.usage });
        postToSheet({
          action: 'recordLaptopStrike',
          reason: `Aborted Study Lock "${store.localStudyLock.label || 'Deep Work'}" (15s Emergency Exit)`,
        }).catch(() => {});
      }
      const fresh = await getStore();
      await syncDynamicBlockRules(fresh);
      sendResponse({ ok: true, strikes: fresh.usage.strikes });
      return;
    }
    if (msg?.type === 'TOGGLE_TODO') {
      const res = await postToSheet({ action: 'toggleGoalFromExt', id: msg.id });
      if (res?.ok) {
        await pullGoogleSheetSnapshot();
      }
      sendResponse(res);
      return;
    }
    if (msg?.type === 'TEST_REALITY_CHECK') {
      await maybeFireDesktopRealityCheck();
      sendResponse({ ok: true });
      return;
    }
    if (msg?.type === 'ADD_PHRASE_TO_SHEET') {
      const phrase = {
        id: `ph-ext-${Date.now()}`,
        title: String(msg.title || 'Laptop Trigger').trim(),
        incident: '',
        pokePhrase: String(msg.text || '').trim(),
        tags: [String(msg.tag || 'Phone / Scrolling')],
        updatedAt: new Date().toISOString(),
      };
      if (!phrase.pokePhrase) {
        sendResponse({ ok: false, error: 'Enter a phrase first.' });
        return;
      }
      const res = await postToSheet({ action: 'upsertPhrase', phrase });
      if (res?.ok) {
        await pullGoogleSheetSnapshot();
      }
      sendResponse(res);
      return;
    }
    if (msg?.type === 'GET_STATE') {
      const store = await getStore();
      const incognitoAllowed = await checkIncognitoAllowed();
      const siteStatuses = store.config.sites.map((s) => ({
        ...s,
        lockInfo: evaluateSiteLock(s, store),
      }));
      sendResponse({ ok: true, ...store, incognitoAllowed, siteStatuses });
      return;
    }
    sendResponse({ ok: false, error: 'Unknown message type.' });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true;
});
