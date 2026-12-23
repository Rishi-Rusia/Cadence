import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AppSettings,
  DailyEntry,
  DailyGoalItem,
  DiaryEntry,
  DiaryMood,
  GoalCategory,
  GoalPriority,
  TechSprint,
} from '../types/fitness';
import { computeDailyDeficit, getLocalDateKey } from './storage';
import { getNowWakeUpTime } from './screenTime';
import { callGeminiWithFallback } from './geminiRouter';

const GOALS_KEY = '@fitness2027/daily_goals_v1';
const DELETED_GOALS_KEY = '@fitness2027/deleted_goal_ids_v1';
const DIARY_KEY = '@fitness2027/diary_entries_v1';

export async function loadDeletedGoalIds(): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(DELETED_GOALS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((x): x is string => typeof x === 'string' && x.length > 0))
      : new Set();
  } catch {
    return new Set();
  }
}

export async function recordDeletedGoalIds(ids: string[]): Promise<Set<string>> {
  const clean = ids.filter((x) => typeof x === 'string' && x.length > 0);
  const existing = await loadDeletedGoalIds();
  if (clean.length === 0) return existing;
  for (const id of clean) existing.add(id);
  // Keep latest 600 tombstones so storage stays tiny while blocking all stale Sheet resurrects
  const list = Array.from(existing).slice(-600);
  try {
    await AsyncStorage.setItem(DELETED_GOALS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
  return new Set(list);
}

export async function loadGoals(): Promise<DailyGoalItem[]> {
  try {
    const raw = await AsyncStorage.getItem(GOALS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DailyGoalItem[]) : [];
  } catch {
    return [];
  }
}

export async function saveGoals(goals: DailyGoalItem[]): Promise<DailyGoalItem[]> {
  try {
    await AsyncStorage.setItem(GOALS_KEY, JSON.stringify(goals));
  } catch {
    // Ignore storage errors
  }
  return goals;
}

export async function loadDiaryEntries(): Promise<DiaryEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(DIARY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DiaryEntry[]) : [];
  } catch {
    return [];
  }
}

