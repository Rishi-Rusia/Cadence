import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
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
import { AppSettings, CheckInMode, DailyEntry } from '../types/fitness';
import {
  calculateStreak,
  formatReadableDate,
  getLatestWeight,
  getLocalDateKey,
  getSevenDayAverageWeight,
} from '../services/storage';
import { isSyncConfigured } from '../services/sheetsSync';
import { formatHoursAsHM, getNowWakeUpTime } from '../services/screenTime';
import { CircularStepsCard } from '../components/CircularStepsCard';
import { WakeUpTimePicker } from '../components/WakeUpTimePicker';
import { StatsScreen } from './StatsScreen';

type OverviewTab = 'snapshot' | 'trends';

interface OverviewScreenProps {
  entries: Record<string, DailyEntry>;
  settings: AppSettings;
  syncingPending: boolean;
  syncingFromSheet: boolean;
  liveGoogleFitSteps: number | null;
  googleFitConnected: boolean;
  refreshingSteps: boolean;
  liveScreenTimeHours: number | null;
  liveScreenTimeFormatted: string | null;
  screenTimeConnected: boolean;
  refreshingScreenTime: boolean;
  savingWakeUp: boolean;
  generatingSummary?: boolean;
  onStartCheckIn: (mode: CheckInMode, dateKey?: string) => void;
  onStartAiCoach: (mode: CheckInMode, dateKey?: string) => void;
  onRefreshGoogleFit: () => void;
  onRefreshScreenTime: () => void;
  onLogWakeUpTime: (wakeUpTime: string) => Promise<{ synced: boolean; message: string }>;
  onGenerateDaySummary?: () => void;
  onToggleOffice?: () => void;
  onSyncPending: () => void;
  onPullFromSheet: () => void;
  onOpenScreenTime: () => void;
  onOpenSettings: () => void;
}

