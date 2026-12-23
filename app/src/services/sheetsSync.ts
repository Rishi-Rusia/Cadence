import { AppSettings, DailyEntry, DailyGoalItem, DiaryEntry } from '../types/fitness';
import { TriggerPhraseCard } from './memoryBanks';

export interface SyncResponse {
  ok: boolean;
  message?: string;
  error?: string;
  row?: number;
  computed?: {
    sevenDayAvg: number | null;
    dailyDeficit: number | null;
    proteinGoal: string | null;
  };
}

export function isSyncConfigured(settings: AppSettings): boolean {
  return Boolean(settings.webhookUrl.trim() && settings.secretToken.trim());
}

export async function pingSheetsWebhook(settings: AppSettings): Promise<SyncResponse> {
  if (!isSyncConfigured(settings)) {
    return { ok: false, error: 'Enter both Web App URL and Secret Token first.' };
  }

  try {
    const response = await fetch(settings.webhookUrl.trim(), {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        action: 'ping',
        secret: settings.secretToken.trim(),
      }),
    });

    const text = await response.text();
    try {
      const json = JSON.parse(text) as SyncResponse;
      return json;
    } catch {
      return {
        ok: false,
        error: `Unexpected response (HTTP ${response.status}). Check that Web App access is set to "Anyone".`,
      };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error reaching Google Sheets.',
    };
  }
}

export interface SheetSettingsSnapshot {
  startingWeight?: number | null;
  baseMaintenance?: number | null;
  caloriesPerStep?: number | null;
  targetSteps?: number | null;
  targetCalories?: number | null;
  targetProtein?: number | null;
  goalWeight?: number | null;
  targetScreenTime?: number | null;
}

export interface SheetEntrySnapshot {
  date: string;
  weight?: number | null;
  steps?: number | null;
  workout?: DailyEntry['workout'];
  calories?: number | null;
  protein?: number | null;
  dayType?: DailyEntry['dayType'];
  finasteride?: DailyEntry['finasteride'];
  sleep?: number | null;
  trigger?: DailyEntry['trigger'];
  notes?: string | null;
  wakeUpTime?: string | null;
  screenTime?: number | null;
  goalsDone?: string | null;
  goalScore?: number | null;
  daySummary?: string | null;
  shower?: boolean | null;
  roomReset?: boolean | null;
  focusHours?: number | null;
  studyMinutes?: number | null;
  wentToOffice?: boolean | null;
  studyLog?: string | null;
}

export interface SheetFetchResponse {
  ok: boolean;
  message?: string;
  error?: string;
  entries?: SheetEntrySnapshot[];
  settings?: SheetSettingsSnapshot | null;
  goals?: DailyGoalItem[];
  diary?: DiaryEntry[];
  phrases?: TriggerPhraseCard[];
  extState?: {
    focusLockActive?: boolean;
    focusLockEndAt?: number;
    focusLockLabel?: string;
    laptopMeta?: {
      date?: string;
      usageByPkg?: Record<string, number>;
      usageByDomain?: Record<string, number>;
      strictLatchedPkgs?: string[];
      strikes?: number;
      lastStrikeReason?: string;
    } | null;
  } | null;
}

export interface ExtensionStatePayload {
  date: string;
  morningDone: boolean;
  launchpadDone: boolean;
  eveningDone: boolean;
  focusLockActive: boolean;
  focusLockEndAt: number;
  focusLockLabel: string;
  bedtimeHour: number;
  bedtimeMinute: number;
  morningHour: number;
  morningMinute: number;
  nightLockEnabled: boolean;
  pendingMustCount: number;
  todayStudyMins: number;
  hasActiveSprint: boolean;
  topPendingTask: string;
  meta?: {
    launchpad: {
      brushShower: boolean;
      freshClothes: boolean;
      makeBed: boolean;
      leftForOffice: boolean;
      lowBatteryMode: boolean;
      lowBatteryRinse: boolean;
      lowBatteryWeight: boolean;
    };
    roomReset: {
      trash: boolean;
      hamper: boolean;
      deskClear: boolean;
    };
    phoneAppUsage: Record<string, number>;
    phoneStrictLatched: string[];
    dailyCapHours: number;
    todayScreenTimeHours: number | null;
    morningGateLockEnabled: boolean;
    dailyCapLockEnabled: boolean;
    overdueLockEnabled: boolean;
    taskLockEnabled: boolean;
    taskLockHour: number;
  };
}

