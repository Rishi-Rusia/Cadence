import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { HIT_SLOP } from '../theme/motion';
import {
  AppSettings,
  CheckInMode,
  DailyEntry,
  DailyGoalItem,
  DailyLoopState,
  TechSprint,
} from '../types/fitness';
import { computeGoalProgress } from '../services/goalsDiary';
import {
  calculateLoopStreak,
  getLaunchpadProgress,
  getLaundryStatus,
  getMinutesUntilBedtime,
  getRoomResetCount,
  getWasherRemainingSeconds,
  isRoomResetComplete,
} from '../services/dailyLoop';
import { getTodaySprintTask, getTodaySprintTasks } from '../services/techSprint';
import { ActiveLockState } from '../services/appBlocker';
import { formatTime12h } from '../services/notifications';
import { calculateStreak, formatReadableDate, getLocalDateKey } from '../services/storage';
import { MorningLaunchpadCard } from '../components/MorningLaunchpadCard';
import { EveningResetCard } from '../components/EveningResetCard';
import { TechSprintCard } from '../components/TechSprintCard';

interface HomeScreenProps {
  entries: Record<string, DailyEntry>;
  todayGoals: DailyGoalItem[];
  settings: AppSettings;
  dailyLoop: DailyLoopState;
  sprint: TechSprint | null;
  lockState: ActiveLockState;
  missingCorePermissions?: number;
  syncingPending: boolean;
  syncingFromSheet: boolean;
  liveGoogleFitSteps: number | null;
  googleFitConnected: boolean;
  refreshingSteps: boolean;
  liveScreenTimeHours: number | null;
  liveScreenTimeFormatted: string | null;
  screenTimeConnected: boolean;
  refreshingScreenTime: boolean;
  screenTimeNotice: string | null;
  savingWakeUp: boolean;
  generatingSummary?: boolean;
  onStartCheckIn: (mode: CheckInMode, dateKey?: string) => void;
  onStartAiCoach: (mode: CheckInMode, dateKey?: string) => void;
  onRefreshGoogleFit: () => void;
  onRefreshScreenTime: () => void;
  onLogWakeUpTime: (wakeUpTime: string) => Promise<{ synced: boolean; message: string }>;
  onGenerateDaySummary?: () => void;
  onToggleGoal: (goalId: string) => void;
  onOpenGoals: () => void;
  onOpenDiary: () => void;
  onOpenOverview?: () => void;
  onSyncPending: () => void;
  onPullFromSheet: () => void;
  onOpenScreenTime: () => void;
  onOpenSettings: () => void;
  onToggleTone: () => void;
  onToggleLaunchpadStep: (
    key:
      | 'brushShower'
      | 'freshClothes'
      | 'makeBed'
      | 'leftForOffice'
      | 'lowBatteryRinse'
      | 'lowBatteryWeight'
  ) => void;
  onToggleLowBattery: () => void;
  onCompleteShowerFromTimer: () => void;
  onToggleRoomItem: (key: 'trash' | 'hamper' | 'deskClear') => void;
  onStartWasher: () => void;
  onMarkLaundryDone: () => void;
  onSaveSprint: (sprint: TechSprint | null) => void;
  onToggleSprintTask: (taskId: string) => void;
  onOpenStudyForest?: (prefill?: { topic: string; minutes?: number }) => void;
  onPreviewShield: (appLabel?: string) => void;
  onOpenPermissions?: () => void;
}

type DrawerKey = 'launchpad' | 'sprint' | 'evening' | null;

interface NextAction {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  isComplete?: boolean;
  drawer?: DrawerKey;
}

