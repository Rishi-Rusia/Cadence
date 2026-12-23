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
import { DayTypeColors, Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { calculateLoopStreak, computeCorrelationInsights } from '../services/dailyLoop';
import { AppSettings, DailyEntry } from '../types/fitness';
import {
  calculateStreak,
  computeDailyDeficit,
  getLatestWeight,
  getLocalDateKey,
  getSevenDayAverageWeight,
  getSortedEntries,
} from '../services/storage';
import {
  formatHoursAsHM,
  minutesToWakeUpTime,
  parseWakeUpTimeToMinutes,
} from '../services/screenTime';
import {
  InteractiveLineGraph,
  LineChartPoint,
  ReferenceLine,
} from '../components/AnalyticsCharts';
import {
  AiStatsAnalysis,
  generateAiStatsAnalysis,
  loadCachedAiAnalysis,
} from '../services/geminiInsights';

interface StatsScreenProps {
  entries: Record<string, DailyEntry>;
  settings: AppSettings;
  syncingFromSheet: boolean;
  onPullFromSheet: () => void;
}

type RangeKey = '7d' | '30d' | 'all';
type PaceMode = 'current' | 'target' | 'strict';
type ActivityGraphTab = 'calories' | 'steps' | 'study';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatShortDate(dateKey: string): string {
  const [, m, d] = dateKey.split('-').map(Number);
  return `${MONTHS[(m || 1) - 1]} ${d || 1}`;
}

function formatFutureDate(daysFromNow: number): string {
  const d = new Date();
  d.setDate(d.getDate() + Math.round(daysFromNow));
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

function formatFutureShort(daysFromNow: number): string {
  const d = new Date();
  d.setDate(d.getDate() + Math.round(daysFromNow));
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

export const StatsScreen: React.FC<StatsScreenProps> = ({
  entries,
  settings,
  syncingFromSheet,
  onPullFromSheet,
}) => {
  const [range, setRange] = useState<RangeKey>('30d');
  const [paceMode, setPaceMode] = useState<PaceMode>('current');
  const [activityTab, setActivityTab] = useState<ActivityGraphTab>('calories');

  // Gemini AI Deep Analysis state
  const [aiAnalysis, setAiAnalysis] = useState<AiStatsAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    loadCachedAiAnalysis().then((cached) => {
      if (cached) setAiAnalysis(cached);
    });
  }, []);

  const allSortedDesc = useMemo(() => getSortedEntries(entries), [entries]);

  const filteredEntries = useMemo(() => {
    if (range === 'all') return allSortedDesc;
    const days = range === '7d' ? 7 : 30;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - (days - 1));
    const cutoffKey = getLocalDateKey(cutoff);
    return allSortedDesc.filter((e) => e.date >= cutoffKey);
  }, [allSortedDesc, range]);

  const chronological = useMemo(
    () => [...filteredEntries].reverse(),
    [filteredEntries]
  );

  const todayKey = getLocalDateKey();
  const streak = useMemo(() => calculateStreak(entries), [entries]);
  const currentWeight = useMemo(
    () => getLatestWeight(entries, settings.startingWeight),
    [entries, settings.startingWeight]
  );
  const sevenDayAvg = useMemo(
    () => getSevenDayAverageWeight(entries, todayKey),
    [entries, todayKey]
  );

  const stats = useMemo(() => {
    const weights = filteredEntries
      .map((e) => e.weight)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    const stepsList = filteredEntries
      .map((e) => e.steps)
      .filter((v): v is number => typeof v === 'number' && v >= 0);
    const calsList = filteredEntries
      .map((e) => e.calories)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    const proteinList = filteredEntries
      .map((e) => e.protein)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    const sleepList = filteredEntries
      .map((e) => e.sleep)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    const screenList = filteredEntries
      .map((e) => e.screenTime)
      .filter((v): v is number => typeof v === 'number' && v >= 0);
    const wakeMins = filteredEntries
      .map((e) => parseWakeUpTimeToMinutes(e.wakeUpTime))
      .filter((v): v is number => v !== null);

    const deficits = filteredEntries
      .map((e) => computeDailyDeficit(e, settings))
      .filter((v): v is number => v !== null);

    const finYes = filteredEntries.filter((e) => e.finasteride === 'Yes').length;
    const finNo = filteredEntries.filter((e) => e.finasteride === 'No').length;
    const finTotal = finYes + finNo;

    const workoutsLogged = filteredEntries.filter(
      (e) => e.workout && e.workout !== 'Rest'
    ).length;

    const getEntryStudyMins = (e: DailyEntry): number | null => {
      if (typeof e.studyMinutes === 'number' && e.studyMinutes >= 0) return e.studyMinutes;
      if (typeof e.focusHours === 'number' && e.focusHours > 0) return Math.round(e.focusHours * 60);
      return null;
    };
    const studyPositive = filteredEntries
      .map(getEntryStudyMins)
      .filter((v): v is number => v !== null && v > 0);
    const totalStudyMins = studyPositive.reduce((a, b) => a + b, 0);
    const officeYes = filteredEntries.filter((e) => e.wentToOffice === true).length;
    const officeNo = filteredEntries.filter((e) => e.wentToOffice === false).length;
    const officeTotal = officeYes + officeNo;

    const cap = settings.targetScreenTime || 4.0;
    const screenUnderCap = screenList.filter((h) => h <= cap).length;

    const avg = (arr: number[]) =>
      arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

    const avgCalories = avg(calsList);
    const avgSteps = avg(stepsList);
    const avgProtein = avg(proteinList);
    const avgSleep = avg(sleepList);
    const avgScreen = avg(screenList);
    const avgDeficit = avg(deficits);
    const totalDeficit = deficits.reduce((a, b) => a + b, 0);
    const projectedKgDelta = deficits.length > 0 ? -(totalDeficit / 7700) : null;
    const avgWakeStr =
      wakeMins.length > 0
        ? minutesToWakeUpTime(
            wakeMins.reduce((a, b) => a + b, 0) / wakeMins.length
          )
        : null;
    const earliestWakeStr =
      wakeMins.length > 0 ? minutesToWakeUpTime(Math.min(...wakeMins)) : null;

    // Day Type breakdown
    const dayTypeMap = new Map<string, { count: number; calSum: number; calCount: number }>();
    for (const e of filteredEntries) {
      if (!e.dayType) continue;
      const prev = dayTypeMap.get(e.dayType) ?? { count: 0, calSum: 0, calCount: 0 };
      prev.count += 1;
      if (typeof e.calories === 'number' && e.calories > 0) {
        prev.calSum += e.calories;
        prev.calCount += 1;
      }
      dayTypeMap.set(e.dayType, prev);
    }
    const dayTypeTotal = Array.from(dayTypeMap.values()).reduce((a, b) => a + b.count, 0);
    const dayTypes = Array.from(dayTypeMap.entries())
      .map(([label, d]) => ({
        label,
        count: d.count,
        share: dayTypeTotal > 0 ? Math.round((d.count / dayTypeTotal) * 100) : 0,
        avgCals: d.calCount > 0 ? Math.round(d.calSum / d.calCount) : null,
      }))
      .sort((a, b) => b.count - a.count);

    // Trigger / Mood breakdown
    const triggerMap = new Map<string, { count: number; calSum: number; calCount: number }>();
    for (const e of filteredEntries) {
      if (!e.trigger) continue;
      const prev = triggerMap.get(e.trigger) ?? { count: 0, calSum: 0, calCount: 0 };
      prev.count += 1;
      if (typeof e.calories === 'number' && e.calories > 0) {
        prev.calSum += e.calories;
        prev.calCount += 1;
      }
      triggerMap.set(e.trigger, prev);
    }
    const triggerTotal = Array.from(triggerMap.values()).reduce((a, b) => a + b.count, 0);
    const triggers = Array.from(triggerMap.entries())
      .map(([label, d]) => ({
        label,
        count: d.count,
        share: triggerTotal > 0 ? Math.round((d.count / triggerTotal) * 100) : 0,
        avgCals: d.calCount > 0 ? Math.round(d.calSum / d.calCount) : null,
      }))
      .sort((a, b) => b.count - a.count);

    // Workout split breakdown
    const workoutMap = new Map<string, number>();
    for (const e of filteredEntries) {
      if (!e.workout) continue;
      workoutMap.set(e.workout, (workoutMap.get(e.workout) ?? 0) + 1);
    }
    const workoutTotal = Array.from(workoutMap.values()).reduce((a, b) => a + b, 0);
    const workouts = Array.from(workoutMap.entries())
      .map(([label, count]) => ({
        label,
        count,
        share: workoutTotal > 0 ? Math.round((count / workoutTotal) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    return {
      loggedDays: filteredEntries.length,
      lowestWeight: weights.length > 0 ? Math.min(...weights) : null,
      highestWeight: weights.length > 0 ? Math.max(...weights) : null,
      avgWeight: avg(weights),
      avgCalories: avgCalories !== null ? Math.round(avgCalories) : null,
      avgSteps: avgSteps !== null ? Math.round(avgSteps) : null,
      avgProtein: avgProtein !== null ? Math.round(avgProtein) : null,
      avgSleep: avgSleep !== null ? Number(avgSleep.toFixed(1)) : null,
      avgScreen: avgScreen !== null ? Number(avgScreen.toFixed(1)) : null,
      screenUnderCap,
      screenLoggedDays: screenList.length,
      avgWakeStr,
      earliestWakeStr,
      finYes,
      finTotal,
      finPct: finTotal > 0 ? Math.round((finYes / finTotal) * 100) : null,
      workoutsLogged,
      avgStudyMins: studyPositive.length > 0 ? Math.round(totalStudyMins / studyPositive.length) : null,
      totalStudyMins,
      studyDays: studyPositive.length,
      officeYes,
      officeTotal,
      officePct: officeTotal > 0 ? Math.round((officeYes / officeTotal) * 100) : null,
      avgDeficit: avgDeficit !== null ? Math.round(avgDeficit) : null,
      projectedKgDelta,
      dayTypes,
      triggers,
      workouts,
    };
  }, [filteredEntries, settings]);

  // ============================================================================
  // Weight Goal Projection Engine (7,700 kcal ≈ 1 kg fat)
  // ============================================================================
  const targetPlanDeficit = useMemo(() => {
    const maint = settings.baseMaintenance + settings.targetSteps * settings.caloriesPerStep;
    return Math.round(maint - settings.targetCalories);
  }, [settings]);

  const projection = useMemo(() => {
    const activeDeficit =
      paceMode === 'current'
        ? (stats.avgDeficit ?? targetPlanDeficit)
        : paceMode === 'target'
          ? targetPlanDeficit
          : 750;

    const dailyKgLoss = activeDeficit / 7700;
    const weeklyKgLoss = Number((dailyKgLoss * 7).toFixed(2));
    const kgRemaining = Math.max(0, currentWeight - settings.goalWeight);

    const daysToGoal =
      kgRemaining === 0
        ? 0
        : dailyKgLoss > 0.005
          ? Math.ceil(kgRemaining / dailyKgLoss)
          : null;

    const projectedGoalDate =
      daysToGoal === 0
        ? 'Goal Reached!'
        : daysToGoal !== null && daysToGoal <= 730
          ? formatFutureDate(daysToGoal)
          : null;

    const clampGoal = (w: number) =>
      Number(Math.max(settings.goalWeight, Math.min(180, w)).toFixed(1));

    const weightIn30d = clampGoal(currentWeight - dailyKgLoss * 30);
    const weightIn90d = clampGoal(currentWeight - dailyKgLoss * 90);

    const paceLabel =
      paceMode === 'current'
        ? stats.avgDeficit != null
          ? 'Current Logged Pace'
          : 'Planned Cut Pace'
        : paceMode === 'target'
          ? 'Target Cut Plan'
          : 'Strict (+750 kcal/d)';

    // Build combined Actual + Future Projected points for the interactive line graph
    const actualWeightEntries = chronological
      .filter((e) => typeof e.weight === 'number' && e.weight > 0)
      .slice(-8);

    const actualPoints: LineChartPoint[] = actualWeightEntries.map((e) => ({
      id: `act-${e.date}`,
      label: formatShortDate(e.date),
      value: e.weight as number,
      projected: false,
      detail: e.dayType ?? undefined,
    }));

    if (actualPoints.length === 0) {
      actualPoints.push({
        id: 'act-start',
        label: 'Now',
        value: currentWeight,
        projected: false,
      });
    }

    const futureHorizons = [14, 30, 60, 90];
    const projectedPoints: LineChartPoint[] = futureHorizons.map((daysAhead) => {
      const est = clampGoal(currentWeight - dailyKgLoss * daysAhead);
      return {
        id: `proj-${daysAhead}`,
        label: `+${daysAhead}d`,
        value: est,
        projected: true,
        detail: `${formatFutureShort(daysAhead)} (${paceLabel})`,
      };
    });

    return {
      activeDeficit,
      weeklyKgLoss,
      daysToGoal,
      projectedGoalDate,
      weightIn30d,
      weightIn90d,
      paceLabel,
      graphPoints: [...actualPoints, ...projectedPoints],
    };
  }, [paceMode, stats.avgDeficit, targetPlanDeficit, currentWeight, settings.goalWeight, chronological]);

  // Activity / Nutrition Interactive Line Graph Points
  const calorieLinePoints = useMemo<LineChartPoint[]>(() => {
    return chronological
      .filter((e) => typeof e.calories === 'number' && e.calories > 0)
      .slice(-12)
      .map((e) => {
        const def = computeDailyDeficit(e, settings);
        return {
          id: `cal-${e.date}`,
          label: formatShortDate(e.date),
          value: e.calories as number,
          detail: def != null ? `${def >= 0 ? '+' : ''}${def} kcal deficit` : undefined,
        };
      });
  }, [chronological, settings]);

  const stepsLinePoints = useMemo<LineChartPoint[]>(() => {
    return chronological
      .filter((e) => typeof e.steps === 'number' && e.steps >= 0)
      .slice(-12)
      .map((e) => ({
        id: `stp-${e.date}`,
        label: formatShortDate(e.date),
        value: e.steps as number,
        detail: `+${Math.round((e.steps as number) * settings.caloriesPerStep)} kcal burn`,
      }));
  }, [chronological, settings.caloriesPerStep]);

  const studyLinePoints = useMemo<LineChartPoint[]>(() => {
    return chronological
      .map((e) => {
        const mins =
          typeof e.studyMinutes === 'number' && e.studyMinutes >= 0
            ? e.studyMinutes
            : typeof e.focusHours === 'number' && e.focusHours > 0
              ? Math.round(e.focusHours * 60)
              : null;
        return mins !== null ? { date: e.date, mins, log: e.studyLog } : null;
      })
      .filter((x): x is { date: string; mins: number; log: string | null | undefined } => x !== null)
      .slice(-12)
      .map((x) => ({
        id: `std-${x.date}`,
        label: formatShortDate(x.date),
        value: x.mins,
        detail: x.log ? x.log.slice(0, 48) : `${(x.mins / 60).toFixed(1)}h`,
      }));
  }, [chronological]);

  const weightRefLines = useMemo<ReferenceLine[]>(
    () => [
      {
        value: settings.goalWeight,
        label: `Goal ${settings.goalWeight.toFixed(1)} kg`,
        color: Palette.sage,
      },
    ],
    [settings.goalWeight]
  );

  const calorieRefLines = useMemo<ReferenceLine[]>(
    () => [
      {
        value: settings.baseMaintenance,
        label: `Maint ${settings.baseMaintenance}`,
        color: Palette.terracotta,
      },
      {
        value: settings.targetCalories,
        label: `Target ${settings.targetCalories}`,
        color: Palette.sage,
      },
    ],
    [settings.baseMaintenance, settings.targetCalories]
  );

  const stepsRefLines = useMemo<ReferenceLine[]>(
    () => [
      {
        value: settings.targetSteps,
        label: `Goal ${(settings.targetSteps / 1000).toFixed(0)}k`,
        color: Palette.sage,
      },
    ],
    [settings.targetSteps]
  );

  const handleRunAiAnalysis = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setAiLoading(true);
    setAiError(null);
    const res = await generateAiStatsAnalysis({
      entries,
      settings,
      projection: {
        currentWeight,
        goalWeight: settings.goalWeight,
        paceLabel: projection.paceLabel,
        dailyDeficit: projection.activeDeficit,
        weeklyKgLoss: projection.weeklyKgLoss,
        projectedGoalDate: projection.projectedGoalDate,
        weightIn30d: projection.weightIn30d,
        weightIn90d: projection.weightIn90d,
        avgWakeUp: stats.avgWakeStr,
        avgScreenHours: stats.avgScreen,
        finasteridePct: stats.finPct,
      },
    });
    setAiLoading(false);
    if (res.ok && res.analysis) {
      setAiAnalysis(res.analysis);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } else {
      setAiError(res.error ?? 'Could not run AI analysis.');
    }
  };

  const totalChangeFromStart = Number((currentWeight - settings.startingWeight).toFixed(2));
  const remainingToGoal = Number((currentWeight - settings.goalWeight).toFixed(2));
  const totalGoalSpan = settings.startingWeight - settings.goalWeight;
  const goalProgressPct =
    totalGoalSpan > 0
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round(((settings.startingWeight - currentWeight) / totalGoalSpan) * 100)
          )
        )
      : 0;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.eyebrow}>LIVE SHEET ANALYTICS</Text>
          <Text style={styles.title}>Statistics</Text>
        </View>
        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            onPullFromSheet();
          }}
          disabled={syncingFromSheet}
          style={({ pressed }) => [styles.refreshPill, pressed && styles.pressed]}
        >
          {syncingFromSheet ? (
            <ActivityIndicator size="small" color={Palette.teal} />
          ) : (
            <Ionicons name="refresh" size={15} color={Palette.teal} />
          )}
          <Text style={styles.refreshText}>
            {syncingFromSheet ? 'Syncing' : 'Sync'}
          </Text>
        </Pressable>
      </View>

      {/* Range Filter Pills */}
      <View style={styles.rangeRow}>
        {(
          [
            { key: '7d', label: 'Last 7 Days' },
            { key: '30d', label: 'Last 30 Days' },
            { key: 'all', label: 'All Time' },
          ] as const
        ).map((item) => {
          const active = range === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setRange(item.key);
              }}
              style={[styles.rangePill, active && styles.rangePillActive]}
            >
              <Text style={[styles.rangeText, active && styles.rangeTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Journey Hero Card */}
      <LinearGradient
        colors={[Palette.heroStart, Palette.heroEnd]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.heroCard}
      >
        <View style={styles.heroTop}>
          <View>
            <Text style={styles.heroEyebrow}>WEIGHT JOURNEY</Text>
            <View style={styles.heroValRow}>
              <Text style={styles.heroWeight}>{currentWeight.toFixed(1)}</Text>
              <Text style={styles.heroUnit}>kg</Text>
              <View
                style={[
                  styles.deltaPill,
                  {
                    backgroundColor:
                      totalChangeFromStart <= 0
                        ? 'rgba(168, 230, 207, 0.2)'
                        : 'rgba(246, 184, 179, 0.22)',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.deltaPillText,
                    { color: totalChangeFromStart <= 0 ? '#A8E6CF' : '#F6B8B3' },
                  ]}
                >
                  {totalChangeFromStart > 0 ? '+' : ''}
                  {totalChangeFromStart.toFixed(2)} kg
                </Text>
              </View>
            </View>
          </View>
          <View style={styles.goalRingBox}>
            <Text style={styles.goalPct}>{goalProgressPct}%</Text>
            <Text style={styles.goalSub}>to {settings.goalWeight}kg</Text>
          </View>
        </View>

        <View style={styles.heroTrack}>
          <View style={[styles.heroFill, { width: `${goalProgressPct}%` }]} />
        </View>
        <View style={styles.heroTrackLabels}>
          <Text style={styles.heroTrackLabel}>Start {settings.startingWeight.toFixed(1)} kg</Text>
          <Text style={styles.heroTrackLabel}>
            {remainingToGoal > 0
              ? `${remainingToGoal.toFixed(1)} kg left`
              : 'Goal Reached!'}
          </Text>
          <Text style={styles.heroTrackLabel}>Goal {settings.goalWeight.toFixed(1)} kg</Text>
        </View>

        <View style={styles.heroDivider} />

        <View style={styles.heroBottomRow}>
          <View style={styles.heroStat}>
            <Text style={styles.heroStatLabel}>7-Day Avg</Text>
            <Text style={styles.heroStatVal}>
              {sevenDayAvg != null ? `${sevenDayAvg.toFixed(2)} kg` : '—'}
            </Text>
          </View>
          <View style={styles.heroStat}>
            <Text style={styles.heroStatLabel}>Days Logged</Text>
            <Text style={styles.heroStatVal}>{stats.loggedDays}</Text>
          </View>
          <View style={styles.heroStat}>
            <Text style={styles.heroStatLabel}>Active Streak</Text>
            <Text style={styles.heroStatVal}>{streak}d</Text>
          </View>
        </View>
      </LinearGradient>

      {/* Your Proof & Correlations Card */}
      {(() => {
        const correlations = computeCorrelationInsights(entries);
        const loopInfo = calculateLoopStreak(entries);
        const totalFocusHrs = Object.values(entries).reduce(
          (acc, e) => acc + (typeof e.focusHours === 'number' ? e.focusHours : 0),
          0
        );
        return (
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                <Ionicons name="git-compare-outline" size={18} color={Palette.terracotta} />
                <Text style={styles.cardTitle}>Your Proof & Loop Insights</Text>
              </View>
              <Text style={styles.cardBadge}>
                {loopInfo.fullStreak}d loop · {totalFocusHrs.toFixed(1)}h focus
              </Text>
            </View>
            {correlations.length === 0 ? (
              <Text style={styles.emptyChartText}>
                Log Shower, Wake-Up, Room Reset, and Screen Time for a few days to unlock real personal correlations (e.g. Shower days vs. Screen Time).
              </Text>
            ) : (
              <View style={{ gap: 9 }}>
                {correlations.map((c) => (
                  <View key={c.id} style={styles.corrRow}>
                    <View style={styles.corrIcon}>
                      <Ionicons
                        name={c.icon as keyof typeof Ionicons.glyphMap}
                        size={16}
                        color={c.tone === 'positive' ? Palette.sage : Palette.tealMid}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                        <Text style={styles.corrTitle}>{c.title}</Text>
                        <Text style={[styles.corrHeadline, c.tone === 'positive' && { color: Palette.sage }]}>
                          {c.headline}
                        </Text>
                      </View>
                      <Text style={styles.corrDetail}>{c.detail}</Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>
        );
      })()}

      {/* Weight Trajectory & Goal Projections Graph */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Ionicons name="analytics-outline" size={18} color={Palette.teal} />
            <Text style={styles.cardTitle}>Weight Trajectory & Projections</Text>
          </View>
        </View>

        {/* Pace Scenario Selector */}
        <View style={styles.paceRow}>
          {(
            [
              { key: 'current', label: 'Current Pace' },
              { key: 'target', label: 'Target Cut' },
              { key: 'strict', label: 'Strict (+750)' },
            ] as const
          ).map((p) => {
            const active = paceMode === p.key;
            return (
              <Pressable
                key={p.key}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setPaceMode(p.key);
                }}
                style={[styles.pacePill, active && styles.pacePillActive]}
              >
                <Text style={[styles.paceText, active && styles.paceTextActive]}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Legend */}
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: Palette.teal }]} />
            <Text style={styles.legendText}>Actual</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: Palette.terracotta }]} />
            <Text style={styles.legendText}>Projected ({projection.activeDeficit >= 0 ? '+' : ''}{projection.activeDeficit} kcal/d)</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: Palette.sage }]} />
            <Text style={styles.legendText}>Goal</Text>
          </View>
        </View>

        <InteractiveLineGraph
          points={projection.graphPoints}
          unit="kg"
          decimals={1}
          lineColor={Palette.teal}
          projectedColor={Palette.terracotta}
          referenceLines={weightRefLines}
          height={186}
        />

        {/* Projection Milestones Strip */}
        <View style={styles.projStrip}>
          <View style={styles.projTile}>
            <Text style={styles.projLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>EST. GOAL DATE</Text>
            <Text style={styles.projVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76}>
              {projection.projectedGoalDate ?? 'Need deficit'}
            </Text>
            <Text style={styles.projSub}>
              {projection.weeklyKgLoss > 0
                ? `-${projection.weeklyKgLoss.toFixed(2)} kg / wk`
                : 'Surplus / flat'}
            </Text>
          </View>
          <View style={styles.projTile}>
            <Text style={styles.projLabel}>IN 30 DAYS</Text>
            <Text style={styles.projVal}>{projection.weightIn30d.toFixed(1)} kg</Text>
            <Text style={styles.projSub}>
              {(projection.weightIn30d - currentWeight).toFixed(1)} kg Δ
            </Text>
          </View>
          <View style={styles.projTile}>
            <Text style={styles.projLabel}>IN 90 DAYS</Text>
            <Text style={styles.projVal}>{projection.weightIn90d.toFixed(1)} kg</Text>
            <Text style={styles.projSub}>
              {(projection.weightIn90d - currentWeight).toFixed(1)} kg Δ
            </Text>
          </View>
        </View>
      </View>

      {/* Gemini AI Deep Analysis Card */}
      <View style={styles.aiCard}>
        <View style={styles.aiHeader}>
          <View style={styles.aiIconCircle}>
            <Ionicons name="sparkles" size={18} color={Palette.cream} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.aiEyebrow}>GEMINI AI ANALYST</Text>
            <Text style={styles.aiTitle}>Deep Pattern Analysis</Text>
          </View>
          {aiAnalysis && (
            <View style={styles.scorePill}>
              <Text style={styles.scoreVal}>{aiAnalysis.momentumScore}</Text>
              <Text style={styles.scoreUnit}>/100</Text>
            </View>
          )}
        </View>

        {!aiAnalysis && !aiLoading && (
          <Text style={styles.aiIntro}>
            Let Gemini inspect your real Google Sheet trends, projections, wake-up times, screen time, and triggers to pinpoint what’s working and your #1 blind spot.
          </Text>
        )}

        {aiError ? (
          <View style={styles.aiErrorBox}>
            <Text style={styles.aiErrorText}>{aiError}</Text>
          </View>
        ) : null}

        {aiAnalysis && (
          <View style={styles.aiBody}>
            <Text style={styles.aiHeadline}>{aiAnalysis.headline}</Text>
            <Text style={styles.aiVerdict}>{aiAnalysis.projectionVerdict}</Text>

            {aiAnalysis.whatsWorking.length > 0 && (
              <View style={styles.aiSection}>
                <Text style={styles.aiSubLabel}>WHAT’S WORKING</Text>
                {aiAnalysis.whatsWorking.map((item, i) => (
                  <View key={`w-${i}`} style={styles.bulletRow}>
                    <Ionicons name="checkmark-circle" size={15} color={Palette.sage} />
                    <Text style={styles.bulletText}>{item}</Text>
                  </View>
                ))}
              </View>
            )}

            {aiAnalysis.blindSpots.length > 0 && (
              <View style={styles.aiSection}>
                <Text style={styles.aiSubLabel}>BLIND SPOTS & WATCHOUTS</Text>
                {aiAnalysis.blindSpots.map((item, i) => (
                  <View key={`b-${i}`} style={styles.bulletRow}>
                    <Ionicons name="alert-circle" size={15} color={Palette.terracotta} />
                    <Text style={styles.bulletText}>{item}</Text>
                  </View>
                ))}
              </View>
            )}

            <View style={styles.aiActionBanner}>
              <Text style={styles.aiActionLabel}>NEXT 72 HOURS FOCUS</Text>
              <Text style={styles.aiActionText}>{aiAnalysis.nextAction}</Text>
            </View>

            <Text style={styles.aiMeta}>
              Analyzed {aiAnalysis.analyzedEntryCount}{' '}
              {aiAnalysis.analyzedEntryCount === 1 ? 'day' : 'days'} via {aiAnalysis.modelUsed}
              {allSortedDesc.length > aiAnalysis.analyzedEntryCount
                ? ` · ${allSortedDesc.length - aiAnalysis.analyzedEntryCount} new logged`
                : ''}
            </Text>
          </View>
        )}

        <Pressable
          onPress={handleRunAiAnalysis}
          disabled={aiLoading}
          style={({ pressed }) => [styles.aiBtn, pressed && styles.pressed]}
        >
          {aiLoading ? (
            <>
              <ActivityIndicator size="small" color={Palette.cream} />
              <Text style={styles.aiBtnText}>Analyzing your Google Sheet…</Text>
            </>
          ) : (
            <>
              <Ionicons name="sparkles-outline" size={16} color={Palette.cream} />
              <Text style={styles.aiBtnText}>
                {aiAnalysis ? 'Refresh AI Analysis' : 'Generate AI Analysis'}
              </Text>
            </>
          )}
        </Pressable>
      </View>

      {/* Interactive Calories & Steps Line Graph */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Ionicons
              name={
                activityTab === 'calories'
                  ? 'flame-outline'
                  : activityTab === 'steps'
                    ? 'footsteps-outline'
                    : 'timer-outline'
              }
              size={18}
              color={Palette.terracotta}
            />
            <Text style={styles.cardTitle}>
              {activityTab === 'calories'
                ? 'Calorie Intake Graph'
                : activityTab === 'steps'
                  ? 'Daily Steps Graph'
                  : 'Study Minutes Graph'}
            </Text>
          </View>
          <View style={styles.miniToggle}>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setActivityTab('calories');
              }}
              style={[
                styles.miniToggleBtn,
                activityTab === 'calories' && styles.miniToggleBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.miniToggleText,
                  activityTab === 'calories' && styles.miniToggleTextActive,
                ]}
              >
                Cals
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setActivityTab('steps');
              }}
              style={[
                styles.miniToggleBtn,
                activityTab === 'steps' && styles.miniToggleBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.miniToggleText,
                  activityTab === 'steps' && styles.miniToggleTextActive,
                ]}
              >
                Steps
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setActivityTab('study');
              }}
              style={[
                styles.miniToggleBtn,
                activityTab === 'study' && styles.miniToggleBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.miniToggleText,
                  activityTab === 'study' && styles.miniToggleTextActive,
                ]}
              >
                Study
              </Text>
            </Pressable>
          </View>
        </View>

        {activityTab === 'calories' ? (
          <InteractiveLineGraph
            points={calorieLinePoints}
            unit="kcal"
            decimals={0}
            lineColor={Palette.terracotta}
            referenceLines={calorieRefLines}
            height={172}
            emptyText="Log daily calories to see your intake graph vs. maintenance."
          />
        ) : activityTab === 'steps' ? (
          <InteractiveLineGraph
            points={stepsLinePoints}
            unit="steps"
            decimals={0}
            lineColor={Palette.teal}
            referenceLines={stepsRefLines}
            height={172}
            emptyText="Log or sync daily steps to see your movement graph."
          />
        ) : (
          <InteractiveLineGraph
            points={studyLinePoints}
            unit="min"
            decimals={0}
            lineColor={Palette.sage}
            height={172}
            emptyText="Complete a Study Timer session to plot your daily study minutes."
          />
        )}
      </View>

      {/* Core Averages Grid (2x3) */}
      <Text style={styles.sectionTitle}>HABIT & PERFORMANCE AVERAGES</Text>
      <View style={styles.kpiGrid}>
        <View style={styles.kpiCard}>
          <View style={styles.kpiHead}>
            <Ionicons name="flame-outline" size={16} color={Palette.terracotta} />
            <Text style={styles.kpiLabel}>Avg Calories</Text>
          </View>
          <Text style={styles.kpiVal}>
            {stats.avgCalories != null ? stats.avgCalories.toLocaleString() : '—'}
          </Text>
          <Text style={styles.kpiSub}>
            {stats.avgDeficit != null
              ? `Deficit ${stats.avgDeficit >= 0 ? '+' : ''}${stats.avgDeficit} kcal/d`
              : `Target ${settings.targetCalories.toLocaleString()} kcal`}
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <View style={styles.kpiHead}>
            <Ionicons name="footsteps-outline" size={16} color={Palette.teal} />
            <Text style={styles.kpiLabel}>Avg Steps</Text>
          </View>
          <Text style={styles.kpiVal}>
            {stats.avgSteps != null ? stats.avgSteps.toLocaleString() : '—'}
          </Text>
          <Text style={styles.kpiSub}>
            Target {settings.targetSteps.toLocaleString()} / day
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <View style={styles.kpiHead}>
            <Ionicons name="alarm-outline" size={16} color={Palette.terracotta} />
            <Text style={styles.kpiLabel}>Avg Wake-Up</Text>
          </View>
          <Text style={styles.kpiVal}>{stats.avgWakeStr ?? '—'}</Text>
          <Text style={styles.kpiSub}>
            {stats.earliestWakeStr ? `Earliest ${stats.earliestWakeStr}` : 'Log via Today'}
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <View style={styles.kpiHead}>
            <Ionicons name="phone-portrait-outline" size={16} color={Palette.teal} />
            <Text style={styles.kpiLabel}>Avg Screen Time</Text>
          </View>
          <Text style={styles.kpiVal}>
            {stats.avgScreen != null ? formatHoursAsHM(stats.avgScreen) : '—'}
          </Text>
          <Text style={styles.kpiSub}>
            {stats.screenLoggedDays > 0
              ? `${stats.screenUnderCap}/${stats.screenLoggedDays} days ≤ ${settings.targetScreenTime.toFixed(1)}h`
              : `Cap ${settings.targetScreenTime.toFixed(1)}h / day`}
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <View style={styles.kpiHead}>
            <Ionicons name="medkit-outline" size={16} color={Palette.sage} />
            <Text style={styles.kpiLabel}>Finasteride</Text>
          </View>
          <Text style={styles.kpiVal}>
            {stats.finPct != null ? `${stats.finPct}%` : '—'}
          </Text>
          <Text style={styles.kpiSub}>
            {stats.finTotal > 0 ? `${stats.finYes}/${stats.finTotal} days taken` : 'No logs yet'}
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <View style={styles.kpiHead}>
            <Ionicons name="moon-outline" size={16} color={Palette.teal} />
            <Text style={styles.kpiLabel}>Sleep & Protein</Text>
          </View>
          <Text style={styles.kpiVal}>
            {stats.avgSleep != null ? `${stats.avgSleep}h` : '—'}
          </Text>
          <Text style={styles.kpiSub}>
            {stats.avgProtein != null
              ? `Avg Protein: ${stats.avgProtein}g`
              : `${stats.workoutsLogged} workouts logged`}
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <View style={styles.kpiHead}>
            <Ionicons name="timer-outline" size={16} color={Palette.sage} />
            <Text style={styles.kpiLabel}>Avg Study</Text>
          </View>
          <Text style={styles.kpiVal}>
            {stats.avgStudyMins != null ? `${stats.avgStudyMins}m` : '—'}
          </Text>
          <Text style={styles.kpiSub}>
            {stats.studyDays > 0
              ? `${stats.totalStudyMins}m total · ${stats.studyDays}d studied`
              : 'Start a strict timer'}
          </Text>
        </View>

        <View style={styles.kpiCard}>
          <View style={styles.kpiHead}>
            <Ionicons name="briefcase-outline" size={16} color={Palette.teal} />
            <Text style={styles.kpiLabel}>Office Days</Text>
          </View>
          <Text style={styles.kpiVal}>
            {stats.officePct != null ? `${stats.officePct}%` : '—'}
          </Text>
          <Text style={styles.kpiSub}>
            {stats.officeTotal > 0
              ? `${stats.officeYes}/${stats.officeTotal} days in office`
              : 'No office logs yet'}
          </Text>
        </View>
      </View>

      {/* Day Type Breakdown */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Ionicons name="ribbon-outline" size={18} color={Palette.teal} />
            <Text style={styles.cardTitle}>Day Type Breakdown</Text>
          </View>
        </View>
        {stats.dayTypes.length === 0 ? (
          <Text style={styles.emptyChartText}>No Day Types logged in this period yet.</Text>
        ) : (
          <View style={styles.breakdownList}>
            {stats.dayTypes.map((dt) => {
              const dtColor = DayTypeColors[dt.label] ?? {
                bg: Palette.sandLight,
                fg: Palette.teal,
              };
              return (
                <View key={dt.label} style={styles.breakdownRow}>
                  <View style={styles.breakdownTop}>
                    <View style={[styles.dtPill, { backgroundColor: dtColor.bg }]}>
                      <Text style={[styles.dtPillText, { color: dtColor.fg }]}>
                        {dt.label}
                      </Text>
                    </View>
                    <Text style={styles.breakdownMeta}>
                      {dt.count}d ({dt.share}%)
                      {dt.avgCals != null ? ` · avg ${dt.avgCals.toLocaleString()} kcal` : ''}
                    </Text>
                  </View>
                  <View style={styles.hBarTrack}>
                    <View
                      style={[
                        styles.hBarFill,
                        { width: `${Math.max(8, dt.share)}%`, backgroundColor: dtColor.fg },
                      ]}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* Trigger / Mood & Workout Split */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Ionicons name="sparkles-outline" size={18} color={Palette.terracotta} />
            <Text style={styles.cardTitle}>Trigger & Mood Patterns</Text>
          </View>
        </View>
        {stats.triggers.length === 0 ? (
          <Text style={styles.emptyChartText}>No triggers logged in this period yet.</Text>
        ) : (
          <View style={styles.breakdownList}>
            {stats.triggers.map((t) => (
              <View key={t.label} style={styles.breakdownRow}>
                <View style={styles.breakdownTop}>
                  <Text style={styles.breakdownLabel}>{t.label}</Text>
                  <Text style={styles.breakdownMeta}>
                    {t.count}d ({t.share}%)
                    {t.avgCals != null ? ` · avg ${t.avgCals.toLocaleString()} kcal` : ''}
                  </Text>
                </View>
                <View style={styles.hBarTrack}>
                  <View
                    style={[
                      styles.hBarFill,
                      {
                        width: `${Math.max(8, t.share)}%`,
                        backgroundColor:
                          t.label === 'On Track' ? Palette.sage : Palette.terracotta,
                      },
                    ]}
                  />
                </View>
              </View>
            ))}
          </View>
        )}
      </View>

      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Ionicons name="barbell-outline" size={18} color={Palette.teal} />
            <Text style={styles.cardTitle}>Workout Split</Text>
          </View>
          <Text style={styles.cardBadge}>{stats.workoutsLogged} sessions</Text>
        </View>
        {stats.workouts.length === 0 ? (
          <Text style={styles.emptyChartText}>No workouts logged in this period yet.</Text>
        ) : (
          <View style={styles.breakdownList}>
            {stats.workouts.map((w) => (
              <View key={w.label} style={styles.breakdownRow}>
                <View style={styles.breakdownTop}>
                  <Text style={styles.breakdownLabel}>{w.label}</Text>
                  <Text style={styles.breakdownMeta}>
                    {w.count} {w.count === 1 ? 'day' : 'days'} ({w.share}%)
                  </Text>
                </View>
                <View style={styles.hBarTrack}>
                  <View
                    style={[
                      styles.hBarFill,
                      {
                        width: `${Math.max(8, w.share)}%`,
                        backgroundColor:
                          w.label === 'Rest' ? Palette.sandDark : Palette.teal,
                      },
                    ]}
                  />
                </View>
              </View>
            ))}
          </View>
        )}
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
    marginBottom: 14,
  },
  eyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.15,
    color: Palette.terracotta,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.7,
    color: Palette.teal,
    marginTop: 2,
  },
  refreshPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    ...Shadows.pill,
  },
  refreshText: {
    fontSize: 12,
    fontWeight: '800',
    color: Palette.teal,
  },
  rangeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  rangePill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: Radius.pill,
    alignItems: 'center',
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    ...Shadows.pill,
  },
  rangePillActive: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  rangeText: {
    fontSize: 12,
    fontWeight: '700',
    color: Palette.ink,
    ...Type.tabular,
  },
  rangeTextActive: {
    color: Palette.cream,
  },
  heroCard: {
    borderRadius: Radius.xxl,
    padding: 20,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: Palette.heroEdge,
    ...Shadows.hero,
  },
  heroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  heroEyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.15,
    color: Palette.heroTextMuted,
  },
  heroValRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginTop: 4,
  },
  heroWeight: {
    fontSize: 40,
    fontWeight: '800',
    color: Palette.heroText,
    letterSpacing: -1.1,
    ...Type.tabular,
  },
  heroUnit: {
    fontSize: 16,
    fontWeight: '600',
    color: Palette.heroTextMuted,
  },
  deltaPill: {
    marginLeft: 4,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: Radius.pill,
  },
  deltaPillText: {
    fontSize: 11,
    fontWeight: '800',
    ...Type.tabular,
  },
  goalRingBox: {
    backgroundColor: Palette.heroGlass,
    borderWidth: 1,
    borderColor: Palette.heroGlassBorder,
    borderRadius: Radius.lg,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  goalPct: {
    fontSize: 20,
    fontWeight: '800',
    color: Palette.heroText,
    ...Type.tabular,
  },
  goalSub: {
    fontSize: 10,
    fontWeight: '700',
    color: Palette.heroTextMuted,
    ...Type.tabular,
  },
  heroTrack: {
    height: 8,
    borderRadius: Radius.pill,
    backgroundColor: Palette.heroGlass,
    overflow: 'hidden',
    marginTop: 14,
  },
  heroFill: {
    height: '100%',
    borderRadius: Radius.pill,
    backgroundColor: '#A8E6CF',
  },
  heroTrackLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  heroTrackLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: Palette.heroTextMuted,
    ...Type.tabular,
  },
  heroDivider: {
    height: 1,
    backgroundColor: Palette.heroDivider,
    marginVertical: 14,
  },
  heroBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  heroStat: {
    flex: 1,
  },
  heroStatLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: Palette.heroTextMuted,
  },
  heroStatVal: {
    fontSize: 15.5,
    fontWeight: '800',
    color: Palette.heroText,
    marginTop: 2,
    ...Type.tabular,
  },
  paceRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 10,
  },
  pacePill: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    alignItems: 'center',
    backgroundColor: Palette.surfaceAlt,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  pacePillActive: {
    backgroundColor: Palette.terracotta,
    borderColor: Palette.terracotta,
  },
  paceText: {
    fontSize: 11,
    fontWeight: '700',
    color: Palette.ink,
  },
  paceTextActive: {
    color: Palette.white,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '600',
    color: Palette.inkSecondary,
  },
  projStrip: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  projTile: {
    flex: 1,
    minWidth: 0,
    backgroundColor: Palette.surfaceAlt,
    borderRadius: Radius.md,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  projLabel: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.7,
    color: Palette.terracotta,
  },
  projVal: {
    fontSize: 13.5,
    fontWeight: '800',
    color: Palette.teal,
    marginTop: 3,
    ...Type.tabular,
  },
  projSub: {
    fontSize: 10,
    fontWeight: '600',
    color: Palette.inkSecondary,
    marginTop: 2,
    ...Type.tabular,
  },
  aiCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: Palette.accentBorder,
    marginBottom: 16,
    ...Shadows.card,
  },
  aiHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginBottom: 10,
  },
  aiIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Palette.terracotta,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.pill,
  },
  aiEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    color: Palette.terracotta,
  },
  aiTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: Palette.teal,
  },
  scorePill: {
    flexDirection: 'row',
    alignItems: 'baseline',
    backgroundColor: Palette.teal,
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: 6,
  },
  scoreVal: {
    fontSize: 17,
    fontWeight: '800',
    color: Palette.cream,
    ...Type.tabular,
  },
  scoreUnit: {
    fontSize: 10,
    fontWeight: '700',
    color: Palette.sand,
    marginLeft: 1,
  },
  aiIntro: {
    fontSize: 12,
    color: Palette.inkSecondary,
    lineHeight: 18,
    marginBottom: 12,
  },
  aiErrorBox: {
    backgroundColor: Palette.crimsonBg,
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
  },
  aiErrorText: {
    fontSize: 12,
    fontWeight: '700',
    color: Palette.crimson,
  },
  aiBody: {
    marginBottom: 12,
  },
  aiHeadline: {
    fontSize: 15,
    fontWeight: '800',
    color: Palette.teal,
    lineHeight: 21,
  },
  aiVerdict: {
    fontSize: 12,
    color: Palette.inkSecondary,
    lineHeight: 18,
    marginTop: 5,
  },
  aiSection: {
    marginTop: 12,
    gap: 6,
  },
  aiSubLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
    color: Palette.tealMuted,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
  },
  bulletText: {
    flex: 1,
    fontSize: 12,
    color: Palette.ink,
    lineHeight: 18,
  },
  aiActionBanner: {
    marginTop: 13,
    backgroundColor: Palette.teal,
    borderRadius: 6,
    padding: 13,
  },
  aiActionLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    color: Palette.sand,
    marginBottom: 3,
  },
  aiActionText: {
    fontSize: 13,
    fontWeight: '700',
    color: Palette.cream,
    lineHeight: 19,
  },
  aiMeta: {
    fontSize: 10,
    color: Palette.inkMuted,
    marginTop: 8,
    textAlign: 'right',
  },
  aiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: Palette.terracotta,
    paddingVertical: 12,
    borderRadius: 6,
    ...Shadows.pill,
  },
  aiBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: Palette.cream,
  },
  miniToggle: {
    flexDirection: 'row',
    backgroundColor: Palette.surfaceAlt,
    borderRadius: Radius.pill,
    padding: 3,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  miniToggleBtn: {
    paddingVertical: 4,
    paddingHorizontal: 11,
    borderRadius: Radius.pill,
  },
  miniToggleBtnActive: {
    backgroundColor: Palette.teal,
  },
  miniToggleText: {
    fontSize: 11,
    fontWeight: '800',
    color: Palette.teal,
  },
  miniToggleTextActive: {
    color: Palette.cream,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.15,
    color: Palette.tealMuted,
    marginBottom: 10,
    marginLeft: 2,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 18,
  },
  kpiCard: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    padding: 14,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    ...Shadows.card,
  },
  kpiHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: Palette.inkSecondary,
  },
  kpiVal: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: Palette.teal,
    marginTop: 6,
    ...Type.tabular,
  },
  kpiSub: {
    fontSize: 11,
    fontWeight: '600',
    color: Palette.inkMuted,
    marginTop: 2,
    ...Type.tabular,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    marginBottom: 16,
    ...Shadows.card,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  cardTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    letterSpacing: -0.25,
    color: Palette.teal,
    flexShrink: 1,
  },
  cardBadge: {
    fontSize: 11,
    fontWeight: '800',
    color: Palette.teal,
    backgroundColor: Palette.surfaceAlt,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: Radius.pill,
    ...Type.tabular,
  },
  emptyChartText: {
    fontSize: 12,
    color: Palette.inkSecondary,
    textAlign: 'center',
    paddingVertical: 14,
  },
  breakdownList: {
    gap: 11,
  },
  breakdownRow: {
    gap: 5,
  },
  breakdownTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  breakdownLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Palette.ink,
  },
  breakdownMeta: {
    fontSize: 11,
    fontWeight: '700',
    color: Palette.inkSecondary,
    ...Type.tabular,
  },
  dtPill: {
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: 4,
  },
  dtPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  hBarTrack: {
    height: 7,
    borderRadius: 2,
    backgroundColor: Palette.sandLight,
    overflow: 'hidden',
  },
  hBarFill: {
    height: '100%',
    borderRadius: 2,
  },
  pressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.9,
  },
  corrRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Palette.surfaceAlt,
    borderRadius: Radius.md,
    padding: 11,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  corrIcon: {
    width: 32,
    height: 32,
    borderRadius: 4,
    backgroundColor: Palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  corrTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: Palette.teal,
  },
  corrHeadline: {
    fontSize: 12,
    fontWeight: '800',
    color: Palette.terracotta,
    ...Type.tabular,
  },
  corrDetail: {
    fontSize: 11.5,
    color: Palette.inkSecondary,
    marginTop: 2,
    lineHeight: 16,
  },
}));