export async function saveDiaryEntries(entries: DiaryEntry[]): Promise<DiaryEntry[]> {
  try {
    await AsyncStorage.setItem(DIARY_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage errors
  }
  return entries;
}

/**
 * Merges live Google Sheet goals into local storage cleanly while:
 *  - Respecting local deleted-goal tombstones so deleted tasks NEVER resurrect
 *  - Filtering out any legacy Sprint subtasks (Sprint & To-Do are strictly separate)
 */
export async function hydrateGoalsFromSheet(
  remoteGoals: DailyGoalItem[],
  current?: DailyGoalItem[]
): Promise<DailyGoalItem[]> {
  const existing = current ?? (await loadGoals());
  if (!Array.isArray(remoteGoals)) return existing;
  const deletedIds = await loadDeletedGoalIds();

  const existingById = new Map<string, DailyGoalItem>();
  for (const e of existing) {
    if (e && e.id && !deletedIds.has(e.id) && !e.sprintTaskId) {
      existingById.set(e.id, e);
    }
  }

  if (remoteGoals.length === 0) {
    const cleanedLocal = Array.from(existingById.values());
    if (cleanedLocal.length !== existing.length) {
      await saveGoals(cleanedLocal);
    }
    return cleanedLocal;
  }

  const byId = new Map<string, DailyGoalItem>();
  const remoteDates = new Set<string>();
  for (const g of remoteGoals) {
    if (!g || !g.id || !g.date || !g.title) continue;
    if (deletedIds.has(g.id)) continue;
    // Never pull legacy sprint-linked goals back into To-Do
    if (g.sprintTaskId) continue;
    remoteDates.add(g.date);
    const local = existingById.get(g.id);
    // If local task was carried forward to a newer date than the stale remote row, prefer local date
    const effectiveDate = local && local.date > g.date ? local.date : g.date;
    const originDate = g.originDate ?? local?.originDate ?? null;
    byId.set(g.id, {
      id: g.id,
      date: effectiveDate,
      originDate,
      carriedOverDays:
        originDate && originDate < effectiveDate
          ? Math.max(1, diffDaysBetweenKeys(originDate, effectiveDate))
          : local?.carriedOverDays,
      sprintTaskId: null,
      durationMinutes: g.durationMinutes ?? local?.durationMinutes ?? null,
      title: local?.title || g.title,
      priority: local?.priority ?? (g.priority === 'bonus' ? 'bonus' : 'must'),
      category: local?.category || g.category || 'Personal',
      deadline: local !== undefined ? local.deadline ?? null : g.deadline ?? null,
      done: local ? Boolean(local.done || g.done) : Boolean(g.done),
      completedAt: local?.completedAt ?? g.completedAt ?? null,
      createdAt: g.createdAt ?? local?.createdAt ?? new Date().toISOString(),
    });
  }

  // Keep any local unsynced goals not yet present on remote (unless deleted)
  for (const [id, local] of existingById.entries()) {
    if (!byId.has(id) && !deletedIds.has(id) && !remoteDates.has(local.date)) {
      byId.set(id, local);
    }
  }

  const merged = Array.from(byId.values());
  await saveGoals(merged);
  return merged;
}

/**
 * Merges synced Google Sheet diary entries while ALWAYS preserving local phone-only entries (syncToSheet === false).
 */
export async function hydrateDiaryFromSheet(
  remoteEntries: DiaryEntry[],
  current?: DiaryEntry[]
): Promise<DiaryEntry[]> {
  const existing = current ?? (await loadDiaryEntries());
  const byId = new Map<string, DiaryEntry>();

  // Keep local private-only entries first
  for (const e of existing) {
    if (e && e.id && e.syncToSheet === false) {
      byId.set(e.id, e);
    }
  }

  if (Array.isArray(remoteEntries) && remoteEntries.length > 0) {
    for (const r of remoteEntries) {
      if (!r || !r.id || !r.date) continue;
      byId.set(r.id, {
        id: r.id,
        date: r.date,
        time: r.time || '',
        mood: (r.mood as DiaryMood) || 'Reflective',
        title: r.title || '',
        body: r.body || '',
        shareWithSam: r.shareWithSam !== false,
        syncToSheet: true,
        updatedAt: r.updatedAt || new Date().toISOString(),
      });
    }
  } else {
    // If remote sheet has no diary entries yet, preserve local entries
    for (const e of existing) {
      if (e && e.id && !byId.has(e.id)) {
        byId.set(e.id, e);
      }
    }
  }

  const merged = Array.from(byId.values()).sort((a, b) =>
    `${b.date} ${b.updatedAt}`.localeCompare(`${a.date} ${a.updatedAt}`)
  );
  await saveDiaryEntries(merged);
  return merged;
}

export function getGoalsForDate(
  allGoals: DailyGoalItem[],
  dateKey: string = getLocalDateKey()
): DailyGoalItem[] {
  return allGoals
    .filter((g) => g.date === dateKey)
    .sort((a, b) => {
      // Must-Do first, then unchecked before checked
      if (a.priority !== b.priority) return a.priority === 'must' ? -1 : 1;
      if (a.done !== b.done) return a.done ? 1 : -1;
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });
}

export function diffDaysBetweenKeys(fromKey: string, toKey: string): number {
  const [fy, fm, fd] = fromKey.split('-').map(Number);
  const [ty, tm, td] = toKey.split('-').map(Number);
  const from = new Date(fy || 2026, (fm || 1) - 1, fd || 1).getTime();
  const to = new Date(ty || 2026, (tm || 1) - 1, td || 1).getTime();
  return Math.round((to - from) / (1000 * 60 * 60 * 24));
}

export function getCarriedOverDays(
  goal: DailyGoalItem,
  referenceDateKey: string = getLocalDateKey()
): number {
  if (goal.originDate && goal.originDate < referenceDateKey) {
    return Math.max(1, diffDaysBetweenKeys(goal.originDate, referenceDateKey));
  }
  return goal.carriedOverDays && goal.carriedOverDays > 0 ? goal.carriedOverDays : 0;
}

/**
 * Removes ALL legacy/orphaned Sprint-linked goals (`sprintTaskId`) from the To-Do list
 * so Sprint and To-Do remain 100% separate, returning touched dates for Sheets cleanup.
 */
export function purgeLegacySprintGoals(allGoals: DailyGoalItem[]): {
  nextGoals: DailyGoalItem[];
  removedIds: string[];
  touchedDates: string[];
} {
  const removedIds: string[] = [];
  const touched = new Set<string>();
  const nextGoals: DailyGoalItem[] = [];

  for (const g of allGoals) {
    if (g.sprintTaskId) {
      removedIds.push(g.id);
      touched.add(g.date);
      if (g.originDate) touched.add(g.originDate);
    } else {
      nextGoals.push(g);
    }
  }

  return {
    nextGoals: removedIds.length > 0 ? nextGoals : allGoals,
    removedIds,
    touchedDates: Array.from(touched),
  };
}

/**
 * Automatically carries forward any unfinished personal To-Do tasks from previous dates into todayKey,
 * recording originDate so the UI displays a crisp "Day +1" / "Day +2" badge.
 * Never carries legacy sprint-linked goals.
 */
export function autoCarryOverUnfinishedGoals(
  allGoals: DailyGoalItem[],
  todayKey: string = getLocalDateKey()
): { nextGoals: DailyGoalItem[]; carriedCount: number; touchedDates: string[] } {
  const todayTitles = new Set(
    allGoals
      .filter((g) => g.date === todayKey && !g.sprintTaskId)
      .map((g) => g.title.trim().toLowerCase())
  );

  const touched = new Set<string>();
  let carriedCount = 0;
  const nextGoals: DailyGoalItem[] = [];

  for (const g of allGoals) {
    if (g.sprintTaskId) {
      // Sprint items are strictly separated from To-Do
      touched.add(g.date);
      carriedCount += 1;
      continue;
    }
    if (!g.done && g.date < todayKey) {
      const normTitle = g.title.trim().toLowerCase();
      const dup = todayTitles.has(normTitle);
      touched.add(g.date);
      if (dup) {
        // Drop stale duplicate copy already present on todayKey
        carriedCount += 1;
        continue;
      }
      const originDate = g.originDate && g.originDate <= g.date ? g.originDate : g.date;
      const carriedOverDays = Math.max(1, diffDaysBetweenKeys(originDate, todayKey));
      todayTitles.add(normTitle);
      touched.add(todayKey);
      carriedCount += 1;
      nextGoals.push({
        ...g,
        date: todayKey,
        originDate,
        carriedOverDays,
      });
    } else {
      nextGoals.push(g);
    }
  }

  return {
    nextGoals: carriedCount > 0 ? nextGoals : allGoals,
    carriedCount,
    touchedDates: Array.from(touched),
  };
}

/**
 * Legacy no-op export kept only for backward compatibility; Sprint and To-Do are strictly separate.
 */
export function syncSprintSubtasksIntoGoals(
  _sprint: TechSprint | null,
  allGoals: DailyGoalItem[],
  _todayKey: string = getLocalDateKey()
): { nextGoals: DailyGoalItem[]; addedCount: number } {
  return { nextGoals: allGoals, addedCount: 0 };
}

export function getYesterdayDateKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return getLocalDateKey(d);
}

