import * as Notifications from 'expo-notifications';
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import {
  AppSettings,
  CheckInMode,
  DEFAULT_CUSTOM_REMINDERS,
  DailyEntry,
  DailyGoalItem,
  DailyLoopState,
} from '../types/fitness';
import { Palette } from '../theme/colors';
import { loadLifeStoryBank, loadPhraseBank, TriggerPhraseCard } from './memoryBanks';
import { pickReminderPhrase, pickShameDismissLabel } from './reminderCopy';
import { getLaunchpadProgress } from './dailyLoop';
import { loadTechSprint } from './techSprint';
import { getLocalDateKey } from './storage';
import {
  EnforcerPingItem,
  cancelAllEnforcerNotificationsSafe,
  scheduleEnforcerNotificationsSafe,
  syncEnforcementStateSafe,
} from './appBlocker';

const CHANNEL_ID = 'fitness-daily-reminders';
const NAG_CHANNEL_ID = 'fitness-persistent-nags';

export interface IncomingCallPayload {
  mode: 'morning' | 'evening';
  callerName: string;
  autoAnswer?: boolean;
}

interface NativeCheckInCallModule {
  startCallAlarm?: (
    mode: string,
    callerName: string,
    userName: string
  ) => Promise<boolean>;
  stopCallAlarm?: () => Promise<boolean>;
  scheduleIncomingCall: (
    mode: string,
    triggerAtMillis: number,
    callerName: string
  ) => Promise<boolean>;
  cancelIncomingCall: (mode: string) => Promise<boolean>;
  triggerIncomingCallSoon: (
    mode: string,
    delaySeconds: number,
    callerName: string
  ) => Promise<boolean>;
  dismissCallNotification: (mode: string) => Promise<boolean>;
  consumePendingIncomingCall: () => Promise<IncomingCallPayload | null>;
  openFullScreenIntentSettings: () => Promise<boolean>;
}

function getNativeCallModule(): NativeCheckInCallModule | null {
  if (Platform.OS !== 'android') return null;
  const mod = (NativeModules as { CheckInCallModule?: NativeCheckInCallModule })
    .CheckInCallModule;
  if (mod && typeof mod.scheduleIncomingCall === 'function') {
    return mod;
  }
  return null;
}

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function configureNotificationChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Daily Fitness Check-Ins',
    description: 'Morning weigh-in & evening wrap-up reminders',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 200, 120, 200],
    lightColor: Palette.teal,
  });
  await Notifications.setNotificationChannelAsync(NAG_CHANNEL_ID, {
    name: 'Persistent Check-In Follow-Ups',
    description: 'Repeating reminders until your morning or evening check-in is logged',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 350, 180, 350],
    lightColor: Palette.terracotta,
  });
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  await configureNotificationChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.status === 'granted') return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.status === 'granted';
}

function getMorningNagCopy(
  index: number,
  settings: AppSettings,
  callerName: string,
  phraseBank: TriggerPhraseCard[],
  longTermGoals: string
): { title: string; body: string } {
  const name = settings.userName.trim() || 'Rishi';
  const tone = settings.coachingTone ?? 'hard';
  if (tone === 'low_friction') {
    const picked = pickReminderPhrase({ tag: 'Late Wake-Up', tone, seed: index + 1 });
    return {
      title: index === 0 ? `Easy start, ${name}` : `${callerName}: One tiny step`,
      body: picked.text,
    };
  }
  const picked = pickReminderPhrase({
    tag: index === 0 ? 'Late Wake-Up' : index % 2 === 1 ? 'Phone / Scrolling' : 'Lazy / Excuses',
    tone: 'hard',
    phraseBank,
    longTermGoals,
    seed: new Date().getDate() + index,
  });
  const titles = [
    `${callerName}: Up & moving, ${name}`,
    `Morning Launchpad overdue`,
    `Don’t waste the first hour, ${name}`,
    `Last ping before ${callerName} calls`,
  ];
  return {
    title: titles[Math.min(index, titles.length - 1)],
    body: picked.text,
  };
}

