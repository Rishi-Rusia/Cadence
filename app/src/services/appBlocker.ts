import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import {
  AppSettings,
  BlockedAppConfig,
  DailyEntry,
  MorningLaunchpadState,
} from '../types/fitness';
import { AppUsageItem } from './screenTime';
import { getLaunchpadProgress, getMinutesUntilBedtime } from './dailyLoop';
import { getLocalDateKey } from './storage';
import { formatTime12h } from './notifications';

const EMERGENCY_LOG_KEY = '@fitness2027/blocker_emergency_log_v1';
const STRICT_LATCH_KEY = '@fitness2027/strict_locks_today_v2';

export type LockReason = 'morning_gate' | 'night_lockdown' | 'daily_cap' | 'app_cap' | 'strict_lock' | 'focus_session';

export interface ActiveLockState {
  isLocked: boolean;
  reasons: LockReason[];
  primaryLabel: string;
  activeBlockedPackages: string[];
  activeBlockedLabels: string[];
  strictLockedPackages: string[];
  strictLockedLabels: string[];
}

export interface BlockerPermissions {
  supported: boolean;
  overlayGranted: boolean;
  usageGranted: boolean;
  accessibilityGranted: boolean;
  exactAlarmsGranted: boolean;
  batteryOptimizationIgnored: boolean;
  monitorRunning: boolean;
}

export interface BlockedAppEvent {
  packageName: string;
  appLabel: string;
  reason: string;
  phrase: string;
  isStrict?: boolean;
}

interface StrictLatchRecord {
  date: string; // YYYY-MM-DD
  packages: string[];
}

interface NativeAppBlockerModule {
  getPermissions?: () => Promise<{
    overlayGranted: boolean;
    usageGranted: boolean;
    accessibilityGranted?: boolean;
    exactAlarmsGranted?: boolean;
    batteryOptimizationIgnored?: boolean;
    monitorRunning?: boolean;
  }>;
  openOverlaySettings?: () => Promise<boolean>;
  openAccessibilitySettings?: () => Promise<boolean>;
  openBatteryOptimizationSettings?: () => Promise<boolean>;
  openExactAlarmSettings?: () => Promise<boolean>;
  setFocusLock?: (
    active: boolean,
    label: string,
    phrase: string,
    endAtMs: number,
    paused: boolean
  ) => Promise<boolean>;
  recordManualStrike?: (reason: string) => Promise<{
    strikes: number;
    penaltyLockUntil: number;
  }>;
  updateRules?: (
    enabled: boolean,
    blockedPackagesJson: string,
    strictPackagesJson: string,
    appLimitsJson: string,
    strictConfigPackagesJson: string,
    todayDateKey: string,
    reasonLabel: string,
    phraseText: string,
    strictPhraseText: string,
    nightLockEnabled: boolean,
    nightStartMin: number,
    nightEndMin: number,
    nightWakeLabel: string,
    nightPackagesJson: string,
    floatingBubbleMode: string
  ) => Promise<boolean>;
  grantEmergencyUnlock?: (packageName: string, minutes: number) => Promise<boolean>;
  getNativeStrictLatched?: (todayDateKey: string) => Promise<string[]>;
  consumePendingBlockedEvent?: () => Promise<BlockedAppEvent | null>;
  consumePendingEnforcerAction?: () => Promise<string | null>;
  syncEnforcementState?: (configJson: string) => Promise<boolean>;
  getTodayEnforcementStatus?: () => Promise<{
    strikes: number;
    penaltyLockUntil: number;
    morningSnoozes: number;
    eveningSnoozes: number;
  }>;
  scheduleEnforcerNotifications?: (itemsJson: string) => Promise<number>;
  cancelAllEnforcerNotifications?: () => Promise<boolean>;
  triggerTestEnforcerNotification?: (
    title: string,
    body: string,
    target: string,
    shameLabel: string
  ) => Promise<boolean>;
}

export interface TodayEnforcementStatus {
  strikes: number;
  penaltyLockUntil: number;
  morningSnoozes: number;
  eveningSnoozes: number;
}

export interface EnforcerPingItem {
  slotId: number;
  triggerAtMs: number;
  title: string;
  body: string;
  target: 'morning' | 'evening' | 'goals' | 'home';
  shameLabel: string;
  requireNotDone?: 'morning' | 'evening' | '';
}

function getNativeBlocker(): NativeAppBlockerModule | null {
  if (Platform.OS !== 'android') return null;
  const mod = (NativeModules as { AppBlockerModule?: NativeAppBlockerModule }).AppBlockerModule;
  return mod && typeof mod.updateRules === 'function' ? mod : null;
}

