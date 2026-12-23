import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { AppSettings, DailyEntry } from '../types/fitness';
import {
  AppUsageItem,
  fetchTodayScreenTime,
  formatHoursAsHM,
  readTodayScreenTimeSilent,
} from '../services/screenTime';
import { getLocalDateKey } from '../services/storage';
import { ActiveLockState } from '../services/appBlocker';
import { AppBlockerPanel } from '../components/AppBlockerPanel';

interface ScreenTimeScreenProps {
  entries: Record<string, DailyEntry>;
  settings: AppSettings;
  liveScreenTimeHours: number | null;
  liveScreenTimeFormatted: string | null;
  liveScreenTimeOpens: number | null;
  liveAppUsage: AppUsageItem[];
  screenTimeConnected: boolean;
  refreshingScreenTime: boolean;
  lockState?: ActiveLockState;
  onUpdateSettings?: (next: AppSettings) => Promise<void>;
  onPreviewShield?: (appLabel?: string, isStrict?: boolean) => void;
  onOpenPermissions?: () => void;
  onRefreshTodayScreenTime: () => Promise<void>;
}

type SortMode = 'opens' | 'time';

function getAppVisual(pkg: string, name: string): {
  icon: keyof typeof Ionicons.glyphMap;
  bg: string;
  fg: string;
} {
  const s = `${pkg} ${name}`.toLowerCase();
  if (s.includes('instagram')) {
    return { icon: 'logo-instagram', bg: '#FBE6EB', fg: '#B8336A' };
  }
  if (s.includes('youtube')) {
    return { icon: 'logo-youtube', bg: '#FDE8E6', fg: '#C4302B' };
  }
  if (s.includes('whatsapp')) {
    return { icon: 'logo-whatsapp', bg: '#E1F5E8', fg: '#1F7A4D' };
  }
  if (s.includes('chrome') || s.includes('browser')) {
    return { icon: 'globe-outline', bg: '#E3EFFA', fg: '#1A5E9A' };
  }
  if (s.includes('spotify') || s.includes('music')) {
    return { icon: 'musical-notes-outline', bg: '#E2F5E9', fg: '#1DB954' };
  }
  if (s.includes('twitter') || s.includes(' x') || name.trim() === 'X') {
    return { icon: 'chatbubble-ellipses-outline', bg: '#E8ECEF', fg: '#1A2D36' };
  }
  if (s.includes('reddit')) {
    return { icon: 'logo-reddit', bg: '#FDECE4', fg: '#D94E1F' };
  }
  if (s.includes('zomato') || s.includes('swiggy') || s.includes('blinkit')) {
    return { icon: 'fast-food-outline', bg: Palette.terracottaSoft, fg: Palette.terracottaDark };
  }
  if (s.includes('gmail') || s.includes('mail')) {
    return { icon: 'mail-outline', bg: '#FDE9E7', fg: '#B93E33' };
  }
  if (s.includes('netflix') || s.includes('prime') || s.includes('hotstar')) {
    return { icon: 'film-outline', bg: '#F4E6E6', fg: '#9A2B2B' };
  }
  if (s.includes('fitness')) {
    return { icon: 'fitness-outline', bg: Palette.tealSoft, fg: Palette.teal };
  }
  return { icon: 'apps-outline', bg: Palette.sandLight, fg: Palette.teal };
}

function getPastDateKey(daysAgo: number): { key: string; label: string } {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const key = getLocalDateKey(d);
  if (daysAgo === 0) return { key, label: 'Today' };
  if (daysAgo === 1) return { key, label: 'Yesterday' };
  const label = d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' });
  return { key, label };
}

