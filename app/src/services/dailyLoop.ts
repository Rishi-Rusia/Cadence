import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AppSettings,
  DailyEntry,
  DailyLoopState,
  DayPhase,
  LaundryState,
  MorningLaunchpadState,
  RoomResetState,
  WakeCheckState,
} from '../types/fitness';
import { getLocalDateKey, getSortedEntries } from './storage';
import { parseWakeUpTimeToMinutes } from './screenTime';

const DAILY_LOOP_KEY = '@fitness2027/daily_loop_state_v1';

export function createEmptyLaunchpad(dateKey: string = getLocalDateKey()): MorningLaunchpadState {
  return {
    date: dateKey,
    brushShower: false,
    freshClothes: false,
    makeBed: false,
    leftForOffice: false,
    lowBatteryMode: false,
    lowBatteryRinse: false,
    lowBatteryWeight: false,
    showerStartedAt: null,
    completedAt: null,
  };
}

export function createEmptyRoomReset(dateKey: string = getLocalDateKey()): RoomResetState {
  return {
    date: dateKey,
    trash: false,
    hamper: false,
    deskClear: false,
    completedAt: null,
  };
}

export function createEmptyWakeCheck(dateKey: string = getLocalDateKey()): WakeCheckState {
  return {
    date: dateKey,
    step1Confirmed: false,
    step2Confirmed: false,
  };
}

export function createDefaultLaundry(): LaundryState {
  return {
    lastWashedDate: null,
    machineStartedAt: null,
    cycleMinutes: 75,
    historyDates: [],
  };
}

export function createDefaultDailyLoop(dateKey: string = getLocalDateKey()): DailyLoopState {
  return {
    launchpad: createEmptyLaunchpad(dateKey),
    roomReset: createEmptyRoomReset(dateKey),
    laundry: createDefaultLaundry(),
    wakeCheck: createEmptyWakeCheck(dateKey),
  };
}

export async function loadDailyLoopState(
  todayKey: string = getLocalDateKey()
): Promise<DailyLoopState> {
  try {
    const raw = await AsyncStorage.getItem(DAILY_LOOP_KEY);
    if (!raw) return createDefaultDailyLoop(todayKey);
    const parsed = JSON.parse(raw) as Partial<DailyLoopState>;
    const launchpad =
      parsed.launchpad && parsed.launchpad.date === todayKey
        ? { ...createEmptyLaunchpad(todayKey), ...parsed.launchpad }
        : createEmptyLaunchpad(todayKey);
    const roomReset =
      parsed.roomReset && parsed.roomReset.date === todayKey
        ? { ...createEmptyRoomReset(todayKey), ...parsed.roomReset }
        : createEmptyRoomReset(todayKey);
    const wakeCheck =
      parsed.wakeCheck && parsed.wakeCheck.date === todayKey
        ? { ...createEmptyWakeCheck(todayKey), ...parsed.wakeCheck }
        : createEmptyWakeCheck(todayKey);
    const laundry: LaundryState = parsed.laundry
      ? {
          ...createDefaultLaundry(),
          ...parsed.laundry,
          historyDates: Array.isArray(parsed.laundry.historyDates)
            ? parsed.laundry.historyDates
            : [],
        }
      : createDefaultLaundry();
    return { launchpad, roomReset, laundry, wakeCheck };
  } catch {
    return createDefaultDailyLoop(todayKey);
  }
}

