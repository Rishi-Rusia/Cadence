import React, { useEffect, useState } from 'react';
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { HIT_SLOP } from '../theme/motion';
import { AppSettings, DailyEntry, DiaryEntry, DiaryMood } from '../types/fitness';
import { AppUsageItem, formatHoursAsHM } from '../services/screenTime';
import { ActiveLockState } from '../services/appBlocker';
import { SaveEntryFn } from '../components/DaySummaryView';
import { ScreenTimeScreen } from './ScreenTimeScreen';
import { HistoryScreen } from './HistoryScreen';
import { DiaryScreen, DiaryViewState } from './DiaryScreen';
import { SettingsPageKey, SettingsScreen } from './SettingsScreen';
import { MemoryVaultModal } from './MemoryVaultModal';
import { LifeCoachMessage, loadLifeCoachHistory } from '../services/lifeCoach';

export type MoreSubTabKey = 'menu' | 'screenTime' | 'history' | 'diary' | 'settings';

interface MoreScreenProps {
  activeSubTab: MoreSubTabKey;
  onChangeSubTab: (next: MoreSubTabKey) => void;
  entries: Record<string, DailyEntry>;
  settings: AppSettings;
  todayEntry?: DailyEntry;
  friendName: string;
  pendingCount: number;
  syncingPending: boolean;
  liveScreenTimeHours: number | null;
  liveScreenTimeFormatted: string | null;
  liveScreenTimeOpens: number | null;
  liveAppUsage: AppUsageItem[];
  screenTimeConnected: boolean;
  refreshingScreenTime: boolean;
  lockState?: ActiveLockState;
  onRefreshTodayScreenTime: () => Promise<void>;
  onSaveEntry: SaveEntryFn;
  onGenerateDaySummary?: (dateKey: string) => Promise<void>;
  generatingSummary?: boolean;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onSyncPending: () => Promise<void>;
  onPreviewIncomingCall: (mode: 'morning' | 'evening') => Promise<boolean>;
  onSimulateNotificationToFriend: (mode: 'morning' | 'evening') => void;
  onPreviewWakeCheck?: () => void;
  onPreviewShield?: (appLabel?: string, isStrict?: boolean) => void;
  onOpenPermissions?: () => void;
  diaryEntries: DiaryEntry[];
  syncingDiary: boolean;
  onSaveDiary: (entry: {
    id?: string;
    date: string;
    time: string;
    mood: DiaryMood;
    title: string;
    body: string;
    shareWithSam: boolean;
    syncToSheet: boolean;
  }) => Promise<void>;
  onDeleteDiary: (id: string) => Promise<void>;
}

const SECTION_TITLES: Record<Exclude<MoreSubTabKey, 'menu'>, string> = {
  screenTime: 'Screen Time & Blocker',
  history: 'History',
  diary: 'Diary',
  settings: 'Settings',
};

