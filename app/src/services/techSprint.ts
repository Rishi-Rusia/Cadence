import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  FocusSessionState,
  StudySessionRecord,
  TechSprint,
  TechSprintTask,
} from '../types/fitness';
import { getLocalDateKey } from './storage';
import { getNowWakeUpTime } from './screenTime';

const SPRINT_KEY = '@fitness2027/tech_sprint_v1';
const FOCUS_KEY = '@fitness2027/focus_session_v1';
const STUDY_SESSIONS_KEY = '@fitness2027/study_sessions_v1';

export const DEFAULT_FOCUS_SESSION: FocusSessionState = {
  active: false,
  paused: false,
  presetMinutes: 60,
  totalSeconds: 60 * 60,
  remainingSeconds: 60 * 60,
  startedAt: null,
  endAt: null,
  label: 'Deep Work',
  mode: 'Coding',
  strict: true,
  treeSpecies: 'oak',
};

export async function loadTechSprint(): Promise<TechSprint | null> {
  try {
    const raw = await AsyncStorage.getItem(SPRINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TechSprint;
    if (!parsed || !Array.isArray(parsed.tasks)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveTechSprint(sprint: TechSprint | null): Promise<void> {
  try {
    if (!sprint) {
      await AsyncStorage.removeItem(SPRINT_KEY);
    } else {
      await AsyncStorage.setItem(SPRINT_KEY, JSON.stringify(sprint));
    }
  } catch {
    // Ignore storage errors
  }
}

export async function loadFocusSession(): Promise<FocusSessionState> {
  try {
    const raw = await AsyncStorage.getItem(FOCUS_KEY);
    if (!raw) return DEFAULT_FOCUS_SESSION;
    const parsed = JSON.parse(raw) as Partial<FocusSessionState>;
    const merged: FocusSessionState = {
      ...DEFAULT_FOCUS_SESSION,
      ...parsed,
      strict: parsed.strict !== false,
      mode: parsed.mode ?? 'Coding',
      treeSpecies: parsed.treeSpecies ?? 'oak',
      totalSeconds:
        typeof parsed.totalSeconds === 'number' && parsed.totalSeconds > 0
          ? parsed.totalSeconds
          : (parsed.presetMinutes ?? 60) * 60,
      endAt: typeof parsed.endAt === 'number' ? parsed.endAt : null,
    };
    return merged;
  } catch {
    return DEFAULT_FOCUS_SESSION;
  }
}

export async function saveFocusSession(session: FocusSessionState): Promise<void> {
  try {
    await AsyncStorage.setItem(FOCUS_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors
  }
}

export async function loadStudySessions(): Promise<StudySessionRecord[]> {
  try {
    const raw = await AsyncStorage.getItem(STUDY_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StudySessionRecord[]) : [];
  } catch {
    return [];
  }
}

export async function appendStudySession(
  record: StudySessionRecord
): Promise<StudySessionRecord[]> {
  const existing = await loadStudySessions();
  const next = [record, ...existing].slice(0, 200);
  try {
    await AsyncStorage.setItem(STUDY_SESSIONS_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}

export function getLiveRemainingSeconds(
  session: FocusSessionState,
  nowMs: number = Date.now()
): number {
  if (!session.active) return session.remainingSeconds;
  if (session.paused || !session.endAt) {
    return Math.max(0, Math.floor(session.remainingSeconds));
  }
  return Math.max(0, Math.ceil((session.endAt - nowMs) / 1000));
}

export function addDaysToKey(baseKey: string, offset: number): string {
  const [y, m, d] = baseKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + offset);
  return getLocalDateKey(dt);
}

/**
 * Generates a copy-paste prompt for ChatGPT (zero Gemini API load)
 * that returns each day broken into clean individual subtasks (never comma-clubbed).
 */
export function buildChatGptSprintPrompt(
  topic: string,
  totalDays: number = 31,
  minutesPerDay: number = 90
): string {
  const cleanTopic = topic.trim() || 'your target technology';
  return [
    `Create a practical, step-by-step ${totalDays}-day study roadmap for: "${cleanTopic}".`,
    `I can dedicate about ${minutesPerDay} minutes per day.`,
    `IMPORTANT: Break every day into 2 to 4 separate, concrete subtasks (never club multiple tasks with commas on one line).`,
    `Include the estimated minutes in parentheses at the end of every bullet.`,
    `Return ONLY plain text in this exact format (no markdown code fences, no intro, no outro):`,
    ``,
    `GOAL: ${cleanTopic}`,
    `Day 1 | Topic: <short day topic> | ${minutesPerDay}m`,
    `- <single concrete subtask> (30m)`,
    `- <single concrete subtask> (30m)`,
    `- <single concrete subtask> (30m)`,
    ``,
    `Day 2 | Topic: <short day topic> | ${minutesPerDay}m`,
    `- <single concrete subtask> (45m)`,
    `- <single concrete subtask> (45m)`,
  ].join('\n');
}

/**
 * Prompt to reformat an existing 30/31-day comma-clubbed task sheet into individual subtasks.
 */
export function buildChatGptReformatPrompt(): string {
  return [
    `Convert my existing study plan below into the exact plain-text format below.`,
    `Break any comma-separated or clubbed daily items into separate individual subtasks (one bullet per task).`,
    `Estimate realistic minutes in parentheses for each subtask.`,
    `Return ONLY plain text (no code fences, no intro, no outro):`,
    ``,
    `GOAL: <plan title>`,
    `Day 1 | Topic: <short topic> | <total mins>m`,
    `- <single subtask 1> (30m)`,
    `- <single subtask 2> (30m)`,
    ``,
    `MY PLAN:`,
    `<paste your existing plan here>`,
  ].join('\n');
}

export interface ParsedSprintResult {
  title: string;
  startDate: string;
  totalDays: number;
  tasks: TechSprintTask[];
  errors: string[];
}

function parseDurationToken(raw: string): number | null {
  const m = raw.match(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (Number.isNaN(n) || n <= 0) return null;
  return m[2].toLowerCase().startsWith('h') ? Math.round(n * 60) : Math.round(n);
}

function stripTrailingDuration(text: string): { clean: string; duration: number | null } {
  const trailing = text.match(
    /(?:\(|\s*[-–—|]\s*)(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\)?\s*$/i
  );
  if (!trailing || trailing.index === undefined) {
    return { clean: text.trim(), duration: null };
  }
  const n = parseFloat(trailing[1]);
  const mins = trailing[2].toLowerCase().startsWith('h') ? Math.round(n * 60) : Math.round(n);
  return { clean: text.slice(0, trailing.index).trim(), duration: mins };
}

/**
 * Splits a comma/semicolon-clubbed task line into clean individual subtasks
 * while ignoring commas inside parentheses or formatted numbers like "1,000".
 */
function splitClubbedTaskText(text: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let depth = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[') {
      depth += 1;
      buf += ch;
    } else if (ch === ')' || ch === ']') {
      depth = Math.max(0, depth - 1);
      buf += ch;
    } else if (depth === 0 && (ch === ';' || ch === ',')) {
      const prev = text[i - 1] ?? '';
      const next = text[i + 1] ?? '';
      const isNumericComma = ch === ',' && /\d/.test(prev) && /\d/.test(next);
      if (!isNumericComma) {
        parts.push(buf.trim());
        buf = '';
        continue;
      }
      buf += ch;
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) parts.push(buf.trim());

  const cleaned = parts
    .map((p) => p.replace(/^(?:and|then|&)\s+/i, '').trim())
    .filter((p) => p.length >= 6);

  // Only accept the split when it produces 2+ meaningful subtasks (avoids mangling short phrases)
  if (cleaned.length >= 2) {
    return cleaned.map((c) => c.charAt(0).toUpperCase() + c.slice(1));
  }
  return [text.trim()];
}

interface PendingDayBucket {
  dayNumber: number;
  date: string;
  topic: string | null;
  totalDuration: number;
  inlineTitle: string | null;
  bullets: { title: string; duration: number | null }[];
}

/**
 * Forgiving parser for ChatGPT-generated sprint plans. Supports:
 *  1. Multi-subtask grouped format:
 *       Day 1 | Topic: TypeScript Basics | 90m
 *       - Read interfaces vs types (30m)
 *       - Solve 5 exercises (60m)
 *  2. Pipe format (auto-splits comma/semicolon-clubbed items when splitClubbedLines = true):
 *       Day 1 | 90m | Read DNS, watch video, solve 5 problems
 *  3. ISO date or colon/numbered formats:
 *       2026-12-19 | 60m | Study generics
 *       Day 1: Build REST API routes (60m)
 */
export function parseSprintImportText(
  rawText: string,
  fallbackTitle: string = 'Tech Sprint',
  defaultStartDate: string = getLocalDateKey(),
  defaultDuration: number = 90,
  splitClubbedLines: boolean = true
): ParsedSprintResult {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('```'));

  let title = fallbackTitle.trim() || 'Tech Sprint';
  let startDate = defaultStartDate;
  const buckets: PendingDayBucket[] = [];
  const errors: string[] = [];
  let current: PendingDayBucket | null = null;
  let seqDay = 0;

  const isDayHeaderLine = (l: string): boolean => {
    const clean = l.replace(/^\*+|\*+$/g, '').trim();
    return /^(?:day\s*\d+|\d{4}-\d{2}-\d{2})\b/i.test(clean);
  };

  const isBulletLine = (l: string): boolean => {
    return /^(?:[-*•▪▸]|(?:\d+[.)]))\s+/.test(l) && !/^day\s*\d+/i.test(l);
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const line = rawLine.replace(/\*\*+/g, '').trim();

    // Header metadata lines
    const goalMatch = line.match(/^(?:#\s*|goal:\s*|title:\s*|sprint:\s*)(.+)$/i);
    if (goalMatch && buckets.length === 0 && !isDayHeaderLine(line)) {
      const candidate = goalMatch[1].trim();
      if (candidate.length >= 2) title = candidate;
      continue;
    }
    const startMatch = line.match(/^start(?:\s*date)?:\s*(\d{4}-\d{2}-\d{2})$/i);
    if (startMatch) {
      startDate = startMatch[1];
      continue;
    }
    // Skip week/phase section headers like "Week 1: Foundations" or "## Phase 1"
    if (/^(?:##+|week\s+\d+|phase\s+\d+|month\s+\d+)\b/i.test(line) && !line.includes('|')) {
      continue;
    }

    if (isDayHeaderLine(line)) {
      let explicitDate: string | null = null;
      let dayNum = seqDay + 1;
      let duration = defaultDuration;
      let topic: string | null = null;
      let inlineTitle: string | null = null;

      if (line.includes('|')) {
        const parts = line
          .split('|')
          .map((p) => p.trim())
          .filter(Boolean);
        const first = parts[0] ?? '';
        const isoM = first.match(/^(\d{4}-\d{2}-\d{2})$/);
        const dayM = first.match(/day\s*(\d+)/i);
        if (isoM) explicitDate = isoM[1];
        else if (dayM) dayNum = Math.max(1, parseInt(dayM[1], 10));

        const contentParts: string[] = [];
        for (let pIdx = 1; pIdx < parts.length; pIdx++) {
          const part = parts[pIdx];
          const topicM = part.match(/^(?:topic|focus|theme|module)\s*:\s*(.+)$/i);
          if (topicM) {
            topic = topicM[1].trim();
            continue;
          }
          const exactDur = part.match(
            /^(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)$/i
          );
          if (exactDur) {
            const parsed = parseDurationToken(part);
            if (parsed) duration = parsed;
            continue;
          }
          contentParts.push(part);
        }

        if (contentParts.length > 0) {
          const joined = contentParts.join(' | ').trim();
          const { clean, duration: td } = stripTrailingDuration(joined);
          if (td && duration === defaultDuration) duration = td;
          if (topic) {
            // If we already have Topic:, remaining text is an inline task
            inlineTitle = clean;
          } else {
            // Look ahead: if next line is a bullet, treat this as a topic header rather than a task
            const nextLine = lines[i + 1] ? lines[i + 1].replace(/\*\*+/g, '').trim() : '';
            if (nextLine && isBulletLine(nextLine)) {
              topic = clean.replace(/:$/, '').trim();
            } else {
              inlineTitle = clean;
            }
          }
        }
      } else {
        // Colon / dash format: "Day 1: TypeScript Basics (90m)" or "Day 1 - ..."
        const stripped = line.replace(
          /^(?:day\s*(\d+)|(\d{4}-\d{2}-\d{2}))\s*[:\-–—]?\s*/i,
          (_m, dStr, isoStr) => {
            if (isoStr) explicitDate = isoStr;
            else if (dStr) dayNum = Math.max(1, parseInt(dStr, 10));
            return '';
          }
        );
        const { clean, duration: td } = stripTrailingDuration(stripped);
        if (td) duration = td;
        const nextLine = lines[i + 1] ? lines[i + 1].replace(/\*\*+/g, '').trim() : '';
        if (!clean || (nextLine && isBulletLine(nextLine)) || /:$/.test(stripped.trim())) {
          topic = clean.replace(/:$/, '').replace(/^(?:topic|focus)\s*:\s*/i, '').trim() || null;
        } else {
          inlineTitle = clean;
        }
      }

      seqDay = Math.max(seqDay + 1, dayNum);
      const date = explicitDate ?? addDaysToKey(startDate, dayNum - 1);
      current = {
        dayNumber: dayNum,
        date,
        topic,
        totalDuration: Math.max(5, Math.min(480, duration)),
        inlineTitle,
        bullets: [],
      };
      buckets.push(current);
      continue;
    }

    if (isBulletLine(line)) {
      const cleanedBullet = line.replace(/^(?:[-*•▪▸]|(?:\d+[.)]))\s+/, '').trim();
      const { clean, duration } = stripTrailingDuration(cleanedBullet);
      if (clean.length < 2) continue;

      if (current) {
        current.bullets.push({ title: clean, duration });
      } else {
        // Standalone bullet list without Day headers -> 1 day per bullet
        seqDay += 1;
        const bucket: PendingDayBucket = {
          dayNumber: seqDay,
          date: addDaysToKey(startDate, seqDay - 1),
          topic: null,
          totalDuration: duration ?? defaultDuration,
          inlineTitle: clean,
          bullets: [],
        };
        buckets.push(bucket);
      }
      continue;
    }

    // Plain continuation text after a Day header without bullets
    if (current && !current.inlineTitle && current.bullets.length === 0) {
      const { clean, duration } = stripTrailingDuration(line);
      if (duration) current.totalDuration = duration;
      current.inlineTitle = clean;
    }
  }

  // Convert buckets into flat TechSprintTask[] with accurate subtask durations
  const tasks: TechSprintTask[] = [];
  const baseStamp = Date.now();

  for (const b of buckets) {
    let items: { title: string; duration: number | null }[] = [];
    if (b.bullets.length > 0) {
      if (b.inlineTitle && !b.topic) {
        b.topic = b.inlineTitle;
      }
      items = b.bullets;
    } else if (b.inlineTitle) {
      const pieces = splitClubbedLines ? splitClubbedTaskText(b.inlineTitle) : [b.inlineTitle];
      items = pieces.map((p) => {
        const { clean, duration } = stripTrailingDuration(p);
        return { title: clean, duration };
      });
    } else if (b.topic) {
      items = [{ title: b.topic, duration: b.totalDuration }];
    }

    const explicitSum = items.reduce((acc, it) => acc + (it.duration ?? 0), 0);
    const missingCount = items.filter((it) => it.duration == null).length;
    const remainingPool = Math.max(missingCount * 10, b.totalDuration - explicitSum);
    const fallbackPerItem =
      missingCount > 0 ? Math.max(5, Math.round(remainingPool / missingCount)) : 30;

    for (const it of items) {
      const cleanTitle = it.title.replace(/^[-–—:|]\s*/, '').trim();
      if (cleanTitle.length < 2) continue;
      tasks.push({
        id: `sp-${baseStamp}-${tasks.length}-${Math.random().toString(36).slice(2, 6)}`,
        dayNumber: b.dayNumber,
        date: b.date,
        topic: b.topic,
        title: cleanTitle,
        durationMinutes: Math.max(5, Math.min(480, it.duration ?? fallbackPerItem)),
        done: false,
        completedAt: null,
      });
    }
  }

  const uniqueDays = new Set(tasks.map((t) => t.dayNumber)).size;

  if (tasks.length === 0 && rawText.trim().length > 0) {
    errors.push(
      'Could not detect any tasks. Try:\nDay 1 | Topic: Basics | 90m\n- Read chapter 1 (45m)\n- Solve 5 problems (45m)'
    );
  }

  return { title, startDate, totalDays: uniqueDays, tasks, errors };
}

export function getTodaySprintTasks(
  sprint: TechSprint | null,
  todayKey: string = getLocalDateKey()
): TechSprintTask[] {
  if (!sprint || sprint.tasks.length === 0) return [];
  return sprint.tasks.filter((t) => t.date === todayKey);
}

export function getTodaySprintTask(
  sprint: TechSprint | null,
  todayKey: string = getLocalDateKey()
): TechSprintTask | null {
  if (!sprint || sprint.tasks.length === 0) return null;
  const todays = sprint.tasks.filter((t) => t.date === todayKey);
  if (todays.length > 0) {
    return todays.find((t) => !t.done) ?? todays[todays.length - 1];
  }
  // Fall back to first incomplete task up to today (or next upcoming)
  const nextPending = sprint.tasks.find((t) => !t.done);
  return nextPending ?? sprint.tasks[sprint.tasks.length - 1];
}

export function getSprintProgress(sprint: TechSprint | null): {
  done: number;
  total: number;
  pct: number;
  currentDay: number;
  totalDays: number;
} {
  if (!sprint || sprint.tasks.length === 0) {
    return { done: 0, total: 0, pct: 0, currentDay: 1, totalDays: 0 };
  }
  const done = sprint.tasks.filter((t) => t.done).length;
  const total = sprint.tasks.length;
  const pct = Math.round((done / total) * 100);
  const totalDays = Math.max(
    1,
    sprint.totalDays || new Set(sprint.tasks.map((t) => t.dayNumber)).size
  );
  const todayKey = getLocalDateKey();
  const [ty, tm, td] = todayKey.split('-').map(Number);
  const [sy, sm, sd] = sprint.startDate.split('-').map(Number);
  const diff =
    Math.floor(
      (new Date(ty, (tm || 1) - 1, td || 1).getTime() -
        new Date(sy, (sm || 1) - 1, sd || 1).getTime()) /
        (1000 * 60 * 60 * 24)
    ) + 1;
  const currentDay = Math.max(1, Math.min(totalDays, diff));
  return { done, total, pct, currentDay, totalDays };
}

export function toggleSprintTask(sprint: TechSprint, taskId: string): TechSprint {
  return {
    ...sprint,
    tasks: sprint.tasks.map((t) =>
      t.id === taskId
        ? { ...t, done: !t.done, completedAt: !t.done ? getNowWakeUpTime() : null }
        : t
    ),
  };
}

export function getSprintDayNumbers(sprint: TechSprint | null): number[] {
  if (!sprint || sprint.tasks.length === 0) return [];
  return Array.from(new Set(sprint.tasks.map((t) => t.dayNumber))).sort((a, b) => a - b);
}

export function getTasksForSprintDay(
  sprint: TechSprint | null,
  dayNumber: number
): TechSprintTask[] {
  if (!sprint) return [];
  return sprint.tasks.filter((t) => t.dayNumber === dayNumber);
}

export function getOverdueSprintTasks(
  sprint: TechSprint | null,
  todayKey: string = getLocalDateKey()
): TechSprintTask[] {
  if (!sprint || sprint.tasks.length === 0) return [];
  return sprint.tasks.filter((t) => !t.done && t.date < todayKey);
}

export function addSprintSubtask(
  sprint: TechSprint,
  dayNumber: number,
  title: string,
  durationMinutes: number = 30
): TechSprint {
  const existingForDay = sprint.tasks.filter((t) => t.dayNumber === dayNumber);
  const date = existingForDay[0]?.date ?? addDaysToKey(sprint.startDate, Math.max(0, dayNumber - 1));
  const topic = existingForDay[0]?.topic ?? null;
  const newTask: TechSprintTask = {
    id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    dayNumber,
    date,
    topic,
    title: title.trim(),
    durationMinutes: Math.max(5, Math.min(360, Math.round(durationMinutes) || 30)),
    done: false,
    completedAt: null,
  };
  const nextTasks = [...sprint.tasks, newTask].sort((a, b) => a.dayNumber - b.dayNumber);
  const maxDay = Math.max(sprint.totalDays || 1, dayNumber);
  return {
    ...sprint,
    totalDays: maxDay,
    tasks: nextTasks,
  };
}

export function updateSprintSubtask(
  sprint: TechSprint,
  taskId: string,
  patch: { title?: string; durationMinutes?: number }
): TechSprint {
  return {
    ...sprint,
    tasks: sprint.tasks.map((t) =>
      t.id === taskId
        ? {
            ...t,
            title: patch.title !== undefined ? patch.title.trim() || t.title : t.title,
            durationMinutes:
              patch.durationMinutes !== undefined
                ? Math.max(5, Math.min(360, Math.round(patch.durationMinutes) || t.durationMinutes))
                : t.durationMinutes,
          }
        : t
    ),
  };
}

export function deleteSprintSubtask(sprint: TechSprint, taskId: string): TechSprint {
  const nextTasks = sprint.tasks.filter((t) => t.id !== taskId);
  return {
    ...sprint,
    tasks: nextTasks,
  };
}

export function shiftSprintStartDate(
  sprint: TechSprint,
  newStartDate: string = getLocalDateKey()
): TechSprint {
  return {
    ...sprint,
    startDate: newStartDate,
    tasks: sprint.tasks.map((t) => ({
      ...t,
      date: addDaysToKey(newStartDate, Math.max(0, t.dayNumber - 1)),
    })),
  };
}