export const OverviewScreen: React.FC<OverviewScreenProps> = ({
  entries,
  settings,
  syncingPending,
  syncingFromSheet,
  liveGoogleFitSteps,
  googleFitConnected,
  refreshingSteps,
  liveScreenTimeHours,
  liveScreenTimeFormatted,
  screenTimeConnected,
  refreshingScreenTime,
  savingWakeUp,
  generatingSummary = false,
  onStartCheckIn,
  onStartAiCoach,
  onRefreshGoogleFit,
  onRefreshScreenTime,
  onLogWakeUpTime,
  onGenerateDaySummary,
  onToggleOffice,
  onSyncPending,
  onPullFromSheet,
  onOpenScreenTime,
  onOpenSettings,
}) => {
  const [subTab, setSubTab] = useState<OverviewTab>('snapshot');
  const todayKey = getLocalDateKey();
  const todayEntry = entries[todayKey];
  const streak = calculateStreak(entries);
  const currentWeight = getLatestWeight(entries, settings.startingWeight);
  const sevenDayAvg = getSevenDayAverageWeight(entries, todayKey);
  const syncReady = isSyncConfigured(settings);
  const pendingCount = Object.values(entries).filter(
    (e) => e.syncStatus === 'pending' || e.syncStatus === 'error'
  ).length;

  const displayedSteps = todayEntry?.steps ?? liveGoogleFitSteps;
  const isShowingLiveFit = todayEntry?.steps == null && liveGoogleFitSteps != null;
  const displayedScreenTime = liveScreenTimeHours ?? todayEntry?.screenTime ?? null;
  const screenTimeCap = settings.targetScreenTime || 4.0;
  const screenPct =
    displayedScreenTime != null && screenTimeCap > 0
      ? Math.min(100, Math.round((displayedScreenTime / screenTimeCap) * 100))
      : 0;
  const screenBarColor =
    displayedScreenTime == null
      ? Palette.sandDark
      : displayedScreenTime <= screenTimeCap
        ? Palette.sage
        : displayedScreenTime > 6
          ? Palette.crimson
          : Palette.terracotta;

  const [wakeEditorOpen, setWakeEditorOpen] = useState(false);
  const [wakeDraft, setWakeDraft] = useState<string>(
    todayEntry?.wakeUpTime ?? getNowWakeUpTime()
  );

  useEffect(() => {
    if (todayEntry?.wakeUpTime) setWakeDraft(todayEntry.wakeUpTime);
  }, [todayEntry?.wakeUpTime]);

  return (
    <View style={styles.root}>
      {/* Segmented Switcher: Snapshot | Trends */}
      <View style={styles.segWrap}>
        <View style={styles.segBar}>
          {(
            [
              { key: 'snapshot', label: 'Today Snapshot', icon: 'today-outline', activeIcon: 'today' },
              { key: 'trends', label: 'Trends & Charts', icon: 'analytics-outline', activeIcon: 'analytics' },
            ] as const
          ).map((t) => {
            const active = subTab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setSubTab(t.key);
                }}
                style={[styles.segPill, active && styles.segPillActive]}
              >
                <Ionicons
                  name={active ? t.activeIcon : t.icon}
                  size={15}
                  color={active ? Palette.cream : Palette.tealMid}
                />
                <Text
                  style={[styles.segText, active && styles.segTextActive]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {subTab === 'trends' ? (
        <StatsScreen
          entries={entries}
          settings={settings}
          syncingFromSheet={syncingFromSheet}
          onPullFromSheet={onPullFromSheet}
        />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.eyebrow}>{formatReadableDate(todayKey).toUpperCase()}</Text>
              <Text style={styles.title}>Overview</Text>
            </View>
            <View style={styles.streakPill}>
              <Ionicons name="flame" size={14} color={Palette.cream} />
              <Text style={styles.streakText}>{streak}d streak</Text>
            </View>
          </View>

          {/* Weight & Protein Hero Card */}
          <LinearGradient
            colors={[Palette.heroStart, Palette.heroEnd]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.heroCard}
          >
            <View style={styles.heroTopRow}>
              <View>
                <Text style={styles.heroEyebrow}>CURRENT WEIGHT</Text>
                <View style={styles.heroWeightRow}>
                  <Text style={styles.heroWeight}>{currentWeight.toFixed(1)}</Text>
                  <Text style={styles.heroUnit}>kg</Text>
                </View>
              </View>
              <Pressable
                onPress={
                  !syncReady
                    ? onOpenSettings
                    : pendingCount > 0
                      ? onSyncPending
                      : onPullFromSheet
                }
                disabled={syncingFromSheet || syncingPending}
                style={({ pressed }) => [styles.syncChip, pressed && styles.pressed]}
              >
                {syncingFromSheet ? (
                  <ActivityIndicator size="small" color={Palette.heroText} />
                ) : (
                  <Ionicons
                    name={
                      !syncReady
                        ? 'link-outline'
                        : pendingCount > 0
                          ? 'cloud-upload-outline'
                          : 'cloud-done-outline'
                    }
                    size={14}
                    color={Palette.heroText}
                  />
                )}
                <Text style={styles.syncChipText}>
                  {!syncReady
                    ? 'Connect'
                    : syncingFromSheet
                      ? 'Syncing…'
                      : pendingCount > 0
                        ? `${pendingCount} pending`
                        : 'Sheet Live ↻'}
                </Text>
              </Pressable>
            </View>

            <View style={styles.heroDivider} />

            <View style={styles.heroStatsRow}>
              <View style={styles.heroStat}>
                <Text style={styles.heroStatLabel}>7-Day Avg</Text>
                <Text style={styles.heroStatVal}>
                  {sevenDayAvg !== null ? `${sevenDayAvg.toFixed(2)} kg` : '—'}
                </Text>
              </View>
              <View style={styles.heroStat}>
                <Text style={styles.heroStatLabel}>Goal</Text>
                <Text style={styles.heroStatVal}>{settings.goalWeight.toFixed(1)} kg</Text>
              </View>
              <View style={styles.heroStat}>
                <Text style={styles.heroStatLabel}>Protein</Text>
                <Text
                  style={[
                    styles.heroStatVal,
                    todayEntry?.protein != null &&
                      todayEntry.protein >= settings.targetProtein && { color: '#A8E6CF' },
                  ]}
                >
                  {todayEntry?.protein != null
                    ? `${todayEntry.protein}/${settings.targetProtein}g`
                    : `0/${settings.targetProtein}g`}
                </Text>
              </View>
            </View>
          </LinearGradient>

          {/* Circular Steps Ring */}
          <CircularStepsCard
            steps={displayedSteps}
            targetSteps={settings.targetSteps}
            caloriesPerStep={settings.caloriesPerStep}
            googleFitConnected={googleFitConnected}
            isShowingLiveFit={isShowingLiveFit}
            refreshingSteps={refreshingSteps}
            onRefreshGoogleFit={onRefreshGoogleFit}
            onPressCard={() => onStartCheckIn('evening', todayKey)}
          />

          {/* Compact Quick Check-Ins */}
          <View style={styles.card}>
            <Text style={styles.eyebrow}>QUICK LOG</Text>
            <View style={styles.quickGrid}>
              <Pressable
                onPress={() => onStartCheckIn('morning', todayKey)}
                style={[styles.quickBtn, todayEntry?.morningCompleted && styles.quickBtnDone]}
              >
                <Ionicons
                  name={todayEntry?.morningCompleted ? 'checkmark-done' : 'sunny-outline'}
                  size={16}
                  color={todayEntry?.morningCompleted ? Palette.sage : Palette.terracotta}
                />
                <Text style={styles.quickBtnText}>Morning</Text>
              </Pressable>
              <Pressable
                onPress={() => onStartCheckIn('evening', todayKey)}
                style={[styles.quickBtn, todayEntry?.eveningCompleted && styles.quickBtnDone]}
              >
                <Ionicons
                  name={todayEntry?.eveningCompleted ? 'checkmark-done' : 'moon-outline'}
                  size={16}
                  color={todayEntry?.eveningCompleted ? Palette.sage : Palette.teal}
                />
                <Text style={styles.quickBtnText}>Evening</Text>
              </Pressable>
              <Pressable
                onPress={() => onStartAiCoach('evening', todayKey)}
                style={styles.quickBtn}
              >
                <Ionicons name="mic-outline" size={16} color={Palette.teal} />
                <Text style={styles.quickBtnText}>Voice</Text>
              </Pressable>
              <Pressable
                onPress={() => onStartCheckIn('full', todayKey)}
                style={styles.quickBtn}
              >
                <Ionicons name="create-outline" size={16} color={Palette.teal} />
                <Text style={styles.quickBtnText}>Edit All</Text>
              </Pressable>
            </View>
          </View>

          {/* Wake-Up Time Quick Card */}
          <View style={styles.card}>
            <View style={styles.wakeRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.eyebrow}>WAKE-UP TIME</Text>
                <Text style={styles.wakeVal}>{todayEntry?.wakeUpTime ?? 'Not logged yet'}</Text>
              </View>
              {!todayEntry?.wakeUpTime && !wakeEditorOpen && (
                <Pressable
                  onPress={() => onLogWakeUpTime(getNowWakeUpTime())}
                  disabled={savingWakeUp}
                  style={styles.wakeNowBtn}
                >
                  <Text style={styles.wakeNowText}>Log Now</Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => {
                  setWakeDraft(todayEntry?.wakeUpTime ?? getNowWakeUpTime());
                  setWakeEditorOpen((v) => !v);
                }}
                style={styles.wakeEditBtn}
              >
                <Text style={styles.wakeEditText}>{wakeEditorOpen ? 'Close' : 'Edit'}</Text>
              </Pressable>
            </View>
            {wakeEditorOpen && (
              <View style={{ marginTop: 12, gap: 10 }}>
                <WakeUpTimePicker value={wakeDraft} onChange={setWakeDraft} compact showNowButton />
                <Pressable
                  onPress={async () => {
                    await onLogWakeUpTime(wakeDraft);
                    setWakeEditorOpen(false);
                  }}
                  style={styles.wakeSaveBtn}
                >
                  <Text style={styles.wakeSaveText}>Save {wakeDraft}</Text>
                </Pressable>
              </View>
            )}
          </View>

          {/* Today's Metrics & Day Summary */}
          <View style={styles.card}>
            <View style={styles.summaryHeader}>
              <Text style={styles.cardTitle}>Today’s Numbers</Text>
              {todayEntry?.dayType ? (
                <View
                  style={[
                    styles.dayTypePill,
                    { backgroundColor: DayTypeColors[todayEntry.dayType]?.bg ?? Palette.surfaceAlt },
                  ]}
                >
                  <Text
                    style={[
                      styles.dayTypeText,
                      { color: DayTypeColors[todayEntry.dayType]?.fg ?? Palette.teal },
                    ]}
                  >
                    {todayEntry.dayType}
                  </Text>
                </View>
              ) : null}
            </View>

            <Pressable onPress={onOpenScreenTime} style={styles.barHeader}>
              <Text style={styles.barLabel}>Screen Time</Text>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  if (Platform.OS === 'android') onRefreshScreenTime();
                  else onOpenScreenTime();
                }}
              >
                <Text style={styles.barVal}>
                  {displayedScreenTime != null
                    ? `${liveScreenTimeFormatted ?? formatHoursAsHM(displayedScreenTime)} / ${screenTimeCap.toFixed(1)}h`
                    : refreshingScreenTime
                      ? 'Reading…'
                      : `— / ${screenTimeCap.toFixed(1)}h`}
                </Text>
              </Pressable>
            </Pressable>
            <View style={styles.barTrack}>
              <View style={[styles.barFill, { width: `${screenPct}%`, backgroundColor: screenBarColor }]} />
            </View>

            <View style={styles.miniGrid}>
              <MiniTile label="Calories" value={todayEntry?.calories != null ? todayEntry.calories.toLocaleString() : '—'} />
              <MiniTile label="Protein" value={todayEntry?.protein != null ? `${todayEntry.protein}g` : '—'} />
              <MiniTile label="Workout" value={todayEntry?.workout ?? '—'} />
              <MiniTile
                label="Study"
                value={(() => {
                  const mins =
                    typeof todayEntry?.studyMinutes === 'number'
                      ? todayEntry.studyMinutes
                      : typeof todayEntry?.focusHours === 'number'
                        ? Math.round(todayEntry.focusHours * 60)
                        : 0;
                  return mins > 0 ? `${mins}m` : '—';
                })()}
              />
            </View>

            {/* Quick 1-Tap Office Attendance Toggle + Study Log */}
            <View style={styles.officeRow}>
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  onToggleOffice?.();
                }}
                style={({ pressed }) => [
                  styles.officePill,
                  todayEntry?.wentToOffice && styles.officePillYes,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons
                  name={todayEntry?.wentToOffice ? 'briefcase' : 'briefcase-outline'}
                  size={14}
                  color={todayEntry?.wentToOffice ? Palette.sage : Palette.tealMid}
                />
                <Text
                  style={[
                    styles.officePillText,
                    todayEntry?.wentToOffice && { color: Palette.sage },
                  ]}
                >
                  Office: {todayEntry?.wentToOffice ? 'Yes ✓' : 'No (tap to log)'}
                </Text>
              </Pressable>
            </View>

            {todayEntry?.studyLog ? (
              <View style={styles.studyLogBox}>
                <Text style={styles.eyebrow}>TODAY’S STUDY LOG</Text>
                <Text style={styles.studyLogText}>{todayEntry.studyLog}</Text>
              </View>
            ) : null}

            <View style={styles.summaryBox}>
              <View style={styles.summaryBoxHead}>
                <Text style={styles.eyebrow}>DAY SUMMARY (COL S)</Text>
                {onGenerateDaySummary && (
                  <Pressable onPress={onGenerateDaySummary} disabled={generatingSummary} style={styles.genBtn}>
                    <Text style={styles.genBtnText}>
                      {generatingSummary ? 'Writing…' : todayEntry?.daySummary ? 'Update' : 'Generate'}
                    </Text>
                  </Pressable>
                )}
              </View>
              <Text style={styles.summaryText}>
                {todayEntry?.daySummary ??
                  'Auto-generated after your Evening Wrap-Up — or tap Generate anytime.'}
              </Text>
            </View>
          </View>
        </ScrollView>
      )}
    </View>
  );
};