function getEveningNagCopy(
  index: number,
  settings: AppSettings,
  callerName: string,
  phraseBank: TriggerPhraseCard[],
  longTermGoals: string
): { title: string; body: string } {
  const name = settings.userName.trim() || 'Rishi';
  const tone = settings.coachingTone ?? 'hard';
  if (tone === 'low_friction') {
    const picked = pickReminderPhrase({ tag: 'Anytime', tone, seed: index + 5 });
    return {
      title: `Quick wrap-up, ${name}`,
      body: picked.text,
    };
  }
  const picked = pickReminderPhrase({
    tag: index % 2 === 0 ? 'Anytime' : 'Lazy / Excuses',
    tone: 'hard',
    phraseBank,
    longTermGoals,
    seed: new Date().getDate() + index + 10,
  });
  const titles = [
    `Wrap up today, ${name}`,
    `${callerName}: Still haven’t logged tonight`,
    `Evening check-in overdue`,
    `Last nudge before ${callerName} calls`,
  ];
  return {
    title: titles[Math.min(index, titles.length - 1)],
    body: picked.text,
  };
}

function getDateOffsetAt(dayOffset: number, hour: number, minute: number): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, hour, minute, 0, 0);
}

function getTodayDateAt(hour: number, minute: number): Date {
  return getDateOffsetAt(0, hour, minute);
}

/**
 * Smart persistent reminder engine:
 * - Schedules recurring daily Morning & Evening reminders
 * - When persistentNagEnabled is ON, queues escalating follow-up notifications for TODAY
 *   if that check-in hasn't been completed yet (and cancels them immediately once completed!)
 * - When missedCallEnabled is ON, schedules a native Android Full-Screen Intent incoming call
 *   from your friend after `missedCallDelayMinutes` if still unlogged (and cancels once logged!)
 */