export function getCountdownToMidnight(now: Date = new Date()): {
  hours: number;
  minutes: number;
  seconds: number;
  label: string;
} {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  const diffSec = Math.max(0, Math.floor((midnight.getTime() - now.getTime()) / 1000));
  const hours = Math.floor(diffSec / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const seconds = diffSec % 60;
  const label =
    hours > 0
      ? `${hours}h ${String(minutes).padStart(2, '0')}m`
      : `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  return { hours, minutes, seconds, label };
}

export function getCountdownToTime(
  targetHour: number,
  targetMinute: number,
  now: Date = new Date()
): {
  hours: number;
  minutes: number;
  seconds: number;
  label: string;
} {
  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    targetHour,
    targetMinute,
    0,
    0
  );
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  const diffSec = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  const hours = Math.floor(diffSec / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const seconds = diffSec % 60;
  const label =
    hours > 0
      ? `${hours}h ${String(minutes).padStart(2, '0')}m`
      : `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  return { hours, minutes, seconds, label };
}

export async function loadStrictLatchedToday(
  todayKey: string = getLocalDateKey()
): Promise<string[]> {
  let localList: string[] = [];
  try {
    const raw = await AsyncStorage.getItem(STRICT_LATCH_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StrictLatchRecord;
      if (parsed.date === todayKey && Array.isArray(parsed.packages)) {
        localList = parsed.packages;
      }
    }
  } catch {
    // Ignore
  }
  const mod = getNativeBlocker();
  let nativeList: string[] = [];
  if (mod?.getNativeStrictLatched) {
    try {
      const res = await mod.getNativeStrictLatched(todayKey);
      if (Array.isArray(res)) nativeList = res;
    } catch {
      // Ignore
    }
  }
  return Array.from(new Set([...localList, ...nativeList]));
}

export async function saveStrictLatchedToday(
  packages: string[],
  todayKey: string = getLocalDateKey()
): Promise<void> {
  try {
    const unique = Array.from(new Set(packages));
    await AsyncStorage.setItem(
      STRICT_LATCH_KEY,
      JSON.stringify({ date: todayKey, packages: unique } satisfies StrictLatchRecord)
    );
  } catch {
    // Ignore
  }
}

export function formatCapMinutes(mins: number | null | undefined): string {
  if (!mins) return 'No cap';
  if (mins % 60 === 0) return `${mins / 60}h cap`;
  return `${mins}m cap`;
}

export function computeActiveLockState(params: {
  settings: AppSettings;
  launchpad: MorningLaunchpadState;
  todayEntry?: DailyEntry;
  liveScreenTimeHours?: number | null;
  liveAppUsage?: AppUsageItem[];
  strictLatchedPackages?: string[];
  focusSessionActive?: boolean;
  now?: Date;
}): ActiveLockState {
  const {
    settings,
    launchpad,
    todayEntry,
    liveScreenTimeHours,
    liveAppUsage = [],
    strictLatchedPackages = [],
    focusSessionActive = false,
    now = new Date(),
  } = params;

  const reasons: LockReason[] = [];
  const blockedMap = new Map<string, BlockedAppConfig>();
  const strictMap = new Map<string, BlockedAppConfig>();

  const byPkg = new Map<string, BlockedAppConfig>();
  for (const app of settings.blockedApps ?? []) {
    byPkg.set(app.packageName, app);
  }

  // 0a. Active Strict Study Timer Lock
  if (focusSessionActive) {
    reasons.push('focus_session');
  }

  // 0. Previously latched strict locks ALWAYS stay active until 12:00 AM — even if user tries turning blocker off
  for (const pkg of strictLatchedPackages) {
    const cfg = byPkg.get(pkg) ?? {
      packageName: pkg,
      label: pkg.split('.').pop() || pkg,
      enabled: true,
      strictLock: true,
    };
    strictMap.set(pkg, cfg);
    blockedMap.set(pkg, cfg);
  }
  if (strictMap.size > 0) {
    reasons.push('strict_lock');
  }

  if (settings.appBlockerEnabled) {
    const addApps = (filterFn: (a: BlockedAppConfig) => boolean) => {
      for (const app of settings.blockedApps ?? []) {
        if (app.enabled && filterFn(app)) {
          blockedMap.set(app.packageName, app);
        }
      }
    };

    // 1. Night Lockdown (after bedtime cutoff until wake time)
    const bedInfo = getMinutesUntilBedtime(settings, now);
    if (settings.bedtimeLockdownEnabled && bedInfo.isInNightLockdown) {
      reasons.push('night_lockdown');
      addApps(() => true);
    }

    // 2. Morning Gate (until 4-step Launchpad or Low-Battery floor is complete)
    const lpDone = getLaunchpadProgress(launchpad).complete;
    const hour = now.getHours();
    if (
      settings.morningGateLockEnabled &&
      !lpDone &&
      !bedInfo.isInNightLockdown &&
      hour >= (settings.morningHour ?? 9) - 1 &&
      hour < 15
    ) {
      reasons.push('morning_gate');
      addApps((a) => !a.nightOnly);
    }

    // 3. Daily Total Screen Time Cap
    const totalScreen = liveScreenTimeHours ?? todayEntry?.screenTime ?? null;
    const cap = settings.targetScreenTime || 4.0;
    if (settings.dailyCapLockEnabled && totalScreen != null && totalScreen >= cap) {
      reasons.push('daily_cap');
      addApps((a) => !a.nightOnly);
    }

    // 4. Per-App Daily Caps (latches into strictMap when strictLock === true, only outside Night Lockdown)
    if (settings.dailyCapLockEnabled && !bedInfo.isInNightLockdown && liveAppUsage.length > 0) {
      const usageByPkg = new Map<string, number>();
      for (const u of liveAppUsage) {
        usageByPkg.set(u.packageName, u.minutes);
      }
      let anyAppHit = false;
      for (const app of settings.blockedApps ?? []) {
        if (!app.enabled || !app.dailyLimitMinutes) continue;
        const used = usageByPkg.get(app.packageName) ?? 0;
        if (used >= app.dailyLimitMinutes) {
          blockedMap.set(app.packageName, app);
          anyAppHit = true;
          if (app.strictLock) {
            strictMap.set(app.packageName, app);
            if (!reasons.includes('strict_lock')) reasons.push('strict_lock');
          }
        }
      }
      if (anyAppHit) reasons.push('app_cap');
    }
  }

  const activeList = Array.from(blockedMap.values());
  const strictList = Array.from(strictMap.values());
  const isLocked = focusSessionActive || (reasons.length > 0 && activeList.length > 0);

  let primaryLabel = settings.appBlockerEnabled ? 'Unlocked' : 'Shield Off';
  if (reasons.includes('focus_session')) primaryLabel = 'Study Lock · Active';
  else if (reasons.includes('night_lockdown')) {
    primaryLabel = `Night Lockdown · Opens ${formatTime12h(
      settings.morningHour ?? 9,
      settings.morningMinute ?? 0
    )}`;
  } else if (reasons.includes('strict_lock')) primaryLabel = 'Hard Lock · 12 AM';
  else if (reasons.includes('morning_gate')) primaryLabel = 'Morning Gate';
  else if (reasons.includes('daily_cap')) primaryLabel = 'Daily Cap Reached';
  else if (reasons.includes('app_cap')) primaryLabel = 'App Limit Reached';

  return {
    isLocked,
    reasons,
    primaryLabel,
    activeBlockedPackages: activeList.map((a) => a.packageName),
    activeBlockedLabels: activeList.map((a) => a.label),
    strictLockedPackages: strictList.map((a) => a.packageName),
    strictLockedLabels: strictList.map((a) => a.label),
  };
}

export async function getBlockerPermissions(): Promise<BlockerPermissions> {
  const mod = getNativeBlocker();
  if (!mod || !mod.getPermissions) {
    return {
      supported: false,
      overlayGranted: false,
      usageGranted: false,
      accessibilityGranted: false,
      exactAlarmsGranted: false,
      batteryOptimizationIgnored: false,
      monitorRunning: false,
    };
  }
  try {
    const res = await mod.getPermissions();
    return {
      supported: true,
      overlayGranted: Boolean(res.overlayGranted),
      usageGranted: Boolean(res.usageGranted),
      accessibilityGranted: Boolean(res.accessibilityGranted),
      exactAlarmsGranted: res.exactAlarmsGranted !== false,
      batteryOptimizationIgnored: Boolean(res.batteryOptimizationIgnored),
      monitorRunning: Boolean(res.monitorRunning),
    };
  } catch {
    return {
      supported: false,
      overlayGranted: false,
      usageGranted: false,
      accessibilityGranted: false,
      exactAlarmsGranted: false,
      batteryOptimizationIgnored: false,
      monitorRunning: false,
    };
  }
}

export async function openOverlaySettingsSafe(): Promise<boolean> {
  const mod = getNativeBlocker();
  if (!mod?.openOverlaySettings) return false;
  return mod.openOverlaySettings().catch(() => false);
}

export async function openAccessibilitySettingsSafe(): Promise<boolean> {
  const mod = getNativeBlocker();
  if (!mod?.openAccessibilitySettings) return false;
  return mod.openAccessibilitySettings().catch(() => false);
}

export async function openBatteryOptimizationSettingsSafe(): Promise<boolean> {
  const mod = getNativeBlocker();
  if (!mod?.openBatteryOptimizationSettings) return false;
  return mod.openBatteryOptimizationSettings().catch(() => false);
}

export async function openExactAlarmSettingsSafe(): Promise<boolean> {
  const mod = getNativeBlocker();
  if (!mod?.openExactAlarmSettings) return false;
  return mod.openExactAlarmSettings().catch(() => false);
}

export async function setNativeFocusLockSafe(
  active: boolean,
  label: string = 'Study Lock · Active',
  phrase: string = 'Study timer is running. Finish the clock before touching anything else.',
  endAtMs: number = 0,
  paused: boolean = false
): Promise<boolean> {
  const mod = getNativeBlocker();
  if (!mod?.setFocusLock) return false;
  return mod.setFocusLock(active, label, phrase, endAtMs, paused).catch(() => false);
}

export async function recordManualStrikeSafe(
  reason: string = 'Study Lock Emergency Abort'
): Promise<{ strikes: number; penaltyLockUntil: number } | null> {
  const mod = getNativeBlocker();
  if (!mod?.recordManualStrike) return null;
  return mod.recordManualStrike(reason).catch(() => null);
}

export async function syncBlockerRulesToNative(params: {
  settings: AppSettings;
  lockState: ActiveLockState;
  phraseText: string;
  strictPhraseText: string;
}): Promise<boolean> {
  const mod = getNativeBlocker();
  if (!mod?.updateRules) return false;
  try {
    const limits: Record<string, number> = {};
    const strictConfigured: string[] = [];
    const nightPackages: string[] = [];
    const nightOnlySet = new Set<string>();
    for (const app of params.settings.blockedApps ?? []) {
      if (!app.enabled) continue;
      nightPackages.push(app.packageName);
      if (app.nightOnly) nightOnlySet.add(app.packageName);
      if (params.settings.dailyCapLockEnabled && app.dailyLimitMinutes && app.dailyLimitMinutes > 0) {
        limits[app.packageName] = app.dailyLimitMinutes;
        if (app.strictLock) strictConfigured.push(app.packageName);
      }
    }
    // Night Lockdown is evaluated live from the system clock in AppBlockerMonitorService.kt,
    // so exclude night-only apps from the static daytime snapshot so they auto-unlock at wake time!
    const daytimeBlockedPackages = params.lockState.reasons.some(
      (r) => r === 'morning_gate' || r === 'daily_cap' || r === 'app_cap' || r === 'strict_lock'
    )
      ? params.lockState.activeBlockedPackages.filter(
          (pkg) => !nightOnlySet.has(pkg) || params.lockState.strictLockedPackages.includes(pkg)
        )
      : [];

    const nightStartMin = (params.settings.bedtimeHour ?? 0) * 60 + (params.settings.bedtimeMinute ?? 0);
    const nightEndMin = (params.settings.morningHour ?? 9) * 60 + (params.settings.morningMinute ?? 0);
    const nightWakeLabel = formatTime12h(
      params.settings.morningHour ?? 9,
      params.settings.morningMinute ?? 0
    );

    const todayKey = getLocalDateKey();
    return await mod.updateRules(
      Boolean(params.settings.appBlockerEnabled),
      JSON.stringify(daytimeBlockedPackages),
      JSON.stringify(params.lockState.strictLockedPackages),
      JSON.stringify(limits),
      JSON.stringify(strictConfigured),
      todayKey,
      params.lockState.primaryLabel,
      params.phraseText,
      params.strictPhraseText,
      Boolean(params.settings.appBlockerEnabled && params.settings.bedtimeLockdownEnabled),
      nightStartMin,
      nightEndMin,
      nightWakeLabel,
      JSON.stringify(nightPackages),
      params.settings.floatingBubbleMode ?? 'all'
    );
  } catch {
    return false;
  }
}

export async function grantEmergencyUnlockSafe(
  packageName: string,
  minutes: number = 5,
  reason: string = '',
  strictLockedPackages: string[] = []
): Promise<boolean> {
  // Hard-locked apps can NEVER receive an emergency unlock
  if (strictLockedPackages.includes(packageName)) {
    return false;
  }
  try {
    const raw = await AsyncStorage.getItem(EMERGENCY_LOG_KEY);
    const list = raw ? (JSON.parse(raw) as unknown[]) : [];
    list.unshift({
      packageName,
      minutes,
      reason: reason.trim(),
      at: new Date().toISOString(),
    });
    await AsyncStorage.setItem(EMERGENCY_LOG_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
    // Ignore
  }
  const mod = getNativeBlocker();
  if (!mod?.grantEmergencyUnlock) return true;
  return mod.grantEmergencyUnlock(packageName, minutes).catch(() => false);
}

export async function consumePendingBlockedEventSafe(): Promise<BlockedAppEvent | null> {
  const mod = getNativeBlocker();
  if (!mod?.consumePendingBlockedEvent) return null;
  return mod.consumePendingBlockedEvent().catch(() => null);
}

export function subscribeToBlockedAppEvents(
  listener: (ev: BlockedAppEvent) => void
): () => void {
  if (Platform.OS !== 'android') return () => {};
  const sub = DeviceEventEmitter.addListener('onBlockedAppIntercepted', (raw) => {
    if (raw && typeof raw.packageName === 'string') {
      listener({
        packageName: raw.packageName,
        appLabel: typeof raw.appLabel === 'string' ? raw.appLabel : raw.packageName,
        reason: typeof raw.reason === 'string' ? raw.reason : 'Shield Active',
        phrase: typeof raw.phrase === 'string' ? raw.phrase : '',
        isStrict: Boolean(raw.isStrict),
      });
    }
  });
  return () => sub.remove();
}

export async function syncEnforcementStateSafe(config: {
  todayDateKey: string;
  overdueLockEnabled: boolean;
  overdueLockScope: 'blocked' | 'total_phone';
  morningDeadlineMin: number;
  eveningDeadlineMin: number;
  morningDoneToday: boolean;
  launchpadDoneToday: boolean;
  eveningDoneToday: boolean;
  taskLockEnabled: boolean;
  taskLockHour: number;
  pendingMustCount: number;
  todayStudyMins: number;
  hasActiveSprint?: boolean;
  repeatCallIntervalMin: number;
  maxCallSnoozes: number;
  strikePenaltyThreshold: number;
  callerName: string;
  userName: string;
  missedCallEnabled: boolean;
  morningReminderEnabled: boolean;
  eveningReminderEnabled: boolean;
}): Promise<boolean> {
  const mod = getNativeBlocker();
  if (!mod?.syncEnforcementState) return false;
  return mod.syncEnforcementState(JSON.stringify(config)).catch(() => false);
}

export async function getTodayEnforcementStatusSafe(): Promise<TodayEnforcementStatus> {
  const mod = getNativeBlocker();
  if (!mod?.getTodayEnforcementStatus) {
    return { strikes: 0, penaltyLockUntil: 0, morningSnoozes: 0, eveningSnoozes: 0 };
  }
  return mod
    .getTodayEnforcementStatus()
    .catch(() => ({ strikes: 0, penaltyLockUntil: 0, morningSnoozes: 0, eveningSnoozes: 0 }));
}

export async function scheduleEnforcerNotificationsSafe(
  items: EnforcerPingItem[]
): Promise<number> {
  const mod = getNativeBlocker();
  if (!mod?.scheduleEnforcerNotifications) return 0;
  return mod.scheduleEnforcerNotifications(JSON.stringify(items)).catch(() => 0);
}

export async function cancelAllEnforcerNotificationsSafe(): Promise<boolean> {
  const mod = getNativeBlocker();
  if (!mod?.cancelAllEnforcerNotifications) return false;
  return mod.cancelAllEnforcerNotifications().catch(() => false);
}

export async function triggerTestEnforcerNotificationSafe(
  title: string,
  body: string,
  target: 'morning' | 'evening' | 'goals' | 'home' = 'morning',
  shameLabel: string = 'I CHOOSE EXCUSES'
): Promise<boolean> {
  const mod = getNativeBlocker();
  if (!mod?.triggerTestEnforcerNotification) return false;
  return mod.triggerTestEnforcerNotification(title, body, target, shameLabel).catch(() => false);
}

export async function consumePendingEnforcerActionSafe(): Promise<string | null> {
  const mod = getNativeBlocker();
  if (!mod?.consumePendingEnforcerAction) return null;
  return mod.consumePendingEnforcerAction().catch(() => null);
}

export function subscribeToEnforcerActions(
  listener: (target: string) => void
): () => void {
  if (Platform.OS !== 'android') return () => {};
  const sub = DeviceEventEmitter.addListener('onEnforcerAction', (raw) => {
    if (raw && typeof raw.target === 'string') {
      listener(raw.target);
    }
  });
  return () => sub.remove();
}