export const ScreenTimeScreen: React.FC<ScreenTimeScreenProps> = ({
  entries,
  settings,
  liveScreenTimeHours,
  liveScreenTimeFormatted,
  liveScreenTimeOpens,
  liveAppUsage,
  screenTimeConnected,
  refreshingScreenTime,
  lockState,
  onUpdateSettings,
  onPreviewShield,
  onOpenPermissions,
  onRefreshTodayScreenTime,
}) => {
  const [selectedOffset, setSelectedOffset] = useState<number>(0);
  const [sortMode, setSortMode] = useState<SortMode>('opens');
  const [loadingDay, setLoadingDay] = useState(false);
  const [dayData, setDayData] = useState<{
    hours: number | null;
    formatted: string | null;
    totalOpens: number;
    apps: AppUsageItem[];
  } | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [blockerOpen, setBlockerOpen] = useState<boolean>(false);
  const [breakdownOpen, setBreakdownOpen] = useState<boolean>(false);

  const dayTabs = useMemo(
    () => [0, 1, 2, 3].map((offset) => ({ offset, ...getPastDateKey(offset) })),
    []
  );

  const selectedDateKey = dayTabs[selectedOffset]?.key ?? getLocalDateKey();
  const sheetEntryForDay = entries[selectedDateKey];

  const loadDay = useCallback(async (offset: number) => {
    if (Platform.OS !== 'android' || offset === 0) {
      setDayData(null);
      return;
    }

    setLoadingDay(true);
    const { key } = getPastDateKey(offset);
    const res = await readTodayScreenTimeSilent(key);
    setLoadingDay(false);
    if (res.permissionGranted) {
      setDayData({
        hours: res.hours ?? 0,
        formatted: res.formatted ?? '0m',
        totalOpens: res.totalOpens ?? 0,
        apps: res.apps ?? [],
      });
    } else {
      setDayData(null);
    }
  }, []);

  useEffect(() => {
    loadDay(selectedOffset);
  }, [selectedOffset, loadDay]);

  const isWebPreview = Platform.OS === 'web';
  const activeHours =
    selectedOffset === 0 && liveScreenTimeHours != null
      ? liveScreenTimeHours
      : (dayData?.hours ?? sheetEntryForDay?.screenTime ?? null);
  const activeFormatted =
    selectedOffset === 0 && liveScreenTimeHours != null
      ? (liveScreenTimeFormatted ?? formatHoursAsHM(liveScreenTimeHours))
      : dayData?.formatted ?? formatHoursAsHM(sheetEntryForDay?.screenTime ?? null);
  const activeOpens =
    selectedOffset === 0 && !isWebPreview
      ? (liveScreenTimeOpens ?? 0)
      : (dayData?.totalOpens ?? 0);
  const activeApps =
    selectedOffset === 0 && !isWebPreview
      ? liveAppUsage
      : (dayData?.apps ?? []);

  const capHours = settings.targetScreenTime || 4.0;
  const pctOfCap =
    activeHours != null && capHours > 0
      ? Math.min(100, Math.round((activeHours / capHours) * 100))
      : 0;
  const underCap = activeHours == null || activeHours <= capHours;
  const deltaMins =
    activeHours != null ? Math.round((capHours - activeHours) * 60) : null;

  const progressAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: pctOfCap,
      duration: 480,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [pctOfCap, progressAnim]);

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  const sortedApps = useMemo(() => {
    const copy = [...activeApps];
    if (sortMode === 'opens') {
      copy.sort((a, b) => b.opens - a.opens || b.totalMillis - a.totalMillis);
    } else {
      copy.sort((a, b) => b.totalMillis - a.totalMillis || b.opens - a.opens);
    }
    return copy;
  }, [activeApps, sortMode]);

  const topMetricMax = useMemo(() => {
    if (sortedApps.length === 0) return 1;
    if (sortMode === 'opens') {
      return Math.max(1, sortedApps[0].opens);
    }
    return Math.max(1, sortedApps[0].totalMillis);
  }, [sortedApps, sortMode]);

  const topApp = sortedApps[0];
  const guardedAppsCount = (settings.blockedApps ?? []).filter((a) => a.enabled).length;
  const blockerSubtitle = lockState?.isLocked
    ? `Locked · ${lockState.primaryLabel}`
    : settings.appBlockerEnabled
      ? `${guardedAppsCount} ${guardedAppsCount === 1 ? 'app' : 'apps'} guarded`
      : 'Paused';
  const breakdownSubtitle =
    sortedApps.length > 0
      ? `${sortedApps.length} ${sortedApps.length === 1 ? 'app' : 'apps'}${topApp ? ` · ${topApp.appName} top` : ''}`
      : isWebPreview
        ? 'Android only'
        : 'No usage recorded yet';

  const handleRefreshPress = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (Platform.OS === 'web') {
      setStatusNotice('Live per-app screen time pulls directly from Android Usage Access on your phone.');
      setTimeout(() => setStatusNotice(null), 3500);
      return;
    }
    if (selectedOffset === 0) {
      await onRefreshTodayScreenTime();
    } else {
      setLoadingDay(true);
      const { key } = getPastDateKey(selectedOffset);
      const res = await fetchTodayScreenTime(key);
      setLoadingDay(false);
      if (res.permissionGranted) {
        setDayData({
          hours: res.hours ?? 0,
          formatted: res.formatted ?? '0m',
          totalOpens: res.totalOpens ?? 0,
          apps: res.apps ?? [],
        });
      } else {
        setStatusNotice(res.message);
      }
    }
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Day Switcher */}
      <View style={styles.dayRow}>
        {dayTabs.map((d) => {
          const active = selectedOffset === d.offset;
          return (
            <Pressable
              key={d.key}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setSelectedOffset(d.offset);
              }}
              style={[styles.dayPill, active && styles.dayPillActive]}
            >
              <Text
                style={[styles.dayPillText, active && styles.dayPillTextActive]}
                numberOfLines={1}
              >
                {d.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {statusNotice ? (
        <View style={styles.noticeBox}>
          <Text style={styles.noticeText}>{statusNotice}</Text>
        </View>
      ) : null}

      {/* Compact Summary Card */}
      <View style={styles.summaryCard}>
        <View style={styles.summaryTopRow}>
          <Text style={styles.summaryLabel}>
            {selectedOffset === 0
              ? 'TODAY'
              : dayTabs[selectedOffset].label.toUpperCase()}
          </Text>
          <View style={styles.summaryTopRight}>
            <Text
              style={[
                styles.statusLabel,
                {
                  color:
                    activeHours == null
                      ? Palette.inkMuted
                      : underCap
                        ? Palette.sage
                        : Palette.crimson,
                },
              ]}
            >
              {activeHours == null
                ? 'Not connected'
                : underCap
                  ? 'Under cap'
                  : 'Over cap'}
            </Text>
            <Pressable
              onPress={handleRefreshPress}
              disabled={refreshingScreenTime || loadingDay}
              hitSlop={8}
              style={({ pressed }) => [styles.refreshIconBtn, pressed && styles.pressed]}
            >
              {refreshingScreenTime || loadingDay ? (
                <ActivityIndicator size="small" color={Palette.tealMuted} />
              ) : (
                <Ionicons name="refresh" size={15} color={Palette.tealMuted} />
              )}
            </Pressable>
          </View>
        </View>

        <View style={styles.summaryValueRow}>
          <Text style={styles.summaryBig}>
            {activeHours != null ? activeFormatted : '—'}
          </Text>
          <Text style={styles.summaryCap}>/ {capHours.toFixed(1)}h cap</Text>
        </View>

        <View style={styles.progressTrack}>
          <Animated.View
            style={[
              styles.progressFill,
              {
                width: progressWidth,
                backgroundColor:
                  activeHours == null
                    ? Palette.sand
                    : activeHours <= capHours
                      ? Palette.sage
                      : activeHours > 6
                        ? Palette.crimson
                        : Palette.terracotta,
              },
            ]}
          />
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>Opens</Text>
            <Text style={styles.statVal}>
              {activeApps.length > 0 ? `${activeOpens}` : '—'}
            </Text>
          </View>
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>Top app</Text>
            <Text style={styles.statVal} numberOfLines={1}>
              {topApp ? topApp.appName : '—'}
            </Text>
          </View>
          <View style={styles.statItem}>
            <Text style={styles.statLabel}>Buffer</Text>
            <Text
              style={[
                styles.statVal,
                deltaMins != null && {
                  color: deltaMins >= 0 ? Palette.sage : Palette.crimson,
                },
              ]}
              numberOfLines={1}
            >
              {deltaMins == null
                ? '—'
                : deltaMins >= 0
                  ? `${formatHoursAsHM(deltaMins / 60)} left`
                  : `+${formatHoursAsHM(Math.abs(deltaMins) / 60)} over`}
            </Text>
          </View>
        </View>
      </View>

      {/* Android Usage Access Setup (only when Android lacks permission) */}
      {!isWebPreview && !screenTimeConnected && (
        <View style={styles.permissionCard}>
          <View style={styles.permissionIconBox}>
            <Ionicons name="lock-open-outline" size={18} color={Palette.tealMid} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.permissionTitle}>Enable Android Usage Access</Text>
            <Text style={styles.permissionSub}>
              Grant once to pull screen time and per-app counts automatically.
            </Text>
            <Pressable
              onPress={onRefreshTodayScreenTime}
              style={({ pressed }) => [styles.permissionBtn, pressed && styles.pressed]}
            >
              <Text style={styles.permissionBtnText}>Grant access</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Collapsible Controls & Breakdown */}
      <View style={styles.groupCard}>
        {lockState && onUpdateSettings && onPreviewShield && (
          <>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setBlockerOpen((v) => !v);
              }}
              style={({ pressed }) => [
                styles.accRow,
                pressed && { backgroundColor: Palette.surfaceAlt },
              ]}
            >
              <View
                style={[
                  styles.accIconBox,
                  lockState.isLocked && { backgroundColor: Palette.crimsonBg },
                ]}
              >
                <Ionicons
                  name={lockState.isLocked ? 'lock-closed-outline' : 'shield-checkmark-outline'}
                  size={17}
                  color={lockState.isLocked ? Palette.crimson : Palette.tealMid}
                />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.accLabel} numberOfLines={1}>
                  App Blocker
                </Text>
                <Text
                  style={[
                    styles.accSub,
                    lockState.isLocked && { color: Palette.crimson },
                  ]}
                  numberOfLines={1}
                >
                  {blockerSubtitle}
                </Text>
              </View>
              <Ionicons
                name={blockerOpen ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={Palette.inkMuted}
              />
            </Pressable>

            {blockerOpen && (
              <View style={styles.accBody}>
                <AppBlockerPanel
                  settings={settings}
                  lockState={lockState}
                  onUpdateSettings={(next) => {
                    onUpdateSettings(next);
                  }}
                  onPreviewShield={onPreviewShield}
                  onOpenPermissions={onOpenPermissions}
                />
              </View>
            )}

            <View style={blockerOpen ? styles.fullDivider : styles.rowDivider} />
          </>
        )}

        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setBreakdownOpen((v) => !v);
          }}
          style={({ pressed }) => [
            styles.accRow,
            pressed && { backgroundColor: Palette.surfaceAlt },
          ]}
        >
          <View style={styles.accIconBox}>
            <Ionicons name="apps-outline" size={17} color={Palette.tealMid} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.accLabel} numberOfLines={1}>
              App Breakdown
            </Text>
            <Text style={styles.accSub} numberOfLines={1}>
              {breakdownSubtitle}
            </Text>
          </View>
          <Ionicons
            name={breakdownOpen ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={Palette.inkMuted}
          />
        </Pressable>

        {breakdownOpen && (
          <View style={styles.accBody}>
            {sortedApps.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>
                  {isWebPreview ? 'Per-app breakdown is Android-only' : 'No app usage recorded yet'}
                </Text>
                <Text style={styles.emptySub}>
                  {isWebPreview
                    ? 'Chrome cannot read phone app history. On Android with Usage Access, your most-used apps appear here.'
                    : 'Once Android Usage Access is granted, apps opened on this day will appear ranked here.'}
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.sortRow}>
                  <View style={styles.sortToggle}>
                    <Pressable
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setSortMode('opens');
                      }}
                      style={[styles.sortBtn, sortMode === 'opens' && styles.sortBtnActive]}
                    >
                      <Text
                        style={[
                          styles.sortBtnText,
                          sortMode === 'opens' && styles.sortBtnTextActive,
                        ]}
                      >
                        Most Opened
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setSortMode('time');
                      }}
                      style={[styles.sortBtn, sortMode === 'time' && styles.sortBtnActive]}
                    >
                      <Text
                        style={[
                          styles.sortBtnText,
                          sortMode === 'time' && styles.sortBtnTextActive,
                        ]}
                      >
                        Most Time
                      </Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.appList}>
                  {sortedApps.map((app, index) => {
                    const visual = getAppVisual(app.packageName, app.appName);
                    const ratio =
                      sortMode === 'opens'
                        ? Math.max(4, Math.round((app.opens / topMetricMax) * 100))
                        : Math.max(4, Math.round((app.totalMillis / topMetricMax) * 100));

                    return (
                      <View
                        key={app.packageName}
                        style={[
                          styles.appRow,
                          index < sortedApps.length - 1 && styles.appRowBorder,
                        ]}
                      >
                        <View style={styles.appTopRow}>
                          <Text style={styles.rankText}>{index + 1}</Text>

                          <View style={[styles.appIconBox, { backgroundColor: visual.bg }]}>
                            <Ionicons name={visual.icon} size={16} color={visual.fg} />
                          </View>

                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.appName} numberOfLines={1}>
                              {app.appName}
                            </Text>
                            <Text style={styles.appSub} numberOfLines={1}>
                              {sortMode === 'opens'
                                ? `${app.formatted} · ${app.sharePercent}%`
                                : `${app.opens} ${app.opens === 1 ? 'open' : 'opens'} · ${app.sharePercent}%`}
                            </Text>
                          </View>

                          <Text style={styles.appPrimaryVal}>
                            {sortMode === 'opens'
                              ? `${app.opens}×`
                              : app.formatted}
                          </Text>
                        </View>

                        <View style={styles.appBarTrack}>
                          <View
                            style={[
                              styles.appBarFill,
                              {
                                width: `${ratio}%`,
                                backgroundColor:
                                  index === 0 ? Palette.terracotta : Palette.sandDark,
                              },
                            ]}
                          />
                        </View>
                      </View>
                    );
                  })}
                </View>
              </>
            )}
          </View>
        )}
      </View>

      {isWebPreview && (
        <Text style={styles.webNote}>
          Showing Google Sheet screen time. Per-app open counts sync automatically on Android.
        </Text>
      )}
    </ScrollView>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Palette.cream,
  },
  content: {
    padding: 18,
    paddingBottom: 40,
  },
  dayRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 14,
  },
  dayPill: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderRadius: 4,
    alignItems: 'center',
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  dayPillActive: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  dayPillText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Palette.inkSecondary,
  },
  dayPillTextActive: {
    color: Palette.cream,
    fontWeight: '700',
  },
  noticeBox: {
    backgroundColor: Palette.surface,
    borderRadius: 6,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    marginBottom: 12,
  },
  noticeText: {
    fontSize: 12,
    fontWeight: '500',
    color: Palette.inkSecondary,
  },
  summaryCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    marginBottom: 16,
    ...Shadows.card,
  },
  summaryTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1,
    color: Palette.inkMuted,
  },
  summaryTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  statusLabel: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  refreshIconBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Palette.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 7,
    marginTop: 6,
  },
  summaryBig: {
    fontSize: 32,
    fontWeight: '800',
    color: Palette.teal,
    letterSpacing: -0.7,
    ...Type.tabular,
  },
  summaryCap: {
    fontSize: 13.5,
    fontWeight: '500',
    color: Palette.inkMuted,
  },
  progressTrack: {
    height: 6,
    borderRadius: 2,
    backgroundColor: Palette.surfaceAlt,
    overflow: 'hidden',
    marginTop: 14,
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Palette.borderHairline,
  },
  statItem: {
    flex: 1,
    minWidth: 0,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: Palette.inkMuted,
  },
  statVal: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Palette.ink,
    marginTop: 2,
    ...Type.tabular,
  },
  permissionCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    padding: 15,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    marginBottom: 16,
    ...Shadows.card,
  },
  permissionIconBox: {
    width: 34,
    height: 34,
    borderRadius: 4,
    backgroundColor: Palette.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  permissionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Palette.ink,
  },
  permissionSub: {
    fontSize: 12,
    color: Palette.inkMuted,
    marginTop: 2,
    lineHeight: 17,
  },
  permissionBtn: {
    marginTop: 10,
    alignSelf: 'flex-start',
    backgroundColor: Palette.teal,
    paddingVertical: 7,
    paddingHorizontal: 13,
    borderRadius: 4,
  },
  permissionBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: Palette.cream,
  },
  groupCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    overflow: 'hidden',
    ...Shadows.card,
  },
  accRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingVertical: 14,
    paddingHorizontal: 15,
  },
  accIconBox: {
    width: 34,
    height: 34,
    borderRadius: 4,
    backgroundColor: Palette.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: Palette.ink,
    letterSpacing: -0.15,
  },
  accSub: {
    fontSize: 12,
    fontWeight: '500',
    color: Palette.inkMuted,
    marginTop: 1.5,
  },
  rowDivider: {
    height: 1,
    backgroundColor: Palette.borderHairline,
    marginLeft: 62,
  },
  fullDivider: {
    height: 1,
    backgroundColor: Palette.borderHairline,
  },
  accBody: {
    backgroundColor: Palette.cream,
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: Palette.borderHairline,
  },
  sortRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 10,
  },
  sortToggle: {
    flexDirection: 'row',
    backgroundColor: Palette.surface,
    borderRadius: 4,
    padding: 2,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  sortBtn: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 4,
  },
  sortBtnActive: {
    backgroundColor: Palette.teal,
  },
  sortBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: Palette.inkSecondary,
  },
  sortBtnTextActive: {
    color: Palette.cream,
    fontWeight: '700',
  },
  appList: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    overflow: 'hidden',
  },
  appRow: {
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  appRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Palette.borderHairline,
  },
  appTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rankText: {
    width: 16,
    fontSize: 11,
    fontWeight: '700',
    color: Palette.inkMuted,
    textAlign: 'center',
    ...Type.tabular,
  },
  appIconBox: {
    width: 32,
    height: 32,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Palette.ink,
  },
  appSub: {
    fontSize: 11,
    fontWeight: '500',
    color: Palette.inkMuted,
    marginTop: 1,
  },
  appPrimaryVal: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Palette.teal,
    ...Type.tabular,
  },
  appBarTrack: {
    height: 3.5,
    borderRadius: 2,
    backgroundColor: Palette.surfaceAlt,
    overflow: 'hidden',
    marginTop: 8,
    marginLeft: 26,
  },
  appBarFill: {
    height: '100%',
    borderRadius: 2,
  },
  emptyCard: {
    paddingVertical: 18,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Palette.inkSecondary,
  },
  emptySub: {
    fontSize: 12,
    color: Palette.inkMuted,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 17,
  },
  webNote: {
    fontSize: 11.5,
    color: Palette.inkMuted,
    textAlign: 'center',
    marginTop: 14,
    paddingHorizontal: 12,
    lineHeight: 16,
  },
  pressed: {
    opacity: 0.72,
  },
}));