export async function syncPersistentReminders(
  settings: AppSettings,
  todayEntry?: DailyEntry,
  callerName: string = 'Sam',
  dailyLoop?: DailyLoopState,
  todayGoals?: DailyGoalItem[]
): Promise<{
  granted: boolean;
  scheduledCount: number;
  activeNagsCount: number;
  callScheduledFor: string[];
}> {
  const nativeCall = getNativeCallModule();
  // Require real logged data — clicking through blank steps NEVER silences reminders or calls
  const morningDone = Boolean(
    todayEntry?.morningCompleted &&
      todayEntry?.wakeUpTime &&
      todayEntry?.weight != null &&
      todayEntry?.finasteride != null &&
      todayEntry?.sleep != null
  );
  const eveningDone = Boolean(
    todayEntry?.eveningCompleted &&
      todayEntry?.steps != null &&
      todayEntry?.workout != null &&
      todayEntry?.calories != null &&
      todayEntry?.protein != null &&
      todayEntry?.dayType != null
  );
  const launchpadDone = dailyLoop ? getLaunchpadProgress(dailyLoop.launchpad).complete : morningDone;
  const pendingMustCount = Array.isArray(todayGoals)
    ? todayGoals.filter((g) => !g.done && g.priority === 'must').length
    : 0;
  const todayStudyMins =
    typeof todayEntry?.studyMinutes === 'number'
      ? todayEntry.studyMinutes
      : typeof todayEntry?.focusHours === 'number'
        ? Math.round(todayEntry.focusHours * 60)
        : 0;

  const activeSprint = await loadTechSprint().catch(() => null);
  const hasActiveSprint = Boolean(activeSprint && activeSprint.tasks.length > 0);

  // Always push live real-data completion state & enforcement config to native Android SharedPreferences
  // so AppBlockerMonitorService & CheckInCallReceiver enforce automatically even if Cadence isn't opened!
  const callDelayMins = Math.max(15, settings.missedCallDelayMinutes || 20);
  await syncEnforcementStateSafe({
    todayDateKey: getLocalDateKey(),
    overdueLockEnabled: settings.overdueLockEnabled !== false,
    overdueLockScope: settings.overdueLockScope === 'total_phone' ? 'total_phone' : 'blocked',
    morningDeadlineMin: settings.morningHour * 60 + settings.morningMinute + callDelayMins,
    eveningDeadlineMin: settings.eveningHour * 60 + settings.eveningMinute + callDelayMins,
    morningDoneToday: morningDone,
    launchpadDoneToday: launchpadDone,
    eveningDoneToday: eveningDone,
    taskLockEnabled: settings.taskOverdueLockEnabled !== false,
    taskLockHour: settings.taskLockHour ?? 18,
    pendingMustCount,
    todayStudyMins,
    hasActiveSprint,
    repeatCallIntervalMin: settings.repeatCallIntervalMinutes ?? 20,
    maxCallSnoozes: settings.maxCallSnoozes ?? 2,
    strikePenaltyThreshold: settings.strikePenaltyThreshold ?? 3,
    callerName,
    userName: settings.userName || 'Rishi',
    missedCallEnabled: settings.missedCallEnabled,
    morningReminderEnabled: settings.morningReminderEnabled,
    eveningReminderEnabled: settings.eveningReminderEnabled,
  });

  // Always cancel native call alarms for completed check-ins (or disabled modes)
  if (nativeCall) {
    if (!settings.morningReminderEnabled || !settings.missedCallEnabled || morningDone) {
      await nativeCall.cancelIncomingCall('morning');
    }
    if (!settings.eveningReminderEnabled || !settings.missedCallEnabled || eveningDone) {
      await nativeCall.cancelIncomingCall('evening');
    }
  }

  const granted = await ensureNotificationPermission();
  if (!granted) {
    return {
      granted: false,
      scheduledCount: 0,
      activeNagsCount: 0,
      callScheduledFor: [],
    };
  }

  await Notifications.cancelAllScheduledNotificationsAsync();
  const useNativeEnforcer =
    Platform.OS === 'android' && settings.unswipeableNotificationsEnabled !== false;
  if (!useNativeEnforcer) {
    await cancelAllEnforcerNotificationsSafe();
  }
  const enforcerPings: EnforcerPingItem[] = [];
  let nextSlotId = 51001;

  const [phraseBank, storyBank] = await Promise.all([
    loadPhraseBank().catch(() => [] as TriggerPhraseCard[]),
    loadLifeStoryBank().catch(() => null),
  ]);
  const longTermGoals = storyBank?.longTermGoals ?? '';
  let scheduledCount = 0;
  let activeNagsCount = 0;
  const callScheduledFor: string[] = [];

  const now = Date.now();
  const intervalMs = Math.max(10, settings.nagIntervalMinutes || 10) * 60 * 1000;
  const maxNags = Math.max(1, Math.min(6, settings.nagMaxCount || 4));
  const callDelayMs = callDelayMins * 60 * 1000;
  const repeatCallMs = Math.max(10, settings.repeatCallIntervalMinutes ?? 20) * 60 * 1000;
  const endOfDayCutoff = getTodayDateAt(23, 55).getTime();

  // 1. Morning reminder (rolling 3-day exact DATE schedule — SKIPS today if morningDone === true!)
  if (settings.morningReminderEnabled) {
    const startOffset = morningDone ? 1 : 0;
    for (let d = startOffset; d <= 2; d++) {
      const fireDate = getDateOffsetAt(d, settings.morningHour, settings.morningMinute);
      if (fireDate.getTime() > now + 15_000) {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'Good morning — 15-sec check-in',
            body: 'Tap to log Wake-Up, Weight, Finasteride, Sleep & Today’s Goals.',
            data: { mode: 'morning' as CheckInMode },
            sound: true,
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: fireDate,
            channelId: Platform.OS === 'android' ? CHANNEL_ID : undefined,
          },
        });
        scheduledCount += 1;
      }
    }

    if (!morningDone) {
      const baseMs = getTodayDateAt(settings.morningHour, settings.morningMinute).getTime();
      if (settings.persistentNagEnabled) {
        for (let i = 1; i <= maxNags; i++) {
          const fireAt = baseMs + i * intervalMs;
          if (fireAt > now + 15_000 && fireAt <= endOfDayCutoff) {
            const copy = getMorningNagCopy(i - 1, settings, callerName, phraseBank, longTermGoals);
            if (useNativeEnforcer) {
              enforcerPings.push({
                slotId: nextSlotId++,
                triggerAtMs: fireAt,
                title: copy.title,
                body: copy.body,
                target: 'morning',
                shameLabel: pickShameDismissLabel(i + new Date().getDate()),
                requireNotDone: 'morning',
              });
            } else {
              await Notifications.scheduleNotificationAsync({
                content: {
                  title: copy.title,
                  body: copy.body,
                  data: { mode: 'morning' as CheckInMode, nagStep: i },
                  sound: true,
                },
                trigger: {
                  type: Notifications.SchedulableTriggerInputTypes.DATE,
                  date: new Date(fireAt),
                  channelId: Platform.OS === 'android' ? NAG_CHANNEL_ID : undefined,
                },
              });
            }
            activeNagsCount += 1;
          }
        }
      }

      if (settings.missedCallEnabled && nativeCall) {
        const firstCallAt = baseMs + callDelayMs;
        // If morning deadline already passed and STILL unlogged, arm the next repeating call instead of giving up!
        const callAt = firstCallAt > now + 15_000 ? firstCallAt : now + repeatCallMs;
        if (callAt <= endOfDayCutoff) {
          await nativeCall.scheduleIncomingCall('morning', callAt, callerName);
          callScheduledFor.push('morning');
        }
      }
    }
  }

  // 2. Evening reminder (rolling 3-day exact DATE schedule — SKIPS today if eveningDone === true!)
  if (settings.eveningReminderEnabled) {
    const startOffset = eveningDone ? 1 : 0;
    for (let d = startOffset; d <= 2; d++) {
      const fireDate = getDateOffsetAt(d, settings.eveningHour, settings.eveningMinute);
      if (fireDate.getTime() > now + 15_000) {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'Evening wrap-up — lock in today',
            body: 'Tap to log Steps, Workout, Calories & Mood → syncs to Sheets.',
            data: { mode: 'evening' as CheckInMode },
            sound: true,
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: fireDate,
            channelId: Platform.OS === 'android' ? CHANNEL_ID : undefined,
          },
        });
        scheduledCount += 1;
      }
    }

    if (!eveningDone) {
      const baseMs = getTodayDateAt(settings.eveningHour, settings.eveningMinute).getTime();
      if (settings.persistentNagEnabled) {
        for (let i = 1; i <= maxNags; i++) {
          const fireAt = baseMs + i * intervalMs;
          if (fireAt > now + 15_000 && fireAt <= endOfDayCutoff) {
            const copy = getEveningNagCopy(i - 1, settings, callerName, phraseBank, longTermGoals);
            if (useNativeEnforcer) {
              enforcerPings.push({
                slotId: nextSlotId++,
                triggerAtMs: fireAt,
                title: copy.title,
                body: copy.body,
                target: 'evening',
                shameLabel: pickShameDismissLabel(i + 7 + new Date().getDate()),
                requireNotDone: 'evening',
              });
            } else {
              await Notifications.scheduleNotificationAsync({
                content: {
                  title: copy.title,
                  body: copy.body,
                  data: { mode: 'evening' as CheckInMode, nagStep: i },
                  sound: true,
                },
                trigger: {
                  type: Notifications.SchedulableTriggerInputTypes.DATE,
                  date: new Date(fireAt),
                  channelId: Platform.OS === 'android' ? NAG_CHANNEL_ID : undefined,
                },
              });
            }
            activeNagsCount += 1;
          }
        }
      }

      if (settings.missedCallEnabled && nativeCall) {
        const firstCallAt = baseMs + callDelayMs;
        const callAt = firstCallAt > now + 15_000 ? firstCallAt : now + repeatCallMs;
        if (callAt <= endOfDayCutoff) {
          await nativeCall.scheduleIncomingCall('evening', callAt, callerName);
          callScheduledFor.push('evening');
        }
      }
    }
  }

  // 3. Anti-Relapse Wake-Check (T+10m & T+25m 1-tap confirmation, only when Launchpad not done)
  if (settings.wakeCheckEnabled && settings.morningReminderEnabled && !launchpadDone) {
    const baseMs = getTodayDateAt(settings.morningHour, settings.morningMinute).getTime();
    const checks: { step: 1 | 2; offsetMin: number }[] = [
      { step: 1, offsetMin: 10 },
      { step: 2, offsetMin: 25 },
    ];
    for (const c of checks) {
      const alreadyDone =
        (c.step === 1 && dailyLoop?.wakeCheck.step1Confirmed) ||
        (c.step === 2 && dailyLoop?.wakeCheck.step2Confirmed);
      if (alreadyDone) continue;
      const fireAt = baseMs + c.offsetMin * 60 * 1000;
      if (fireAt > now + 15_000 && fireAt <= endOfDayCutoff) {
        const line = pickReminderPhrase({
          tag: 'Late Wake-Up',
          tone: settings.coachingTone ?? 'hard',
          phraseBank,
          longTermGoals,
          seed: c.step + new Date().getDate(),
        });
        await Notifications.scheduleNotificationAsync({
          content: {
            title: `Wake-Check ${c.step}/2 — Still awake?`,
            body: `${line.text} Tap once to confirm.`,
            data: { wakeCheckStep: c.step },
            sound: true,
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: new Date(fireAt),
            channelId: Platform.OS === 'android' ? NAG_CHANNEL_ID : undefined,
          },
        });
        scheduledCount += 1;
      }
    }
  }

  // 4. Bedtime Runway (T-45m, T-15m, T-0m Night Lockdown)
  if (settings.bedtimeLockdownEnabled) {
    const cutoffStr = formatTime12h(settings.bedtimeHour, settings.bedtimeMinute);
    let bedDate = getTodayDateAt(settings.bedtimeHour, settings.bedtimeMinute);
    if (bedDate.getTime() <= now - 10 * 60 * 1000) {
      bedDate = getDateOffsetAt(1, settings.bedtimeHour, settings.bedtimeMinute);
    }
    const steps = [
      { offsetMin: -45, title: `45 min until ${cutoffStr} cutoff`, body: 'Start wrapping up Discord, YouTube, and open tabs.' },
      { offsetMin: -15, title: `15 min until bedtime lockdown`, body: 'Plug your phone in away from bed & set out tomorrow’s clothes.' },
      { offsetMin: 0, title: `Night Lockdown Active (${cutoffStr})`, body: 'Distracting apps are paused until morning. Protect tomorrow’s 9 AM.' },
    ];
    for (const s of steps) {
      const fireAt = bedDate.getTime() + s.offsetMin * 60 * 1000;
      if (fireAt > now + 15_000) {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: s.title,
            body: s.body,
            data: { bedtimeStep: s.offsetMin },
            sound: true,
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: new Date(fireAt),
            channelId: Platform.OS === 'android' ? CHANNEL_ID : undefined,
          },
        });
        scheduledCount += 1;
      }
    }
  }

  // 5. Hourly Waking Reality Check (8:00 AM – 12:00 AM every hour) OR fallback 3 PM Slump Check
  const pendingHoursScheduled = new Set<number>();
  if (settings.pendingTaskRemindersEnabled !== false && Array.isArray(todayGoals)) {
    const pending = todayGoals.filter((g) => !g.done);
    if (pending.length > 0) {
      const hours =
        Array.isArray(settings.pendingTaskReminderHours) && settings.pendingTaskReminderHours.length > 0
          ? settings.pendingTaskReminderHours
          : [16, 18, 20];
      const previewTitles = pending
        .slice(0, 3)
        .map((g) => (g.title.length > 34 ? `${g.title.slice(0, 33).trim()}…` : g.title));
      const extra = pending.length > 3 ? ` +${pending.length - 3} more` : '';
      const listStr = `${previewTitles.join(', ')}${extra}`;
      const plural = pending.length === 1 ? 'task' : 'tasks';

      for (const h of hours) {
        const fireDate = getTodayDateAt(h, 0);
        if (fireDate.getTime() > now + 15_000) {
          pendingHoursScheduled.add(h);
          const timeLabel = formatTime12h(h, 0).replace(':00 ', ' ');
          const line = pickReminderPhrase({
            tag: 'Lazy / Excuses',
            tone: settings.coachingTone ?? 'hard',
            phraseBank,
            longTermGoals,
            seed: new Date().getDate() * 31 + h,
          });
          const title =
            h >= 20
              ? `${timeLabel} FINAL PUSH · ${pending.length} ${plural.toUpperCase()} LEFT`
              : h >= 18
                ? `${timeLabel} OVERDUE · ${pending.length} ${plural.toUpperCase()} PENDING`
                : `${timeLabel} CHECK · ${pending.length} ${plural.toUpperCase()} PENDING`;
          const body = `Pending: ${listStr}\n${line.text}`;
          if (useNativeEnforcer) {
            enforcerPings.push({
              slotId: nextSlotId++,
              triggerAtMs: fireDate.getTime(),
              title,
              body,
              target: 'goals',
              shameLabel: pickShameDismissLabel(h + new Date().getDate()),
            });
          } else {
            await Notifications.scheduleNotificationAsync({
              content: {
                title,
                body,
                data: { openTab: 'goals', pendingTaskCheck: h },
                sound: true,
              },
              trigger: {
                type: Notifications.SchedulableTriggerInputTypes.DATE,
                date: fireDate,
                channelId: Platform.OS === 'android' ? NAG_CHANNEL_ID : undefined,
              },
            });
          }
          scheduledCount += 1;
        }
      }
    }
  }

  if (settings.hourlyRealityCheckEnabled !== false) {
    // Reality Check pings across waking hours (8:00 AM – 12:00 AM) at configured interval (default: every 30 min!)
    const intervalMin = Math.max(15, Math.min(60, settings.realityCheckIntervalMinutes ?? 30));
    const slots: { dayOffset: number; hour: number; minute: number }[] = [];

    for (let minsOfDay = 8 * 60; minsOfDay < 24 * 60; minsOfDay += intervalMin) {
      const hour = Math.floor(minsOfDay / 60);
      const minute = minsOfDay % 60;
      // Avoid duplicating exact-hour Pending Task Nudges (e.g. 4:00 / 6:00 / 8:00 PM)
      if (minute === 0 && pendingHoursScheduled.has(hour)) continue;
      slots.push({ dayOffset: 0, hour, minute });
    }
    slots.push({ dayOffset: 1, hour: 0, minute: 0 }); // 12:00 AM midnight cutoff reality check

    // Also pre-arm tomorrow morning (8:00 AM – 10:00 AM) so pings fire before app is opened
    for (let minsOfDay = 8 * 60; minsOfDay <= 10 * 60; minsOfDay += intervalMin) {
      slots.push({
        dayOffset: 1,
        hour: Math.floor(minsOfDay / 60),
        minute: minsOfDay % 60,
      });
    }

    const daySeed = new Date().getDate();
    for (let slotIdx = 0; slotIdx < slots.length; slotIdx++) {
      const slot = slots[slotIdx];
      const fireDate = getDateOffsetAt(slot.dayOffset, slot.hour, slot.minute);
      if (fireDate.getTime() <= now + 15_000) continue;
      const tag =
        slot.hour === 0
          ? 'Phone / Scrolling'
          : slot.hour <= 10
            ? 'Late Wake-Up'
            : slot.hour >= 14 && slot.hour <= 18
              ? 'Phone / Scrolling'
              : slot.hour >= 21
                ? 'Cravings / Food'
                : 'Lazy / Excuses';
      const line = pickReminderPhrase({
        tag,
        tone: settings.coachingTone ?? 'hard',
        phraseBank,
        longTermGoals,
        seed: (daySeed + slot.dayOffset) * 100 + slotIdx,
      });
      const rawTimeLabel = formatTime12h(slot.hour, slot.minute);
      const timeLabel = slot.minute === 0 ? rawTimeLabel.replace(':00 ', ' ') : rawTimeLabel;
      const slotMinutesOfDay = slot.hour * 60 + slot.minute;
      const morningMinutesOfDay = settings.morningHour * 60 + settings.morningMinute;
      const morningStillOpen =
        slot.dayOffset === 0 && !morningDone && slotMinutesOfDay >= morningMinutesOfDay;
      const title =
        slot.hour === 0 && slot.minute === 0
          ? `12 AM CUTOFF · REALITY CHECK`
          : morningStillOpen
            ? `${timeLabel} · MORNING STILL UNLOGGED`
            : `${timeLabel} · REALITY CHECK`;
      const body = morningStillOpen
        ? `Nothing logged since morning. ${line.text}`
        : line.text;
      if (useNativeEnforcer) {
        enforcerPings.push({
          slotId: nextSlotId++,
          triggerAtMs: fireDate.getTime(),
          title,
          body,
          target: morningStillOpen ? 'morning' : 'home',
          shameLabel: pickShameDismissLabel((daySeed + slot.dayOffset) * 41 + slotIdx),
        });
      } else {
        await Notifications.scheduleNotificationAsync({
          content: {
            title,
            body,
            data: { hourlyRealityCheck: `${slot.hour}:${slot.minute}` },
            sound: true,
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: fireDate,
            channelId: Platform.OS === 'android' ? CHANNEL_ID : undefined,
          },
        });
      }
      scheduledCount += 1;
    }
  } else if (settings.slumpRemindersEnabled) {
    const slumpDate = getTodayDateAt(15, 0);
    if (slumpDate.getTime() > now + 15_000) {
      const line = pickReminderPhrase({
        tag: 'Phone / Scrolling',
        tone: settings.coachingTone ?? 'hard',
        phraseBank,
        longTermGoals,
        seed: new Date().getDate() + 33,
      });
      await Notifications.scheduleNotificationAsync({
        content: {
          title: `3 PM Reality Check`,
          body: line.text,
          data: { slumpCheck: true },
          sound: true,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: slumpDate,
          channelId: Platform.OS === 'android' ? CHANNEL_ID : undefined,
        },
      });
      scheduledCount += 1;
    }
  }

  // 6. User-Configurable Custom Reminders (including default 9:00 PM "Start Evening Walk")
  const customList = Array.isArray(settings.customReminders)
    ? settings.customReminders
    : DEFAULT_CUSTOM_REMINDERS;
  for (let cIdx = 0; cIdx < customList.length; cIdx++) {
    const rem = customList[cIdx];
    if (!rem || !rem.enabled) continue;
    const allowedDays =
      Array.isArray(rem.days) && rem.days.length > 0 ? rem.days : [0, 1, 2, 3, 4, 5, 6];
    for (let dayOffset = 0; dayOffset <= 2; dayOffset++) {
      const fireDate = getDateOffsetAt(dayOffset, rem.hour, rem.minute);
      if (fireDate.getTime() <= now + 15_000) continue;
      if (!allowedDays.includes(fireDate.getDay())) continue;

      let bodyText = rem.message.trim();
      if (rem.phraseTag) {
        const picked = pickReminderPhrase({
          tag: rem.phraseTag as TriggerPhraseCard['tags'][number],
          tone: settings.coachingTone ?? 'hard',
          phraseBank,
          longTermGoals,
          seed: (new Date().getDate() + dayOffset) * 29 + cIdx,
        });
        bodyText = bodyText ? `${bodyText}\n${picked.text}` : picked.text;
      }
      if (!bodyText) bodyText = 'Time to execute. No excuses.';

      const timeStr = formatTime12h(rem.hour, rem.minute);
      const notifTitle = `${timeStr} · ${rem.title.toUpperCase()}`;

      if (rem.intensity === 'shame' && useNativeEnforcer) {
        enforcerPings.push({
          slotId: nextSlotId++,
          triggerAtMs: fireDate.getTime(),
          title: notifTitle,
          body: bodyText,
          target: 'home',
          shameLabel: pickShameDismissLabel(new Date().getDate() * 17 + cIdx + dayOffset),
        });
      } else {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: notifTitle,
            body: bodyText,
            data: { customReminderId: rem.id, openTab: 'home' },
            sound: true,
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: fireDate,
            channelId:
              Platform.OS === 'android'
                ? rem.intensity === 'normal'
                  ? CHANNEL_ID
                  : NAG_CHANNEL_ID
                : undefined,
          },
        });
      }
      scheduledCount += 1;
    }
  }

  if (useNativeEnforcer) {
    await scheduleEnforcerNotificationsSafe(enforcerPings);
  }

  return {
    granted: true,
    scheduledCount,
    activeNagsCount,
    callScheduledFor,
  };
}