export async function saveDailyLoopState(state: DailyLoopState): Promise<void> {
  try {
    await AsyncStorage.setItem(DAILY_LOOP_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

export function getLaunchpadProgress(lp: MorningLaunchpadState): {
  done: number;
  total: number;
  complete: boolean;
  isLowBattery: boolean;
} {
  if (lp.lowBatteryMode) {
    const done = (lp.lowBatteryRinse ? 1 : 0) + (lp.lowBatteryWeight ? 1 : 0);
    return { done, total: 2, complete: done >= 2, isLowBattery: true };
  }
  const done =
    (lp.brushShower ? 1 : 0) +
    (lp.freshClothes ? 1 : 0) +
    (lp.makeBed ? 1 : 0) +
    (lp.leftForOffice ? 1 : 0);
  return { done, total: 4, complete: done >= 4, isLowBattery: false };
}

export function isRoomResetComplete(rr: RoomResetState): boolean {
  return rr.trash && rr.hamper && rr.deskClear;
}

export function getRoomResetCount(rr: RoomResetState): number {
  return (rr.trash ? 1 : 0) + (rr.hamper ? 1 : 0) + (rr.deskClear ? 1 : 0);
}

export function getDaysSinceLaundry(
  laundry: LaundryState,
  todayKey: string = getLocalDateKey()
): number | null {
  if (!laundry.lastWashedDate) return null;
  const [ty, tm, td] = todayKey.split('-').map(Number);
  const [ly, lm, ld] = laundry.lastWashedDate.split('-').map(Number);
  const today = new Date(ty, (tm || 1) - 1, td || 1);
  const last = new Date(ly, (lm || 1) - 1, ld || 1);
  const diff = Math.round((today.getTime() - last.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(0, diff);
}

export function getLaundryStatus(
  laundry: LaundryState,
  intervalDays: number = 4,
  todayKey: string = getLocalDateKey()
): {
  daysAgo: number | null;
  level: 'calm' | 'amber' | 'red';
  label: string;
  isDue: boolean;
} {
  const daysAgo = getDaysSinceLaundry(laundry, todayKey);
  if (daysAgo === null) {
    return { daysAgo: null, level: 'amber', label: 'Not logged yet', isDue: false };
  }
  if (daysAgo >= intervalDays + 2) {
    return { daysAgo, level: 'red', label: `${daysAgo}d ago · Overdue`, isDue: true };
  }
  if (daysAgo >= intervalDays) {
    return { daysAgo, level: 'amber', label: `${daysAgo}d ago · Due tonight`, isDue: true };
  }
  if (daysAgo === 0) {
    return { daysAgo: 0, level: 'calm', label: 'Washed today', isDue: false };
  }
  return {
    daysAgo,
    level: 'calm',
    label: `${daysAgo}d ago`,
    isDue: false,
  };
}

export function getWasherRemainingSeconds(laundry: LaundryState, nowMs: number = Date.now()): number {
  if (!laundry.machineStartedAt) return 0;
  const endMs = laundry.machineStartedAt + (laundry.cycleMinutes || 75) * 60 * 1000;
  return Math.max(0, Math.ceil((endMs - nowMs) / 1000));
}

export function getMinutesUntilBedtime(
  settings: AppSettings,
  now: Date = new Date()
): { minutes: number; isInNightLockdown: boolean; label: string } {
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const bedMin = (settings.bedtimeHour ?? 0) * 60 + (settings.bedtimeMinute ?? 30);
  const wakeMin = (settings.morningHour ?? 9) * 60 + (settings.morningMinute ?? 0);

  // Determine whether we are currently inside [bedMin, wakeMin) wrapping past midnight
  let inNight = false;
  if (bedMin < wakeMin) {
    // e.g. 00:30 to 09:00
    inNight = nowMin >= bedMin && nowMin < wakeMin;
  } else {
    // e.g. 23:00 to 09:00
    inNight = nowMin >= bedMin || nowMin < wakeMin;
  }

  let diff = bedMin - nowMin;
  if (diff < 0) diff += 24 * 60;

  if (inNight) {
    return { minutes: 0, isInNightLockdown: true, label: 'Bedtime lockdown active' };
  }
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  const label = h > 0 ? `${h}h ${m}m to cutoff` : `${m}m to cutoff`;
  return { minutes: diff, isInNightLockdown: false, label };
}

export function getCurrentDayPhase(
  launchpad: MorningLaunchpadState,
  settings: AppSettings,
  now: Date = new Date()
): DayPhase {
  const hour = now.getHours();
  const bedInfo = getMinutesUntilBedtime(settings, now);
  if (bedInfo.isInNightLockdown) return 'evening';
  const lpDone = getLaunchpadProgress(launchpad).complete;
  if (hour >= 19 || hour < (settings.morningHour ?? 9) - 2) return 'evening';
  if (!lpDone && hour < 14) return 'morning';
  if (hour < 19) return 'work';
  return 'evening';
}

/**
 * Full Loop Streak: counts consecutive days with Shower + Room Reset (or Full/Low-Battery loop).
 * Also returns separate half-win (Low-Battery) count for today.
 */
export function calculateLoopStreak(
  entries: Record<string, DailyEntry>,
  todayLoop?: DailyLoopState
): { fullStreak: number; totalLoopWins: number; todayStatus: 'full' | 'low_battery' | 'open' } {
  const todayKey = getLocalDateKey();
  const isDayFull = (key: string): boolean => {
    const e = entries[key];
    if (key === todayKey && todayLoop) {
      const lp = getLaunchpadProgress(todayLoop.launchpad);
      if (!lp.isLowBattery && lp.complete && isRoomResetComplete(todayLoop.roomReset)) return true;
      if (e?.shower && e?.roomReset) return true;
    }
    return Boolean(e && (e.loopStatus === 'full' || (e.shower && e.roomReset)));
  };

  const isDayLow = (key: string): boolean => {
    const e = entries[key];
    if (key === todayKey && todayLoop) {
      const lp = getLaunchpadProgress(todayLoop.launchpad);
      if (lp.isLowBattery && lp.complete) return true;
    }
    return Boolean(e && e.loopStatus === 'low_battery');
  };

  const todayStatus: 'full' | 'low_battery' | 'open' = isDayFull(todayKey)
    ? 'full'
    : isDayLow(todayKey)
      ? 'low_battery'
      : 'open';

  let streak = 0;
  const cursor = new Date();
  if (todayStatus === 'open') {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (true) {
    const k = getLocalDateKey(cursor);
    if (isDayFull(k) || isDayLow(k)) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }

  let totalLoopWins = 0;
  for (const e of Object.values(entries)) {
    if (e.loopStatus === 'full' || e.loopStatus === 'low_battery' || (e.shower && e.roomReset)) {
      totalLoopWins += 1;
    }
  }

  return { fullStreak: streak, totalLoopWins, todayStatus };
}

export interface CorrelationInsight {
  id: string;
  title: string;
  headline: string;
  detail: string;
  tone: 'positive' | 'neutral' | 'warn';
  icon: string;
}

export function computeCorrelationInsights(
  entries: Record<string, DailyEntry>
): CorrelationInsight[] {
  const sorted = getSortedEntries(entries);
  const insights: CorrelationInsight[] = [];

  // 1. Shower vs Screen Time
  const showerScreen = sorted
    .filter((e) => e.shower === true && typeof e.screenTime === 'number')
    .map((e) => e.screenTime as number);
  const noShowerScreen = sorted
    .filter((e) => e.shower === false && typeof e.screenTime === 'number')
    .map((e) => e.screenTime as number);

  if (showerScreen.length >= 2 && noShowerScreen.length >= 2) {
    const avgYes = showerScreen.reduce((a, b) => a + b, 0) / showerScreen.length;
    const avgNo = noShowerScreen.reduce((a, b) => a + b, 0) / noShowerScreen.length;
    const diff = Number((avgNo - avgYes).toFixed(1));
    insights.push({
      id: 'shower-screen',
      title: 'Shower → Screen Time',
      headline:
        diff > 0.2
          ? `${avgYes.toFixed(1)}h vs ${avgNo.toFixed(1)}h`
          : `${avgYes.toFixed(1)}h avg on shower days`,
      detail:
        diff > 0.2
          ? `You averaged ${diff}h less screen time on days you showered (${showerScreen.length}d vs ${noShowerScreen.length}d).`
          : `Similar screen time across ${showerScreen.length} shower days and ${noShowerScreen.length} skipped days.`,
      tone: diff > 0.2 ? 'positive' : 'neutral',
      icon: 'water-outline',
    });
  }

  // 2. Wake-Up (before 9:30 AM) vs Screen Time
  const earlyScreen: number[] = [];
  const lateScreen: number[] = [];
  for (const e of sorted) {
    if (!e.wakeUpTime || typeof e.screenTime !== 'number') continue;
    const mins = parseWakeUpTimeToMinutes(e.wakeUpTime);
    if (mins == null) continue;
    if (mins <= 9 * 60 + 30) earlyScreen.push(e.screenTime);
    else lateScreen.push(e.screenTime);
  }
  if (earlyScreen.length >= 2 && lateScreen.length >= 2) {
    const avgE = earlyScreen.reduce((a, b) => a + b, 0) / earlyScreen.length;
    const avgL = lateScreen.reduce((a, b) => a + b, 0) / lateScreen.length;
    const diff = Number((avgL - avgE).toFixed(1));
    insights.push({
      id: 'wake-screen',
      title: 'On-Time Wake → Screen Time',
      headline: `${avgE.toFixed(1)}h vs ${avgL.toFixed(1)}h`,
      detail:
        diff > 0.2
          ? `Waking by 9:30 AM saved ${diff}h/day of scrolling compared to later mornings.`
          : `Tracked across ${earlyScreen.length} on-time and ${lateScreen.length} late mornings.`,
      tone: diff > 0.2 ? 'positive' : 'neutral',
      icon: 'alarm-outline',
    });
  }

  // 3. Shower days vs Focus Hours
  const showerFocus = sorted
    .filter((e) => e.shower === true && typeof e.focusHours === 'number' && e.focusHours > 0)
    .map((e) => e.focusHours as number);
  if (showerFocus.length >= 2) {
    const avgF = showerFocus.reduce((a, b) => a + b, 0) / showerFocus.length;
    insights.push({
      id: 'shower-focus',
      title: 'Shower → Deep Work',
      headline: `${avgF.toFixed(1)}h avg focus`,
      detail: `Logged across ${showerFocus.length} days where you knocked out your morning shower.`,
      tone: 'positive',
      icon: 'flash-outline',
    });
  }

  // 4. Room Reset adherence last 7 days
  const last7 = sorted.slice(0, 7);
  const resetCount = last7.filter((e) => e.roomReset === true).length;
  const showerCount = last7.filter((e) => e.shower === true).length;
  if (resetCount > 0 || showerCount > 0) {
    insights.push({
      id: 'loop-7d',
      title: 'Last 7 Days Rhythm',
      headline: `${showerCount}/7 showers · ${resetCount}/7 resets`,
      detail:
        showerCount >= 5 && resetCount >= 5
          ? 'Strong consistency — your baseline loop is sticking.'
          : 'Keep stacking small daily wins to lock in the autopilot loop.',
      tone: showerCount >= 5 ? 'positive' : 'neutral',
      icon: 'repeat-outline',
    });
  }

  return insights;
}

export function buildDailyLoopPromptContext(
  loop: DailyLoopState,
  settings: AppSettings
): string {
  const lp = getLaunchpadProgress(loop.launchpad);
  const rrCount = getRoomResetCount(loop.roomReset);
  const laundry = getLaundryStatus(loop.laundry, settings.laundryIntervalDays || 4);
  const bed = getMinutesUntilBedtime(settings);
  const lpItems = loop.launchpad.lowBatteryMode
    ? `Low-Battery Mode (${lp.done}/2: rinse=${loop.launchpad.lowBatteryRinse ? 'yes' : 'no'}, weight=${loop.launchpad.lowBatteryWeight ? 'yes' : 'no'})`
    : `${lp.done}/4 (brush&shower=${loop.launchpad.brushShower ? 'yes' : 'no'}, freshClothes=${loop.launchpad.freshClothes ? 'yes' : 'no'}, makeBed=${loop.launchpad.makeBed ? 'yes' : 'no'}, leftOffice=${loop.launchpad.leftForOffice ? 'yes' : 'no'})`;

  return [
    `DAILY LOOP STATUS:`,
    `- Coaching Tone Mode: ${settings.coachingTone === 'low_friction' ? 'LOW-FRICTION (heavy day — keep replies calm, steady, mechanical, one tiny step at a time)' : 'HARD MODE (blunt, intense, zero-excuse accountability)'}`,
    `- Morning Launchpad: ${lpItems}`,
    `- Evening 5-Min Room Reset: ${rrCount}/3`,
    `- Laundry: ${laundry.label}`,
    `- Bedtime Cutoff: ${String(settings.bedtimeHour).padStart(2, '0')}:${String(settings.bedtimeMinute).padStart(2, '0')} (${bed.label})`,
  ].join('\n');
}