export const MoreScreen: React.FC<MoreScreenProps> = ({
  activeSubTab,
  onChangeSubTab,
  entries,
  settings,
  todayEntry,
  friendName,
  pendingCount,
  syncingPending,
  liveScreenTimeHours,
  liveScreenTimeFormatted,
  liveScreenTimeOpens,
  liveAppUsage,
  screenTimeConnected,
  refreshingScreenTime,
  lockState,
  onRefreshTodayScreenTime,
  onSaveEntry,
  onGenerateDaySummary,
  generatingSummary,
  onUpdateSettings,
  onSyncPending,
  onPreviewIncomingCall,
  onSimulateNotificationToFriend,
  onPreviewWakeCheck,
  onPreviewShield,
  onOpenPermissions,
  diaryEntries,
  syncingDiary,
  onSaveDiary,
  onDeleteDiary,
}) => {
  const [vaultOpen, setVaultOpen] = useState(false);
  const [cachedMsgs, setCachedMsgs] = useState<LifeCoachMessage[]>([]);
  const [selectedHistoryDate, setSelectedHistoryDate] = useState<string | null>(null);
  const [diaryViewState, setDiaryViewState] = useState<DiaryViewState>({ kind: 'list' });
  const [settingsPage, setSettingsPage] = useState<SettingsPageKey>('root');

  useEffect(() => {
    if (activeSubTab !== 'history' && selectedHistoryDate !== null) {
      setSelectedHistoryDate(null);
    }
    if (activeSubTab !== 'diary' && diaryViewState.kind !== 'list') {
      setDiaryViewState({ kind: 'list' });
    }
    if (activeSubTab !== 'settings' && settingsPage !== 'root') {
      setSettingsPage('root');
    }
  }, [activeSubTab, selectedHistoryDate, diaryViewState.kind, settingsPage]);

  // Android hardware back pops cleanly back to inner list or minimal More hub
  useEffect(() => {
    if (Platform.OS !== 'android' || activeSubTab === 'menu') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeSubTab === 'history' && selectedHistoryDate !== null) {
        setSelectedHistoryDate(null);
        return true;
      }
      if (activeSubTab === 'diary' && diaryViewState.kind !== 'list') {
        if (diaryViewState.kind === 'edit' && diaryViewState.id) {
          setDiaryViewState({ kind: 'read', id: diaryViewState.id });
        } else {
          setDiaryViewState({ kind: 'list' });
        }
        return true;
      }
      if (activeSubTab === 'settings' && settingsPage !== 'root') {
        setSettingsPage('root');
        return true;
      }
      onChangeSubTab('menu');
      return true;
    });
    return () => sub.remove();
  }, [activeSubTab, selectedHistoryDate, diaryViewState, settingsPage, onChangeSubTab]);

  const openSection = (next: Exclude<MoreSubTabKey, 'menu'>) => {
    Haptics.selectionAsync().catch(() => {});
    onChangeSubTab(next);
  };

  // Sub-page view with a single quiet back bar (hidden when a History/Diary detail shows its own bar)
  if (activeSubTab !== 'menu') {
    const historyDetailOpen =
      activeSubTab === 'history' &&
      selectedHistoryDate !== null &&
      Boolean(entries[selectedHistoryDate]);
    const diaryDetailOpen =
      activeSubTab === 'diary' &&
      (diaryViewState.kind === 'edit' ||
        (diaryViewState.kind === 'read' && diaryEntries.some((d) => d.id === diaryViewState.id)));
    const settingsDetailOpen = activeSubTab === 'settings' && settingsPage !== 'root';
    const showOuterBackBar = !historyDetailOpen && !diaryDetailOpen && !settingsDetailOpen;
    return (
      <View style={styles.root}>
        {showOuterBackBar && (
        <View style={styles.backBar}>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onChangeSubTab('menu');
            }}
            hitSlop={HIT_SLOP.sm}
            style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name="chevron-back" size={19} color={Palette.teal} />
            <Text style={styles.backBtnText}>More</Text>
          </Pressable>
          <Text style={styles.backTitle} numberOfLines={1}>
            {SECTION_TITLES[activeSubTab]}
          </Text>
          <View style={styles.backSpacer} />
        </View>
        )}

        <View style={styles.body}>
          {activeSubTab === 'screenTime' && (
            <ScreenTimeScreen
              entries={entries}
              settings={settings}
              liveScreenTimeHours={liveScreenTimeHours}
              liveScreenTimeFormatted={liveScreenTimeFormatted}
              liveScreenTimeOpens={liveScreenTimeOpens}
              liveAppUsage={liveAppUsage}
              screenTimeConnected={screenTimeConnected}
              refreshingScreenTime={refreshingScreenTime}
              lockState={lockState}
              onUpdateSettings={onUpdateSettings}
              onPreviewShield={onPreviewShield}
              onOpenPermissions={onOpenPermissions}
              onRefreshTodayScreenTime={onRefreshTodayScreenTime}
            />
          )}
          {activeSubTab === 'history' && (
            <HistoryScreen
              entries={entries}
              settings={settings}
              selectedDateKey={selectedHistoryDate}
              onSelectDate={setSelectedHistoryDate}
              onSaveEntry={onSaveEntry}
              onGenerateDaySummary={onGenerateDaySummary}
              generatingSummary={generatingSummary}
            />
          )}
          {activeSubTab === 'diary' && (
            <DiaryScreen
              entries={diaryEntries}
              friendName={friendName}
              geminiApiKey={settings.geminiApiKey}
              syncingDiary={syncingDiary}
              viewState={diaryViewState}
              onChangeViewState={setDiaryViewState}
              onSaveEntry={onSaveDiary}
              onDeleteEntry={onDeleteDiary}
            />
          )}
          {activeSubTab === 'settings' && (
            <SettingsScreen
              settings={settings}
              todayEntry={todayEntry}
              friendName={friendName}
              pendingCount={pendingCount}
              syncingPending={syncingPending}
              activePage={settingsPage}
              onChangePage={setSettingsPage}
              onUpdateSettings={onUpdateSettings}
              onSyncPending={onSyncPending}
              onPreviewIncomingCall={onPreviewIncomingCall}
              onSimulateNotificationToFriend={onSimulateNotificationToFriend}
              onPreviewWakeCheck={onPreviewWakeCheck}
              onPreviewShield={onPreviewShield}
              onOpenPermissions={onOpenPermissions}
            />
          )}
        </View>
      </View>
    );
  }

  // Quiet, minimal landing menu
  const loggedDaysCount = Object.keys(entries).length;
  const screenTimeVal =
    liveScreenTimeFormatted ??
    (typeof liveScreenTimeHours === 'number'
      ? formatHoursAsHM(liveScreenTimeHours)
      : typeof todayEntry?.screenTime === 'number'
        ? formatHoursAsHM(todayEntry.screenTime)
        : null);
  const screenSubtitle = [
    screenTimeVal ? `${screenTimeVal} today` : 'Usage & app limits',
    lockState?.isLocked ? lockState.primaryLabel : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const settingsSubtitle =
    pendingCount > 0
      ? `${pendingCount} unsynced · AI, reminders, Sheet`
      : 'AI brain, reminders, Google Sheet, permissions';

  const isDark = Boolean(settings.darkMode);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.menuContent}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.eyebrow}>EXPLORE</Text>
      <Text style={styles.title}>More</Text>

      <Text style={styles.groupLabel}>INSIGHTS & LOGS</Text>
      <View style={styles.groupCard}>
        <MenuRow
          icon="phone-portrait-outline"
          label="Screen Time & Blocker"
          subtitle={screenSubtitle}
          onPress={() => openSection('screenTime')}
        />
        <View style={styles.divider} />
        <MenuRow
          icon="calendar-outline"
          label="History"
          subtitle={
            loggedDaysCount > 0
              ? `${loggedDaysCount} ${loggedDaysCount === 1 ? 'day' : 'days'} logged`
              : 'Past check-ins & edits'
          }
          onPress={() => openSection('history')}
        />
      </View>

      <Text style={styles.groupLabel}>PERSONAL</Text>
      <View style={styles.groupCard}>
        <MenuRow
          icon="book-outline"
          label="Diary"
          subtitle={
            diaryEntries.length > 0
              ? `${diaryEntries.length} ${diaryEntries.length === 1 ? 'entry' : 'entries'}`
              : 'Private notes & voice journal'
          }
          onPress={() => openSection('diary')}
        />
        <View style={styles.divider} />
        <MenuRow
          icon="layers-outline"
          label="Memory & Phrase Bank"
          subtitle="Life story, long-term goals & trigger phrases"
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            loadLifeCoachHistory().then(setCachedMsgs).catch(() => {});
            setVaultOpen(true);
          }}
        />
      </View>

      <Text style={styles.groupLabel}>PREFERENCES</Text>
      <View style={styles.groupCard}>
        <View style={styles.menuRow}>
          <View style={styles.iconBox}>
            <Ionicons
              name={isDark ? 'moon-outline' : 'sunny-outline'}
              size={17}
              color={Palette.tealMid}
            />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.rowLabel} numberOfLines={1}>
              Dark Mode
            </Text>
            <Text style={styles.rowSub} numberOfLines={1}>
              {isDark ? 'Dark Roast' : 'Espresso & Cream'}
            </Text>
          </View>
          <Switch
            value={isDark}
            onValueChange={(v) => {
              Haptics.selectionAsync().catch(() => {});
              onUpdateSettings({ ...settings, darkMode: v });
            }}
            trackColor={{ false: Palette.sand, true: Palette.terracotta }}
            thumbColor={Palette.white}
          />
        </View>
        <View style={styles.divider} />
        <MenuRow
          icon="options-outline"
          label="Settings"
          subtitle={settingsSubtitle}
          onPress={() => openSection('settings')}
        />
      </View>

      <MemoryVaultModal
        visible={vaultOpen}
        initialTab="story"
        friendName={friendName}
        settings={settings}
        chatMessages={cachedMsgs}
        onClose={() => setVaultOpen(false)}
      />
    </ScrollView>
  );
};