let activeStudyNotifId: string | null = null;

export async function scheduleStudyTimerDoneNotification(
  endAtMs: number,
  topic: string,
  minutes: number
): Promise<void> {
  if (Platform.OS === 'web') return;
  await cancelStudyTimerDoneNotification();
  const granted = await ensureNotificationPermission();
  if (!granted) return;
  const delaySec = Math.max(2, Math.ceil((endAtMs - Date.now()) / 1000));
  try {
    activeStudyNotifId = await Notifications.scheduleNotificationAsync({
      content: {
        title: `Study session complete (${minutes}m)`,
        body: `Finished "${topic || 'Deep Work'}". Strict lock lifted — logged to Google Sheet.`,
        data: { studyDone: true },
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: delaySec,
        repeats: false,
        channelId: Platform.OS === 'android' ? NAG_CHANNEL_ID : undefined,
      },
    });
  } catch {
    activeStudyNotifId = null;
  }
}

export async function cancelStudyTimerDoneNotification(): Promise<void> {
  if (Platform.OS === 'web' || !activeStudyNotifId) return;
  const id = activeStudyNotifId;
  activeStudyNotifId = null;
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
}

export async function scheduleLaundryDoneReminder(minutes: number = 75): Promise<boolean> {
  const granted = await ensureNotificationPermission();
  if (!granted) return false;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Laundry cycle done — hang clothes now',
      body: 'Don’t leave wet clothes sitting in the machine overnight.',
      data: { laundryDone: true },
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: Math.max(60, Math.round(minutes * 60)),
      repeats: false,
      channelId: Platform.OS === 'android' ? CHANNEL_ID : undefined,
    },
  });
  return true;
}