export async function pullFromSheets(settings: AppSettings): Promise<SheetFetchResponse> {
  if (!isSyncConfigured(settings)) {
    return { ok: false, error: 'Google Sheets sync is not configured yet.' };
  }

  try {
    const response = await fetch(settings.webhookUrl.trim(), {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        action: 'fetch',
        secret: settings.secretToken.trim(),
      }),
    });

    const text = await response.text();
    try {
      const json = JSON.parse(text) as SheetFetchResponse;
      return json;
    } catch {
      return {
        ok: false,
        error: `Fetch returned non-JSON (HTTP ${response.status}).`,
      };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Offline or network unreachable.',
    };
  }
}

export async function pushEntryToSheets(
  entry: DailyEntry,
  settings: AppSettings,
  fieldsToSync?: (keyof DailyEntry)[]
): Promise<SyncResponse> {
  if (!isSyncConfigured(settings)) {
    return { ok: false, error: 'Google Sheets sync is not configured yet.' };
  }

  const allSyncableFields: (keyof DailyEntry)[] = [
    'weight',
    'steps',
    'workout',
    'calories',
    'protein',
    'dayType',
    'finasteride',
    'sleep',
    'trigger',
    'notes',
    'wakeUpTime',
    'screenTime',
    'goalsDone',
    'goalScore',
    'daySummary',
    'shower',
    'roomReset',
    'focusHours',
    'studyMinutes',
    'wentToOffice',
    'studyLog',
  ];

  const keys = fieldsToSync ?? allSyncableFields;
  const payload: Record<string, unknown> = {
    action: 'upsert',
    secret: settings.secretToken.trim(),
    date: entry.date,
  };

  for (const key of keys) {
    if (entry[key] !== undefined) {
      payload[key] = entry[key];
    }
  }

  try {
    // Google Apps Script Web Apps accept text/plain reliably without CORS preflight issues
    const response = await fetch(settings.webhookUrl.trim(), {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
    });

    const text = await response.text();
    try {
      const json = JSON.parse(text) as SyncResponse;
      return json;
    } catch {
      return {
        ok: false,
        error: `Sync returned non-JSON (HTTP ${response.status}). Verify deployment URL ends in /exec.`,
      };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Offline or network unreachable.',
    };
  }
}

export async function syncGoalsForDateToSheets(
  dateKey: string,
  goalsForDate: DailyGoalItem[],
  settings: AppSettings
): Promise<SyncResponse> {
  if (!isSyncConfigured(settings)) {
    return { ok: false, error: 'Google Sheets sync is not configured.' };
  }
  try {
    const response = await fetch(settings.webhookUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'syncGoalsForDate',
        secret: settings.secretToken.trim(),
        date: dateKey,
        goals: goalsForDate,
      }),
    });
    const text = await response.text();
    return JSON.parse(text) as SyncResponse;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to sync goals.',
    };
  }
}

export async function upsertDiaryToSheets(
  entry: DiaryEntry,
  settings: AppSettings
): Promise<SyncResponse> {
  if (!isSyncConfigured(settings) || !entry.syncToSheet) {
    return { ok: false, error: 'Local-only or Sheets not configured.' };
  }
  try {
    const response = await fetch(settings.webhookUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'upsertDiary',
        secret: settings.secretToken.trim(),
        entry,
      }),
    });
    const text = await response.text();
    return JSON.parse(text) as SyncResponse;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to sync diary entry.',
    };
  }
}

export async function deleteDiaryFromSheets(
  id: string,
  settings: AppSettings
): Promise<SyncResponse> {
  if (!isSyncConfigured(settings)) {
    return { ok: false, error: 'Google Sheets sync is not configured.' };
  }
  try {
    const response = await fetch(settings.webhookUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'deleteDiary',
        secret: settings.secretToken.trim(),
        id,
      }),
    });
    const text = await response.text();
    return JSON.parse(text) as SyncResponse;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to delete diary entry.',
    };
  }
}

export async function syncPhrasesToSheets(
  phrases: TriggerPhraseCard[],
  settings: AppSettings
): Promise<SyncResponse> {
  if (!isSyncConfigured(settings)) {
    return { ok: false, error: 'Google Sheets sync is not configured.' };
  }
  try {
    const response = await fetch(settings.webhookUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'syncPhrases',
        secret: settings.secretToken.trim(),
        phrases,
      }),
    });
    const text = await response.text();
    return JSON.parse(text) as SyncResponse;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to sync phrases.',
    };
  }
}

export async function syncExtensionStateToSheets(
  state: ExtensionStatePayload,
  settings: AppSettings
): Promise<SyncResponse> {
  if (!isSyncConfigured(settings)) {
    return { ok: false, error: 'Google Sheets sync is not configured.' };
  }
  try {
    const response = await fetch(settings.webhookUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'syncExtensionState',
        secret: settings.secretToken.trim(),
        state,
      }),
    });
    const text = await response.text();
    return JSON.parse(text) as SyncResponse;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to sync extension state.',
    };
  }
}
