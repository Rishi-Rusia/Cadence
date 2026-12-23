import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppSettings, DEFAULT_SETTINGS, DailyEntry } from '../types/fitness';
import type { SheetEntrySnapshot, SheetSettingsSnapshot } from './sheetsSync';

const ENTRIES_KEY = '@fitness2027/entries';
const SETTINGS_KEY = '@fitness2027/settings';
const LAUNCH_MODE_MIGRATION_KEY = '@fitness2027/launch_mode_v21_migrated';
const BEDTIME_MIDNIGHT_MIGRATION_KEY = '@fitness2027/bedtime_midnight_v25_migrated';

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatReadableDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    const [raw, migrated, bedMigrated] = await Promise.all([
      AsyncStorage.getItem(SETTINGS_KEY),
      AsyncStorage.getItem(LAUNCH_MODE_MIGRATION_KEY),
      AsyncStorage.getItem(BEDTIME_MIDNIGHT_MIGRATION_KEY),
    ]);
    if (!raw) {
      if (!migrated) {
        await AsyncStorage.setItem(LAUNCH_MODE_MIGRATION_KEY, '1').catch(() => {});
      }
      if (!bedMigrated) {
        await AsyncStorage.setItem(BEDTIME_MIDNIGHT_MIGRATION_KEY, '1').catch(() => {});
      }
      return DEFAULT_SETTINGS;
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    let launchMode = parsed.notificationLaunchMode ?? DEFAULT_SETTINGS.notificationLaunchMode;
    // One-time v2.1 migration so existing installs default Morning/Evening reminders straight to Check-In
    if (!migrated) {
      launchMode = 'manual';
      await AsyncStorage.setItem(LAUNCH_MODE_MIGRATION_KEY, '1').catch(() => {});
    }
    let bedtimeHour =
      typeof parsed.bedtimeHour === 'number' ? parsed.bedtimeHour : DEFAULT_SETTINGS.bedtimeHour;
    let bedtimeMinute =
      typeof parsed.bedtimeMinute === 'number' ? parsed.bedtimeMinute : DEFAULT_SETTINGS.bedtimeMinute;
    // One-time v2.5 migration: shift legacy default 12:30 AM bedtime to 12:00 AM (12 AM – 9 AM full night lock)
    if (!bedMigrated) {
      if (bedtimeHour === 0 && bedtimeMinute === 30) {
        bedtimeMinute = 0;
      }
      await AsyncStorage.setItem(BEDTIME_MIDNIGHT_MIGRATION_KEY, '1').catch(() => {});
    }
    const merged: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      webhookUrl: parsed.webhookUrl?.trim() ? parsed.webhookUrl : DEFAULT_SETTINGS.webhookUrl,
      secretToken: parsed.secretToken?.trim() ? parsed.secretToken : DEFAULT_SETTINGS.secretToken,
      geminiApiKey: parsed.geminiApiKey?.trim() ? parsed.geminiApiKey : DEFAULT_SETTINGS.geminiApiKey,
      aiModel: parsed.aiModel ?? DEFAULT_SETTINGS.aiModel,
      notificationLaunchMode: launchMode,
      targetScreenTime:
        parsed.targetScreenTime == null || parsed.targetScreenTime === 3
          ? DEFAULT_SETTINGS.targetScreenTime
          : parsed.targetScreenTime,
      darkMode: typeof parsed.darkMode === 'boolean' ? parsed.darkMode : false,
      coachingTone: parsed.coachingTone ?? DEFAULT_SETTINGS.coachingTone,
      bedtimeHour,
      bedtimeMinute,
      bedtimeLockdownEnabled:
        typeof parsed.bedtimeLockdownEnabled === 'boolean'
          ? parsed.bedtimeLockdownEnabled
          : DEFAULT_SETTINGS.bedtimeLockdownEnabled,
      wakeCheckEnabled:
        typeof parsed.wakeCheckEnabled === 'boolean'
          ? parsed.wakeCheckEnabled
          : DEFAULT_SETTINGS.wakeCheckEnabled,
      slumpRemindersEnabled:
        typeof parsed.slumpRemindersEnabled === 'boolean'
          ? parsed.slumpRemindersEnabled
          : DEFAULT_SETTINGS.slumpRemindersEnabled,
      hourlyRealityCheckEnabled:
        typeof parsed.hourlyRealityCheckEnabled === 'boolean'
          ? parsed.hourlyRealityCheckEnabled
          : true,
      pendingTaskRemindersEnabled:
        typeof parsed.pendingTaskRemindersEnabled === 'boolean'
          ? parsed.pendingTaskRemindersEnabled
          : DEFAULT_SETTINGS.pendingTaskRemindersEnabled,
      pendingTaskReminderHours:
        Array.isArray(parsed.pendingTaskReminderHours) && parsed.pendingTaskReminderHours.length > 0
          ? parsed.pendingTaskReminderHours
          : DEFAULT_SETTINGS.pendingTaskReminderHours,
      laundryIntervalDays:
        typeof parsed.laundryIntervalDays === 'number' && parsed.laundryIntervalDays >= 2
          ? parsed.laundryIntervalDays
          : DEFAULT_SETTINGS.laundryIntervalDays,
      appBlockerEnabled:
        typeof parsed.appBlockerEnabled === 'boolean'
          ? parsed.appBlockerEnabled
          : DEFAULT_SETTINGS.appBlockerEnabled,
      morningGateLockEnabled:
        typeof parsed.morningGateLockEnabled === 'boolean'
          ? parsed.morningGateLockEnabled
          : DEFAULT_SETTINGS.morningGateLockEnabled,
      dailyCapLockEnabled:
        typeof parsed.dailyCapLockEnabled === 'boolean'
          ? parsed.dailyCapLockEnabled
          : DEFAULT_SETTINGS.dailyCapLockEnabled,
      floatingBubbleMode:
        parsed.floatingBubbleMode === 'all' ||
        parsed.floatingBubbleMode === 'capped' ||
        parsed.floatingBubbleMode === 'off'
          ? parsed.floatingBubbleMode
          : 'all',
      blockedApps:
        Array.isArray(parsed.blockedApps) && parsed.blockedApps.length > 0
          ? parsed.blockedApps.map((a) =>
              a.packageName === 'com.discord' && a.strictLock === undefined && !a.dailyLimitMinutes
                ? { ...a, dailyLimitMinutes: 180, strictLock: true }
                : a
            )
          : DEFAULT_SETTINGS.blockedApps,
      overdueLockEnabled:
        typeof parsed.overdueLockEnabled === 'boolean' ? parsed.overdueLockEnabled : true,
      overdueLockScope:
        parsed.overdueLockScope === 'total_phone' ? 'total_phone' : 'blocked',
      taskOverdueLockEnabled:
        typeof parsed.taskOverdueLockEnabled === 'boolean' ? parsed.taskOverdueLockEnabled : true,
      taskLockHour:
        typeof parsed.taskLockHour === 'number' ? parsed.taskLockHour : 18,
      repeatCallIntervalMinutes:
        typeof parsed.repeatCallIntervalMinutes === 'number'
          ? parsed.repeatCallIntervalMinutes
          : 20,
      maxCallSnoozes:
        typeof parsed.maxCallSnoozes === 'number' ? parsed.maxCallSnoozes : 2,
      strictCallNoDecline:
        typeof parsed.strictCallNoDecline === 'boolean' ? parsed.strictCallNoDecline : true,
      unswipeableNotificationsEnabled:
        typeof parsed.unswipeableNotificationsEnabled === 'boolean'
          ? parsed.unswipeableNotificationsEnabled
          : true,
      strikePenaltyThreshold:
        typeof parsed.strikePenaltyThreshold === 'number' ? parsed.strikePenaltyThreshold : 3,
      proofCameraHabitsEnabled:
        typeof parsed.proofCameraHabitsEnabled === 'boolean'
          ? parsed.proofCameraHabitsEnabled
          : true,
      proofCameraScaleRequired:
        typeof parsed.proofCameraScaleRequired === 'boolean'
          ? parsed.proofCameraScaleRequired
          : false,
      proofStepAlarmEnabled:
        typeof parsed.proofStepAlarmEnabled === 'boolean' ? parsed.proofStepAlarmEnabled : true,
      proofStepAlarmCount:
        typeof parsed.proofStepAlarmCount === 'number' ? parsed.proofStepAlarmCount : 40,
      proofOfficeLocationEnabled:
        typeof parsed.proofOfficeLocationEnabled === 'boolean'
          ? parsed.proofOfficeLocationEnabled
          : false,
      officeLat: typeof parsed.officeLat === 'number' ? parsed.officeLat : null,
      officeLng: typeof parsed.officeLng === 'number' ? parsed.officeLng : null,
      officeRadiusMeters:
        typeof parsed.officeRadiusMeters === 'number' ? parsed.officeRadiusMeters : 200,
      officeWifiSsid: typeof parsed.officeWifiSsid === 'string' ? parsed.officeWifiSsid : '',
      proofTaskOutputEnabled:
        typeof parsed.proofTaskOutputEnabled === 'boolean'
          ? parsed.proofTaskOutputEnabled
          : true,
    };
    if (!migrated || !bedMigrated) {
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(merged)).catch(() => {});
    }
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export async function loadEntriesMap(): Promise<Record<string, DailyEntry>> {
  try {
    const raw = await AsyncStorage.getItem(ENTRIES_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export async function saveEntriesMap(map: Record<string, DailyEntry>): Promise<void> {
  await AsyncStorage.setItem(ENTRIES_KEY, JSON.stringify(map));
}

/**
 * Replaces synced entries with the live Google Sheet as the single source of truth,
 * while preserving any local pending/error entries that have not yet synced up.
 */
export async function hydrateEntriesFromSheet(
  sheetEntries: SheetEntrySnapshot[],
  currentMap?: Record<string, DailyEntry>
): Promise<Record<string, DailyEntry>> {
  const existing = currentMap ?? (await loadEntriesMap());
  const nowIso = new Date().toISOString();
  const next: Record<string, DailyEntry> = {};

  for (const row of sheetEntries) {
    if (!row || !row.date) continue;
    const morningCompleted = Boolean(
      row.weight != null ||
        row.finasteride != null ||
        row.sleep != null
    );
    const eveningCompleted = Boolean(
      row.calories != null ||
        row.workout != null ||
        row.dayType != null ||
        (row.steps != null && row.steps > 0) ||
        row.protein != null ||
        row.trigger != null
    );

    next[row.date] = {
      date: row.date,
      weight: row.weight ?? null,
      steps: row.steps ?? null,
      workout: row.workout ?? null,
      calories: row.calories ?? null,
      protein: row.protein ?? null,
      dayType: row.dayType ?? null,
      finasteride: row.finasteride ?? null,
      sleep: row.sleep ?? null,
      trigger: row.trigger ?? null,
      notes: row.notes ?? null,
      wakeUpTime: row.wakeUpTime ?? null,
      screenTime: row.screenTime ?? null,
      goalsDone: row.goalsDone ?? null,
      goalScore: row.goalScore ?? null,
      daySummary: row.daySummary ?? null,
      shower: row.shower ?? existing[row.date]?.shower ?? null,
      showerAt: existing[row.date]?.showerAt ?? null,
      roomReset: row.roomReset ?? existing[row.date]?.roomReset ?? null,
      focusHours: row.focusHours ?? existing[row.date]?.focusHours ?? null,
      studyMinutes: row.studyMinutes ?? existing[row.date]?.studyMinutes ?? null,
      wentToOffice: row.wentToOffice ?? existing[row.date]?.wentToOffice ?? null,
      studyLog: row.studyLog ?? existing[row.date]?.studyLog ?? null,
      loopStatus: existing[row.date]?.loopStatus ?? null,
      morningCompleted,
      eveningCompleted,
      syncStatus: 'synced',
      lastSyncedAt: nowIso,
      updatedAt: nowIso,
    };
  }

  // Keep any local unsynced/pending/error entries so offline changes are never dropped
  for (const [dateKey, localEntry] of Object.entries(existing)) {
    if (localEntry.syncStatus === 'pending' || localEntry.syncStatus === 'error') {
      next[dateKey] = localEntry;
    }
  }

  await saveEntriesMap(next);
  return next;
}

export function mergeSheetSettings(
  current: AppSettings,
  remote: SheetSettingsSnapshot | null | undefined
): AppSettings {
  if (!remote) return current;
  return {
    ...current,
    startingWeight:
      typeof remote.startingWeight === 'number' ? remote.startingWeight : current.startingWeight,
    baseMaintenance:
      typeof remote.baseMaintenance === 'number' ? remote.baseMaintenance : current.baseMaintenance,
    caloriesPerStep:
      typeof remote.caloriesPerStep === 'number' ? remote.caloriesPerStep : current.caloriesPerStep,
    targetSteps:
      typeof remote.targetSteps === 'number' ? remote.targetSteps : current.targetSteps,
    targetCalories:
      typeof remote.targetCalories === 'number' ? remote.targetCalories : current.targetCalories,
    targetProtein:
      typeof remote.targetProtein === 'number' ? remote.targetProtein : current.targetProtein,
    goalWeight:
      typeof remote.goalWeight === 'number' ? remote.goalWeight : current.goalWeight,
    targetScreenTime:
      typeof remote.targetScreenTime === 'number'
        ? remote.targetScreenTime
        : current.targetScreenTime,
  };
}

export async function upsertLocalEntry(
  dateKey: string,
  patch: Partial<DailyEntry>
): Promise<{ entry: DailyEntry; all: Record<string, DailyEntry> }> {
  const all = await loadEntriesMap();
  const existing: DailyEntry = all[dateKey] ?? {
    date: dateKey,
    syncStatus: 'local',
    updatedAt: new Date().toISOString(),
  };

  const merged: DailyEntry = {
    ...existing,
    ...patch,
    date: dateKey,
    updatedAt: new Date().toISOString(),
  };

  const next = { ...all, [dateKey]: merged };
  await saveEntriesMap(next);
  return { entry: merged, all: next };
}

export function getSortedEntries(map: Record<string, DailyEntry>): DailyEntry[] {
  return Object.values(map).sort((a, b) => b.date.localeCompare(a.date));
}

export function getLatestWeight(
  map: Record<string, DailyEntry>,
  fallback: number
): number {
  const sorted = getSortedEntries(map);
  for (const e of sorted) {
    if (typeof e.weight === 'number' && e.weight > 0) {
      return e.weight;
    }
  }
  return fallback;
}

export function getSevenDayAverageWeight(
  map: Record<string, DailyEntry>,
  upToDateKey: string = getLocalDateKey()
): number | null {
  const [y, m, d] = upToDateKey.split('-').map(Number);
  const end = new Date(y, (m || 1) - 1, d || 1);
  const weights: number[] = [];

  for (let i = 0; i < 7; i++) {
    const dt = new Date(end);
    dt.setDate(end.getDate() - i);
    const key = getLocalDateKey(dt);
    const w = map[key]?.weight;
    if (typeof w === 'number' && w > 0) {
      weights.push(w);
    }
  }

  if (weights.length === 0) return null;
  const sum = weights.reduce((acc, v) => acc + v, 0);
  return Number((sum / weights.length).toFixed(2));
}

export function calculateStreak(map: Record<string, DailyEntry>): number {
  let streak = 0;
  const cursor = new Date();
  const todayKey = getLocalDateKey(cursor);
  const hasToday = Boolean(
    map[todayKey]?.morningCompleted ||
      map[todayKey]?.eveningCompleted ||
      map[todayKey]?.calories != null ||
      map[todayKey]?.weight != null
  );

  // If user hasn't logged today yet, count streak ending yesterday
  if (!hasToday) {
    cursor.setDate(cursor.getDate() - 1);
  }

  while (true) {
    const key = getLocalDateKey(cursor);
    const entry = map[key];
    const logged = Boolean(
      entry &&
        (entry.morningCompleted ||
          entry.eveningCompleted ||
          entry.calories != null ||
          entry.weight != null ||
          entry.steps != null)
    );
    if (!logged) break;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function computeDailyDeficit(
  entry: DailyEntry | undefined,
  settings: AppSettings
): number | null {
  if (!entry || typeof entry.calories !== 'number') return null;
  const stepBurn = typeof entry.steps === 'number' ? entry.steps * settings.caloriesPerStep : 0;
  return Math.round(settings.baseMaintenance + stepBurn - entry.calories);
}
