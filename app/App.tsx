import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Shadows, applyColorMode, createDynamicStyles } from './src/theme/colors';
import {
  AppSettings,
  CheckInMode,
  DEFAULT_SETTINGS,
  DailyEntry,
  DailyGoalItem,
  DailyLoopState,
  DiaryEntry,
  DiaryMood,
  FocusSessionState,
  GoalCategory,
  GoalPriority,
  StudyMode,
  StudySessionRecord,
  TechSprint,
} from './src/types/fitness';
import {
  calculateStreak,
  getLatestWeight,
  getLocalDateKey,
  getSortedEntries,
  hydrateEntriesFromSheet,
  loadEntriesMap,
  loadSettings,
  mergeSheetSettings,
  saveSettings,
  upsertLocalEntry,
} from './src/services/storage';
import {
  deleteDiaryFromSheets,
  isSyncConfigured,
  pullFromSheets,
  pushEntryToSheets,
  syncExtensionStateToSheets,
  syncGoalsForDateToSheets,
  syncPhrasesToSheets,
  upsertDiaryToSheets,
} from './src/services/sheetsSync';
import {
  autoCarryOverUnfinishedGoals,
  computeGoalProgress,
  createDiaryItem,
  createGoalItem,
  generateDailySummary,
  getGoalsForDate,
  hydrateDiaryFromSheet,
  hydrateGoalsFromSheet,
  loadDiaryEntries,
  loadGoals,
  purgeLegacySprintGoals,
  recordDeletedGoalIds,
  saveDiaryEntries,
  saveGoals,
} from './src/services/goalsDiary';
import {
  IncomingCallPayload,
  cancelStudyTimerDoneNotification,
  consumePendingIncomingCallSafe,
  dismissNativeCallNotification,
  scheduleLaundryDoneReminder,
  scheduleStudyTimerDoneNotification,
  snoozeIncomingCall,
  subscribeToIncomingCalls,
  syncPersistentReminders,
  triggerNativeTestCall,
} from './src/services/notifications';
import {
  createDefaultDailyLoop,
  getLaunchpadProgress,
  getLaundryStatus,
  isRoomResetComplete,
  loadDailyLoopState,
  saveDailyLoopState,
} from './src/services/dailyLoop';
import {
  DEFAULT_FOCUS_SESSION,
  appendStudySession,
  getLiveRemainingSeconds,
  loadFocusSession,
  loadStudySessions,
  loadTechSprint,
  saveFocusSession,
  saveTechSprint,
  toggleSprintTask,
} from './src/services/techSprint';
import {
  TodayEnforcementStatus,
  computeActiveLockState,
  consumePendingBlockedEventSafe,
  consumePendingEnforcerActionSafe,
  getTodayEnforcementStatusSafe,
  grantEmergencyUnlockSafe,
  loadStrictLatchedToday,
  recordManualStrikeSafe,
  saveStrictLatchedToday,
  setNativeFocusLockSafe,
  subscribeToBlockedAppEvents,
  subscribeToEnforcerActions,
  syncBlockerRulesToNative,
} from './src/services/appBlocker';
import { ProofRequest, ProofVerificationModal } from './src/components/ProofVerificationModal';
import {
  hydratePhraseBankFromSheet,
  loadLifeStoryBank,
  loadPhraseBank,
} from './src/services/memoryBanks';
import { pickReminderPhrase, pickStrictLockPhrase } from './src/services/reminderCopy';
import {
  ProactiveTriggerEvent,
  SamGoalAction,
  loadFriendName,
} from './src/services/lifeCoach';
import {
  fetchTodayStepsFromHealthConnect,
  readTodayStepsSilent,
} from './src/services/healthConnect';
import {
  AppUsageItem,
  fetchTodayScreenTime,
  getNowWakeUpTime,
  readTodayScreenTimeSilent,
} from './src/services/screenTime';
import { HomeScreen } from './src/screens/HomeScreen';
import { GoalsScreen, GoalsViewMode } from './src/screens/GoalsScreen';
import { StartStudyTimerPayload } from './src/components/ForestStudyView';
import { CoachScreen } from './src/screens/CoachScreen';
import { OverviewScreen } from './src/screens/OverviewScreen';
import { MoreScreen, MoreSubTabKey } from './src/screens/MoreScreen';
import { CheckInModal } from './src/screens/CheckInModal';
import { AiCoachModal } from './src/screens/AiCoachModal';
import { IncomingCallModal } from './src/screens/IncomingCallModal';
import { WakeCheckModal } from './src/components/WakeCheckModal';
import { AppBlockerShieldModal } from './src/components/AppBlockerShieldModal';
import {
  PermissionsOnboardingModal,
  checkAllAppPermissions,
} from './src/components/PermissionsOnboardingModal';
import { StudyLockModal } from './src/components/StudyLockModal';

type TabKey = 'home' | 'goals' | 'coach' | 'stats' | 'more';