/** Backwards-compatible wrapper */
export async function rescheduleDailyReminders(
  settings: AppSettings,
  todayEntry?: DailyEntry,
  callerName: string = 'Sam'
): Promise<{ granted: boolean; scheduledCount: number }> {
  const res = await syncPersistentReminders(settings, todayEntry, callerName);
  return { granted: res.granted, scheduledCount: res.scheduledCount };
}

export async function snoozeIncomingCall(
  mode: 'morning' | 'evening',
  minutes: number = 15,
  callerName: string = 'Sam'
): Promise<boolean> {
  const nativeCall = getNativeCallModule();
  if (!nativeCall) return false;
  await nativeCall.dismissCallNotification(mode);
  const triggerAt = Date.now() + minutes * 60 * 1000;
  return nativeCall.scheduleIncomingCall(mode, triggerAt, callerName);
}

export async function triggerNativeTestCall(
  mode: 'morning' | 'evening',
  delaySeconds: number = 5,
  callerName: string = 'Sam'
): Promise<boolean> {
  const nativeCall = getNativeCallModule();
  if (!nativeCall) return false;
  await ensureNotificationPermission();
  return nativeCall.triggerIncomingCallSoon(mode, delaySeconds, callerName);
}

export async function startNativeCallAlarm(
  mode: 'morning' | 'evening',
  callerName: string = 'Sam',
  userName: string = 'Rishi'
): Promise<boolean> {
  const nativeCall = getNativeCallModule();
  if (!nativeCall || typeof nativeCall.startCallAlarm !== 'function') return false;
  try {
    return await nativeCall.startCallAlarm(mode, callerName, userName);
  } catch {
    return false;
  }
}

