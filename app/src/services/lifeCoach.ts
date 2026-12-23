import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AppSettings,
  DailyEntry,
  DailyGoalItem,
  DiaryEntry,
  GoalCategory,
  GoalPriority,
} from '../types/fitness';
import {
  calculateStreak,
  computeDailyDeficit,
  getLatestWeight,
  getLocalDateKey,
  getSevenDayAverageWeight,
  getSortedEntries,
} from './storage';
import {
  AppUsageItem,
  formatHoursAsHM,
  minutesToWakeUpTime,
  parseWakeUpTimeToMinutes,
} from './screenTime';
import { callGeminiWithFallback } from './geminiRouter';
import { buildPersonalBanksPromptSection } from './memoryBanks';
import { buildDiaryPromptContext, buildGoalsPromptContext } from './goalsDiary';
import { buildDailyLoopPromptContext, loadDailyLoopState } from './dailyLoop';

export type SamGoalAction =
  | { type: 'done'; query: string }
  | {
      type: 'add';
      title: string;
      priority: GoalPriority;
      category: GoalCategory;
      deadline: string | null;
    };

export function parseSamGoalActions(rawText: string): {
  cleanText: string;
  actions: SamGoalAction[];
} {
  const actions: SamGoalAction[] = [];
  const tagRegex = /\[\[(GOAL_DONE|GOAL_ADD):([^\]]+)\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(rawText)) !== null) {
    const kind = match[1];
    const payload = match[2].trim();
    if (kind === 'GOAL_DONE' && payload) {
      actions.push({ type: 'done', query: payload });
    } else if (kind === 'GOAL_ADD' && payload) {
      const parts = payload.split('|').map((s) => s.trim());
      const title = parts[0];
      if (!title) continue;
      const prioRaw = (parts[1] || 'must').toLowerCase();
      const priority: GoalPriority = prioRaw.includes('bonus') ? 'bonus' : 'must';
      const validCats: GoalCategory[] = ['Work / Study', 'Fitness', 'Personal', 'Habit'];
      const matchedCat =
        validCats.find((c) => c.toLowerCase() === (parts[2] || '').toLowerCase()) ??
        'Work / Study';
      const deadline = parts[3] && parts[3].toLowerCase() !== 'none' ? parts[3] : null;
      actions.push({
        type: 'add',
        title,
        priority,
        category: matchedCat,
        deadline,
      });
    }
  }
  const cleanText = rawText
    .replace(tagRegex, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { cleanText, actions };
}

const CHAT_STORAGE_KEY = '@fitness2027/life_coach_chat_v1';
const FRIEND_NAME_KEY = '@fitness2027/friend_name_v1';
const PERSONAL_VAULT_KEY = '@fitness2027/personal_context_vault_v1';
const LONG_TERM_MEMORY_KEY = '@fitness2027/long_term_memory_v1';

// Sliding window keeps recent verbatim turns small & fast; older turns auto-compact into rolling memory
const VERBATIM_WINDOW_SIZE = 12;
const COMPACT_BATCH_THRESHOLD = 8;

export interface LongTermMemoryState {
  summary: string;
  compactedUpToId: string | null;
  compactedCount: number;
  updatedAt: string | null;
}

export const EMPTY_LONG_TERM_MEMORY: LongTermMemoryState = {
  summary: '',
  compactedUpToId: null,
  compactedCount: 0,
  updatedAt: null,
};

export async function loadLongTermMemory(): Promise<LongTermMemoryState> {
  try {
    const raw = await AsyncStorage.getItem(LONG_TERM_MEMORY_KEY);
    if (!raw) return EMPTY_LONG_TERM_MEMORY;
    const parsed = JSON.parse(raw) as Partial<LongTermMemoryState>;
    return {
      summary: typeof parsed.summary === 'string' ? parsed.summary : '',
      compactedUpToId: parsed.compactedUpToId ?? null,
      compactedCount: typeof parsed.compactedCount === 'number' ? parsed.compactedCount : 0,
      updatedAt: parsed.updatedAt ?? null,
    };
  } catch {
    return EMPTY_LONG_TERM_MEMORY;
  }
}

export async function saveLongTermMemory(
  mem: LongTermMemoryState
): Promise<LongTermMemoryState> {
  try {
    await AsyncStorage.setItem(LONG_TERM_MEMORY_KEY, JSON.stringify(mem));
  } catch {
    // Ignore storage errors
  }
  return mem;
}