const MiniTile: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <View style={styles.miniTile}>
    <Text style={styles.miniLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
      {label}
    </Text>
    <Text style={styles.miniVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
      {value}
    </Text>
  </View>
);

const styles = createDynamicStyles(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: Palette.cream },
  segWrap: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  segBar: {
    flexDirection: 'row',
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    padding: 4,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    gap: 4,
    ...Shadows.card,
  },
  segPill: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: Radius.md,
  },
  segPillActive: { backgroundColor: Palette.teal, ...Shadows.pill },
  segText: { fontSize: 12.5, fontWeight: '700', color: Palette.tealMid, flexShrink: 1 },
  segTextActive: { fontWeight: '800', color: Palette.cream },
  content: { padding: 20, paddingBottom: 38 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 1.15, color: Palette.terracotta },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.7, color: Palette.teal, marginTop: 2 },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Palette.teal,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
  },
  streakText: { fontSize: 12, fontWeight: '800', color: Palette.cream, ...Type.tabular },
  heroCard: {
    borderRadius: Radius.xxl,
    padding: 22,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: Palette.heroEdge,
    ...Shadows.hero,
  },
  heroTopRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  heroEyebrow: { fontSize: 10.5, fontWeight: '800', letterSpacing: 1.2, color: Palette.heroTextMuted },
  heroWeightRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 4 },
  heroWeight: { fontSize: 44, fontWeight: '800', color: Palette.heroText, letterSpacing: -1.2, ...Type.tabular },
  heroUnit: { fontSize: 17, fontWeight: '600', color: Palette.heroTextMuted },
  syncChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Palette.heroGlass,
    borderWidth: 1,
    borderColor: Palette.heroGlassBorder,
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: Radius.pill,
  },
  syncChipText: { fontSize: 11, fontWeight: '700', color: Palette.heroText },
  heroDivider: { height: 1, backgroundColor: Palette.heroDivider, marginVertical: 16 },
  heroStatsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  heroStat: { flex: 1, minWidth: 0, paddingRight: 4 },
  heroStatLabel: { fontSize: 11, fontWeight: '600', color: Palette.heroTextMuted },
  heroStatVal: { fontSize: 16, fontWeight: '800', color: Palette.heroText, marginTop: 3, ...Type.tabular },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    marginBottom: 16,
    ...Shadows.card,
  },
  quickGrid: { flexDirection: 'row', gap: 7, marginTop: 10 },
  quickBtn: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderRadius: Radius.md,
    backgroundColor: Palette.surfaceAlt,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  quickBtnDone: { backgroundColor: Palette.sageBg, borderColor: 'rgba(28, 124, 84, 0.2)' },
  quickBtnText: { fontSize: 11, fontWeight: '800', color: Palette.teal },
  wakeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  wakeVal: { fontSize: 17, fontWeight: '800', color: Palette.teal, marginTop: 2, ...Type.tabular },
  wakeNowBtn: {
    backgroundColor: Palette.terracotta,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
  },
  wakeNowText: { fontSize: 11.5, fontWeight: '800', color: Palette.white },
  wakeEditBtn: {
    backgroundColor: Palette.surfaceAlt,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  wakeEditText: { fontSize: 11.5, fontWeight: '800', color: Palette.teal },
  wakeSaveBtn: {
    backgroundColor: Palette.teal,
    paddingVertical: 11,
    borderRadius: Radius.md,
    alignItems: 'center',
  },
  wakeSaveText: { fontSize: 13, fontWeight: '800', color: Palette.cream },
  summaryHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: Palette.teal, letterSpacing: -0.25 },
  dayTypePill: { paddingVertical: 4, paddingHorizontal: 10, borderRadius: Radius.pill },
  dayTypeText: { fontSize: 11, fontWeight: '800' },
  barHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 },
  barLabel: { fontSize: 12, fontWeight: '700', color: Palette.inkSecondary },
  barVal: { fontSize: 12, fontWeight: '800', color: Palette.teal, flexShrink: 1, ...Type.tabular },
  barTrack: { height: 7, borderRadius: Radius.pill, backgroundColor: Palette.surfaceAlt, overflow: 'hidden', marginBottom: 14 },
  barFill: { height: '100%', borderRadius: Radius.pill },
  miniGrid: { flexDirection: 'row', gap: 7 },
  miniTile: {
    flex: 1,
    minWidth: 0,
    backgroundColor: Palette.surfaceAlt,
    borderRadius: Radius.md,
    paddingVertical: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  miniLabel: { fontSize: 10, fontWeight: '700', color: Palette.inkSecondary },
  miniVal: { fontSize: 13.5, fontWeight: '800', color: Palette.teal, marginTop: 3, ...Type.tabular },
  summaryBox: {
    marginTop: 14,
    backgroundColor: Palette.surfaceAlt,
    borderRadius: Radius.md,
    padding: 12,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  summaryBoxHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 },
  genBtn: {
    backgroundColor: Palette.surface,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  genBtnText: { fontSize: 10.5, fontWeight: '800', color: Palette.teal },
  summaryText: { fontSize: 12.5, color: Palette.ink, lineHeight: 18 },
  officeRow: { marginTop: 10, flexDirection: 'row' },
  officePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Palette.surfaceAlt,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: Radius.pill,
  },
  officePillYes: {
    backgroundColor: Palette.sageBg,
    borderColor: 'rgba(28, 124, 84, 0.25)',
  },
  officePillText: { fontSize: 12, fontWeight: '800', color: Palette.teal },
  studyLogBox: {
    marginTop: 10,
    backgroundColor: Palette.surfaceAlt,
    borderRadius: Radius.md,
    padding: 10,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  studyLogText: { fontSize: 12, color: Palette.inkSecondary, lineHeight: 17, marginTop: 3 },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.9 },
}));