export async function stopNativeCallAlarm(): Promise<void> {
  const nativeCall = getNativeCallModule();
  if (!nativeCall || typeof nativeCall.stopCallAlarm !== 'function') return;
  try {
    await nativeCall.stopCallAlarm();
  } catch {
    // Ignore
  }
}

export async function dismissNativeCallNotification(mode: 'morning' | 'evening'): Promise<void> {
  await stopNativeCallAlarm();
  const nativeCall = getNativeCallModule();
  if (!nativeCall) return;
  await nativeCall.dismissCallNotification(mode);
}

export async function consumePendingIncomingCallSafe(): Promise<IncomingCallPayload | null> {
  const nativeCall = getNativeCallModule();
  if (!nativeCall) return null;
  try {
    return await nativeCall.consumePendingIncomingCall();
  } catch {
    return null;
  }
}

export function subscribeToIncomingCalls(
  listener: (payload: IncomingCallPayload) => void
): () => void {
  if (Platform.OS !== 'android') return () => {};
  const sub = DeviceEventEmitter.addListener('onIncomingCheckInCall', (raw) => {
    if (raw && (raw.mode === 'morning' || raw.mode === 'evening')) {
      listener({
        mode: raw.mode,
        callerName: typeof raw.callerName === 'string' ? raw.callerName : 'Sam',
        autoAnswer: Boolean(raw.autoAnswer),
      });
    }
  });
  return () => sub.remove();
}