function formatMMSS(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  entries,
  todayGoals,
  settings,
  dailyLoop,
  sprint,
  lockState,
  missingCorePermissions = 0,
  syncingPending,
  onStartCheckIn,
  onStartAiCoach,
  onToggleGoal,
  onOpenGoals,
  onOpenOverview,
  onSyncPending,
  onOpenScreenTime,
  onToggleTone,
  onToggleLaunchpadStep,
  onToggleLowBattery,
  onCompleteShowerFromTimer,
  onToggleRoomItem,
  onStartWasher,
  onMarkLaundryDone,
  onSaveSprint,
  onToggleSprintTask,
  onOpenStudyForest,
  onPreviewShield,
  onOpenPermissions,
}) => {
  const todayKey = getLocalDateKey();
  const todayEntry = entries[todayKey];
  const streak = calculateStreak(entries);
  const loopStreak = calculateLoopStreak(entries, dailyLoop);
  const lp = dailyLoop.launchpad;
  const lpProg = getLaunchpadProgress(lp);
  const rrCount = getRoomResetCount(dailyLoop.roomReset);
  const rrDone = isRoomResetComplete(dailyLoop.roomReset);
  const laundryStatus = getLaundryStatus(
    dailyLoop.laundry,
    settings.laundryIntervalDays || 4,
    todayKey
  );
  const bedInfo = getMinutesUntilBedtime(settings);
  const cutoffStr = formatTime12h(settings.bedtimeHour, settings.bedtimeMinute);
  const goalProg = computeGoalProgress(todayGoals);
  const nextPendingGoal = useMemo(() => todayGoals.find((g) => !g.done) ?? null, [todayGoals]);
  const todaySprintTask = useMemo(() => getTodaySprintTask(sprint, todayKey), [sprint, todayKey]);
  const todaySprintTasks = useMemo(() => getTodaySprintTasks(sprint, todayKey), [sprint, todayKey]);
  const todayStudyMinutes =
    typeof todayEntry?.studyMinutes === 'number'
      ? todayEntry.studyMinutes
      : typeof todayEntry?.focusHours === 'number'
        ? Math.round(todayEntry.focusHours * 60)
        : 0;
  const isLowFriction = settings.coachingTone === 'low_friction';

  const [expandedDrawer, setExpandedDrawer] = useState<DrawerKey>(null);
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [, setClockTick] = useState(0);

  // Reset skipped steps cleanly at midnight and keep greeting/cutoff countdown fresh every minute
  useEffect(() => {
    setSkippedIds([]);
  }, [todayKey]);

  useEffect(() => {
    const id = setInterval(() => setClockTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  // Inline quick 5-min shower timer directly inside the Next-Step card
  const [showerTimerRunning, setShowerTimerRunning] = useState(false);
  const [showerSec, setShowerSec] = useState(5 * 60);

  // Live washer timer awareness
  const [washerSec, setWasherSec] = useState(() => getWasherRemainingSeconds(dailyLoop.laundry));
  useEffect(() => {
    setWasherSec(getWasherRemainingSeconds(dailyLoop.laundry));
    if (!dailyLoop.laundry.machineStartedAt) return;
    const id = setInterval(() => {
      setWasherSec(getWasherRemainingSeconds(dailyLoop.laundry));
    }, 1000);
    return () => clearInterval(id);
  }, [dailyLoop.laundry]);

  useEffect(() => {
    if (!showerTimerRunning) return;
    const id = setInterval(() => {
      setShowerSec((prev) => {
        if (prev <= 1) {
          setShowerTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [showerTimerRunning]);

  const washerFinished = Boolean(dailyLoop.laundry.machineStartedAt && washerSec === 0);
  const pendingSyncCount = Object.values(entries).filter(
    (e) => e.syncStatus === 'pending' || e.syncStatus === 'error'
  ).length;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  // Compute the ordered queue of remaining steps so we ALWAYS surface strictly ONE next action
  const actionQueue: NextAction[] = [];

  if (bedInfo.isInNightLockdown && settings.bedtimeLockdownEnabled) {
    actionQueue.push({
      id: 'sleep',
      eyebrow: `NIGHT LOCKDOWN · ${cutoffStr}`,
      title: 'Put the phone down & sleep',
      subtitle: 'Distracting apps are paused until morning. Protect tomorrow’s 9 AM wake-up.',
      icon: 'moon',
      primaryLabel: 'View Shield',
      onPrimary: () => onPreviewShield('Discord'),
    });
  }

  if (washerFinished) {
    actionQueue.push({
      id: 'hang-laundry',
      eyebrow: 'LAUNDRY DONE',
      title: 'Hang up your clothes now',
      subtitle: 'Cycle finished — don’t leave wet laundry sitting overnight.',
      icon: 'shirt-outline',
      primaryLabel: 'Marked Hung Up',
      onPrimary: () => onMarkLaundryDone(),
    });
  }

  // Morning Launchpad exact next step
  if (!lpProg.complete) {
    if (lp.lowBatteryMode) {
      if (!lp.lowBatteryRinse) {
        actionQueue.push({
          id: 'lb-rinse',
          eyebrow: 'STEP 1 OF 2 · HEAVY DAY',
          title: '2-minute rinse or splash water',
          subtitle: 'Just put both feet on the floor and walk to the bathroom. Nothing else yet.',
          icon: 'water-outline',
          primaryLabel: 'Done',
          onPrimary: () => onToggleLaunchpadStep('lowBatteryRinse'),
          secondaryLabel: 'Full mode',
          onSecondary: onToggleLowBattery,
          drawer: 'launchpad',
        });
      } else if (!lp.lowBatteryWeight) {
        actionQueue.push({
          id: 'lb-weight',
          eyebrow: 'STEP 2 OF 2 · HEAVY DAY',
          title: 'Step on the scale & log weight',
          subtitle: 'Five seconds. Unlocks your morning gate and keeps your streak alive.',
          icon: 'scale-outline',
          primaryLabel: 'Log Weight',
          onPrimary: () => {
            onToggleLaunchpadStep('lowBatteryWeight');
            onStartCheckIn('morning', todayKey);
          },
          secondaryLabel: 'Mark done',
          onSecondary: () => onToggleLaunchpadStep('lowBatteryWeight'),
          drawer: 'launchpad',
        });
      }
    } else if (!lp.brushShower) {
      actionQueue.push({
        id: 'lp-shower',
        eyebrow: `MORNING · 1 OF 4`,
        title: 'Brush teeth & take a shower',
        subtitle: showerTimerRunning
          ? `Timer running — ${formatMMSS(showerSec)} left. Step in, get it done.`
          : 'Don’t think about the whole day. Just get into the shower.',
        icon: 'water-outline',
        primaryLabel: 'Showered',
        onPrimary: () => {
          setShowerTimerRunning(false);
          onCompleteShowerFromTimer();
        },
        secondaryLabel: showerTimerRunning ? formatMMSS(showerSec) : '5m timer',
        onSecondary: () => {
          if (showerSec === 0) setShowerSec(5 * 60);
          setShowerTimerRunning((r) => !r);
        },
        drawer: 'launchpad',
      });
    } else if (!lp.freshClothes) {
      actionQueue.push({
        id: 'lp-clothes',
        eyebrow: 'MORNING · 2 OF 4',
        title: 'Put on fresh clothes',
        subtitle: laundryStatus.isDue
          ? `Heads-up: laundry is ${laundryStatus.label.toLowerCase()}.`
          : 'Change out of sleep clothes immediately.',
        icon: 'shirt-outline',
        primaryLabel: 'Done',
        onPrimary: () => onToggleLaunchpadStep('freshClothes'),
        drawer: 'launchpad',
      });
    } else if (!lp.makeBed) {
      actionQueue.push({
        id: 'lp-bed',
        eyebrow: 'MORNING · 3 OF 4',
        title: 'Make your bed',
        subtitle: 'Closes the door on crawling back under the blanket.',
        icon: 'bed-outline',
        primaryLabel: 'Done',
        onPrimary: () => onToggleLaunchpadStep('makeBed'),
        drawer: 'launchpad',
      });
    } else if (!lp.leftForOffice) {
      actionQueue.push({
        id: 'lp-office',
        eyebrow: 'MORNING · 4 OF 4',
        title: 'Head out to the office',
        subtitle: 'Tap once you’re out the door to unlock distracting apps.',
        icon: 'briefcase-outline',
        primaryLabel: 'Left Home',
        onPrimary: () => onToggleLaunchpadStep('leftForOffice'),
        drawer: 'launchpad',
      });
    }
  }

  // Morning Check-In (quick 15s)
  if (!todayEntry?.morningCompleted && hour < 15) {
    actionQueue.push({
      id: 'morning-checkin',
      eyebrow: 'QUICK LOG · 15 SEC',
      title: 'Finish Morning Check-In',
      subtitle: 'Tap in weight, finasteride, sleep & today’s to-dos.',
      icon: 'sunny-outline',
      primaryLabel: 'Open Check-In',
      onPrimary: () => onStartCheckIn('morning', todayKey),
      secondaryLabel: 'Voice',
      onSecondary: () => onStartAiCoach('morning', todayKey),
    });
  }

  // Today's Tech Sprint micro-task
  if (todaySprintTask && !todaySprintTask.done) {
    actionQueue.push({
      id: 'sprint-task',
      eyebrow: `TECH SPRINT · DAY ${todaySprintTask.dayNumber} · ${todaySprintTask.durationMinutes}M`,
      title: todaySprintTask.title,
      subtitle: sprint?.title ? `Sprint: ${sprint.title}` : 'Your single focused study task today.',
      icon: 'rocket-outline',
      primaryLabel: 'Mark Done',
      onPrimary: () => onToggleSprintTask(todaySprintTask.id),
      secondaryLabel: 'Study Forest',
      onSecondary: () =>
        onOpenStudyForest
          ? onOpenStudyForest({
              topic: todaySprintTask.title,
              minutes: todaySprintTask.durationMinutes,
            })
          : setExpandedDrawer('sprint'),
      drawer: 'sprint',
    });
  }

  // Top pending To-Do
  if (nextPendingGoal) {
    actionQueue.push({
      id: `todo-${nextPendingGoal.id}`,
      eyebrow: nextPendingGoal.deadline
        ? `NEXT TO-DO · BY ${nextPendingGoal.deadline}`
        : `NEXT TO-DO · ${goalProg.done}/${goalProg.total} DONE`,
      title: nextPendingGoal.title,
      subtitle: 'Knock out one task at a time.',
      icon: 'checkbox-outline',
      primaryLabel: 'Mark Done',
      onPrimary: () => onToggleGoal(nextPendingGoal.id),
      secondaryLabel: 'All To-Dos',
      onSecondary: onOpenGoals,
    });
  }

  // Evening Room Reset (after 6 PM or once work is clear)
  if (!rrDone && hour >= 18) {
    const nextRoomLabel = !dailyLoop.roomReset.trash
      ? 'Throw trash in the bin'
      : !dailyLoop.roomReset.hamper
        ? 'Put dirty clothes in hamper'
        : 'Clear desk & bed';
    actionQueue.push({
      id: 'room-reset',
      eyebrow: `EVENING RESET · ${rrCount}/3`,
      title: `5-min room reset`,
      subtitle: `Next: ${nextRoomLabel}. Stop when the 5 minutes are up.`,
      icon: 'sparkles-outline',
      primaryLabel: 'Open Reset',
      onPrimary: () => setExpandedDrawer('evening'),
      drawer: 'evening',
    });
  }

  // Evening Wrap-Up
  if (!todayEntry?.eveningCompleted && hour >= 19) {
    actionQueue.push({
      id: 'evening-checkin',
      eyebrow: 'WRAP-UP · 30 SEC',
      title: 'Lock in today’s Evening Wrap-Up',
      subtitle: 'Quick taps for workout, calories, protein & mood.',
      icon: 'moon-outline',
      primaryLabel: 'Log Today',
      onPrimary: () => onStartCheckIn('evening', todayKey),
      secondaryLabel: 'Voice',
      onSecondary: () => onStartAiCoach('evening', todayKey),
    });
  }

  // Overdue Laundry
  if (laundryStatus.isDue && !dailyLoop.laundry.machineStartedAt && hour >= 18) {
    actionQueue.push({
      id: 'laundry',
      eyebrow: `LAUNDRY · ${laundryStatus.label.toUpperCase()}`,
      title: 'Start a load of laundry',
      subtitle: 'Starts a 75-min timer so you remember to hang it up tonight.',
      icon: 'sync-outline',
      primaryLabel: 'Start 75m Washer',
      onPrimary: onStartWasher,
      drawer: 'evening',
    });
  }

  const nextAction: NextAction =
    actionQueue.find((a) => !skippedIds.includes(a.id)) ??
    actionQueue[0] ?? {
      id: 'all-done',
      eyebrow: `LOOP COMPLETE · ${bedInfo.label.toUpperCase()}`,
      title: 'You’re done for today',
      subtitle: `Enjoy guilt-free chill or Discord until ${cutoffStr} cutoff.`,
      icon: 'checkmark-done-circle',
      primaryLabel: 'View Overview',
      onPrimary: () => onOpenOverview?.(),
      isComplete: true,
    };

  const canSkip = actionQueue.length > 1 && !nextAction.isComplete;

  // Compact vertical 5-row "Today's Flow" ladder
  const flowRows = [
    {
      key: 'launchpad',
      label: lp.lowBatteryMode ? 'Morning (Heavy Day)' : 'Morning Launchpad',
      meta: lpProg.complete ? 'Done' : `${lpProg.done}/${lpProg.total}`,
      done: lpProg.complete,
      active: nextAction.id.startsWith('lp-') || nextAction.id.startsWith('lb-'),
      onPress: () => setExpandedDrawer((d) => (d === 'launchpad' ? null : 'launchpad')),
    },
    {
      key: 'morning-log',
      label: 'Morning Check-In',
      meta: todayEntry?.morningCompleted ? 'Done' : '15s',
      done: Boolean(todayEntry?.morningCompleted),
      active: nextAction.id === 'morning-checkin',
      onPress: () => onStartCheckIn('morning', todayKey),
    },
    {
      key: 'work',
      label: sprint ? `Study Sprint · Day ${todaySprintTask?.dayNumber ?? 1}` : 'Study Sprint & Timer',
      meta:
        todaySprintTasks.length > 0 && todaySprintTasks.every((t) => t.done)
          ? 'Done'
          : todayStudyMinutes > 0
            ? `${todayStudyMinutes}m`
            : todaySprintTasks.length > 1
              ? `${todaySprintTasks.filter((t) => t.done).length}/${todaySprintTasks.length}`
              : sprint
                ? 'Next'
                : 'Set up',
      done:
        todaySprintTasks.length > 0
          ? todaySprintTasks.every((t) => t.done)
          : Boolean(todaySprintTask?.done),
      active: nextAction.id === 'sprint-task',
      onPress: () => setExpandedDrawer((d) => (d === 'sprint' ? null : 'sprint')),
    },
    {
      key: 'todos',
      label: 'Today’s To-Do',
      meta: goalProg.total === 0 ? 'Empty' : `${goalProg.done}/${goalProg.total}`,
      done: goalProg.total > 0 && goalProg.done === goalProg.total,
      active: nextAction.id.startsWith('todo-'),
      onPress: onOpenGoals,
    },
    {
      key: 'evening',
      label: 'Evening Reset & Laundry',
      meta:
        washerFinished
          ? 'Hang!'
          : rrDone && !laundryStatus.isDue
            ? 'Done'
            : laundryStatus.isDue
              ? `${rrCount}/3 · Wash`
              : `${rrCount}/3`,
      done: rrDone && !laundryStatus.isDue && !washerFinished,
      active: nextAction.id === 'room-reset' || nextAction.id === 'laundry' || nextAction.id === 'hang-laundry',
      onPress: () => setExpandedDrawer((d) => (d === 'evening' ? null : 'evening')),
    },
    {
      key: 'evening-log',
      label: 'Evening Wrap-Up',
      meta: todayEntry?.eveningCompleted ? 'Done' : '30s',
      done: Boolean(todayEntry?.eveningCompleted),
      active: nextAction.id === 'evening-checkin',
      onPress: () => onStartCheckIn('evening', todayKey),
    },
  ];

  const completedFlowCount = flowRows.filter((r) => r.done).length;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Calm Minimal Header */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.dateLabel} numberOfLines={1}>
            {formatReadableDate(todayKey).toUpperCase()}
          </Text>
          <Text
            style={styles.greeting}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.76}
          >
            {greeting}
          </Text>
        </View>
        <View style={styles.headerPills}>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onToggleTone();
            }}
            hitSlop={HIT_SLOP.sm}
            style={[styles.tonePill, isLowFriction && styles.tonePillGentle]}
          >
            <Ionicons
              name={isLowFriction ? 'leaf' : 'flame'}
              size={13}
              color={isLowFriction ? Palette.sage : Palette.terracotta}
            />
            <Text style={[styles.tonePillText, isLowFriction && { color: Palette.sage }]}>
              {isLowFriction ? 'Gentle' : 'Hard'}
            </Text>
          </Pressable>
          <View style={styles.streakPill}>
            <Ionicons name="flame" size={13} color={Palette.cream} />
            <Text style={styles.streakText}>
              {loopStreak.fullStreak > 0 ? `${loopStreak.fullStreak}d` : `${streak}d`}
            </Text>
          </View>
        </View>
      </View>

      {/* Subtle Android Permissions Strip (only when core blocker/screen-time perms are missing) */}
      {missingCorePermissions > 0 && onOpenPermissions && (
        <Pressable onPress={onOpenPermissions} style={styles.syncStrip}>
          <Ionicons name="shield-outline" size={15} color={Palette.terracottaDark} />
          <Text style={styles.syncStripText}>
            Enable {missingCorePermissions} permission{missingCorePermissions === 1 ? '' : 's'} for App Lock & Screen Time
          </Text>
          <Text style={styles.syncStripCta}>Setup</Text>
        </Pressable>
      )}

      {/* THE ONE NEXT-STEP CARD */}
      <LinearGradient
        colors={
          nextAction.isComplete
            ? ['#155E42', '#1C7C54']
            : [Palette.heroStart, Palette.heroEnd]
        }
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.nextCard}
      >
        <View style={styles.nextTopRow}>
          <Text style={styles.nextEyebrow}>{nextAction.eyebrow}</Text>
          {lockState.isLocked && (
            <Pressable
              onPress={() => onPreviewShield('Instagram')}
              hitSlop={HIT_SLOP.sm}
              style={styles.lockChip}
            >
              <Ionicons name="shield-half" size={11} color={Palette.heroText} />
              <Text style={styles.lockChipText} numberOfLines={1}>
                {lockState.primaryLabel}
              </Text>
            </Pressable>
          )}
        </View>

        <View style={styles.nextTitleRow}>
          <View style={styles.nextIconBox}>
            <Ionicons name={nextAction.icon} size={22} color={Palette.heroText} />
          </View>
          <Text style={styles.nextTitle}>{nextAction.title}</Text>
        </View>

        <Text style={styles.nextSub}>{nextAction.subtitle}</Text>

        <View style={styles.nextBtnRow}>
          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              nextAction.onPrimary();
            }}
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
          >
            <Text
              style={styles.primaryBtnText}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
            >
              {nextAction.primaryLabel}
            </Text>
            <Ionicons name="arrow-forward" size={16} color={Palette.heroStart} />
          </Pressable>

          {nextAction.secondaryLabel && nextAction.onSecondary && (
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                nextAction.onSecondary?.();
              }}
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
            >
              <Text
                style={styles.secondaryBtnText}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                {nextAction.secondaryLabel}
              </Text>
            </Pressable>
          )}
        </View>

        {(canSkip || (!lpProg.complete && !lp.lowBatteryMode)) && (
          <View style={styles.nextFooterLinks}>
            {!lpProg.complete && !lp.lowBatteryMode && (
              <Pressable onPress={onToggleLowBattery} hitSlop={HIT_SLOP.sm} style={{ flexShrink: 1 }}>
                <Text style={styles.nextLinkText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                  Heavy day? Lower the bar
                </Text>
              </Pressable>
            )}
            {canSkip && (
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setSkippedIds((prev) => [...prev, nextAction.id]);
                }}
                hitSlop={HIT_SLOP.sm}
                style={{ marginLeft: 'auto' }}
              >
                <Text style={styles.nextLinkText}>Skip →</Text>
              </Pressable>
            )}
          </View>
        )}
      </LinearGradient>

      {/* Quiet Offline Pending Sync Strip (only if pending > 0) */}
      {pendingSyncCount > 0 && (
        <Pressable
          onPress={onSyncPending}
          disabled={syncingPending}
          style={styles.syncStrip}
        >
          {syncingPending ? (
            <ActivityIndicator size="small" color={Palette.teal} />
          ) : (
            <Ionicons name="cloud-upload-outline" size={15} color={Palette.terracottaDark} />
          )}
          <Text style={styles.syncStripText}>
            {pendingSyncCount} {pendingSyncCount === 1 ? 'entry' : 'entries'} waiting to sync
          </Text>
          <Text style={styles.syncStripCta}>Sync</Text>
        </Pressable>
      )}

      {/* Calm Vertical "Today's Flow" Ladder */}
      <View style={styles.flowHeader}>
        <Text style={styles.flowTitle}>TODAY’S FLOW</Text>
        <Text style={styles.flowCount} numberOfLines={1}>
          {completedFlowCount}/{flowRows.length} · {bedInfo.label}
        </Text>
      </View>

      <View style={styles.flowCard}>
        {flowRows.map((row, idx) => (
          <React.Fragment key={row.key}>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                row.onPress();
              }}
              style={({ pressed }) => [
                styles.flowRow,
                row.active && styles.flowRowActive,
                pressed && { opacity: 0.78 },
              ]}
            >
              <View
                style={[
                  styles.flowDot,
                  row.done && styles.flowDotDone,
                  row.active && !row.done && styles.flowDotActive,
                ]}
              >
                {row.done && <Ionicons name="checkmark" size={12} color={Palette.white} />}
              </View>
              <Text
                style={[
                  styles.flowLabel,
                  row.done && styles.flowLabelDone,
                  row.active && !row.done && styles.flowLabelActive,
                ]}
                numberOfLines={1}
              >
                {row.label}
              </Text>
              <Text
                style={[
                  styles.flowMeta,
                  row.done && { color: Palette.sage },
                  row.active && !row.done && { color: Palette.terracotta },
                ]}
              >
                {row.meta}
              </Text>
              <Ionicons
                name={
                  (row.key === 'launchpad' && expandedDrawer === 'launchpad') ||
                  (row.key === 'work' && expandedDrawer === 'sprint') ||
                  (row.key === 'evening' && expandedDrawer === 'evening')
                    ? 'chevron-up'
                    : 'chevron-forward'
                }
                size={15}
                color={Palette.inkMuted}
              />
            </Pressable>

            {/* Expandable inline drawer — ONLY the tapped section appears */}
            {row.key === 'launchpad' && expandedDrawer === 'launchpad' && (
              <View style={styles.drawerWrap}>
                <MorningLaunchpadCard
                  launchpad={dailyLoop.launchpad}
                  laundryDue={laundryStatus.isDue}
                  laundryLabel={laundryStatus.label}
                  compactWhenDone={false}
                  shieldActive={lockState.reasons.includes('morning_gate')}
                  onToggleStep={onToggleLaunchpadStep}
                  onToggleLowBattery={onToggleLowBattery}
                  onCompleteShowerFromTimer={onCompleteShowerFromTimer}
                />
              </View>
            )}
            {row.key === 'work' && expandedDrawer === 'sprint' && (
              <View style={styles.drawerWrap}>
                <TechSprintCard
                  sprint={sprint}
                  todayStudyMinutes={todayStudyMinutes}
                  compact
                  onSaveSprint={onSaveSprint}
                  onToggleTask={onToggleSprintTask}
                  onOpenStudyForest={onOpenStudyForest}
                />
              </View>
            )}
            {row.key === 'evening' && expandedDrawer === 'evening' && (
              <View style={styles.drawerWrap}>
                <EveningResetCard
                  roomReset={dailyLoop.roomReset}
                  laundry={dailyLoop.laundry}
                  settings={settings}
                  onToggleRoomItem={onToggleRoomItem}
                  onStartWasher={onStartWasher}
                  onMarkLaundryDone={onMarkLaundryDone}
                  onPreviewShield={() => onPreviewShield('Discord')}
                />
              </View>
            )}

            {idx < flowRows.length - 1 && <View style={styles.flowDivider} />}
          </React.Fragment>
        ))}
      </View>

      {/* Quiet Quick Links Footer */}
      <View style={styles.footerRow}>
        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onOpenOverview?.();
          }}
          style={({ pressed }) => [styles.footerPill, pressed && styles.pressed]}
        >
          <Ionicons name="stats-chart-outline" size={14} color={Palette.teal} />
          <Text style={styles.footerPillText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
            Overview
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onStartAiCoach(hour < 15 ? 'morning' : 'evening', todayKey);
          }}
          style={({ pressed }) => [styles.footerPill, pressed && styles.pressed]}
        >
          <Ionicons name="mic-outline" size={14} color={Palette.teal} />
          <Text style={styles.footerPillText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
            Voice Log
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onOpenScreenTime();
          }}
          style={({ pressed }) => [styles.footerPill, pressed && styles.pressed]}
        >
          <Ionicons name="shield-half-outline" size={14} color={Palette.teal} />
          <Text style={styles.footerPillText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
            Blocker
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Palette.cream,
  },
  content: {
    padding: 20,
    paddingBottom: 38,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
    gap: 8,
  },
  dateLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: Palette.terracotta,
  },
  greeting: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.7,
    color: Palette.teal,
    marginTop: 2,
  },
  headerPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  tonePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.surface,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    ...Shadows.pill,
  },
  tonePillGentle: {
    backgroundColor: Palette.sageBg,
    borderColor: 'rgba(28, 124, 84, 0.22)',
  },
  tonePillText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: Palette.teal,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.teal,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: Radius.pill,
    ...Shadows.pill,
  },
  streakText: {
    fontSize: 12,
    fontWeight: '800',
    color: Palette.cream,
    ...Type.tabular,
  },
  nextCard: {
    borderRadius: Radius.xxl,
    padding: 22,
    borderWidth: 1,
    borderColor: Palette.heroEdge,
    marginBottom: 22,
    ...Shadows.hero,
  },
  nextTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  nextEyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.25,
    color: Palette.heroTextMuted,
    flexShrink: 1,
    ...Type.tabular,
  },
  lockChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.heroGlass,
    borderWidth: 1,
    borderColor: Palette.heroGlassBorder,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: Radius.pill,
  },
  lockChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: Palette.heroText,
  },
  nextTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  nextIconBox: {
    width: 44,
    height: 44,
    borderRadius: 6,
    backgroundColor: Palette.heroGlass,
    borderWidth: 1,
    borderColor: Palette.heroGlassBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextTitle: {
    flex: 1,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.45,
    lineHeight: 27,
    color: Palette.heroText,
  },
  nextSub: {
    fontSize: 13.5,
    color: Palette.heroTextMuted,
    lineHeight: 20,
    marginTop: 12,
    ...Type.tabular,
  },
  nextBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
    marginTop: 20,
  },
  primaryBtn: {
    flex: 1,
    minWidth: 132,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: Palette.heroText,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: Radius.lg,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: Palette.heroStart,
    flexShrink: 1,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.heroGlass,
    borderWidth: 1,
    borderColor: Palette.heroGlassBorder,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: Radius.lg,
    flexShrink: 0,
  },
  secondaryBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: Palette.heroText,
    flexShrink: 1,
    ...Type.tabular,
  },
  nextFooterLinks: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: 14,
    gap: 10,
  },
  nextLinkText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.heroTextMuted,
  },
  syncStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    paddingVertical: 10,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    marginBottom: 18,
  },
  syncStripText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: Palette.inkSecondary,
  },
  syncStripCta: {
    fontSize: 12.5,
    fontWeight: '800',
    color: Palette.terracotta,
  },
  flowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  flowTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.15,
    color: Palette.tealMuted,
    flexShrink: 0,
  },
  flowCount: {
    fontSize: 11,
    fontWeight: '700',
    color: Palette.inkMuted,
    flexShrink: 1,
    ...Type.tabular,
  },
  flowCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    overflow: 'hidden',
    ...Shadows.card,
  },
  flowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 15,
    paddingHorizontal: 16,
  },
  flowRowActive: {
    backgroundColor: Palette.surfaceAlt,
  },
  flowDot: {
    width: 21,
    height: 21,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: Palette.sandDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flowDotDone: {
    backgroundColor: Palette.sage,
    borderColor: Palette.sage,
  },
  flowDotActive: {
    borderColor: Palette.terracotta,
    borderWidth: 2.5,
  },
  flowLabel: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '700',
    color: Palette.ink,
    letterSpacing: -0.1,
  },
  flowLabelDone: {
    color: Palette.inkMuted,
    textDecorationLine: 'line-through',
  },
  flowLabelActive: {
    fontWeight: '800',
    color: Palette.teal,
  },
  flowMeta: {
    fontSize: 12,
    fontWeight: '700',
    color: Palette.inkMuted,
    ...Type.tabular,
  },
  flowDivider: {
    height: 1,
    backgroundColor: Palette.borderHairline,
    marginLeft: 49,
  },
  drawerWrap: {
    paddingHorizontal: 12,
    paddingTop: 4,
    paddingBottom: 2,
    backgroundColor: Palette.cream,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 18,
  },
  footerPill: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 11,
    paddingHorizontal: 6,
    borderRadius: Radius.md,
    ...Shadows.pill,
  },
  footerPillText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: Palette.teal,
    flexShrink: 1,
  },
  pressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.9,
  },
}));