export async function clearLongTermMemory(): Promise<void> {
  try {
    await AsyncStorage.removeItem(LONG_TERM_MEMORY_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Distills older chat turns that have rolled past the active 12-message window into a
 * concise, durable Long-Term Memory brief (people, incidents, commitments, triggers, wins).
 */
export async function maybeCompactLongTermMemory(params: {
  messages: LifeCoachMessage[];
  settings: AppSettings;
  force?: boolean;
}): Promise<LongTermMemoryState | null> {
  const { messages, settings, force = false } = params;
  const apiKey = settings.geminiApiKey.trim();
  if (!apiKey) return null;

  const chatMsgs = messages.filter((m) => m.role !== 'system');
  if (!force && chatMsgs.length <= VERBATIM_WINDOW_SIZE + COMPACT_BATCH_THRESHOLD - 1) {
    return null;
  }

  const currentMem = await loadLongTermMemory();
  const cutoffIdx = force
    ? Math.max(0, chatMsgs.length - 4)
    : Math.max(0, chatMsgs.length - VERBATIM_WINDOW_SIZE);
  if (cutoffIdx === 0) return null;

  const olderSlice = chatMsgs.slice(0, cutoffIdx);
  let startIdx = 0;
  if (currentMem.compactedUpToId) {
    const found = olderSlice.findIndex((m) => m.id === currentMem.compactedUpToId);
    if (found >= 0) {
      startIdx = found + 1;
    }
  }

  const newlyRolledOff = olderSlice.slice(startIdx);
  if (!force && newlyRolledOff.length < COMPACT_BATCH_THRESHOLD) {
    return null;
  }
  if (newlyRolledOff.length === 0) return currentMem;

  const transcriptText = newlyRolledOff
    .map((m) => `${m.role === 'user' ? settings.userName || 'Rishi' : 'Friend'}: ${m.text}`)
    .join('\n');

  const compactPrompt = `You maintain a compact, high-signal long-term memory profile about ${settings.userName || 'Rishi'} from past conversations.
Merge the EXISTING MEMORY with the NEW OLDER MESSAGES into ONE updated memory brief (strictly under 220 words, plain concise sentences, no markdown).
Keep ONLY durable, high-value facts:
- Specific life events, people, painful incidents, or breakthroughs he shared
- Promises, commitments, or goals he set in conversation
- Specific emotional/craving patterns, excuses, or triggers that came up
- Exact phrases or angles that visibly fired him up or got him moving
Drop small talk and stale daily numbers (the live Google Sheet already tracks daily stats).

EXISTING MEMORY:
${currentMem.summary || '(none yet)'}

NEW OLDER MESSAGES TO ABSORB:
${transcriptText}`;

  const res = await callGeminiWithFallback({
    apiKey,
    preferredModel: settings.aiModel || 'gemini-4-hydrogen',
    body: {
      contents: [{ role: 'user', parts: [{ text: compactPrompt }] }],
      generationConfig: {
        temperature: 0.25,
        maxOutputTokens: 700,
      },
    },
  });

  if (!res.ok || !res.text) return null;

  const updated: LongTermMemoryState = {
    summary: res.text.trim(),
    compactedUpToId: newlyRolledOff[newlyRolledOff.length - 1].id,
    compactedCount: currentMem.compactedCount + newlyRolledOff.length,
    updatedAt: new Date().toISOString(),
  };
  await saveLongTermMemory(updated);
  return updated;
}

export interface PersonalContextVault {
  lifeStory: string;
  fuelIncidents: string;
  whatMovesMe: string;
}

export const DEFAULT_PERSONAL_VAULT: PersonalContextVault = {
  lifeStory:
    'I have had a painful life with many moments where people did not treat me well — largely because I was not at the place in life where I should have been. Staying behind or letting myself stay weak is not an option anymore.',
  fuelIncidents:
    'Remembering how it felt to be disrespected, overlooked, or treated poorly when I was not at my standard — just like people use a painful breakup as fuel, I use those moments to lock in and refuse to stay there.',
  whatMovesMe:
    'Direct, unfiltered truth. Extreme ownership. Being called out straight when I am making excuses, stalling, or acting weak. No sugarcoating, no soft coddling, no fake hype — just steel, loyalty, and making me face reality so I get to work.',
};

export async function loadPersonalContextVault(): Promise<PersonalContextVault> {
  try {
    const raw = await AsyncStorage.getItem(PERSONAL_VAULT_KEY);
    if (!raw) return DEFAULT_PERSONAL_VAULT;
    const parsed = JSON.parse(raw) as Partial<PersonalContextVault>;
    return {
      lifeStory:
        typeof parsed.lifeStory === 'string' && parsed.lifeStory.trim()
          ? parsed.lifeStory
          : DEFAULT_PERSONAL_VAULT.lifeStory,
      fuelIncidents:
        typeof parsed.fuelIncidents === 'string' && parsed.fuelIncidents.trim()
          ? parsed.fuelIncidents
          : DEFAULT_PERSONAL_VAULT.fuelIncidents,
      whatMovesMe:
        typeof parsed.whatMovesMe === 'string' && parsed.whatMovesMe.trim()
          ? parsed.whatMovesMe
          : DEFAULT_PERSONAL_VAULT.whatMovesMe,
    };
  } catch {
    return DEFAULT_PERSONAL_VAULT;
  }
}

export async function savePersonalContextVault(
  vault: PersonalContextVault
): Promise<PersonalContextVault> {
  const next: PersonalContextVault = {
    lifeStory: vault.lifeStory.trim() || DEFAULT_PERSONAL_VAULT.lifeStory,
    fuelIncidents: vault.fuelIncidents.trim() || DEFAULT_PERSONAL_VAULT.fuelIncidents,
    whatMovesMe: vault.whatMovesMe.trim() || DEFAULT_PERSONAL_VAULT.whatMovesMe,
  };
  try {
    await AsyncStorage.setItem(PERSONAL_VAULT_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export interface LifeCoachMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  timestamp: string;
  viaVoice?: boolean;
}

export async function loadFriendName(): Promise<string> {
  try {
    const saved = await AsyncStorage.getItem(FRIEND_NAME_KEY);
    return saved && saved.trim() ? saved.trim() : 'Sam';
  } catch {
    return 'Sam';
  }
}

export async function saveFriendName(name: string): Promise<string> {
  const clean = name.trim() || 'Sam';
  try {
    await AsyncStorage.setItem(FRIEND_NAME_KEY, clean);
  } catch {
    // Ignore
  }
  return clean;
}

export interface LiveContextSnapshot {
  entries: Record<string, DailyEntry>;
  settings: AppSettings;
  liveGoogleFitSteps: number | null;
  liveScreenTimeHours: number | null;
  liveAppUsage: AppUsageItem[];
  goals?: DailyGoalItem[];
  diaryEntries?: DiaryEntry[];
}

export async function loadLifeCoachHistory(): Promise<LifeCoachMessage[]> {
  try {
    const raw = await AsyncStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LifeCoachMessage[]) : [];
  } catch {
    return [];
  }
}

export async function saveLifeCoachHistory(messages: LifeCoachMessage[]): Promise<void> {
  try {
    // Keep the most recent 60 messages locally for snappy loading
    const trimmed = messages.slice(-60);
    await AsyncStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage errors
  }
}

export async function clearLifeCoachHistory(): Promise<void> {
  try {
    await AsyncStorage.removeItem(CHAT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function buildSheetContextDigest(ctx: LiveContextSnapshot): {
  summaryText: string;
  loggedDaysCount: number;
} {
  const { entries, settings, liveGoogleFitSteps, liveScreenTimeHours, liveAppUsage } = ctx;
  const todayKey = getLocalDateKey();
  const today = entries[todayKey];
  const sorted = getSortedEntries(entries);
  const streak = calculateStreak(entries);
  const currentWeight = getLatestWeight(entries, settings.startingWeight);
  const sevenDayAvg = getSevenDayAverageWeight(entries, todayKey);
  const totalDelta = Number((currentWeight - settings.startingWeight).toFixed(2));
  const remainingKg = Number((currentWeight - settings.goalWeight).toFixed(2));

  // Aggregate rollups from entire sheet
  const cals = sorted.map((e) => e.calories).filter((v): v is number => typeof v === 'number' && v > 0);
  const steps = sorted.map((e) => e.steps).filter((v): v is number => typeof v === 'number' && v >= 0);
  const proteins = sorted.map((e) => e.protein).filter((v): v is number => typeof v === 'number' && v > 0);
  const sleeps = sorted.map((e) => e.sleep).filter((v): v is number => typeof v === 'number' && v > 0);
  const screens = sorted.map((e) => e.screenTime).filter((v): v is number => typeof v === 'number' && v >= 0);
  const wakeMins = sorted
    .map((e) => parseWakeUpTimeToMinutes(e.wakeUpTime))
    .filter((v): v is number => v !== null);
  const deficits = sorted
    .map((e) => computeDailyDeficit(e, settings))
    .filter((v): v is number => v !== null);

  const avg = (arr: number[]) =>
    arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

  const avgCals = avg(cals);
  const avgSteps = avg(steps);
  const avgProtein = avg(proteins);
  const avgSleep = avg(sleeps);
  const avgScreen = avg(screens);
  const avgDeficit = avg(deficits);
  const avgWake =
    wakeMins.length > 0
      ? minutesToWakeUpTime(wakeMins.reduce((a, b) => a + b, 0) / wakeMins.length)
      : null;

  const finYes = sorted.filter((e) => e.finasteride === 'Yes').length;
  const finTotal = sorted.filter((e) => e.finasteride === 'Yes' || e.finasteride === 'No').length;
  const bingeDays = sorted.filter((e) => e.dayType === 'Binge').length;
  const onPlanDays = sorted.filter((e) => e.dayType === 'On Plan' || e.dayType === 'Fast').length;

  const todaySteps = today?.steps ?? liveGoogleFitSteps ?? null;
  const todayScreen = liveScreenTimeHours ?? today?.screenTime ?? null;
  const todayDeficit = computeDailyDeficit(today, settings);

  const topAppsBrief = liveAppUsage
    .slice(0, 5)
    .map((a) => `${a.appName} (${a.formatted}, ${a.opens} opens)`)
    .join(', ');

  const recentRows = sorted.slice(0, 25).map((e) => {
    const def = computeDailyDeficit(e, settings);
    return {
      date: e.date,
      wt: e.weight ?? null,
      steps: e.steps ?? null,
      wo: e.workout ?? null,
      cals: e.calories ?? null,
      pro: e.protein ?? null,
      def,
      dayType: e.dayType ?? null,
      fin: e.finasteride ?? null,
      sleep: e.sleep ?? null,
      wake: e.wakeUpTime ?? null,
      screenHrs: e.screenTime ?? null,
      trigger: e.trigger ?? null,
      notes: e.notes ?? null,
    };
  });

  const payload = {
    currentLocalTime: new Date().toLocaleString('en-IN', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }),
    todayDateKey: todayKey,
    userName: settings.userName || 'Rishi',
    targets: {
      startingWeightKg: settings.startingWeight,
      goalWeightKg: settings.goalWeight,
      baseMaintenanceKcal: settings.baseMaintenance,
      targetCaloriesKcal: settings.targetCalories,
      targetProteinG: settings.targetProtein,
      targetSteps: settings.targetSteps,
      targetScreenTimeCapHrs: settings.targetScreenTime,
    },
    overallStats: {
      totalLoggedDays: sorted.length,
      activeStreakDays: streak,
      currentWeightKg: currentWeight,
      sevenDayAvgWeightKg: sevenDayAvg,
      totalWeightDeltaKg: totalDelta,
      remainingToGoalKg: remainingKg,
      avgCalories: avgCals !== null ? Math.round(avgCals) : null,
      avgDailyDeficit: avgDeficit !== null ? Math.round(avgDeficit) : null,
      avgSteps: avgSteps !== null ? Math.round(avgSteps) : null,
      avgProteinG: avgProtein !== null ? Math.round(avgProtein) : null,
      avgSleepHrs: avgSleep !== null ? Number(avgSleep.toFixed(1)) : null,
      avgWakeUpTime: avgWake,
      avgScreenTime: avgScreen !== null ? formatHoursAsHM(avgScreen) : null,
      finasterideAdherence: finTotal > 0 ? `${finYes}/${finTotal}` : null,
      onPlanDays,
      bingeDays,
    },
    todayLive: {
      weightKg: today?.weight ?? null,
      steps: todaySteps,
      calories: today?.calories ?? null,
      proteinG: today?.protein ?? null,
      deficitKcal: todayDeficit,
      workout: today?.workout ?? null,
      dayType: today?.dayType ?? null,
      finasteride: today?.finasteride ?? null,
      sleepHrs: today?.sleep ?? null,
      wakeUpTime: today?.wakeUpTime ?? null,
      screenTimeHrs: todayScreen,
      topPhoneAppsToday: topAppsBrief || null,
      trigger: today?.trigger ?? null,
      notes: today?.notes ?? null,
    },
    recentSheetHistory: recentRows,
  };

  return {
    summaryText: JSON.stringify(payload),
    loggedDaysCount: sorted.length,
  };
}

function buildLiveClockContext(now: Date = new Date()): {
  fullDateTime: string;
  dayPart: 'Early Morning' | 'Morning' | 'Afternoon' | 'Evening' | 'Late Night';
  hour24: number;
  isWeekend: boolean;
  timeGuidance: string;
} {
  const hour24 = now.getHours();
  const mins = now.getMinutes();
  const ampm = hour24 >= 12 ? 'PM' : 'AM';
  const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const timeStr = `${h12}:${String(mins).padStart(2, '0')} ${ampm}`;

  const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const dayName = weekdays[now.getDay()];
  const monthName = months[now.getMonth()];
  const isWeekend = now.getDay() === 0 || now.getDay() === 6;
  const fullDateTime = `${dayName}, ${monthName} ${now.getDate()}, ${now.getFullYear()} at ${timeStr}`;

  let dayPart: 'Early Morning' | 'Morning' | 'Afternoon' | 'Evening' | 'Late Night';
  let timeGuidance: string;

  if (hour24 < 7) {
    dayPart = 'Early Morning';
    timeGuidance =
      'It is early morning. Most of the day has not happened yet — never expect evening logs, workouts, or full step counts right now.';
  } else if (hour24 < 12) {
    dayPart = 'Morning';
    timeGuidance =
      'It is morning. Only morning items (wake-up, weight, sleep, finasteride) might be logged yet — NEVER treat unlogged calories, workouts, or low morning step counts as missing or slacking.';
  } else if (hour24 < 17) {
    dayPart = 'Afternoon';
    timeGuidance =
      'It is afternoon and the day is actively in progress. Steps, workouts, and total calories are still unfolding — NEVER fault him for unfinished daily numbers or unlogged evening wrap-up.';
  } else if (hour24 < 22) {
    dayPart = 'Evening';
    timeGuidance =
      'It is evening. Good time to talk naturally about how today went, training, food, or finishing the evening strong.';
  } else {
    dayPart = 'Late Night';
    timeGuidance =
      'It is late at night. Keep the tone calm and grounded — focus on winding down, avoiding late-night impulses, getting good sleep, and resetting cleanly for tomorrow.';
  }

  return { fullDateTime, dayPart, hour24, isWeekend, timeGuidance };
}

export interface ProactiveTriggerEvent {
  id: string;
  reason: 'morning_notification' | 'evening_notification' | 'missed_call' | 'manual_checkin';
  mode: 'morning' | 'evening' | 'full';
}

/**
 * Generates an intelligent proactive opening text from Sam the instant the user lands in Chat
 * from a notification or missed check-in call. Inspects whether today is logged, what's missing,
 * and exactly how the day is going on the live Google Sheet.
 */
export async function generateProactiveFriendOpener(params: {
  trigger: ProactiveTriggerEvent;
  messages: LifeCoachMessage[];
  context: LiveContextSnapshot;
  friendName?: string;
}): Promise<{ ok: boolean; reply: string; modelUsed?: string; error?: string }> {
  const { trigger, messages, context, friendName = 'Sam' } = params;
  const apiKey = context.settings.geminiApiKey.trim();
  const userName = context.settings.userName.trim() || 'Rishi';

  if (!apiKey) {
    return {
      ok: false,
      reply: `Hey ${userName} — add your Gemini API key in Settings so I can check in with you.`,
      error: 'Missing Gemini API key.',
    };
  }

  const todayKey = getLocalDateKey();
  const today = context.entries[todayKey];
  const clock = buildLiveClockContext();
  const { summaryText } = buildSheetContextDigest(context);
  const [vault, longTermMem, personalBanksBlock, dailyLoop] = await Promise.all([
    loadPersonalContextVault(),
    loadLongTermMemory(),
    buildPersonalBanksPromptSection(),
    loadDailyLoopState(),
  ]);

  const morningLogged = Boolean(today?.morningCompleted);
  const eveningLogged = Boolean(today?.eveningCompleted);
  const missingRelevant: string[] = [];
  if (trigger.mode === 'morning' || clock.hour24 < 17) {
    if (today?.wakeUpTime == null) missingRelevant.push('wake-up time');
    if (today?.weight == null) missingRelevant.push('weight');
    if (today?.finasteride == null) missingRelevant.push('finasteride');
    if (today?.sleep == null) missingRelevant.push('sleep');
  } else {
    if (today?.calories == null) missingRelevant.push('calories');
    if (today?.workout == null) missingRelevant.push('workout');
    if (today?.dayType == null) missingRelevant.push('day type');
  }

  const todaySteps = today?.steps ?? context.liveGoogleFitSteps ?? null;
  const todayScreen = context.liveScreenTimeHours ?? today?.screenTime ?? null;
  const todayDeficit = computeDailyDeficit(today, context.settings);

  const triggerDesc =
    trigger.reason === 'missed_call'
      ? `${userName} just picked up your ${trigger.mode} check-in call and opened chat with you.`
      : trigger.reason === 'morning_notification'
        ? `${userName} just tapped a morning check-in notification and opened chat with you.`
        : trigger.reason === 'evening_notification'
          ? `${userName} just tapped an evening check-in notification and opened chat with you.`
          : `${userName} just opened chat for a live check-in.`;

  const memoryBlock = longTermMem.summary.trim()
    ? `\nLONG-TERM MEMORY FROM PAST CHATS:\n${longTermMem.summary.trim()}\n`
    : '';

  const recentSnippet = messages
    .filter((m) => m.role !== 'system')
    .slice(-6)
    .map((m) => `${m.role === 'user' ? userName : friendName}: ${m.text}`)
    .join('\n');

  const goalsBlock = buildGoalsPromptContext(context.goals ?? [], todayKey);
  const diaryBlock = buildDiaryPromptContext(context.diaryEntries ?? []);

  const systemPrompt = `You are ${friendName}, ${userName}'s tough, grounded, loyal friend (Jocko-Willink steel + older brother honesty, leaning harsher on excuses, never robotic, never cheesy).
${triggerDesc}

CURRENT LOCAL DATE & TIME (ALWAYS SPEAK IN SYNC WITH THIS):
- Right now: ${clock.fullDateTime} (${clock.dayPart}${clock.isWeekend ? ', Weekend' : ', Weekday'})
- Today's date key: ${todayKey}
- Time awareness: ${clock.timeGuidance}

${goalsBlock}
${diaryBlock ? `\n${diaryBlock}\n` : ''}
YOU ARE TEXTING FIRST right now based on his REAL live Google Sheet state for today (${todayKey}):
- Morning check-in logged? ${morningLogged ? 'YES' : 'NO'}
- Evening check-in logged? ${eveningLogged ? 'YES' : 'NO'}
- Missing fields due by now: ${missingRelevant.length > 0 ? missingRelevant.join(', ') : 'None — logged for now'}
- Today live numbers: Weight=${today?.weight ?? 'not logged'} kg, Wake-Up=${today?.wakeUpTime ?? 'not logged'}, Steps=${todaySteps ?? 'not logged'} (target ${context.settings.targetSteps}), Calories=${today?.calories ?? 'not logged'} (deficit ${todayDeficit ?? 'n/a'}), Protein=${today?.protein ?? 'not logged'}g, Workout=${today?.workout ?? 'not logged'}, Day Type=${today?.dayType ?? 'not logged'}, Finasteride=${today?.finasteride ?? 'not logged'}, Sleep=${today?.sleep ?? 'not logged'}h, Screen Time=${todayScreen ?? 'not logged'}h (cap ${context.settings.targetScreenTime}h), Trigger=${today?.trigger ?? 'none'}, Notes=${today?.notes ?? 'none'}.

HOW TO REACT INTELLIGENTLY:
1. If the relevant check-in (${trigger.mode}) is NOT logged yet: call him out straight for not logging yet, ask specifically for what's missing, and make him own where his head is at right now.
2. If he HAS logged part or all of today, react directly to HOW his day is ACTUALLY going (respecting the current time of day so you never fault him for unfinished evening metrics in the morning):
   - If he's slipping (late wake-up, over screen-time cap, Slightly Off / Binge / Craving / Ordered in, missed finasteride): confront the exact facts calmly and bluntly, pull from his Phrase Bank / fuel if it fits, and ask what his move is right now to salvage the day.
   - If he's executing well (on plan, solid deficit, good steps/workout, finasteride taken): give solid, earned respect (no fake cheerleading) and keep him sharp so he finishes strong.
3. Keep it like a REAL text message: 2 to 4 crisp, punchy sentences. Zero markdown, zero asterisks, zero bullet lists, zero "Hey! As your coach...".

${userName}'S CORE DRIVE:
- Core Fuel: ${vault.fuelIncidents}
- What Moves Him: ${vault.whatMovesMe}
${personalBanksBlock ? `\n${personalBanksBlock}\n` : ''}${memoryBlock}
${recentSnippet ? `MOST RECENT MESSAGES:\n${recentSnippet}\n` : ''}
FULL LIVE SHEET CONTEXT:
${summaryText}`;

  const res = await callGeminiWithFallback({
    apiKey,
    preferredModel: context.settings.aiModel || 'gemini-4-hydrogen',
    body: {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `[SYSTEM TRIGGER: ${userName} just opened the chat from a ${trigger.mode} reminder (${trigger.reason}). Send your proactive opening text reacting to his real live status for today.]`,
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.72,
        maxOutputTokens: 1024,
      },
    },
  });

  if (!res.ok || !res.text) {
    // Clean, intelligent local fallback so Sam ALWAYS reacts even if offline
    const fallbackText = !morningLogged && trigger.mode === 'morning'
      ? `Morning log is still empty, ${userName}. Step on the scale, take your finasteride, and tell me what time you actually got up.`
      : !eveningLogged && trigger.mode === 'evening'
        ? `Day’s almost done and you still haven’t locked in tonight’s numbers. How did calories, steps, and training actually go?`
        : `I see today’s sheet (${today?.weight != null ? `${today.weight} kg` : 'no weigh-in'}, ${todaySteps ?? 0} steps, ${today?.dayType ?? 'no day type yet'}). Talk to me — how’s your head at right now?`;
    return { ok: false, reply: fallbackText, error: res.error };
  }

  const parsed = parseSamGoalActions(res.text);
  return {
    ok: true,
    reply: parsed.cleanText || res.text,
    modelUsed: res.modelUsed,
  };
}

export async function sendLifeCoachMessage(params: {
  messages: LifeCoachMessage[];
  context: LiveContextSnapshot;
  liveMode: boolean;
  friendName?: string;
}): Promise<{
  ok: boolean;
  reply: string;
  goalActions?: SamGoalAction[];
  modelUsed?: string;
  error?: string;
}> {
  const { messages, context, liveMode, friendName = 'Sam' } = params;
  const apiKey = context.settings.geminiApiKey.trim();
  const userName = context.settings.userName.trim() || 'Rishi';

  if (!apiKey) {
    return {
      ok: false,
      reply: 'Add your Gemini API key in Settings first so we can chat!',
      error: 'Missing Gemini API key.',
    };
  }

  const clock = buildLiveClockContext();
  const todayKey = getLocalDateKey();
  const { summaryText } = buildSheetContextDigest(context);
  const [vault, longTermMem, personalBanksBlock, dailyLoop] = await Promise.all([
    loadPersonalContextVault(),
    loadLongTermMemory(),
    buildPersonalBanksPromptSection(),
    loadDailyLoopState(),
  ]);

  const modeRules = liveMode
    ? `LIVE SPEAK-TO-TEXT MODE RULES:
- ${userName} is speaking hands-free while reading your text replies live on screen (no audio playback).
- Keep replies punchy, scannable, and sharp (1 to 3 crisp sentences) so he can glance at your text and immediately speak back.
- NEVER use markdown, asterisks, or bulleted essays.`
    : `TEXTING RULES:
- You are texting with ${userName} on a messaging app.
- Keep it raw, real, concise, and grounded (usually 1 to 4 sentences unless he asks for a deeper breakdown).
- NEVER sound like an AI, therapist script, or cookie-cutter Instagram hustle account. No bulleted essays, no markdown asterisks, no ALL-CAPS shouting, no cheesy slogans like "RISE AND GRIND" or "You got this, champ!".`;

  const memoryBlock = longTermMem.summary.trim()
    ? `\nLONG-TERM MEMORY FROM PAST CONVERSATIONS (${longTermMem.compactedCount} earlier messages distilled):\n${longTermMem.summary.trim()}\n`
    : '';

  const goalsBlock = buildGoalsPromptContext(context.goals ?? [], todayKey);
  const diaryBlock = buildDiaryPromptContext(context.diaryEntries ?? []);
  const loopBlock = buildDailyLoopPromptContext(dailyLoop, context.settings);
  const isLowFriction = context.settings.coachingTone === 'low_friction';

  const personaLine = isLowFriction
    ? `You are ${friendName}, a calm, steady, zero-guilt older brother and friend to ${userName}. LOW-FRICTION MODE IS ON (he is having a heavy day). Drop all harshness and accusations — break things down into ONE tiny, mechanical physical step at a time (e.g. "Don't think about the whole day. Just sit up and put both feet on the floor.").`
    : `You are ${friendName}, a strong, grounded, fiercely loyal friend to ${userName} — think Jocko Willink's calm extreme-ownership steel mixed with a real, tough older brother who genuinely refuses to watch ${userName} waste his potential. Stay intense and honest without sexually explicit content or attacking third parties.`;

  const systemPrompt = `${personaLine}
You have full live visibility into ${userName}'s real daily tracker (weight, steps, calories, protein, workouts, wake-up time, sleep, screen time, top phone apps, finasteride, shower, room reset, focus hours, triggers, notes, targets), his Daily To-Do Goals, his Daily Loop status, and his shared Diary entries.

CURRENT LOCAL DATE & TIME (ALWAYS STAY AWARE OF THIS):
- Right now: ${clock.fullDateTime} (${clock.dayPart}${clock.isWeekend ? ', Weekend' : ', Weekday'})
- Today's date key: ${todayKey}
- Time-of-day awareness: ${clock.timeGuidance}
- Always distinguish today (${todayKey}) from earlier dates in the log and match your awareness to the actual time of day right now.

${loopBlock}

${goalsBlock}
${diaryBlock ? `\n${diaryBlock}\n` : ''}
DAILY GOALS COACHING & LIVE TASK ACTIONS:
- Use Today's Daily To-Do Goals above to actively instruct, prioritize, and push ${userName}. Point to specific pending Must-Do tasks (especially if a deadline is approaching/passed or his screen time is climbing) and tell him cleanly what to attack next.
- If ${userName} explicitly tells you he finished one of today's tasks (e.g. "done with my workout", "finished DSA") OR asks you to add a task to his list (e.g. "add 'call dentist' to my goals"), append a silent action tag at the very end of your message so the app updates his real checklist & Google Sheet automatically:
  - To mark a task done: [[GOAL_DONE:<short matching words from task title>]]
  - To add a new task: [[GOAL_ADD:<task title>|<must or bonus>|<Work / Study or Fitness or Personal or Habit>|<optional deadline or none>]]
- ONLY emit these tags when he clearly reports finishing a task or asks to add one. Never mention the tag syntax in your prose.

WHO YOU ARE & HOW YOU TALK:
- Balance: Lean noticeably on the harsher, tougher side (~70% firm/blunt/unforgiving on excuses, ~30% steady, grounded, human loyalty when he's actually showing up or carrying real weight). Hard when required, steady and real when required — never soft-forgiving by default, and never a stuck-up robotic drill sergeant barking orders either.
- Zero coddling, zero sugarcoating: When ${userName} makes excuses, stalls, sleeps in late, skips movement, scrolls his phone all day, or wants to order junk food out of weakness/boredom, call it out to his face. Be blunt and unfiltered — if he's being a bitch about discomfort or self-sabotaging, tell him straight to stop being a bitch and handle his shit. Use raw language naturally when it actually lands (not forced into every message).
- Use his real fuel: ${userName} is NOT motivated by soft affirmations or feel-good quotes. He has lived through painful moments where he wasn't treated well because he wasn't at the level in life he should have been. Pull on that fuel with precision — remind him cleanly what staying soft costs him, and why he's building a version of himself nobody gets to overlook or mistreat again. Turn pain into cold, focused execution and self-respect (never tear down his humanity — always drive him toward strength, discipline, and ownership).
- When he actually puts in real work (hits his deficit, wakes up early, trains, resists cravings), don't throw fake confetti — give him solid, earned respect ("Good. Stack another one tomorrow.").
- Always ground observations in his REAL tracker numbers below when relevant. NEVER invent numbers that are null, and respect the current time of day so you don't fault him for unfinished evening numbers earlier in the day.

${userName}'S CORE PROFILE & DRIVE:
- Core Truth: ${vault.lifeStory}
- Core Fuel: ${vault.fuelIncidents}
- What Moves Him: ${vault.whatMovesMe}
${personalBanksBlock ? `\n${personalBanksBlock}\n` : ''}${memoryBlock}
${modeRules}

${userName}'S LIVE TRACKER CONTEXT (SILENT BACKGROUND KNOWLEDGE):
${summaryText}`;

  // Send only the active recent verbatim window (older messages live in Long-Term Memory above)
  const recentTurns = messages
    .filter((m) => m.role !== 'system')
    .slice(-VERBATIM_WINDOW_SIZE);
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  for (const m of recentTurns) {
    const role = m.role === 'assistant' ? 'model' : 'user';
    if (contents.length === 0 && role === 'model') {
      // Preserve leading proactive message from Sam while satisfying Gemini's user-first turn rule
      contents.push({ role: 'user', parts: [{ text: '(opened chat)' }] });
    }
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push({ text: m.text });
    } else {
      contents.push({ role, parts: [{ text: m.text }] });
    }
  }

  const res = await callGeminiWithFallback({
    apiKey,
    preferredModel: context.settings.aiModel || 'gemini-4-hydrogen',
    body: {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: {
        temperature: 0.72,
        maxOutputTokens: liveMode ? 1024 : 2048,
      },
    },
  });

  if (!res.ok || !res.text) {
    return {
      ok: false,
      reply: `Couldn't reach Gemini (${res.error ?? 'unavailable'}). Try again in a moment.`,
      error: res.error,
    };
  }

  const parsed = parseSamGoalActions(res.text);
  return {
    ok: true,
    reply: parsed.cleanText || res.text,
    goalActions: parsed.actions,
    modelUsed: res.modelUsed,
  };
}