export async function openFullScreenCallSettingsSafe(): Promise<boolean> {
  const nativeCall = getNativeCallModule();
  if (!nativeCall) return false;
  return nativeCall.openFullScreenIntentSettings();
}

export function getMissedCheckInState(
  settings: AppSettings,
  todayEntry?: DailyEntry
): { mode: 'morning' | 'evening'; overdueMinutes: number } | null {
  const now = Date.now();

  if (settings.eveningReminderEnabled && !todayEntry?.eveningCompleted) {
    const eveningMs = getTodayDateAt(settings.eveningHour, settings.eveningMinute).getTime();
    if (now >= eveningMs + 15 * 60 * 1000) {
      return {
        mode: 'evening',
        overdueMinutes: Math.round((now - eveningMs) / 60000),
      };
    }
  }

  if (settings.morningReminderEnabled && !todayEntry?.morningCompleted) {
    const morningMs = getTodayDateAt(settings.morningHour, settings.morningMinute).getTime();
    if (now >= morningMs + 15 * 60 * 1000) {
      return {
        mode: 'morning',
        overdueMinutes: Math.round((now - morningMs) / 60000),
      };
    }
  }

  return null;
}

export async function sendTestReminderNotification(mode: CheckInMode = 'evening'): Promise<boolean> {
  const granted = await ensureNotificationPermission();
  if (!granted) return false;

  const isMorning = mode === 'morning';
  await Notifications.scheduleNotificationAsync({
    content: {
      title: isMorning ? 'Morning Check-In (Test)' : 'Evening Wrap-Up (Test)',
      body: isMorning
        ? 'Tap to open your guided Morning flow!'
        : 'Tap to open your guided Evening flow!',
      data: { mode },
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 3,
      repeats: false,
      channelId: Platform.OS === 'android' ? NAG_CHANNEL_ID : undefined,
    },
  });
  return true;
}

export function formatTime12h(hour: number, minute: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const h = hour % 12 === 0 ? 12 : hour % 12;
  const m = String(minute).padStart(2, '0');
  return `${h}:${m} ${period}`;
}