export function getYesterdayUnfinishedGoals(
  allGoals: DailyGoalItem[],
  todayKey: string = getLocalDateKey()
): DailyGoalItem[] {
  const yKey = getYesterdayDateKey();
  const todayTitles = new Set(
    allGoals
      .filter((g) => g.date === todayKey)
      .map((g) => g.title.trim().toLowerCase())
  );
  return allGoals.filter(
    (g) =>
      g.date === yKey &&
      !g.done &&
      !todayTitles.has(g.title.trim().toLowerCase())
  );
}

export function computeGoalProgress(goalsForDay: DailyGoalItem[]): {
  done: number;
  total: number;
  scorePct: number | null;
  mustDone: number;
  mustTotal: number;
  label: string | null;
} {
  const total = goalsForDay.length;
  const done = goalsForDay.filter((g) => g.done).length;
  const mustList = goalsForDay.filter((g) => g.priority === 'must');
  const mustDone = mustList.filter((g) => g.done).length;
  return {
    done,
    total,
    scorePct: total > 0 ? Math.round((done / total) * 100) : null,
    mustDone,
    mustTotal: mustList.length,
    label: total > 0 ? `${done}/${total}` : null,
  };
}

export function createGoalItem(params: {
  date?: string;
  originDate?: string | null;
  carriedOverDays?: number;
  sprintTaskId?: string | null;
  durationMinutes?: number | null;
  title: string;
  priority?: GoalPriority;
  category?: GoalCategory;
  deadline?: string | null;
}): DailyGoalItem {
  const date = params.date ?? getLocalDateKey();
  return {
    id: `g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date,
    originDate: params.originDate ?? null,
    carriedOverDays: params.carriedOverDays,
    sprintTaskId: params.sprintTaskId ?? null,
    durationMinutes: params.durationMinutes ?? null,
    title: params.title.trim(),
    priority: params.priority ?? 'must',
    category: params.category ?? 'Work / Study',
    deadline: params.deadline ?? null,
    done: false,
    completedAt: null,
    createdAt: new Date().toISOString(),
  };
}

export function createDiaryItem(params: {
  id?: string;
  date?: string;
  time?: string;
  mood?: DiaryMood;
  title: string;
  body: string;
  shareWithSam?: boolean;
  syncToSheet?: boolean;
}): DiaryEntry {
  return {
    id: params.id ?? `d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date: params.date ?? getLocalDateKey(),
    time: params.time ?? getNowWakeUpTime(),
    mood: params.mood ?? 'Reflective',
    title: params.title.trim(),
    body: params.body.trim(),
    shareWithSam: params.shareWithSam ?? true,
    syncToSheet: params.syncToSheet ?? true,
    updatedAt: new Date().toISOString(),
  };
}