interface MenuRowProps {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  subtitle: string;
  onPress: () => void;
}

const MenuRow: React.FC<MenuRowProps> = ({ icon, label, subtitle, onPress }) => (
  <Pressable
    onPress={onPress}
    style={({ pressed }) => [styles.menuRow, pressed && { backgroundColor: Palette.surfaceAlt }]}
  >
    <View style={styles.iconBox}>
      <Ionicons name={icon} size={17} color={Palette.tealMid} />
    </View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={styles.rowLabel} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.rowSub} numberOfLines={1}>
        {subtitle}
      </Text>
    </View>
    <Ionicons name="chevron-forward" size={16} color={Palette.inkMuted} />
  </Pressable>
);

const styles = createDynamicStyles(() => StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Palette.cream,
  },
  menuContent: {
    padding: 20,
    paddingBottom: 40,
  },
  eyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: Palette.terracotta,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.7,
    color: Palette.teal,
    marginTop: 2,
    marginBottom: 22,
  },
  groupLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.1,
    color: Palette.tealMuted,
    marginBottom: 8,
    marginLeft: 2,
  },
  groupCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    overflow: 'hidden',
    marginBottom: 22,
    ...Shadows.card,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingVertical: 14,
    paddingHorizontal: 15,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 4,
    backgroundColor: Palette.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: Palette.ink,
    letterSpacing: -0.15,
  },
  rowSub: {
    fontSize: 12,
    fontWeight: '500',
    color: Palette.inkMuted,
    marginTop: 1.5,
    ...Type.tabular,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.borderHairline,
    marginLeft: 62,
  },
  backBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: Palette.cream,
    borderBottomWidth: 1,
    borderBottomColor: Palette.borderHairline,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
    paddingHorizontal: 4,
    minWidth: 68,
  },
  backBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: Palette.teal,
  },
  backTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 14.5,
    fontWeight: '800',
    color: Palette.teal,
    letterSpacing: -0.15,
  },
  backSpacer: {
    minWidth: 68,
  },
  body: {
    flex: 1,
  },
}));