function MainApp() {
  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [moreSubTab, setMoreSubTab] = useState<MoreSubTabKey>('menu');
  const [entries, setEntries] = useState<Record<string, DailyEntry>>({});
  const entriesRef = useRef<Record<string, DailyEntry>>({});
  entriesRef.current = entries;
  const [todayKey, setTodayKey] = useState<string>(() => getLocalDateKey());
  const todayKeyRef = useRef<string>(todayKey);
  todayKeyRef.current = todayKey;
  const [goals, setGoals] = useState<DailyGoalItem[]>([]);
  const [diaryEntries, setDiaryEntries] = useState<DiaryEntry[]>([]);
  const [dailyLoop, setDailyLoop] = useState<DailyLoopState>(() => createDefaultDailyLoop());
  const [sprint, setSprint] = useState<TechSprint | null>(null);
  const sprintRef = useRef<TechSprint | null>(null);
  sprintRef.current = sprint;
  const [strictLatched, setStrictLatched] = useState<string[]>([]);
  const [focusSession, setFocusSession] = useState<FocusSessionState>(DEFAULT_FOCUS_SESSION);
  const focusSessionRef = useRef<FocusSessionState>(DEFAULT_FOCUS_SESSION);
  focusSessionRef.current = focusSession;
  const [focusDisplaySec, setFocusDisplaySec] = useState<number>(DEFAULT_FOCUS_SESSION.remainingSeconds);
  const [focusPhrase, setFocusPhrase] = useState<string>(
    'Finish the clock before touching anything else.'
  );
  const [studySessions, setStudySessions] = useState<StudySessionRecord[]>([]);
  const [goalsNavRequest, setGoalsNavRequest] = useState<{
    mode: GoalsViewMode;
    topic?: string;
    minutes?: number;
    nonce: number;
  } | null>(null);
  const completingFocusRef = useRef(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [missingCorePerms, setMissingCorePerms] = useState(0);
  const permissionsPromptedRef = useRef(false);
  const [shieldModal, setShieldModal] = useState<{
    visible: boolean;
    appLabel: string;
    packageName: string;
    reasonLabel: string;
    phrase: string;
    isStrict: boolean;
    isPreview: boolean;
  }>({
    visible: false,
    appLabel: 'Instagram',
    packageName: 'com.instagram.android',
    reasonLabel: 'Morning Gate',
    phrase: '',
    isStrict: false,
    isPreview: false,
  });
  const [wakeCheckModal, setWakeCheckModal] = useState<{
    visible: boolean;
    step: 1 | 2;
    phrase: string;
  }>({ visible: false, step: 1, phrase: '' });
  const dailyLoopRef = useRef<DailyLoopState>(dailyLoop);
  dailyLoopRef.current = dailyLoop;
  const openWakeCheckRef = useRef<(step: 1 | 2) => Promise<void>>(async () => {});
  const [syncingGoals, setSyncingGoals] = useState(false);
  const [syncingDiary, setSyncingDiary] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [syncingPending, setSyncingPending] = useState(false);
  const [syncingFromSheet, setSyncingFromSheet] = useState(false);

  const goalsRef = useRef<DailyGoalItem[]>([]);
  goalsRef.current = goals;
  const diaryRef = useRef<DiaryEntry[]>([]);
  diaryRef.current = diaryEntries;

  // Live Google Fit (via Health Connect) step tracking right on Home
  const [liveGoogleFitSteps, setLiveGoogleFitSteps] = useState<number | null>(null);
  const [googleFitConnected, setGoogleFitConnected] = useState(false);
  const [refreshingSteps, setRefreshingSteps] = useState(false);

  // Live Android Phone Screen Time (via UsageStatsManager) — auto-fetched, zero typing
  const [liveScreenTimeHours, setLiveScreenTimeHours] = useState<number | null>(null);
  const [liveScreenTimeFormatted, setLiveScreenTimeFormatted] = useState<string | null>(null);
  const [liveScreenTimeOpens, setLiveScreenTimeOpens] = useState<number | null>(null);
  const [liveAppUsage, setLiveAppUsage] = useState<AppUsageItem[]>([]);
  const [laptopAppUsage, setLaptopAppUsage] = useState<Record<string, number>>({});
  const [liveUsageDateKey, setLiveUsageDateKey] = useState<string>(() => getLocalDateKey());
  const [clockTick, setClockTick] = useState(0);
  const [screenTimeConnected, setScreenTimeConnected] = useState(false);
  const [refreshingScreenTime, setRefreshingScreenTime] = useState(false);
  const [screenTimeNotice, setScreenTimeNotice] = useState<string | null>(null);

  // Quick Wake-Up Time & Day Summary sync status on Home
  const [savingWakeUp, setSavingWakeUp] = useState(false);
  const [generatingSummary, setGeneratingSummary] = useState(false);

  // Persistent Reminders & Missed Check-In Incoming Call state
  const [friendName, setFriendName] = useState('Sam');
  const [incomingCall, setIncomingCall] = useState<{
    mode: 'morning' | 'evening';
    callerName: string;
  } | null>(null);
  const [enforcementStatus, setEnforcementStatus] = useState<TodayEnforcementStatus>({
    strikes: 0,
    penaltyLockUntil: 0,
    morningSnoozes: 0,
    eveningSnoozes: 0,
  });
  const [proofModal, setProofModal] = useState<{
    visible: boolean;
    request: ProofRequest | null;
    onPass: (() => void) | null;
  }>({ visible: false, request: null, onPass: null });
  const [proactiveTrigger, setProactiveTrigger] = useState<ProactiveTriggerEvent | null>(null);
  const friendNameRef = useRef('Sam');
  friendNameRef.current = friendName;

  // Refs so notification listener always sees latest user launch preference
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  settingsRef.current = settings;

  // Hide bottom tab bar cleanly whenever the software keyboard is open (WhatsApp-style)
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Instant peer tab switching (animate-expo: tabs are 100+/day peers, zero transition delay)
  const activeTabRef = useRef<TabKey>('home');
  activeTabRef.current = activeTab;
  const handledNotificationKeyRef = useRef<string | null>(null);

  const switchTab = useCallback((next: TabKey) => {
    if (next === activeTabRef.current) return;
    activeTabRef.current = next;
    Haptics.selectionAsync().catch(() => {});
    setActiveTab(next);
  }, []);

  // Guided Manual Check-In Modal state
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkInMode, setCheckInMode] = useState<CheckInMode>('morning');
  const [checkInDate, setCheckInDate] = useState<string>(getLocalDateKey());

  // Hands-Free AI Voice Coach Modal state
  const [aiOpen, setAiOpen] = useState(false);
  const [aiMode, setAiMode] = useState<CheckInMode>('evening');
  const [aiDate, setAiDate] = useState<string>(getLocalDateKey());

  const openCheckIn = useCallback((mode: CheckInMode, dateKey?: string) => {
    setAiOpen(false);
    setCheckInMode(mode);
    setCheckInDate(dateKey ?? getLocalDateKey());
    setCheckInOpen(true);
  }, []);

  const openAiCoach = useCallback((mode: CheckInMode, dateKey?: string) => {
    setCheckInOpen(false);
    setAiMode(mode);
    setAiDate(dateKey ?? getLocalDateKey());
    setAiOpen(true);
  }, []);

  // Silent Google Fit / Health Connect live step refresh
  const refreshGoogleFitSilent = useCallback(async () => {
    const res = await readTodayStepsSilent(getLocalDateKey());
    if (res.permissionGranted && typeof res.steps === 'number') {
      setGoogleFitConnected(true);
      setLiveGoogleFitSteps(res.steps);
    }
  }, []);

  // Interactive 1-tap Connect / Refresh Google Fit from Home screen
  const handleRefreshGoogleFit = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setRefreshingSteps(true);
    const res = await fetchTodayStepsFromHealthConnect(getLocalDateKey());
    setRefreshingSteps(false);
    if (res.permissionGranted && typeof res.steps === 'number') {
      setGoogleFitConnected(true);
      setLiveGoogleFitSteps(res.steps);
    }
  }, []);

  // Silent Android Phone Screen Time refresh (auto-saves locally and auto-syncs changes to Google Sheets)
  const refreshScreenTimeSilent = useCallback(async () => {
    const todayKey = getLocalDateKey();
    const res = await readTodayScreenTimeSilent(todayKey);
    if (res.permissionGranted && typeof res.hours === 'number' && todayKey === getLocalDateKey()) {
      setScreenTimeConnected(true);
      setLiveScreenTimeHours(res.hours);
      setLiveScreenTimeFormatted(res.formatted ?? null);
      setLiveScreenTimeOpens(res.totalOpens ?? 0);
      setLiveAppUsage(res.apps ?? []);
      setLiveUsageDateKey(todayKey);
      setScreenTimeNotice(null);

      const prevMap = await loadEntriesMap();
      const prevEntry = prevMap[todayKey];
      const prevHours = prevEntry?.screenTime ?? null;
      const changed = prevHours == null || Math.abs(prevHours - res.hours) >= 0.1;

      const updated = await upsertLocalEntry(todayKey, { screenTime: res.hours });
      setEntries(updated.all);

      const currentSettings = settingsRef.current;
      if (changed && isSyncConfigured(currentSettings)) {
        const hadOtherUnsynced =
          prevEntry?.syncStatus === 'pending' || prevEntry?.syncStatus === 'error';
        const syncRes = await pushEntryToSheets(
          updated.entry,
          currentSettings,
          hadOtherUnsynced ? undefined : ['screenTime']
        );
        if (syncRes.ok) {
          const synced = await upsertLocalEntry(todayKey, {
            syncStatus: 'synced',
            lastSyncedAt: new Date().toISOString(),
            lastError: undefined,
          });
          setEntries(synced.all);
        }
      }
    }
  }, []);

  // Interactive 1-tap Enable / Refresh Phone Screen Time (auto-syncs to Google Sheets when connected)
  const handleRefreshScreenTime = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setRefreshingScreenTime(true);
    const todayKey = getLocalDateKey();
    const res = await fetchTodayScreenTime(todayKey);
    setRefreshingScreenTime(false);
    if (res.permissionGranted && typeof res.hours === 'number' && todayKey === getLocalDateKey()) {
      setScreenTimeConnected(true);
      setLiveScreenTimeHours(res.hours);
      setLiveScreenTimeFormatted(res.formatted ?? null);
      setLiveScreenTimeOpens(res.totalOpens ?? 0);
      setLiveAppUsage(res.apps ?? []);
      setLiveUsageDateKey(todayKey);
      setScreenTimeNotice(null);

      const currentSettings = settingsRef.current;
      const configured = isSyncConfigured(currentSettings);
      const prevMap = await loadEntriesMap();
      const hadOtherUnsynced =
        prevMap[todayKey]?.syncStatus === 'pending' || prevMap[todayKey]?.syncStatus === 'error';

      const { entry, all } = await upsertLocalEntry(todayKey, {
        screenTime: res.hours,
        syncStatus: configured ? 'pending' : 'local',
      });
      setEntries(all);

      if (configured) {
        const syncRes = await pushEntryToSheets(
          entry,
          currentSettings,
          hadOtherUnsynced ? undefined : ['screenTime']
        );
        if (syncRes.ok) {
          const synced = await upsertLocalEntry(todayKey, {
            syncStatus: 'synced',
            lastSyncedAt: new Date().toISOString(),
            lastError: undefined,
          });
          setEntries(synced.all);
        }
      }
    } else {
      setScreenTimeNotice(res.message);
    }
  }, []);

  // 1-tap or manual Wake-Up Time logger right from Home (instant local save + Sheets sync)
  const handleLogWakeUpTime = useCallback(
    async (wakeUpTime: string): Promise<{ synced: boolean; message: string }> => {
      const todayKey = getLocalDateKey();
      const currentSettings = settingsRef.current;
      const configured = isSyncConfigured(currentSettings);
      setSavingWakeUp(true);

      const prevMap = await loadEntriesMap();
      const hadOtherUnsynced =
        prevMap[todayKey]?.syncStatus === 'pending' || prevMap[todayKey]?.syncStatus === 'error';

      const { entry, all } = await upsertLocalEntry(todayKey, {
        wakeUpTime,
        syncStatus: configured ? 'pending' : 'local',
      });
      setEntries(all);

      if (!configured) {
        setSavingWakeUp(false);
        return { synced: false, message: `Logged ${wakeUpTime} locally.` };
      }

      const res = await pushEntryToSheets(
        entry,
        currentSettings,
        hadOtherUnsynced ? undefined : ['wakeUpTime']
      );
      setSavingWakeUp(false);
      if (res.ok) {
        const synced = await upsertLocalEntry(todayKey, {
          syncStatus: 'synced',
          lastSyncedAt: new Date().toISOString(),
          lastError: undefined,
        });
        setEntries(synced.all);
        return { synced: true, message: `Synced ${wakeUpTime} to Google Sheets ✓` };
      }
      const failed = await upsertLocalEntry(todayKey, {
        syncStatus: 'error',
        lastError: res.error,
      });
      setEntries(failed.all);
      return {
        synced: false,
        message: `Saved ${wakeUpTime} locally (will sync when online).`,
      };
    },
    []
  );

  // Pull live entries & Dashboard targets from Google Sheets as single source of truth
  const pullFromSheetSourceOfTruth = useCallback(async (overrideSettings?: AppSettings) => {
    const activeSettings = overrideSettings ?? settingsRef.current;
    if (!isSyncConfigured(activeSettings)) return;
    setSyncingFromSheet(true);
    try {
      const res = await pullFromSheets(activeSettings);
      if (res.ok && Array.isArray(res.entries)) {
        const hydrated = await hydrateEntriesFromSheet(res.entries);
        setEntries(hydrated);
        let finalGoals = goalsRef.current;
        if (Array.isArray(res.goals)) {
          const mergedGoals = await hydrateGoalsFromSheet(res.goals, goalsRef.current);
          const tk = getLocalDateKey();
          const purged = purgeLegacySprintGoals(mergedGoals);
          if (purged.removedIds.length > 0) {
            await recordDeletedGoalIds(purged.removedIds);
          }
          const carried = autoCarryOverUnfinishedGoals(purged.nextGoals, tk);
          finalGoals = carried.nextGoals;
          const allTouchedDates = Array.from(
            new Set([...purged.touchedDates, ...carried.touchedDates])
          );
          if (purged.removedIds.length > 0 || carried.carriedCount > 0) {
            await saveGoals(finalGoals);
            // Sync every touched date (including old dates cleared by carryover/purge) back to Sheets
            // so deleted or carried tasks NEVER resurrect on the next pull!
            if (isSyncConfigured(activeSettings) && allTouchedDates.length > 0) {
              for (const dKey of allTouchedDates) {
                const listForDate = finalGoals.filter((g) => g.date === dKey);
                await syncGoalsForDateToSheets(dKey, listForDate, activeSettings).catch(() => {});
              }
            }
          }
          setGoals(finalGoals);
          goalsRef.current = finalGoals;
        }
        if (Array.isArray(res.diary)) {
          const mergedDiary = await hydrateDiaryFromSheet(res.diary, diaryRef.current);
          setDiaryEntries(mergedDiary);
        }
        // Two-way sync Phrase Bank with Google Sheets "Phrase Bank" tab (feeds Chrome/Brave extension!)
        if (Array.isArray(res.phrases)) {
          const phraseRes = await hydratePhraseBankFromSheet(res.phrases);
          if (phraseRes.shouldPushLocal && phraseRes.cards.length > 0) {
            syncPhrasesToSheets(phraseRes.cards, activeSettings).catch(() => {});
          }
        } else {
          // Older Code.gs or first sync: push local Phrase Bank up once if non-empty
          const localPhrases = await loadPhraseBank().catch(() => []);
          if (localPhrases.length > 0) {
            syncPhrasesToSheets(localPhrases, activeSettings).catch(() => {});
          }
        }
        let finalSettings = activeSettings;
        if (res.settings) {
          finalSettings = mergeSheetSettings(activeSettings, res.settings);
          setSettings(finalSettings);
          settingsRef.current = finalSettings;
          await saveSettings(finalSettings);
        }
        // Two-way Laptop Usage & Strict Latch concurrency (Brave/Chrome -> Android!)
        const lMeta = res.extState?.laptopMeta;
        const todayTk = getLocalDateKey();
        if (lMeta && lMeta.date === todayTk) {
          if (lMeta.usageByPkg && typeof lMeta.usageByPkg === 'object') {
            setLaptopAppUsage(lMeta.usageByPkg);
          }
          if (Array.isArray(lMeta.strictLatchedPkgs) && lMeta.strictLatchedPkgs.length > 0) {
            setStrictLatched((prev) => {
              const merged = Array.from(new Set([...prev, ...lMeta.strictLatchedPkgs!]));
              if (merged.length !== prev.length) {
                saveStrictLatchedToday(merged, todayTk).catch(() => {});
              }
              return merged;
            });
          }
        }
        // Two-way Study Lock concurrency: if Laptop extension started a Study Lock, mirror it on Phone
        if (
          res.extState?.focusLockActive &&
          typeof res.extState.focusLockEndAt === 'number' &&
          res.extState.focusLockEndAt > Date.now() + 10_000 &&
          !focusSessionRef.current.active
        ) {
          const endAt = res.extState.focusLockEndAt;
          const remSec = Math.max(60, Math.round((endAt - Date.now()) / 1000));
          const mins = Math.max(1, Math.round(remSec / 60));
          const label = res.extState.focusLockLabel || 'Laptop Study Lock';
          const mirrored: FocusSessionState = {
            active: true,
            paused: false,
            presetMinutes: mins,
            totalSeconds: remSec,
            remainingSeconds: remSec,
            startedAt: Date.now(),
            endAt,
            label,
            mode: 'Coding',
            strict: true,
            treeSpecies: 'oak',
          };
          setFocusSession(mirrored);
          focusSessionRef.current = mirrored;
          setFocusDisplaySec(remSec);
          saveFocusSession(mirrored).catch(() => {});
          setNativeFocusLockSafe(
            true,
            label,
            'Laptop Study Lock is active. Stay off your phone until the timer finishes.',
            endAt
          ).catch(() => {});
        }
        // Re-evaluate persistent nags, call alarms & 4/6/8 PM pending task nudges against hydrated data
        const tk = getLocalDateKey();
        syncPersistentReminders(
          finalSettings,
          hydrated[tk],
          friendNameRef.current,
          dailyLoopRef.current,
          getGoalsForDate(finalGoals, tk)
        ).catch(() => {});
      }
    } finally {
      setSyncingFromSheet(false);
    }
  }, []);

  // Jump straight into Sam's Chat with fresh sheet data + proactive context-aware opener
  const openFriendChatWithTrigger = useCallback(
    async (
      mode: CheckInMode,
      reason: ProactiveTriggerEvent['reason']
    ) => {
      setCheckInOpen(false);
      setAiOpen(false);
      switchTab('coach');
      await pullFromSheetSourceOfTruth().catch(() => {});
      setProactiveTrigger({
        id: `trig-${Date.now()}`,
        reason,
        mode,
      });
    },
    [switchTab, pullFromSheetSourceOfTruth]
  );

  // Morning & Evening notifications go straight into the Check-In (or Voice Check-In if selected)
  const launchModeFromReminder = useCallback(
    (mode: CheckInMode, source: 'notification' | 'missed_call' = 'notification') => {
      const pref = settingsRef.current.notificationLaunchMode ?? 'manual';
      if (source === 'notification') {
        if (pref === 'ai' && Boolean(settingsRef.current.geminiApiKey.trim())) {
          openAiCoach(mode, getLocalDateKey());
        } else {
          openCheckIn(mode, getLocalDateKey());
        }
        return;
      }

      if (pref === 'chat') {
        openFriendChatWithTrigger(mode, 'missed_call').catch(() => {});
        return;
      }
      if (pref === 'ai' && Boolean(settingsRef.current.geminiApiKey.trim())) {
        openAiCoach(mode, getLocalDateKey());
      } else {
        openCheckIn(mode, getLocalDateKey());
      }
    },
    [openFriendChatWithTrigger, openAiCoach, openCheckIn]
  );

  // Handle native Android incoming call intents (launch / foreground / live event)
  const handleIncomingCallPayload = useCallback(
    (payload: IncomingCallPayload | null) => {
      if (!payload) return;
      if (payload.autoAnswer) {
        dismissNativeCallNotification(payload.mode).catch(() => {});
        setIncomingCall(null);
        launchModeFromReminder(payload.mode, 'missed_call');
      } else {
        setIncomingCall({
          mode: payload.mode,
          callerName: payload.callerName || friendNameRef.current || 'Sam',
        });
      }
    },
    [launchModeFromReminder]
  );

  const handlePreviewIncomingCall = useCallback(
    async (mode: 'morning' | 'evening') => {
      const caller = (await loadFriendName()) || friendNameRef.current || 'Sam';
      setFriendName(caller);
      if (Platform.OS === 'android') {
        const scheduled = await triggerNativeTestCall(mode, 5, caller);
        if (scheduled) return true;
      }
      // On Web (or if native bridge unavailable), show the full-screen ringing UI immediately
      setIncomingCall({ mode, callerName: caller });
      return false;
    },
    []
  );

  // Load saved entries & settings, then immediately hydrate from live Google Sheet + Android sensors
  useEffect(() => {
    (async () => {
      const [
        loadedEntries,
        loadedSettings,
        savedFriend,
        loadedGoals,
        loadedDiary,
        loadedLoop,
        loadedSprint,
        loadedStrict,
        loadedFocus,
        loadedStudySessions,
      ] = await Promise.all([
        loadEntriesMap(),
        loadSettings(),
        loadFriendName(),
        loadGoals(),
        loadDiaryEntries(),
        loadDailyLoopState(),
        loadTechSprint(),
        loadStrictLatchedToday(),
        loadFocusSession(),
        loadStudySessions(),
      ]);
      const todayKey = getLocalDateKey();

      // 1. Purge any legacy Sprint-linked items from To-Do (Sprint & To-Do are strictly separate)
      const purgedRes = purgeLegacySprintGoals(loadedGoals);
      if (purgedRes.removedIds.length > 0) {
        await recordDeletedGoalIds(purgedRes.removedIds);
      }
      // 2. Auto-carryover unfinished personal To-Dos from previous dates (Day +1/+2)
      const carriedRes = autoCarryOverUnfinishedGoals(purgedRes.nextGoals, todayKey);
      let workingGoals = carriedRes.nextGoals;
      let goalsMutated = purgedRes.removedIds.length > 0 || carriedRes.carriedCount > 0;
      const bootTouchedDates = Array.from(
        new Set([...purgedRes.touchedDates, ...carriedRes.touchedDates])
      );

      // Auto-inject "Run Laundry" into today's To-Do if laundry is overdue and not already present
      const lStatus = getLaundryStatus(loadedLoop.laundry, loadedSettings.laundryIntervalDays || 4, todayKey);
      if (lStatus.isDue) {
        const hasLaundryTodo = workingGoals.some(
          (g) => g.date === todayKey && g.title.toLowerCase().includes('laundry')
        );
        if (!hasLaundryTodo) {
          const autoGoal = createGoalItem({
            date: todayKey,
            title: 'Run laundry (overdue)',
            priority: 'must',
            category: 'Habit',
            deadline: '8:00 PM',
          });
          workingGoals = [...workingGoals, autoGoal];
          goalsMutated = true;
        }
      }
      if (goalsMutated) {
        await saveGoals(workingGoals).catch(() => {});
        if (isSyncConfigured(loadedSettings) && bootTouchedDates.length > 0) {
          for (const dKey of bootTouchedDates) {
            const listForDate = workingGoals.filter((g) => g.date === dKey);
            syncGoalsForDateToSheets(dKey, listForDate, loadedSettings).catch(() => {});
          }
        }
      }

      setEntries(loadedEntries);
      setSettings(loadedSettings);
      setFriendName(savedFriend);
      setGoals(workingGoals);
      goalsRef.current = workingGoals;
      setDiaryEntries(loadedDiary);
      setDailyLoop(loadedLoop);
      dailyLoopRef.current = loadedLoop;
      setSprint(loadedSprint);
      sprintRef.current = loadedSprint;
      setStrictLatched(loadedStrict);
      setStudySessions(loadedStudySessions);
      settingsRef.current = loadedSettings;
      friendNameRef.current = savedFriend;

      // Restore active study timer (auto-completes cleanly if it expired while app was closed)
      if (loadedFocus.active) {
        const rem = getLiveRemainingSeconds(loadedFocus);
        setFocusSession(loadedFocus);
        focusSessionRef.current = loadedFocus;
        setFocusDisplaySec(rem);
        if (loadedFocus.strict !== false) {
          if (!loadedFocus.paused && rem <= 0) {
            setNativeFocusLockSafe(false).catch(() => {});
          } else {
            setNativeFocusLockSafe(
              true,
              loadedFocus.paused ? 'Study Lock · Paused' : 'Study Lock · Active',
              'Finish the clock before touching anything else.',
              loadedFocus.paused ? 0 : loadedFocus.endAt ?? 0,
              Boolean(loadedFocus.paused)
            ).catch(() => {});
          }
        }
      }

      // Check Android permissions on mount & auto-open checklist once if core blocker perms are missing
      checkAllAppPermissions()
        .then((snap) => {
          setMissingCorePerms(snap.missingCoreCount);
          if (snap.supported && snap.missingCoreCount > 0 && !permissionsPromptedRef.current && !loadedFocus.active) {
            permissionsPromptedRef.current = true;
            setPermissionsOpen(true);
          }
        })
        .catch(() => {});

      syncPersistentReminders(
        loadedSettings,
        loadedEntries[todayKey],
        savedFriend,
        loadedLoop,
        getGoalsForDate(workingGoals, todayKey)
      ).catch(() => {});
      pullFromSheetSourceOfTruth(loadedSettings).catch(() => {});
      refreshGoogleFitSilent().catch(() => {});
      refreshScreenTimeSilent().catch(() => {});
      consumePendingIncomingCallSafe()
        .then(handleIncomingCallPayload)
        .catch(() => {});
      consumePendingBlockedEventSafe()
        .then((ev) => {
          if (ev) {
            setShieldModal({
              visible: true,
              appLabel: ev.appLabel,
              packageName: ev.packageName,
              reasonLabel: ev.reason,
              phrase: ev.phrase || 'Stay sharp. Finish the step right in front of you.',
              isStrict: Boolean(ev.isStrict),
              isPreview: false,
            });
          }
        })
        .catch(() => {});
      getTodayEnforcementStatusSafe()
        .then(setEnforcementStatus)
        .catch(() => {});
      consumePendingEnforcerActionSafe()
        .then((target) => {
          if (target === 'morning') openCheckIn('morning', getLocalDateKey());
          else if (target === 'evening') openCheckIn('evening', getLocalDateKey());
          else if (target === 'goals') switchTab('goals');
          else if (target === 'home') switchTab('home');
        })
        .catch(() => {});
    })();

    const unsubCalls = subscribeToIncomingCalls(handleIncomingCallPayload);
    const unsubEnforcer = subscribeToEnforcerActions((target) => {
      if (target === 'morning') openCheckIn('morning', getLocalDateKey());
      else if (target === 'evening') openCheckIn('evening', getLocalDateKey());
      else if (target === 'goals') switchTab('goals');
      else if (target === 'home') switchTab('home');
    });
    const unsubBlocked = subscribeToBlockedAppEvents((ev) => {
      setShieldModal({
        visible: true,
        appLabel: ev.appLabel,
        packageName: ev.packageName,
        reasonLabel: ev.reason,
        phrase: ev.phrase || 'Stay sharp. Finish the step right in front of you.',
        isStrict: Boolean(ev.isStrict),
        isPreview: false,
      });
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        const freshKey = getLocalDateKey();
        if (freshKey !== todayKeyRef.current) {
          todayKeyRef.current = freshKey;
          setTodayKey(freshKey);
          // Immediately flush yesterday's usage & strict latches so yesterday's 3h never re-latches today!
          setStrictLatched([]);
          setLiveAppUsage([]);
          setLiveScreenTimeHours(null);
          setLiveScreenTimeFormatted(null);
          setLiveScreenTimeOpens(null);
          setLiveUsageDateKey(freshKey);
        }
        setClockTick((t) => t + 1);
        loadDailyLoopState(freshKey)
          .then((freshLoop) => {
            setDailyLoop(freshLoop);
            dailyLoopRef.current = freshLoop;
          })
          .catch(() => {});
        loadStrictLatchedToday(freshKey)
          .then(setStrictLatched)
          .catch(() => {});
        checkAllAppPermissions()
          .then((snap) => setMissingCorePerms(snap.missingCoreCount))
          .catch(() => {});
        const curFocus = focusSessionRef.current;
        if (curFocus.active) {
          setFocusDisplaySec(getLiveRemainingSeconds(curFocus));
        }
        const carried = autoCarryOverUnfinishedGoals(goalsRef.current, freshKey);
        if (carried.carriedCount > 0) {
          setGoals(carried.nextGoals);
          goalsRef.current = carried.nextGoals;
          saveGoals(carried.nextGoals).catch(() => {});
          if (isSyncConfigured(settingsRef.current)) {
            for (const dKey of carried.touchedDates) {
              const listForDate = carried.nextGoals.filter((g) => g.date === dKey);
              syncGoalsForDateToSheets(dKey, listForDate, settingsRef.current).catch(() => {});
            }
          }
        }
        pullFromSheetSourceOfTruth().catch(() => {});
        refreshGoogleFitSilent().catch(() => {});
        refreshScreenTimeSilent().catch(() => {});
        consumePendingIncomingCallSafe()
          .then(handleIncomingCallPayload)
          .catch(() => {});
        consumePendingBlockedEventSafe()
          .then((ev) => {
            if (ev) {
              setShieldModal({
                visible: true,
                appLabel: ev.appLabel,
                packageName: ev.packageName,
                reasonLabel: ev.reason,
                phrase: ev.phrase || 'Stay sharp. Finish the step right in front of you.',
                isStrict: Boolean(ev.isStrict),
                isPreview: false,
              });
            }
          })
          .catch(() => {});
        getTodayEnforcementStatusSafe()
          .then(setEnforcementStatus)
          .catch(() => {});
        consumePendingEnforcerActionSafe()
          .then((target) => {
            if (target === 'morning') openCheckIn('morning', getLocalDateKey());
            else if (target === 'evening') openCheckIn('evening', getLocalDateKey());
            else if (target === 'goals') switchTab('goals');
            else if (target === 'home') switchTab('home');
          })
          .catch(() => {});
      }
    });

    return () => {
      unsubCalls();
      unsubEnforcer();
      unsubBlocked();
      appStateSub.remove();
    };
  }, [
    pullFromSheetSourceOfTruth,
    refreshGoogleFitSilent,
    refreshScreenTimeSilent,
    handleIncomingCallPayload,
  ]);

  // Deep-link tapped notifications into Check-In (deduplicated so a past tap NEVER fires twice)
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const handleResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const notifKey = `${response.notification?.request?.identifier ?? ''}:${response.actionIdentifier ?? ''}:${response.notification?.date ?? ''}`;
      if (notifKey && handledNotificationKeyRef.current === notifKey) return;

      const wakeCheckStep = response.notification?.request?.content?.data?.wakeCheckStep as
        | 1
        | 2
        | undefined;
      if (wakeCheckStep === 1 || wakeCheckStep === 2) {
        handledNotificationKeyRef.current = notifKey;
        openWakeCheckRef.current(wakeCheckStep).catch(() => {});
        return;
      }

      const openTab = response.notification?.request?.content?.data?.openTab as
        | TabKey
        | undefined;
      if (openTab === 'goals') {
        handledNotificationKeyRef.current = notifKey;
        switchTab('goals');
        return;
      }

      const mode = response.notification?.request?.content?.data?.mode as
        | CheckInMode
        | undefined;
      if (mode === 'morning' || mode === 'evening' || mode === 'full') {
        handledNotificationKeyRef.current = notifKey;
        const clearFn = (
          Notifications as unknown as { clearLastNotificationResponseAsync?: () => Promise<void> }
        ).clearLastNotificationResponseAsync;
        clearFn?.().catch(() => {});
        launchModeFromReminder(mode, 'notification');
      }
    };

    Notifications.getLastNotificationResponseAsync()
      .then(handleResponse)
      .catch(() => {});

    const sub = Notifications.addNotificationResponseReceivedListener(handleResponse);
    return () => sub.remove();
  }, [launchModeFromReminder]);

  const handleUpdateSettings = useCallback(async (next: AppSettings) => {
    setSettings(next);
    settingsRef.current = next;
    await saveSettings(next);
    const tk = getLocalDateKey();
    syncPersistentReminders(
      next,
      entriesRef.current[tk],
      friendNameRef.current,
      dailyLoopRef.current,
      getGoalsForDate(goalsRef.current, tk)
    ).catch(() => {});
  }, []);

  // Generate overall AI Day Summary and sync straight to Fitness Log Column S
  const handleGenerateDaySummary = useCallback(async (targetDateKey?: string) => {
    const key = targetDateKey ?? getLocalDateKey();
    const map = await loadEntriesMap();
    const entry = map[key] ?? {
      date: key,
      syncStatus: 'local' as const,
      updatedAt: new Date().toISOString(),
    };
    const dayGoals = goalsRef.current.filter((g) => g.date === key);
    const dayDiary = diaryRef.current.filter((d) => d.date === key);

    setGeneratingSummary(true);
    try {
      const summary = await generateDailySummary({
        entry,
        goalsForDay: dayGoals,
        diaryForDay: dayDiary,
        settings: settingsRef.current,
      });

      const currentSettings = settingsRef.current;
      const configured = isSyncConfigured(currentSettings);
      const { entry: updatedEntry, all } = await upsertLocalEntry(key, {
        daySummary: summary,
      });
      setEntries(all);

      if (configured) {
        await pushEntryToSheets(updatedEntry, currentSettings, ['daySummary']).catch(() => {});
      }
    } finally {
      setGeneratingSummary(false);
    }
  }, []);

  const handleCompleteCheckIn = useCallback(
    async (
      dateKey: string,
      _mode: CheckInMode,
      patch: Partial<DailyEntry>,
      fieldsToSync: (keyof DailyEntry)[],
      skipAutoSummary?: boolean
    ): Promise<{ synced: boolean; message: string }> => {
      const configured = isSyncConfigured(settings);
      const { entry, all } = await upsertLocalEntry(dateKey, {
        ...patch,
        syncStatus: configured ? 'pending' : 'local',
      });
      setEntries(all);

      // Immediately auto-cancel any remaining persistent nags & call alarms for today
      if (dateKey === getLocalDateKey()) {
        if (typeof patch.shower === 'boolean' && patch.shower !== dailyLoopRef.current.launchpad.brushShower) {
          const curLp = dailyLoopRef.current;
          const nextLp = { ...curLp.launchpad, brushShower: patch.shower };
          const prog = getLaunchpadProgress(nextLp);
          nextLp.completedAt = prog.complete ? getNowWakeUpTime() : null;
          const nextLoop = { ...curLp, launchpad: nextLp };
          setDailyLoop(nextLoop);
          dailyLoopRef.current = nextLoop;
          saveDailyLoopState(nextLoop).catch(() => {});
        }
        syncPersistentReminders(
          settings,
          entry,
          friendNameRef.current,
          dailyLoopRef.current,
          getGoalsForDate(goalsRef.current, dateKey)
        ).catch(() => {});
      }

      if (!configured) {
        if (!skipAutoSummary && (_mode === 'evening' || _mode === 'full')) {
          handleGenerateDaySummary(dateKey).catch(() => {});
        }
        return {
          synced: false,
          message:
            'Saved locally on your phone. Connect your Google Sheet in Settings to auto-sync every entry!',
        };
      }

      const res = await pushEntryToSheets(entry, settings, fieldsToSync);
      if (res.ok) {
        const updated = await upsertLocalEntry(dateKey, {
          syncStatus: 'synced',
          lastSyncedAt: new Date().toISOString(),
          lastError: undefined,
        });
        setEntries(updated.all);
        if (!skipAutoSummary && (_mode === 'evening' || _mode === 'full')) {
          handleGenerateDaySummary(dateKey).catch(() => {});
        }
        return {
          synced: true,
          message: `Synced cleanly to row ${res.row ?? ''} of your live Google Sheet!`,
        };
      } else {
        const failed = await upsertLocalEntry(dateKey, {
          syncStatus: 'error',
          lastError: res.error,
        });
        setEntries(failed.all);
        return {
          synced: false,
          message: `Saved locally! Sheet sync queued (${res.error ?? 'offline'}). Tap “Sync Now” when back online.`,
        };
      }
    },
    [settings, handleGenerateDaySummary]
  );

  const handleSyncPending = useCallback(async () => {
    if (!isSyncConfigured(settings) || syncingPending) return;
    setSyncingPending(true);

    const pendingList = Object.values(entries).filter(
      (e) => e.syncStatus === 'pending' || e.syncStatus === 'error' || e.syncStatus === 'local'
    );

    let latestMap = entries;
    for (const item of pendingList) {
      const res = await pushEntryToSheets(item, settings);
      const next = await upsertLocalEntry(item.date, {
        syncStatus: res.ok ? 'synced' : 'error',
        lastSyncedAt: res.ok ? new Date().toISOString() : item.lastSyncedAt,
        lastError: res.ok ? undefined : res.error,
      });
      latestMap = next.all;
    }

    setEntries(latestMap);
    setSyncingPending(false);
  }, [entries, settings, syncingPending]);

  const pendingCount = Object.values(entries).filter(
    (e) => e.syncStatus === 'pending' || e.syncStatus === 'error'
  ).length;

  const lastKnownWeight = getLatestWeight(entries, settings.startingWeight);

  // Compact recent context string for Gemini Coach memory
  const recentSummary = useMemo(() => {
    const recent = getSortedEntries(entries).slice(0, 5);
    const streak = calculateStreak(entries);
    if (recent.length === 0) return `Current streak: ${streak}d. Starting weight: ${settings.startingWeight} kg.`;
    const lines = recent.map(
      (e) =>
        `${e.date}: wt=${e.weight ?? '?'}kg, steps=${e.steps ?? '?'}, cals=${e.calories ?? '?'}, pro=${e.protein ?? '?'}g, diet=${e.dayType ?? '?'}, wo=${e.workout ?? '?'}`
    );
    return `Streak: ${streak}d. Recent days: ${lines.join(' | ')}`;
  }, [entries, settings.startingWeight]);

  const openMore = useCallback(
    (sub: MoreSubTabKey) => {
      setMoreSubTab(sub);
      switchTab('more');
    },
    [switchTab]
  );

  // Persist & two-way sync Daily Goals for one or more touched dates (also updates Fitness Log Col Q & R)
  const commitGoalsUpdate = useCallback(
    async (nextAll: DailyGoalItem[], touchedDate: string, extraSyncDates: string[] = []) => {
      setGoals(nextAll);
      goalsRef.current = nextAll;
      await saveGoals(nextAll);

      const dayList = nextAll.filter((g) => g.date === touchedDate);
      const prog = computeGoalProgress(dayList);
      const updatedLocal = await upsertLocalEntry(touchedDate, {
        goalsDone: prog.label,
        goalScore: prog.scorePct,
      });
      setEntries(updatedLocal.all);

      const currentSettings = settingsRef.current;
      if (touchedDate === getLocalDateKey()) {
        syncPersistentReminders(
          currentSettings,
          updatedLocal.entry,
          friendNameRef.current,
          dailyLoopRef.current,
          dayList
        ).catch(() => {});
      }
      if (isSyncConfigured(currentSettings)) {
        setSyncingGoals(true);
        const datesToSync = Array.from(new Set([touchedDate, ...extraSyncDates].filter(Boolean)));
        for (const dKey of datesToSync) {
          const listForDate = nextAll.filter((g) => g.date === dKey);
          await syncGoalsForDateToSheets(dKey, listForDate, currentSettings).catch(() => {});
        }
        setSyncingGoals(false);
      }
    },
    []
  );

  const handleAddGoal = useCallback(
    async (params: {
      date: string;
      title: string;
      priority: GoalPriority;
      category: GoalCategory;
      deadline: string | null;
    }) => {
      const item = createGoalItem(params);
      const nextAll = [...goalsRef.current, item];
      await commitGoalsUpdate(nextAll, params.date);
    },
    [commitGoalsUpdate]
  );

  const handleUpdateGoal = useCallback(
    async (
      goalId: string,
      patch: { title?: string; priority?: GoalPriority; deadline?: string | null }
    ) => {
      const target = goalsRef.current.find((g) => g.id === goalId);
      if (!target) return;
      const nextAll = goalsRef.current.map((g) =>
        g.id === goalId
          ? {
              ...g,
              title: patch.title !== undefined ? patch.title.trim() || g.title : g.title,
              priority: patch.priority ?? g.priority,
              deadline: patch.deadline !== undefined ? patch.deadline : g.deadline,
            }
          : g
      );
      await commitGoalsUpdate(nextAll, target.date);
    },
    [commitGoalsUpdate]
  );

  const executeToggleGoal = useCallback(
    async (goalId: string) => {
      const target = goalsRef.current.find((g) => g.id === goalId);
      if (!target) return;
      const nextDone = !target.done;
      const nextAll = goalsRef.current.map((g) =>
        g.id === goalId
          ? {
              ...g,
              done: nextDone,
              completedAt: nextDone ? getNowWakeUpTime() : null,
            }
          : g
      );
      await commitGoalsUpdate(nextAll, target.date);
    },
    [commitGoalsUpdate]
  );

  const handleToggleGoal = useCallback(
    async (goalId: string) => {
      const target = goalsRef.current.find((g) => g.id === goalId);
      if (!target) return;
      const curSettings = settingsRef.current;
      // Require 15-sec output proof (1 concrete sentence or laptop photo) when completing a Must-Do task
      if (
        !target.done &&
        target.priority === 'must' &&
        curSettings.proofTaskOutputEnabled !== false
      ) {
        setProofModal({
          visible: true,
          request: {
            mode: 'task_output',
            taskTitle: target.title,
            title: 'Verify Task Output',
            subtitle: `Prove you actually finished “${target.title}” before checking it off.`,
          },
          onPass: () => {
            executeToggleGoal(goalId).catch(() => {});
          },
        });
        return;
      }
      await executeToggleGoal(goalId);
    },
    [executeToggleGoal]
  );

  const handleDeleteGoal = useCallback(
    async (goalId: string) => {
      const target = goalsRef.current.find((g) => g.id === goalId);
      if (!target) return;
      await recordDeletedGoalIds([goalId]);
      const nextAll = goalsRef.current.filter((g) => g.id !== goalId);
      const extraDates =
        target.originDate && target.originDate !== target.date ? [target.originDate] : [];
      await commitGoalsUpdate(nextAll, target.date, extraDates);
    },
    [commitGoalsUpdate]
  );

  const handleClearGoals = useCallback(
    async (mode: 'completed' | 'all', dateKey: string) => {
      const toRemove = goalsRef.current.filter(
        (g) => g.date === dateKey && (mode === 'all' || g.done)
      );
      if (toRemove.length === 0) return;
      const removeIds = toRemove.map((g) => g.id);
      const removeSet = new Set(removeIds);
      await recordDeletedGoalIds(removeIds);
      const extraDates = Array.from(
        new Set(
          toRemove
            .map((g) => g.originDate)
            .filter((d): d is string => Boolean(d) && d !== dateKey)
        )
      );
      const nextAll = goalsRef.current.filter((g) => !removeSet.has(g.id));
      await commitGoalsUpdate(nextAll, dateKey, extraDates);
    },
    [commitGoalsUpdate]
  );

  const handleCarryOverGoal = useCallback(
    async (goal: DailyGoalItem) => {
      const todayKey = getLocalDateKey();
      const moved = createGoalItem({
        date: todayKey,
        title: goal.title,
        priority: goal.priority,
        category: goal.category,
        deadline: goal.deadline ?? null,
      });
      const nextAll = [...goalsRef.current, moved];
      await commitGoalsUpdate(nextAll, todayKey);
    },
    [commitGoalsUpdate]
  );

  const handleDismissCarryOver = useCallback(
    async (goalId: string) => {
      await handleDeleteGoal(goalId);
    },
    [handleDeleteGoal]
  );

  // Execute live goal actions requested through Sam's Chat ([[GOAL_DONE:...]] / [[GOAL_ADD:...]])
  const handleSamGoalActions = useCallback(
    async (actions: SamGoalAction[]): Promise<string[]> => {
      const todayKey = getLocalDateKey();
      let working = [...goalsRef.current];
      const confirmations: string[] = [];
      let changed = false;

      for (const act of actions) {
        if (act.type === 'done') {
          const q = act.query.toLowerCase();
          const idx = working.findIndex(
            (g) =>
              g.date === todayKey &&
              !g.done &&
              (g.title.toLowerCase().includes(q) ||
                q.split(/\s+/).some((w) => w.length >= 3 && g.title.toLowerCase().includes(w)))
          );
          if (idx >= 0) {
            working[idx] = {
              ...working[idx],
              done: true,
              completedAt: getNowWakeUpTime(),
            };
            confirmations.push(`✓ Checked off "${working[idx].title}"`);
            changed = true;
          }
        } else if (act.type === 'add') {
          const exists = working.some(
            (g) => g.date === todayKey && g.title.toLowerCase() === act.title.toLowerCase()
          );
          if (!exists) {
            const added = createGoalItem({
              date: todayKey,
              title: act.title,
              priority: act.priority,
              category: act.category,
              deadline: act.deadline,
            });
            working = [...working, added];
            confirmations.push(`+ Added "${added.title}" to Today’s Goals`);
            changed = true;
          }
        }
      }

      if (changed) {
        await commitGoalsUpdate(working, todayKey);
      }
      return confirmations;
    },
    [commitGoalsUpdate]
  );

  // Persist & two-way sync Diary entries (respects per-entry syncToSheet privacy toggle!)
  const handleSaveDiary = useCallback(
    async (draft: {
      id?: string;
      date: string;
      time: string;
      mood: DiaryMood;
      title: string;
      body: string;
      shareWithSam: boolean;
      syncToSheet: boolean;
    }) => {
      const saved = createDiaryItem(draft);
      const exists = diaryRef.current.some((d) => d.id === saved.id);
      const nextAll = exists
        ? diaryRef.current.map((d) => (d.id === saved.id ? saved : d))
        : [saved, ...diaryRef.current];
      nextAll.sort((a, b) =>
        `${b.date} ${b.updatedAt}`.localeCompare(`${a.date} ${a.updatedAt}`)
      );

      setDiaryEntries(nextAll);
      diaryRef.current = nextAll;
      await saveDiaryEntries(nextAll);

      const currentSettings = settingsRef.current;
      if (isSyncConfigured(currentSettings)) {
        setSyncingDiary(true);
        if (saved.syncToSheet) {
          await upsertDiaryToSheets(saved, currentSettings).catch(() => {});
        } else if (exists) {
          // User switched an existing entry to Phone-Only -> remove from Google Sheet cleanly
          await deleteDiaryFromSheets(saved.id, currentSettings).catch(() => {});
        }
        setSyncingDiary(false);
      }
    },
    []
  );

  const handleDeleteDiary = useCallback(async (id: string) => {
    const nextAll = diaryRef.current.filter((d) => d.id !== id);
    setDiaryEntries(nextAll);
    diaryRef.current = nextAll;
    await saveDiaryEntries(nextAll);

    const currentSettings = settingsRef.current;
    if (isSyncConfigured(currentSettings)) {
      setSyncingDiary(true);
      await deleteDiaryFromSheets(id, currentSettings).catch(() => {});
      setSyncingDiary(false);
    }
  }, []);

  // Detect midnight rollover & re-evaluate Night Lockdown / wake cutoff every 60s
  useEffect(() => {
    const id = setInterval(() => {
      setClockTick((t) => t + 1);
      const freshKey = getLocalDateKey();
      if (freshKey !== todayKeyRef.current) {
        todayKeyRef.current = freshKey;
        setTodayKey(freshKey);
        // Immediately flush yesterday's usage & strict latches before recomputing lockState
        setStrictLatched([]);
        setLiveAppUsage([]);
        setLaptopAppUsage({});
        setLiveScreenTimeHours(null);
        setLiveScreenTimeFormatted(null);
        setLiveScreenTimeOpens(null);
        setLiveUsageDateKey(freshKey);
        loadDailyLoopState(freshKey)
          .then((freshLoop) => {
            setDailyLoop(freshLoop);
            dailyLoopRef.current = freshLoop;
          })
          .catch(() => {});
        loadStrictLatchedToday(freshKey)
          .then(setStrictLatched)
          .catch(() => {});
        refreshScreenTimeSilent().catch(() => {});
        const carried = autoCarryOverUnfinishedGoals(goalsRef.current, freshKey);
        const nextGoals = carried.nextGoals;
        if (carried.carriedCount > 0) {
          setGoals(nextGoals);
          goalsRef.current = nextGoals;
          saveGoals(nextGoals).catch(() => {});
          if (isSyncConfigured(settingsRef.current)) {
            for (const dKey of carried.touchedDates) {
              const listForDate = nextGoals.filter((g) => g.date === dKey);
              syncGoalsForDateToSheets(dKey, listForDate, settingsRef.current).catch(() => {});
            }
          }
        }
        syncPersistentReminders(
          settingsRef.current,
          entriesRef.current[freshKey],
          friendNameRef.current,
          dailyLoopRef.current,
          getGoalsForDate(nextGoals, freshKey)
        ).catch(() => {});
      }
    }, 60_000);
    return () => clearInterval(id);
  }, [refreshScreenTimeSilent]);

  const todayGoals = useMemo(
    () => getGoalsForDate(goals, todayKey),
    [goals, todayKey]
  );

  // Merge phone UsageStats + synced Laptop browser usage so cross-device caps hold everywhere
  const combinedAppUsage = useMemo<AppUsageItem[]>(() => {
    const base = liveUsageDateKey === todayKey ? liveAppUsage : [];
    const byPkg = new Map<string, AppUsageItem>();
    for (const item of base) {
      byPkg.set(item.packageName, { ...item });
    }
    for (const [pkg, lapMins] of Object.entries(laptopAppUsage)) {
      const add = Number(lapMins || 0);
      if (add <= 0) continue;
      const existing = byPkg.get(pkg);
      if (existing) {
        existing.minutes = Math.round(existing.minutes + add);
      } else {
        const rounded = Math.round(add);
        byPkg.set(pkg, {
          packageName: pkg,
          appName: pkg.split('.').pop() || pkg,
          totalMillis: rounded * 60_000,
          minutes: rounded,
          hours: Number((rounded / 60).toFixed(2)),
          formatted: `${rounded}m`,
          sharePercent: 0,
          opens: 0,
        });
      }
    }
    return Array.from(byPkg.values());
  }, [liveUsageDateKey, todayKey, liveAppUsage, laptopAppUsage]);

  // Live App Blocker lock state (Strict Study Lock + Night Lockdown + Morning Gate + Daily/App Caps + Strict 12 AM Hard Lock)
  const lockState = useMemo(
    () =>
      computeActiveLockState({
        settings,
        launchpad: dailyLoop.launchpad,
        todayEntry: entries[todayKey],
        liveScreenTimeHours: liveUsageDateKey === todayKey ? liveScreenTimeHours : null,
        liveAppUsage: combinedAppUsage,
        strictLatchedPackages: strictLatched,
        focusSessionActive: focusSession.active && focusSession.strict !== false,
      }),
    [
      settings,
      dailyLoop.launchpad,
      entries,
      todayKey,
      liveUsageDateKey,
      liveScreenTimeHours,
      combinedAppUsage,
      strictLatched,
      focusSession.active,
      focusSession.strict,
      clockTick,
    ]
  );

  // Persist any newly latched strict locks immediately so they survive app restarts until 12:00 AM
  useEffect(() => {
    const newStrict = lockState.strictLockedPackages.filter((p) => !strictLatched.includes(p));
    if (newStrict.length > 0) {
      const merged = Array.from(new Set([...strictLatched, ...newStrict]));
      setStrictLatched(merged);
      saveStrictLatchedToday(merged, todayKey).catch(() => {});
    }
  }, [lockState.strictLockedPackages, strictLatched, todayKey]);

  // Push updated App Blocker rules & strict phrases to native Android AppBlockerMonitorService
  useEffect(() => {
    (async () => {
      const [phraseBank, storyBank] = await Promise.all([
        loadPhraseBank().catch(() => []),
        loadLifeStoryBank().catch(() => null),
      ]);
      const picked = pickReminderPhrase({
        tag: lockState.reasons.includes('morning_gate') ? 'Late Wake-Up' : 'Phone / Scrolling',
        tone: settings.coachingTone ?? 'hard',
        phraseBank,
        longTermGoals: storyBank?.longTermGoals ?? '',
        seed: new Date().getHours() + new Date().getDate(),
      });
      const strictPicked = pickStrictLockPhrase({
        phraseBank,
        seed: new Date().getHours() + new Date().getDate() + 7,
      });
      await syncBlockerRulesToNative({
        settings,
        lockState,
        phraseText: picked.text,
        strictPhraseText: strictPicked.text,
      });
    })();
  }, [lockState, settings]);

  // Quietly mirror live Cadence state to Google Sheets "Extension State" tab for Chrome/Brave Guard
  const lastExtStateSigRef = useRef<string>('');
  useEffect(() => {
    if (!isSyncConfigured(settings)) return;
    const tk = getLocalDateKey();
    const te = entries[tk];
    const morningDone = Boolean(
      te?.morningCompleted &&
        te?.wakeUpTime &&
        te?.weight != null &&
        te?.finasteride != null &&
        te?.sleep != null
    );
    const eveningDone = Boolean(
      te?.eveningCompleted &&
        te?.steps != null &&
        te?.workout != null &&
        te?.calories != null &&
        te?.protein != null &&
        te?.dayType != null
    );
    const launchpadDone = getLaunchpadProgress(dailyLoop.launchpad).complete;
    const pendingMustList = todayGoals.filter((g) => !g.done && g.priority === 'must');
    const todayStudyMins =
      typeof te?.studyMinutes === 'number'
        ? te.studyMinutes
        : typeof te?.focusHours === 'number'
          ? Math.round(te.focusHours * 60)
          : 0;
    const phoneAppUsage: Record<string, number> = {};
    if (liveUsageDateKey === tk) {
      for (const item of liveAppUsage) {
        if (item.packageName) phoneAppUsage[item.packageName] = item.minutes;
      }
    }
    const payload = {
      date: tk,
      morningDone,
      launchpadDone,
      eveningDone,
      focusLockActive: Boolean(focusSession.active && focusSession.strict !== false),
      focusLockEndAt:
        focusSession.active && !focusSession.paused && focusSession.endAt ? focusSession.endAt : 0,
      focusLockLabel: focusSession.active ? focusSession.label || 'Study Lock' : '',
      bedtimeHour: settings.bedtimeHour,
      bedtimeMinute: settings.bedtimeMinute,
      morningHour: settings.morningHour,
      morningMinute: settings.morningMinute,
      nightLockEnabled: Boolean(settings.appBlockerEnabled && settings.bedtimeLockdownEnabled),
      pendingMustCount: pendingMustList.length,
      todayStudyMins,
      hasActiveSprint: Boolean(sprint && sprint.tasks.length > 0),
      topPendingTask: pendingMustList[0]?.title ?? '',
      meta: {
        launchpad: {
          brushShower: dailyLoop.launchpad.brushShower,
          freshClothes: dailyLoop.launchpad.freshClothes,
          makeBed: dailyLoop.launchpad.makeBed,
          leftForOffice: dailyLoop.launchpad.leftForOffice,
          lowBatteryMode: dailyLoop.launchpad.lowBatteryMode,
          lowBatteryRinse: dailyLoop.launchpad.lowBatteryRinse,
          lowBatteryWeight: dailyLoop.launchpad.lowBatteryWeight,
        },
        roomReset: {
          trash: dailyLoop.roomReset.trash,
          hamper: dailyLoop.roomReset.hamper,
          deskClear: dailyLoop.roomReset.deskClear,
        },
        phoneAppUsage,
        phoneStrictLatched: strictLatched,
        dailyCapHours: settings.targetScreenTime || 4.0,
        todayScreenTimeHours:
          liveUsageDateKey === tk && liveScreenTimeHours != null
            ? Number(liveScreenTimeHours.toFixed(2))
            : te?.screenTime ?? null,
        morningGateLockEnabled: Boolean(settings.morningGateLockEnabled),
        dailyCapLockEnabled: Boolean(settings.dailyCapLockEnabled),
        overdueLockEnabled: settings.overdueLockEnabled !== false,
        taskLockEnabled: settings.taskOverdueLockEnabled !== false,
        taskLockHour: settings.taskLockHour ?? 18,
      },
    };
    const sig = JSON.stringify(payload);
    if (sig === lastExtStateSigRef.current) return;
    const timer = setTimeout(() => {
      lastExtStateSigRef.current = sig;
      syncExtensionStateToSheets(payload, settingsRef.current).catch(() => {});
    }, 1200);
    return () => clearTimeout(timer);
  }, [
    entries,
    dailyLoop.launchpad,
    dailyLoop.roomReset,
    todayGoals,
    focusSession,
    sprint,
    settings,
    liveAppUsage,
    liveUsageDateKey,
    liveScreenTimeHours,
    strictLatched,
  ]);

  const commitDailyLoop = useCallback(async (next: DailyLoopState) => {
    setDailyLoop(next);
    dailyLoopRef.current = next;
    await saveDailyLoopState(next);
    const tk = getLocalDateKey();
    syncPersistentReminders(
      settingsRef.current,
      entriesRef.current[tk],
      friendNameRef.current,
      next,
      getGoalsForDate(goalsRef.current, tk)
    ).catch(() => {});
  }, []);

  const syncEntryFieldsQuiet = useCallback(
    async (patch: Partial<DailyEntry>, fields: (keyof DailyEntry)[]) => {
      const todayKey = getLocalDateKey();
      const { entry, all } = await upsertLocalEntry(todayKey, patch);
      setEntries(all);
      const cur = settingsRef.current;
      if (isSyncConfigured(cur)) {
        await pushEntryToSheets(entry, cur, fields).catch(() => {});
      }
    },
    []
  );

  const executeToggleLaunchpadStep = useCallback(
    async (
      key:
        | 'brushShower'
        | 'freshClothes'
        | 'makeBed'
        | 'leftForOffice'
        | 'lowBatteryRinse'
        | 'lowBatteryWeight'
    ) => {
      const cur = dailyLoopRef.current;
      const nextLp = { ...cur.launchpad, [key]: !cur.launchpad[key] };
      const prog = getLaunchpadProgress(nextLp);
      nextLp.completedAt = prog.complete ? getNowWakeUpTime() : null;
      await commitDailyLoop({ ...cur, launchpad: nextLp });

      const entryPatch: Partial<DailyEntry> = {};
      const fields: (keyof DailyEntry)[] = [];
      if (key === 'brushShower' || key === 'lowBatteryRinse') {
        entryPatch.shower = nextLp.brushShower || nextLp.lowBatteryRinse;
        entryPatch.showerAt = entryPatch.shower ? getNowWakeUpTime() : null;
        fields.push('shower');
      }
      if (key === 'leftForOffice') {
        entryPatch.wentToOffice = nextLp.leftForOffice;
        fields.push('wentToOffice');
      }
      if (prog.complete) {
        entryPatch.loopStatus = prog.isLowBattery ? 'low_battery' : (isRoomResetComplete(cur.roomReset) ? 'full' : null);
      }
      if (fields.length > 0 || entryPatch.loopStatus !== undefined) {
        await syncEntryFieldsQuiet(entryPatch, fields.length > 0 ? fields : ['shower']);
      }
    },
    [commitDailyLoop, syncEntryFieldsQuiet]
  );

  const handleToggleLaunchpadStep = useCallback(
    async (
      key:
        | 'brushShower'
        | 'freshClothes'
        | 'makeBed'
        | 'leftForOffice'
        | 'lowBatteryRinse'
        | 'lowBatteryWeight'
    ) => {
      const cur = dailyLoopRef.current;
      const turningOn = !cur.launchpad[key];
      const curSettings = settingsRef.current;

      if (turningOn && Platform.OS === 'android') {
        if (
          curSettings.proofCameraHabitsEnabled !== false &&
          (key === 'brushShower' || key === 'freshClothes' || key === 'makeBed')
        ) {
          const metaMap = {
            brushShower: {
              kind: 'brush_shower' as const,
              title: 'Verify Brush & Shower',
              subtitle: 'Snap a quick live bathroom/shower photo (deleted instantly after Gemini checks it).',
            },
            freshClothes: {
              kind: 'fresh_clothes' as const,
              title: 'Verify Fresh Clothes',
              subtitle: 'Snap a live photo showing you are dressed in clean daytime clothes.',
            },
            makeBed: {
              kind: 'make_bed' as const,
              title: 'Verify Made Bed',
              subtitle: 'Snap a live photo of your made bed to close the loop on going back to sleep.',
            },
          };
          const meta = metaMap[key];
          setProofModal({
            visible: true,
            request: {
              mode: 'photo',
              kind: meta.kind,
              title: meta.title,
              subtitle: meta.subtitle,
            },
            onPass: () => {
              executeToggleLaunchpadStep(key).catch(() => {});
            },
          });
          return;
        }
        if (curSettings.proofOfficeLocationEnabled && key === 'leftForOffice') {
          setProofModal({
            visible: true,
            request: {
              mode: 'office',
              title: 'Verify You Are at Office',
              subtitle: 'Checking live Office Wi-Fi / GPS pin before marking Went to Office.',
            },
            onPass: () => {
              executeToggleLaunchpadStep(key).catch(() => {});
            },
          });
          return;
        }
      }

      await executeToggleLaunchpadStep(key);
    },
    [executeToggleLaunchpadStep]
  );

  const handleToggleLowBattery = useCallback(async () => {
    const cur = dailyLoopRef.current;
    const nextLp = { ...cur.launchpad, lowBatteryMode: !cur.launchpad.lowBatteryMode };
    await commitDailyLoop({ ...cur, launchpad: nextLp });
  }, [commitDailyLoop]);

  const handleCompleteShowerFromTimer = useCallback(async () => {
    const cur = dailyLoopRef.current;
    const nextLp = { ...cur.launchpad, brushShower: true };
    const prog = getLaunchpadProgress(nextLp);
    nextLp.completedAt = prog.complete ? getNowWakeUpTime() : null;
    await commitDailyLoop({ ...cur, launchpad: nextLp });
    await syncEntryFieldsQuiet(
      { shower: true, showerAt: getNowWakeUpTime() },
      ['shower']
    );
  }, [commitDailyLoop, syncEntryFieldsQuiet]);

  const handleToggleRoomItem = useCallback(
    async (key: 'trash' | 'hamper' | 'deskClear') => {
      const cur = dailyLoopRef.current;
      const nextRr = { ...cur.roomReset, [key]: !cur.roomReset[key] };
      const done = isRoomResetComplete(nextRr);
      nextRr.completedAt = done ? getNowWakeUpTime() : null;
      await commitDailyLoop({ ...cur, roomReset: nextRr });
      const lpProg = getLaunchpadProgress(cur.launchpad);
      const loopStatus = done && lpProg.complete && !lpProg.isLowBattery ? 'full' : undefined;
      await syncEntryFieldsQuiet(
        { roomReset: done, ...(loopStatus ? { loopStatus } : {}) },
        ['roomReset']
      );
    },
    [commitDailyLoop, syncEntryFieldsQuiet]
  );

  const handleStartWasher = useCallback(async () => {
    const cur = dailyLoopRef.current;
    await commitDailyLoop({
      ...cur,
      laundry: { ...cur.laundry, machineStartedAt: Date.now(), cycleMinutes: 75 },
    });
    scheduleLaundryDoneReminder(75).catch(() => {});
  }, [commitDailyLoop]);

  const handleMarkLaundryDone = useCallback(async () => {
    const todayKey = getLocalDateKey();
    const cur = dailyLoopRef.current;
    const history = cur.laundry.historyDates.includes(todayKey)
      ? cur.laundry.historyDates
      : [todayKey, ...cur.laundry.historyDates].slice(0, 30);
    await commitDailyLoop({
      ...cur,
      laundry: {
        ...cur.laundry,
        lastWashedDate: todayKey,
        machineStartedAt: null,
        historyDates: history,
      },
    });
  }, [commitDailyLoop]);

  const handleToggleOfficeToday = useCallback(async () => {
    const tk = getLocalDateKey();
    const curVal = Boolean(entriesRef.current[tk]?.wentToOffice);
    const nextVal = !curVal;
    const curLoop = dailyLoopRef.current;
    const nextLp = { ...curLoop.launchpad, leftForOffice: nextVal };
    const prog = getLaunchpadProgress(nextLp);
    nextLp.completedAt = prog.complete ? getNowWakeUpTime() : null;
    await commitDailyLoop({ ...curLoop, launchpad: nextLp });
    await syncEntryFieldsQuiet({ wentToOffice: nextVal }, ['wentToOffice']);
  }, [commitDailyLoop, syncEntryFieldsQuiet]);

  const handleSaveSprint = useCallback(
    async (next: TechSprint | null) => {
      setSprint(next);
      sprintRef.current = next;
      await saveTechSprint(next);
      const tk = getLocalDateKey();
      // Sprint and To-Do are strictly separate: if any legacy sprint goals remain in To-Do, purge them cleanly
      const purged = purgeLegacySprintGoals(goalsRef.current);
      if (purged.removedIds.length > 0) {
        await recordDeletedGoalIds(purged.removedIds);
        await commitGoalsUpdate(purged.nextGoals, tk, purged.touchedDates);
      } else {
        // Immediately sync hasActiveSprint state to native enforcement
        syncPersistentReminders(
          settingsRef.current,
          entriesRef.current[tk],
          friendNameRef.current,
          dailyLoopRef.current,
          getGoalsForDate(goalsRef.current, tk)
        ).catch(() => {});
      }
    },
    [commitGoalsUpdate]
  );

  const handleToggleSprintTask = useCallback(async (taskId: string) => {
    const prev = sprintRef.current;
    if (!prev) return;
    const next = toggleSprintTask(prev, taskId);
    setSprint(next);
    sprintRef.current = next;
    saveTechSprint(next).catch(() => {});
  }, []);

  const openStudyForest = useCallback(
    (prefill?: { topic: string; minutes?: number }) => {
      setGoalsNavRequest({
        mode: 'study',
        topic: prefill?.topic,
        minutes: prefill?.minutes,
        nonce: Date.now(),
      });
      switchTab('goals');
    },
    [switchTab]
  );

  const logStudyMinutesToToday = useCallback(
    async (minutes: number, label: string, mode: StudyMode): Promise<number> => {
      const tk = getLocalDateKey();
      const map = await loadEntriesMap();
      const existing = map[tk];
      const prevMins =
        typeof existing?.studyMinutes === 'number'
          ? existing.studyMinutes
          : typeof existing?.focusHours === 'number'
            ? Math.round(existing.focusHours * 60)
            : 0;
      const nextMins = prevMins + minutes;
      const nextHrs = Number((nextMins / 60).toFixed(2));
      const entrySnippet = `${label || 'Deep Work'} (${mode || 'Coding'}, ${minutes}m)`;
      const nextLog = existing?.studyLog ? `${existing.studyLog}; ${entrySnippet}` : entrySnippet;

      const { entry: updatedEntry, all } = await upsertLocalEntry(tk, {
        studyMinutes: nextMins,
        focusHours: nextHrs,
        studyLog: nextLog,
      });
      setEntries(all);
      const cur = settingsRef.current;
      // Immediately re-sync native enforcement so the 6 PM 0-Study Lock clears right away!
      syncPersistentReminders(
        cur,
        updatedEntry,
        friendNameRef.current,
        dailyLoopRef.current,
        getGoalsForDate(goalsRef.current, tk)
      ).catch(() => {});
      if (isSyncConfigured(cur)) {
        await pushEntryToSheets(updatedEntry, cur, ['studyMinutes', 'focusHours', 'studyLog']).catch(
          () => {}
        );
      }
      return nextMins;
    },
    []
  );

  const completeStudySession = useCallback(
    async (session: FocusSessionState) => {
      if (completingFocusRef.current) return;
      completingFocusRef.current = true;
      try {
        await setNativeFocusLockSafe(false).catch(() => {});
        await cancelStudyTimerDoneNotification().catch(() => {});
        const minutes = Math.max(
          1,
          Math.round((session.totalSeconds || session.presetMinutes * 60 || 60) / 60)
        );
        const tk = getLocalDateKey();
        const nowMs = Date.now();
        const updatedSessions = await appendStudySession({
          id: `study-${nowMs}`,
          date: tk,
          startedAt: session.startedAt ?? nowMs - minutes * 60_000,
          completedAt: nowMs,
          minutes,
          plannedMinutes: minutes,
          topic: session.label || 'Deep Work',
          mode: session.mode || 'Coding',
          strict: session.strict !== false,
          status: 'completed',
          treeSpecies: session.treeSpecies ?? 'oak',
        });
        setStudySessions(updatedSessions);

        const nextMins = await logStudyMinutesToToday(
          minutes,
          session.label || 'Deep Work',
          session.mode || 'Coding'
        );

        const reset = { ...DEFAULT_FOCUS_SESSION };
        setFocusSession(reset);
        focusSessionRef.current = reset;
        setFocusDisplaySec(reset.remainingSeconds);
        await saveFocusSession(reset);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        Alert.alert(
          'Tree Grown · Session Complete',
          `+${minutes}m logged (${nextMins}m today) — planted in your Focus Forest and synced to Google Sheets.`
        );
      } finally {
        completingFocusRef.current = false;
      }
    },
    [logStudyMinutesToToday]
  );

  // Tick active study timer every second using wall-clock endAt (survives screen-off)
  useEffect(() => {
    if (!focusSession.active || focusSession.paused) return;
    const checkTick = () => {
      const rem = getLiveRemainingSeconds(focusSessionRef.current);
      setFocusDisplaySec(rem);
      if (rem <= 0 && focusSessionRef.current.active) {
        completeStudySession(focusSessionRef.current).catch(() => {});
      }
    };
    checkTick();
    const id = setInterval(checkTick, 1000);
    return () => clearInterval(id);
  }, [focusSession.active, focusSession.paused, focusSession.endAt, completeStudySession]);

  const handleStartStudyTimer = useCallback(async (params: StartStudyTimerPayload) => {
    const mins = Math.max(5, Math.min(360, Math.round(params.minutes)));
    const totalSeconds = mins * 60;
    const nowMs = Date.now();
    const endAt = nowMs + totalSeconds * 1000;
    const isStrict = params.strict !== false;

    const phraseBank = await loadPhraseBank().catch(() => []);
    const picked = pickStrictLockPhrase({ phraseBank, seed: nowMs });
    const phrase = picked.text || 'Finish the clock before touching anything else.';
    setFocusPhrase(phrase);

    const next: FocusSessionState = {
      active: true,
      paused: false,
      presetMinutes: mins,
      totalSeconds,
      remainingSeconds: totalSeconds,
      startedAt: nowMs,
      endAt,
      label: params.topic.trim() || 'Deep Work',
      mode: params.mode,
      strict: isStrict,
      treeSpecies: params.treeSpecies ?? 'oak',
    };
    setFocusSession(next);
    focusSessionRef.current = next;
    setFocusDisplaySec(totalSeconds);
    await saveFocusSession(next);
    if (isStrict) {
      await setNativeFocusLockSafe(true, 'Study Lock · Active', phrase, endAt, false).catch(
        () => {}
      );
    } else {
      await setNativeFocusLockSafe(false).catch(() => {});
    }
    await scheduleStudyTimerDoneNotification(endAt, next.label, mins).catch(() => {});
  }, []);

  const handlePauseStudyTimer = useCallback(async () => {
    const cur = focusSessionRef.current;
    if (!cur.active || cur.paused) return;
    const rem = Math.max(1, getLiveRemainingSeconds(cur));
    const next: FocusSessionState = {
      ...cur,
      paused: true,
      remainingSeconds: rem,
      endAt: null,
    };
    setFocusSession(next);
    focusSessionRef.current = next;
    setFocusDisplaySec(rem);
    await saveFocusSession(next);
    await cancelStudyTimerDoneNotification().catch(() => {});
    if (cur.strict !== false) {
      // Keep native strict lock ON while paused (paused=true prevents expiry while paused)
      await setNativeFocusLockSafe(true, 'Study Lock · Paused', focusPhrase, 0, true).catch(
        () => {}
      );
    }
  }, [focusPhrase]);

  const handleResumeStudyTimer = useCallback(async () => {
    const cur = focusSessionRef.current;
    if (!cur.active || !cur.paused) return;
    const rem = Math.max(1, cur.remainingSeconds);
    const endAt = Date.now() + rem * 1000;
    const next: FocusSessionState = {
      ...cur,
      paused: false,
      endAt,
    };
    setFocusSession(next);
    focusSessionRef.current = next;
    await saveFocusSession(next);
    if (cur.strict !== false) {
      await setNativeFocusLockSafe(true, 'Study Lock · Active', focusPhrase, endAt, false).catch(
        () => {}
      );
    }
    await scheduleStudyTimerDoneNotification(endAt, cur.label, cur.presetMinutes).catch(() => {});
  }, [focusPhrase]);

  const handleExtendStudyTimer = useCallback(
    async (extraMinutes: number) => {
      const cur = focusSessionRef.current;
      if (!cur.active) return;
      const addSec = Math.max(60, Math.round(extraMinutes * 60));
      const curRem = getLiveRemainingSeconds(cur);
      const nextRem = curRem + addSec;
      const nextEndAt = cur.paused ? null : Date.now() + nextRem * 1000;
      const next: FocusSessionState = {
        ...cur,
        presetMinutes: cur.presetMinutes + extraMinutes,
        totalSeconds: cur.totalSeconds + addSec,
        remainingSeconds: nextRem,
        endAt: nextEndAt,
      };
      setFocusSession(next);
      focusSessionRef.current = next;
      setFocusDisplaySec(nextRem);
      await saveFocusSession(next);
      if (cur.strict !== false) {
        await setNativeFocusLockSafe(
          true,
          cur.paused ? 'Study Lock · Paused' : 'Study Lock · Active',
          focusPhrase,
          nextEndAt ?? 0,
          Boolean(cur.paused)
        ).catch(() => {});
      }
      if (!cur.paused && nextEndAt) {
        await scheduleStudyTimerDoneNotification(nextEndAt, cur.label, next.presetMinutes).catch(
          () => {}
        );
      }
    },
    [focusPhrase]
  );

  const handleEmergencyAbortStudyTimer = useCallback(
    async (logElapsed: boolean) => {
      const cur = focusSessionRef.current;
      if (!cur.active) return;
      const rem = getLiveRemainingSeconds(cur);
      const elapsedMins = Math.floor(Math.max(0, cur.totalSeconds - rem) / 60);
      await setNativeFocusLockSafe(false).catch(() => {});
      await cancelStudyTimerDoneNotification().catch(() => {});

      const strikeRes = await recordManualStrikeSafe('Study Lock Emergency Abort').catch(
        () => null
      );
      if (strikeRes) {
        setEnforcementStatus((prev) => ({
          ...prev,
          strikes: strikeRes.strikes,
          penaltyLockUntil: strikeRes.penaltyLockUntil,
        }));
      }

      const tk = getLocalDateKey();
      const nowMs = Date.now();
      const updatedSessions = await appendStudySession({
        id: `study-${nowMs}`,
        date: tk,
        startedAt: cur.startedAt ?? nowMs - elapsedMins * 60_000,
        completedAt: nowMs,
        minutes: logElapsed ? elapsedMins : 0,
        plannedMinutes: cur.presetMinutes,
        topic: cur.label || 'Deep Work',
        mode: cur.mode || 'Coding',
        strict: true,
        status: 'aborted',
        treeSpecies: cur.treeSpecies ?? 'oak',
      });
      setStudySessions(updatedSessions);

      if (logElapsed && elapsedMins >= 1) {
        await logStudyMinutesToToday(elapsedMins, cur.label || 'Deep Work', cur.mode || 'Coding');
      }

      const reset = { ...DEFAULT_FOCUS_SESSION };
      setFocusSession(reset);
      focusSessionRef.current = reset;
      setFocusDisplaySec(reset.remainingSeconds);
      await saveFocusSession(reset);

      const strikeNote = strikeRes ? `Daily strikes: ${strikeRes.strikes}.` : '+1 Strike logged.';
      Alert.alert(
        'Emergency End · Tree Withered',
        logElapsed && elapsedMins >= 1
          ? `Lock lifted. ${elapsedMins}m logged, tree withered in your forest. ${strikeNote}`
          : `Lock lifted. Tree withered in your forest. ${strikeNote}`
      );
    },
    [logStudyMinutesToToday]
  );

  const handleFinishNormalStudyTimer = useCallback(
    async (logElapsed: boolean) => {
      const cur = focusSessionRef.current;
      if (!cur.active) return;
      const rem = getLiveRemainingSeconds(cur);
      const elapsedMins = Math.floor(Math.max(0, cur.totalSeconds - rem) / 60);
      await setNativeFocusLockSafe(false).catch(() => {});
      await cancelStudyTimerDoneNotification().catch(() => {});

      if (logElapsed && elapsedMins >= 1) {
        const tk = getLocalDateKey();
        const nowMs = Date.now();
        const updatedSessions = await appendStudySession({
          id: `study-${nowMs}`,
          date: tk,
          startedAt: cur.startedAt ?? nowMs - elapsedMins * 60_000,
          completedAt: nowMs,
          minutes: elapsedMins,
          plannedMinutes: cur.presetMinutes,
          topic: cur.label || 'Deep Work',
          mode: cur.mode || 'Coding',
          strict: false,
          status: 'completed',
          treeSpecies: cur.treeSpecies ?? 'oak',
        });
        setStudySessions(updatedSessions);
        await logStudyMinutesToToday(elapsedMins, cur.label || 'Deep Work', cur.mode || 'Coding');
      }

      const reset = { ...DEFAULT_FOCUS_SESSION };
      setFocusSession(reset);
      focusSessionRef.current = reset;
      setFocusDisplaySec(reset.remainingSeconds);
      await saveFocusSession(reset);
    },
    [logStudyMinutesToToday]
  );

  const handleToggleTone = useCallback(async () => {
    const cur = settingsRef.current;
    const nextTone = cur.coachingTone === 'low_friction' ? 'hard' : 'low_friction';
    const next = { ...cur, coachingTone: nextTone as AppSettings['coachingTone'] };
    await handleUpdateSettings(next);
    syncPersistentReminders(next, entriesRef.current[getLocalDateKey()], friendNameRef.current, dailyLoopRef.current).catch(() => {});
  }, [handleUpdateSettings]);

  const openShieldPreview = useCallback(
    async (appLabel: string = 'Instagram', forceStrict: boolean = false) => {
      const [phraseBank, storyBank] = await Promise.all([
        loadPhraseBank().catch(() => []),
        loadLifeStoryBank().catch(() => null),
      ]);
      const isStrict = forceStrict || lockState.strictLockedLabels.includes(appLabel);
      const picked = isStrict
        ? pickStrictLockPhrase({ phraseBank, seed: Date.now() })
        : pickReminderPhrase({
            tag: lockState.reasons.includes('morning_gate') ? 'Late Wake-Up' : 'Phone / Scrolling',
            tone: settingsRef.current.coachingTone ?? 'hard',
            phraseBank,
            longTermGoals: storyBank?.longTermGoals ?? '',
            seed: Date.now(),
          });
      setShieldModal({
        visible: true,
        appLabel,
        packageName: appLabel.toLowerCase() === 'discord' ? 'com.discord' : 'com.instagram.android',
        reasonLabel: isStrict
          ? 'Hard Lock · Until 12:00 AM'
          : lockState.isLocked
            ? lockState.primaryLabel
            : 'Morning Gate',
        phrase: picked.text,
        isStrict,
        isPreview: true,
      });
    },
    [lockState]
  );

  const openWakeCheckPreview = useCallback(async (step: 1 | 2 = 1) => {
    const [phraseBank, storyBank] = await Promise.all([
      loadPhraseBank().catch(() => []),
      loadLifeStoryBank().catch(() => null),
    ]);
    const picked = pickReminderPhrase({
      tag: 'Late Wake-Up',
      tone: settingsRef.current.coachingTone ?? 'hard',
      phraseBank,
      longTermGoals: storyBank?.longTermGoals ?? '',
      seed: Date.now() + step,
    });
    setWakeCheckModal({ visible: true, step, phrase: picked.text });
  }, []);
  openWakeCheckRef.current = openWakeCheckPreview;

  const tabs: {
    key: TabKey;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    activeIcon: keyof typeof Ionicons.glyphMap;
  }[] = [
    { key: 'home', label: 'Today', icon: 'sunny-outline', activeIcon: 'sunny' },
    { key: 'goals', label: 'Goals', icon: 'checkbox-outline', activeIcon: 'checkbox' },
    { key: 'coach', label: 'Chat', icon: 'chatbubble-ellipses-outline', activeIcon: 'chatbubble-ellipses' },
    { key: 'stats', label: 'Overview', icon: 'stats-chart-outline', activeIcon: 'stats-chart' },
    { key: 'more', label: 'More', icon: 'grid-outline', activeIcon: 'grid' },
  ];

  const isDark = Boolean(settings.darkMode);
  applyColorMode(isDark);

  return (
    <SafeAreaView key={isDark ? 'dark' : 'light'} style={styles.root} edges={['top', 'left', 'right']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <View style={styles.screenBody}>
        {activeTab === 'home' && (
          <HomeScreen
            entries={entries}
            todayGoals={todayGoals}
            settings={settings}
            dailyLoop={dailyLoop}
            sprint={sprint}
            lockState={lockState}
            missingCorePermissions={missingCorePerms}
            syncingPending={syncingPending}
            syncingFromSheet={syncingFromSheet}
            liveGoogleFitSteps={liveGoogleFitSteps}
            googleFitConnected={googleFitConnected}
            refreshingSteps={refreshingSteps}
            liveScreenTimeHours={liveScreenTimeHours}
            liveScreenTimeFormatted={liveScreenTimeFormatted}
            screenTimeConnected={screenTimeConnected}
            refreshingScreenTime={refreshingScreenTime}
            screenTimeNotice={screenTimeNotice}
            savingWakeUp={savingWakeUp}
            generatingSummary={generatingSummary}
            onStartCheckIn={openCheckIn}
            onStartAiCoach={openAiCoach}
            onRefreshGoogleFit={handleRefreshGoogleFit}
            onRefreshScreenTime={handleRefreshScreenTime}
            onLogWakeUpTime={handleLogWakeUpTime}
            onGenerateDaySummary={() => handleGenerateDaySummary(getLocalDateKey())}
            onToggleGoal={handleToggleGoal}
            onOpenGoals={() => switchTab('goals')}
            onOpenDiary={() => openMore('diary')}
            onOpenOverview={() => switchTab('stats')}
            onSyncPending={handleSyncPending}
            onPullFromSheet={() => pullFromSheetSourceOfTruth()}
            onOpenScreenTime={() => openMore('screenTime')}
            onOpenSettings={() => openMore('settings')}
            onToggleTone={handleToggleTone}
            onToggleLaunchpadStep={handleToggleLaunchpadStep}
            onToggleLowBattery={handleToggleLowBattery}
            onCompleteShowerFromTimer={handleCompleteShowerFromTimer}
            onToggleRoomItem={handleToggleRoomItem}
            onStartWasher={handleStartWasher}
            onMarkLaundryDone={handleMarkLaundryDone}
            onSaveSprint={handleSaveSprint}
            onToggleSprintTask={handleToggleSprintTask}
            onOpenStudyForest={openStudyForest}
            onPreviewShield={openShieldPreview}
            onOpenPermissions={() => setPermissionsOpen(true)}
          />
        )}
        {activeTab === 'goals' && (
          <GoalsScreen
            goals={goals}
            syncingGoals={syncingGoals}
            sprint={sprint}
            todayStudyMinutes={
              typeof entries[todayKey]?.studyMinutes === 'number'
                ? (entries[todayKey].studyMinutes as number)
                : typeof entries[todayKey]?.focusHours === 'number'
                  ? Math.round((entries[todayKey].focusHours as number) * 60)
                  : 0
            }
            studySessions={studySessions}
            requestedViewMode={goalsNavRequest}
            onAddGoal={handleAddGoal}
            onUpdateGoal={handleUpdateGoal}
            onToggleGoal={handleToggleGoal}
            onDeleteGoal={handleDeleteGoal}
            onClearGoals={handleClearGoals}
            onSaveSprint={handleSaveSprint}
            onToggleSprintTask={handleToggleSprintTask}
            onStartStudyTimer={handleStartStudyTimer}
          />
        )}
        {activeTab === 'coach' && (
          <CoachScreen
            entries={entries}
            goals={goals}
            diaryEntries={diaryEntries}
            settings={settings}
            liveGoogleFitSteps={liveGoogleFitSteps}
            liveScreenTimeHours={liveScreenTimeHours}
            liveAppUsage={liveAppUsage}
            syncingFromSheet={syncingFromSheet}
            proactiveTrigger={proactiveTrigger}
            onConsumeProactiveTrigger={() => setProactiveTrigger(null)}
            onFriendNameChange={(name) => {
              setFriendName(name);
              friendNameRef.current = name;
              const tk = getLocalDateKey();
              syncPersistentReminders(
                settingsRef.current,
                entries[tk],
                name,
                dailyLoopRef.current,
                getGoalsForDate(goalsRef.current, tk)
              ).catch(() => {});
            }}
            onSamGoalActions={handleSamGoalActions}
            onPullFromSheet={() => pullFromSheetSourceOfTruth()}
            onOpenSettings={() => openMore('settings')}
          />
        )}
        {activeTab === 'stats' && (
          <OverviewScreen
            entries={entries}
            settings={settings}
            syncingPending={syncingPending}
            syncingFromSheet={syncingFromSheet}
            liveGoogleFitSteps={liveGoogleFitSteps}
            googleFitConnected={googleFitConnected}
            refreshingSteps={refreshingSteps}
            liveScreenTimeHours={liveScreenTimeHours}
            liveScreenTimeFormatted={liveScreenTimeFormatted}
            screenTimeConnected={screenTimeConnected}
            refreshingScreenTime={refreshingScreenTime}
            savingWakeUp={savingWakeUp}
            generatingSummary={generatingSummary}
            onStartCheckIn={openCheckIn}
            onStartAiCoach={openAiCoach}
            onRefreshGoogleFit={handleRefreshGoogleFit}
            onRefreshScreenTime={handleRefreshScreenTime}
            onLogWakeUpTime={handleLogWakeUpTime}
            onGenerateDaySummary={() => handleGenerateDaySummary(getLocalDateKey())}
            onToggleOffice={handleToggleOfficeToday}
            onSyncPending={handleSyncPending}
            onPullFromSheet={() => pullFromSheetSourceOfTruth()}
            onOpenScreenTime={() => openMore('screenTime')}
            onOpenSettings={() => openMore('settings')}
          />
        )}
        {activeTab === 'more' && (
          <MoreScreen
            activeSubTab={moreSubTab}
            onChangeSubTab={setMoreSubTab}
            entries={entries}
            settings={settings}
            todayEntry={entries[getLocalDateKey()]}
            friendName={friendName}
            pendingCount={pendingCount}
            syncingPending={syncingPending}
            liveScreenTimeHours={liveScreenTimeHours}
            liveScreenTimeFormatted={liveScreenTimeFormatted}
            liveScreenTimeOpens={liveScreenTimeOpens}
            liveAppUsage={liveAppUsage}
            screenTimeConnected={screenTimeConnected}
            refreshingScreenTime={refreshingScreenTime}
            lockState={lockState}
            onRefreshTodayScreenTime={handleRefreshScreenTime}
            onSaveEntry={(dateKey, patch, fields) =>
              handleCompleteCheckIn(dateKey, 'full', patch, fields, true)
            }
            onGenerateDaySummary={handleGenerateDaySummary}
            generatingSummary={generatingSummary}
            onUpdateSettings={handleUpdateSettings}
            onSyncPending={handleSyncPending}
            onPreviewIncomingCall={handlePreviewIncomingCall}
            onPreviewWakeCheck={() => openWakeCheckPreview(1)}
            onPreviewShield={openShieldPreview}
            onOpenPermissions={() => setPermissionsOpen(true)}
            diaryEntries={diaryEntries}
            syncingDiary={syncingDiary}
            onSaveDiary={handleSaveDiary}
            onDeleteDiary={handleDeleteDiary}
            onSimulateNotificationToFriend={(mode) =>
              openFriendChatWithTrigger(
                mode,
                mode === 'morning' ? 'morning_notification' : 'evening_notification'
              )
            }
          />
        )}
      </View>

      {/* Floating Frosted Bottom Dock (auto-hides while keyboard is open) */}
      {!keyboardVisible && (
        <SafeAreaView edges={['bottom']} style={styles.tabBarSafe}>
          <View style={styles.tabBar}>
            {tabs.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  onPress={() => {
                    if (tab.key === 'more') {
                      setMoreSubTab('menu');
                    }
                    switchTab(tab.key);
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={tab.label}
                  style={({ pressed }) => [
                    styles.tabItem,
                    active && styles.tabItemActive,
                    pressed && styles.tabItemPressed,
                  ]}
                >
                  <Ionicons
                    name={active ? tab.activeIcon : tab.icon}
                    size={19}
                    color={active ? Palette.cream : Palette.tealMuted}
                  />
                  <Text
                    style={[styles.tabLabel, active && styles.tabLabelActive]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </SafeAreaView>
      )}

      {/* Manual Tap-Only Walkthrough Modal */}
      <CheckInModal
        visible={checkInOpen}
        mode={checkInMode}
        dateKey={checkInDate}
        initialEntry={entries[checkInDate]}
        lastKnownWeight={lastKnownWeight}
        liveGoogleFitSteps={liveGoogleFitSteps}
        liveScreenTimeHours={liveScreenTimeHours}
        screenTimeConnected={screenTimeConnected}
        settings={settings}
        goalsForDate={getGoalsForDate(goals, checkInDate)}
        onQuickAddGoal={handleAddGoal}
        onDeleteGoal={handleDeleteGoal}
        onClose={() => setCheckInOpen(false)}
        onRefreshScreenTime={handleRefreshScreenTime}
        onComplete={handleCompleteCheckIn}
      />

      {/* Hands-Free AI Voice Coach Modal */}
      <AiCoachModal
        visible={aiOpen}
        mode={aiMode}
        dateKey={aiDate}
        initialEntry={entries[aiDate]}
        lastKnownWeight={lastKnownWeight}
        liveGoogleFitSteps={liveGoogleFitSteps}
        liveScreenTimeHours={liveScreenTimeHours}
        recentSummary={recentSummary}
        settings={settings}
        onClose={() => setAiOpen(false)}
        onSwitchToManual={() => openCheckIn(aiMode, aiDate)}
        onOpenSettings={() => openMore('settings')}
        onComplete={handleCompleteCheckIn}
      />

      {/* Full-Screen Missed Check-In Incoming Call Modal with Voice Alarm & Step Proof */}
      <IncomingCallModal
        visible={Boolean(incomingCall)}
        mode={incomingCall?.mode ?? 'morning'}
        callerName={incomingCall?.callerName ?? friendName}
        userName={settings.userName}
        strictNoDecline={settings.strictCallNoDecline !== false}
        stepAlarmEnabled={settings.proofStepAlarmEnabled !== false}
        stepAlarmTarget={settings.proofStepAlarmCount ?? 40}
        remainingSnoozes={Math.max(
          0,
          (settings.maxCallSnoozes ?? 2) -
            (incomingCall?.mode === 'evening'
              ? enforcementStatus.eveningSnoozes
              : enforcementStatus.morningSnoozes)
        )}
        onPickUp={() => {
          const mode = incomingCall?.mode ?? 'morning';
          dismissNativeCallNotification(mode).catch(() => {});
          setIncomingCall(null);
          launchModeFromReminder(mode, 'missed_call');
        }}
        onSnooze={() => {
          const mode = incomingCall?.mode ?? 'morning';
          const caller = incomingCall?.callerName ?? friendName;
          snoozeIncomingCall(mode, 10, caller).catch(() => {});
          setEnforcementStatus((prev) => ({
            ...prev,
            morningSnoozes: mode === 'morning' ? prev.morningSnoozes + 1 : prev.morningSnoozes,
            eveningSnoozes: mode === 'evening' ? prev.eveningSnoozes + 1 : prev.eveningSnoozes,
          }));
          setIncomingCall(null);
        }}
        onDecline={() => {
          const mode = incomingCall?.mode ?? 'morning';
          dismissNativeCallNotification(mode).catch(() => {});
          setIncomingCall(null);
        }}
      />
      {/* Anti-Relapse 1-Tap Wake-Check Modal (T+10m / T+25m) */}
      <WakeCheckModal
        visible={wakeCheckModal.visible}
        step={wakeCheckModal.step}
        phrase={wakeCheckModal.phrase}
        onConfirmAwake={async () => {
          const cur = dailyLoopRef.current;
          const nextWc =
            wakeCheckModal.step === 1
              ? { ...cur.wakeCheck, step1Confirmed: true }
              : { ...cur.wakeCheck, step2Confirmed: true };
          setWakeCheckModal((w) => ({ ...w, visible: false }));
          await commitDailyLoop({ ...cur, wakeCheck: nextWc });
        }}
        onExpired={() => {
          setWakeCheckModal((w) => ({ ...w, visible: false }));
          handlePreviewIncomingCall('morning').catch(() => {});
        }}
        onClose={() => setWakeCheckModal((w) => ({ ...w, visible: false }))}
      />

      {/* Full-Screen App Blocker Shield Modal */}
      <AppBlockerShieldModal
        visible={shieldModal.visible}
        appLabel={shieldModal.appLabel}
        packageName={shieldModal.packageName}
        reasonLabel={shieldModal.reasonLabel}
        phrase={shieldModal.phrase}
        isStrict={shieldModal.isStrict}
        isPreview={shieldModal.isPreview}
        morningHour={settings.morningHour}
        morningMinute={settings.morningMinute}
        onGoToLaunchpad={() => {
          setShieldModal((s) => ({ ...s, visible: false }));
          switchTab('home');
        }}
        onExecuteOverdue={(target) => {
          setShieldModal((s) => ({ ...s, visible: false }));
          if (target === 'morning') openCheckIn('morning', getLocalDateKey());
          else if (target === 'evening') openCheckIn('evening', getLocalDateKey());
          else if (target === 'goals') switchTab('goals');
          else switchTab('home');
        }}
        onEmergencyUnlock={async (pkg, reason) => {
          const ok = await grantEmergencyUnlockSafe(pkg, 5, reason, lockState.strictLockedPackages);
          if (ok) {
            setShieldModal((s) => ({ ...s, visible: false }));
          }
        }}
        onClose={() => setShieldModal((s) => ({ ...s, visible: false }))}
      />

      {/* Guided Android Permissions Checklist Modal */}
      <PermissionsOnboardingModal
        visible={permissionsOpen}
        onClose={() => setPermissionsOpen(false)}
        onPermissionsChanged={(_ok, missing) => setMissingCorePerms(missing)}
      />

      {/* Full-Screen Forest Study Timer Lock Overlay (Strict Lock w/ 15s Emergency Mode or Normal Focus) */}
      <StudyLockModal
        session={focusSession}
        displaySeconds={focusDisplaySec}
        phrase={focusPhrase}
        onPause={handlePauseStudyTimer}
        onResume={handleResumeStudyTimer}
        onExtendMinutes={handleExtendStudyTimer}
        onEmergencyAbort={handleEmergencyAbortStudyTimer}
        onFinishNormal={handleFinishNormalStudyTimer}
      />

      {/* Proof-of-Work Verification Modal (Live Camera / Office GPS-WiFi / Task Output) */}
      <ProofVerificationModal
        visible={proofModal.visible}
        request={proofModal.request}
        settings={settings}
        onVerified={() => {
          const cb = proofModal.onPass;
          setProofModal({ visible: false, request: null, onPass: null });
          cb?.();
        }}
        onClose={() => setProofModal({ visible: false, request: null, onPass: null })}
      />
    </SafeAreaView>
  );
}

export default function App() {
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const styleId = 'fitness-native-web-baseline';
    if (document.getElementById(styleId)) return;
    const styleEl = document.createElement('style');
    styleEl.id = styleId;
    styleEl.textContent = `
      html, body, #root { overscroll-behavior: none; -webkit-tap-highlight-color: transparent; }
      input:focus, textarea:focus, [contenteditable]:focus { outline: none !important; box-shadow: none !important; }
      *:focus:not(:focus-visible) { outline: none !important; }
      [role="button"], [role="tab"], button { touch-action: manipulation; -webkit-user-select: none; user-select: none; }
    `;
    document.head.appendChild(styleEl);
  }, []);

  if (Platform.OS === 'web') {
    return (
      <View style={styles.webBackdrop}>
        <View style={styles.webPhoneFrame}>
          <SafeAreaProvider>
            <MainApp />
          </SafeAreaProvider>
        </View>
      </View>
    );
  }
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

const styles = createDynamicStyles(() => StyleSheet.create({
  webBackdrop: {
    flex: 1,
    backgroundColor: Palette.tealDark,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  webPhoneFrame: {
    width: '100%',
    maxWidth: 430,
    flex: 1,
    maxHeight: 900,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Palette.heroEdge,
    ...Shadows.hero,
  },
  root: {
    flex: 1,
    backgroundColor: Palette.cream,
  },
  screenBody: {
    flex: 1,
  },
  tabBarSafe: {
    backgroundColor: Palette.surface,
    borderTopWidth: 1,
    borderTopColor: Palette.borderHairline,
    paddingHorizontal: 0,
    paddingBottom: 2,
    paddingTop: 0,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: Palette.surface,
    borderRadius: 0,
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 4,
  },
  tabItem: {
    flex: 1,
    minHeight: 46,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 6,
    paddingHorizontal: 2,
    borderRadius: 6,
  },
  tabItemActive: {
    backgroundColor: Palette.teal,
  },
  tabItemPressed: {
    opacity: 0.85,
  },
  tabLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: Palette.tealMuted,
  },
  tabLabelActive: {
    fontWeight: '800',
    color: Palette.cream,
  },
}));