export function getRecentSharedDiary(
  allDiary: DiaryEntry[],
  limit: number = 5
): DiaryEntry[] {
  return allDiary
    .filter((d) => d.shareWithSam !== false && (d.body.trim() || d.title.trim()))
    .sort((a, b) => `${b.date} ${b.updatedAt}`.localeCompare(`${a.date} ${a.updatedAt}`))
    .slice(0, limit);
}

/**
 * Formats Today's Daily Goals & Yesterday's unfinished carry-overs into a concise block for Sam.
 */
export function buildGoalsPromptContext(
  allGoals: DailyGoalItem[],
  todayKey: string = getLocalDateKey()
): string {
  const todayGoals = getGoalsForDate(allGoals, todayKey);
  const carryOvers = getYesterdayUnfinishedGoals(allGoals, todayKey);
  const progress = computeGoalProgress(todayGoals);

  if (todayGoals.length === 0) {
    const carryText =
      carryOvers.length > 0
        ? ` Unfinished from yesterday: ${carryOvers.map((g) => `"${g.title}"`).join(', ')}.`
        : '';
    return `TODAY'S DAILY TO-DO GOALS (${todayKey}): NONE SET YET.${carryText} (Nudge him to lock in his top 3 Must-Do tasks for today so the day has clear direction.)`;
  }

  const lines = todayGoals.map((g, idx) => {
    const status = g.done
      ? `DONE${g.completedAt ? ` at ${g.completedAt}` : ''}`
      : 'PENDING';
    const prio = g.priority === 'must' ? 'MUST-DO' : 'Bonus';
    const dl = g.deadline ? `, deadline ${g.deadline}` : '';
    return `${idx + 1}. [${status}] (${prio} · ${g.category}${dl}) ${g.title}`;
  });

  return `TODAY'S DAILY TO-DO GOALS (${todayKey} — ${progress.done}/${progress.total} done, ${progress.scorePct}% | Must-Dos: ${progress.mustDone}/${progress.mustTotal}):
${lines.join('\n')}`;
}

/**
 * Formats recent shared Diary entries so Sam understands Rishi's real inner headspace without repeating himself.
 */
export function buildDiaryPromptContext(allDiary: DiaryEntry[]): string {
  const shared = getRecentSharedDiary(allDiary, 5);
  if (shared.length === 0) return '';
  const lines = shared.map((d) => {
    const snippet =
      d.body.length > 360 ? `${d.body.slice(0, 360).trim()}…` : d.body.trim();
    const header = `${d.date}${d.time ? ` ${d.time}` : ''} [${d.mood}]${d.title ? ` — ${d.title}` : ''}`;
    return `- ${header}: ${snippet}`;
  });
  return `RECENT DIARY / JOURNAL ENTRIES (SHARED WITH YOU BY RISHI):\n${lines.join('\n')}`;
}

/**
 * Generates a concise, overall 1–2 sentence Day Summary combining fitness metrics,
 * To-Do completion, screen time, wake-up, and diary reflections (written to Fitness Log Col S).
 */
export async function generateDailySummary(params: {
  entry: DailyEntry;
  goalsForDay: DailyGoalItem[];
  diaryForDay: DiaryEntry[];
  settings: AppSettings;
}): Promise<string> {
  const { entry, goalsForDay, diaryForDay, settings } = params;
  const deficit = computeDailyDeficit(entry, settings);
  const prog = computeGoalProgress(goalsForDay);

  // Build clean deterministic fallback in case user is offline or has no API key
  const fallbackParts: string[] = [];
  if (entry.dayType) fallbackParts.push(`${entry.dayType} day`);
  if (entry.workout) fallbackParts.push(entry.workout === 'Rest' ? 'rest day' : `${entry.workout} workout`);
  if (deficit != null) fallbackParts.push(`${deficit >= 0 ? '+' : ''}${deficit} kcal deficit`);
  if (entry.steps != null) fallbackParts.push(`${entry.steps.toLocaleString()} steps`);
  if (prog.total > 0) fallbackParts.push(`${prog.done}/${prog.total} to-dos done (${prog.scorePct}%)`);
  if (entry.screenTime != null) fallbackParts.push(`${entry.screenTime.toFixed(1)}h screen time`);
  if (entry.wakeUpTime) fallbackParts.push(`woke ${entry.wakeUpTime}`);
  const fallbackSummary =
    fallbackParts.length > 0
      ? `${fallbackParts.join(' · ')}.`
      : `Logged check-in for ${entry.date}.`;

  const apiKey = settings.geminiApiKey.trim();
  if (!apiKey) return fallbackSummary;

  const daySnapshot = {
    date: entry.date,
    wakeUpTime: entry.wakeUpTime ?? null,
    weightKg: entry.weight ?? null,
    sleepHrs: entry.sleep ?? null,
    finasteride: entry.finasteride ?? null,
    steps: entry.steps ?? null,
    targetSteps: settings.targetSteps,
    workout: entry.workout ?? null,
    calories: entry.calories ?? null,
    proteinG: entry.protein ?? null,
    deficitKcal: deficit,
    dayType: entry.dayType ?? null,
    trigger: entry.trigger ?? null,
    screenTimeHrs: entry.screenTime ?? null,
    screenCapHrs: settings.targetScreenTime,
    notes: entry.notes ?? null,
    todos: goalsForDay.map((g) => ({
      task: g.title,
      done: g.done,
      deadline: g.deadline ?? null,
    })),
    todoScore: prog.total > 0 ? `${prog.done}/${prog.total} (${prog.scorePct}%)` : null,
    diary: diaryForDay.map((d) => ({
      mood: d.mood,
      title: d.title,
      snippet: d.body.slice(0, 220),
    })),
  };

  const prompt = `Summarize how ${settings.userName || 'Rishi'}'s day (${entry.date}) went overall in ONE crisp, honest paragraph of 1 to 2 sentences (strictly under 38 words, plain text, no markdown, no bullets).
Cover the real highlights and weak spots from the data below (diet/deficit, workout/steps, to-dos completed, screen time, sleep/wake-up, mood/diary). Never invent missing numbers.

DAY DATA:
${JSON.stringify(daySnapshot)}`;

  const res = await callGeminiWithFallback({
    apiKey,
    preferredModel: settings.aiModel || 'gemini-4-hydrogen',
    body: {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.35,
        maxOutputTokens: 256,
      },
    },
  });

  if (res.ok && res.text.trim()) {
    return res.text.replace(/\s+/g, ' ').trim();
  }
  return fallbackSummary;
}
