import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { HIT_SLOP } from '../theme/motion';
import {
  AI_MODEL_OPTIONS,
  AppSettings,
  CustomReminderIntensity,
  CustomReminderItem,
  DEFAULT_CUSTOM_REMINDERS,
  DailyEntry,
} from '../types/fitness';
import { pingSheetsWebhook } from '../services/sheetsSync';
import {
  formatTime12h,
  openFullScreenCallSettingsSafe,
  sendTestReminderNotification,
  syncPersistentReminders,
} from '../services/notifications';
import {
  fetchTodayStepsFromHealthConnect,
  getHealthConnectStatus,
  openHealthConnectSettingsSafe,
} from '../services/healthConnect';
import {
  fetchTodayScreenTime,
  getScreenTimeStatus,
  openUsageAccessSettingsSafe,
} from '../services/screenTime';
import { testGeminiApiKey } from '../services/geminiCoach';
import {
  buildRankedChain,
  getLastActiveModel,
  resetModelCooldowns,
} from '../services/geminiRouter';
import { triggerTestEnforcerNotificationSafe } from '../services/appBlocker';
import { loadPhraseBank, TRIGGER_SITUATION_TAGS } from '../services/memoryBanks';
import { pickReminderPhrase, pickShameDismissLabel } from '../services/reminderCopy';
import { checkAllAppPermissions, FullPermissionSnapshot } from '../components/PermissionsOnboardingModal';
import { EnforcementProofSettingsCard } from '../components/EnforcementProofSettingsCard';

export type SettingsPageKey =
  | 'root'
  | 'reminders'
  | 'enforcement'
  | 'loop'
  | 'ai'
  | 'targets'
  | 'integrations'
  | 'diagnostics';

interface SettingsScreenProps {
  settings: AppSettings;
  todayEntry?: DailyEntry;
  friendName: string;
  pendingCount: number;
  syncingPending: boolean;
  activePage?: SettingsPageKey;
  onChangePage?: (page: SettingsPageKey) => void;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onSyncPending: () => Promise<void>;
  onPreviewIncomingCall: (mode: 'morning' | 'evening') => Promise<boolean>;
  onSimulateNotificationToFriend: (mode: 'morning' | 'evening') => void;
  onPreviewWakeCheck?: () => void;
  onPreviewShield?: (appLabel?: string, isStrict?: boolean) => void;
  onOpenPermissions?: () => void;
}

const REALITY_INTERVALS = [15, 30, 45, 60];
const NAG_INTERVALS = [10, 15, 30, 45];
const NAG_COUNTS = [2, 3, 4, 5];
const CALL_DELAYS = [20, 30, 60];
const LAUNDRY_INTERVALS = [3, 4, 5, 7];

const MORNING_TIMES = [
  { h: 7, m: 0 },
  { h: 7, m: 30 },
  { h: 8, m: 0 },
  { h: 8, m: 30 },
  { h: 9, m: 0 },
];

const EVENING_TIMES = [
  { h: 20, m: 30 },
  { h: 21, m: 0 },
  { h: 21, m: 30 },
  { h: 22, m: 0 },
  { h: 22, m: 30 },
];

const BEDTIME_PRESETS = [
  { h: 23, m: 30 },
  { h: 0, m: 0 },
  { h: 0, m: 30 },
  { h: 1, m: 0 },
];

const PAGE_TITLES: Record<Exclude<SettingsPageKey, 'root'>, string> = {
  reminders: 'Reminders & Calls',
  enforcement: 'Enforcement & Proof',
  loop: 'Daily Loop & Tone',
  ai: 'AI Coach & Voice',
  targets: '2027 Targets',
  integrations: 'Sheets & Sensors',
  diagnostics: 'Diagnostics & Tests',
};

interface SearchIndexItem {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  keywords: string;
  icon: keyof typeof Ionicons.glyphMap;
  targetPage: Exclude<SettingsPageKey, 'root'> | 'permissions' | 'darkMode';
}

const SEARCH_INDEX: SearchIndexItem[] = [
  {
    id: 'custom-reminders',
    title: 'Custom Reminders & 9 PM Walk',
    subtitle: 'Add, edit, or schedule your own reminders at any exact time',
    category: 'Reminders & Calls',
    keywords: 'custom reminder walk 9 pm 9:00 evening exercise schedule own',
    icon: 'walk-outline',
    targetPage: 'reminders',
  },
  {
    id: 'rc-interval',
    title: 'Reality Check Interval (30 min)',
    subtitle: 'Waking hours reminders (15m / 30m / 45m / 60m)',
    category: 'Reminders & Calls',
    keywords: 'reality check 30 half hour interval reminder ping 8 am 12 am waking',
    icon: 'alarm-outline',
    targetPage: 'reminders',
  },
  {
    id: 'morning-evening',
    title: 'Morning & Evening Check-In Times',
    subtitle: 'Daily schedule for weight, sleep & wrap-up',
    category: 'Reminders & Calls',
    keywords: 'morning evening time schedule wake check-in wrap-up',
    icon: 'notifications-outline',
    targetPage: 'reminders',
  },
  {
    id: 'persistent-nags',
    title: 'Persistent Follow-Up Reminders',
    subtitle: 'Auto-nagging interval and max nag count',
    category: 'Reminders & Calls',
    keywords: 'nag follow up persistent repeat missed reminder',
    icon: 'repeat-outline',
    targetPage: 'reminders',
  },
  {
    id: 'missed-calls',
    title: 'Missed Check-In Incoming Calls',
    subtitle: 'Full-screen alarm calls & call delay',
    category: 'Reminders & Calls',
    keywords: 'call phone ring alarm missed full screen decline snooze',
    icon: 'call-outline',
    targetPage: 'reminders',
  },
  {
    id: 'wake-check',
    title: 'Wake-Check (T+10m & T+25m)',
    subtitle: 'Anti-relapse confirmation after waking up',
    category: 'Reminders & Calls',
    keywords: 'wake check sleep bed relapse morning',
    icon: 'sunny-outline',
    targetPage: 'reminders',
  },
  {
    id: 'pending-tasks',
    title: 'Pending Task Nudges (4, 6 & 8 PM)',
    subtitle: 'Names unfinished To-Do items in reminders',
    category: 'Reminders & Calls',
    keywords: 'todo task pending nudge 4 6 8 pm',
    icon: 'checkbox-outline',
    targetPage: 'reminders',
  },
  {
    id: 'overdue-lock',
    title: 'Overdue Phone Lockdown & Scope',
    subtitle: 'Blocked Apps vs Total Phone Lock & 6 PM Task Lock',
    category: 'Enforcement & Proof',
    keywords: 'overdue lock blocker total phone task lock cutoff strict strike penalty',
    icon: 'shield-outline',
    targetPage: 'enforcement',
  },
  {
    id: 'shame-pings',
    title: 'Un-Swipeable Shame-Button Pings & Strikes',
    subtitle: 'Phrase Bank pings & 60m strike penalty lock',
    category: 'Enforcement & Proof',
    keywords: 'shame unswipeable strike penalty 60m lock phrase bank',
    icon: 'flame-outline',
    targetPage: 'enforcement',
  },
  {
    id: 'proof-work',
    title: 'Proof-of-Work (Camera, Steps, Office, Output)',
    subtitle: 'Gemini Vision habit photo, walk steps & office GPS/Wi-Fi',
    category: 'Enforcement & Proof',
    keywords: 'proof camera photo scale weight steps walk office gps wifi output gemini vision',
    icon: 'camera-outline',
    targetPage: 'enforcement',
  },
  {
    id: 'coaching-tone',
    title: 'Coaching Tone (Hard Mode vs Low-Friction)',
    subtitle: 'Switch between blunt accountability and calm steps',
    category: 'Daily Loop & Tone',
    keywords: 'tone hard mode military gentle low friction style',
    icon: 'barbell-outline',
    targetPage: 'loop',
  },
  {
    id: 'bedtime',
    title: 'Bedtime Cutoff (Night Lockdown)',
    subtitle: 'Automatic midnight-to-wake distraction shutdown',
    category: 'Daily Loop & Tone',
    keywords: 'bedtime night lockdown cutoff sleep 12 am discord',
    icon: 'moon-outline',
    targetPage: 'loop',
  },
  {
    id: 'floating-orb',
    title: 'Floating Ghost Orb Timer',
    subtitle: 'Circular per-app usage timer overlay mode',
    category: 'Daily Loop & Tone',
    keywords: 'floating bubble orb timer overlay screen time',
    icon: 'timer-outline',
    targetPage: 'loop',
  },
  {
    id: 'laundry',
    title: 'Laundry Reminder Interval',
    subtitle: 'Auto-remind every 3â€“7 days',
    category: 'Daily Loop & Tone',
    keywords: 'laundry wash clothes interval days',
    icon: 'shirt-outline',
    targetPage: 'loop',
  },
  {
    id: 'ai-model',
    title: 'Primary Gemini Model & API Key',
    subtitle: 'Auto-fallback chain, API key & name',
    category: 'AI Coach & Voice',
    keywords: 'ai gemini model hydrogen carbon neon api key voice listen sam chat',
    icon: 'sparkles-outline',
    targetPage: 'ai',
  },
  {
    id: 'targets',
    title: '2027 Calorie, Protein, Step & Weight Targets',
    subtitle: 'Maintenance, daily steps, macros & screen time cap',
    category: '2027 Targets',
    keywords: 'target calories protein steps weight maintenance screen time cap deficit',
    icon: 'options-outline',
    targetPage: 'targets',
  },
  {
    id: 'sheets',
    title: 'Google Sheets Webhook & Sync Queue',
    subtitle: 'Apps Script URL, secret token & pending sync',
    category: 'Sheets & Sensors',
    keywords: 'google sheets sync webhook token apps script backup',
    icon: 'cloud-done-outline',
    targetPage: 'integrations',
  },
  {
    id: 'sensors',
    title: 'Google Fit (Health Connect) & Usage Access',
    subtitle: 'Auto-fetch daily steps and phone screen time',
    category: 'Sheets & Sensors',
    keywords: 'google fit health connect steps screen time usage access sensor',
    icon: 'fitness-outline',
    targetPage: 'integrations',
  },
  {
    id: 'permissions',
    title: 'Android Permissions Checklist',
    subtitle: 'Usage Access, Display Over Apps, 0ms Accessibility & Battery',
    category: 'System',
    keywords: 'permission accessibility overlay usage battery alarm restricted',
    icon: 'shield-checkmark-outline',
    targetPage: 'permissions',
  },
  {
    id: 'dark-mode',
    title: 'Dark Mode',
    subtitle: 'Toggle Espresso Light vs Dark Roast Dark theme',
    category: 'System',
    keywords: 'dark mode light theme appearance colors',
    icon: 'contrast-outline',
    targetPage: 'darkMode',
  },
  {
    id: 'tests',
    title: 'Test Calls, Notifications, Shame Pings & Shield',
    subtitle: 'Run live previews of every enforcement tool',
    category: 'Diagnostics & Tests',
    keywords: 'test preview debug call notification shield wake check shame ping',
    icon: 'flask-outline',
    targetPage: 'diagnostics',
  },
];

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  settings,
  todayEntry,
  friendName,
  pendingCount,
  syncingPending,
  activePage: controlledPage,
  onChangePage,
  onUpdateSettings,
  onSyncPending,
  onPreviewIncomingCall,
  onSimulateNotificationToFriend,
  onPreviewWakeCheck,
  onPreviewShield,
  onOpenPermissions,
}) => {
  const insets = useSafeAreaInsets();
  const [internalPage, setInternalPage] = useState<SettingsPageKey>('root');
  const activePage = controlledPage ?? internalPage;
  const setPage = (next: SettingsPageKey) => {
    Haptics.selectionAsync().catch(() => {});
    if (onChangePage) onChangePage(next);
    else setInternalPage(next);
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [permSnap, setPermSnap] = useState<FullPermissionSnapshot | null>(null);

  // Custom Reminder Add/Edit Modal state
  const [customModal, setCustomModal] = useState<{
    open: boolean;
    editingId: string | null;
    title: string;
    message: string;
    hour12: string;
    minute: string;
    ampm: 'AM' | 'PM';
    days: number[];
    intensity: CustomReminderIntensity;
    phraseTag: string | null;
  }>({
    open: false,
    editingId: null,
    title: '',
    message: '',
    hour12: '9',
    minute: '00',
    ampm: 'PM',
    days: [0, 1, 2, 3, 4, 5, 6],
    intensity: 'shame',
    phraseTag: 'Lazy / Excuses',
  });

  // Exact Custom Time Modal for Morning / Evening / Bedtime
  const [timeModal, setTimeModal] = useState<{
    open: boolean;
    slot: 'morning' | 'evening' | 'bedtime';
    hour12: string;
    minute: string;
    ampm: 'AM' | 'PM';
  }>({
    open: false,
    slot: 'morning',
    hour12: '9',
    minute: '00',
    ampm: 'AM',
  });

  const [urlDraft, setUrlDraft] = useState(settings.webhookUrl);
  const [tokenDraft, setTokenDraft] = useState(settings.secretToken);
  const [geminiDraft, setGeminiDraft] = useState(settings.geminiApiKey);
  const [nameDraft, setNameDraft] = useState(settings.userName);
  const [testingSheet, setTestingSheet] = useState(false);
  const [sheetStatus, setSheetStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingGemini, setTestingGemini] = useState(false);
  const [geminiStatus, setGeminiStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [hcStatus, setHcStatus] = useState<string>('Checking Google Fit / Health Connectâ€¦');
  const [testingHc, setTestingHc] = useState(false);
  const [stStatus, setStStatus] = useState<string>('Checking Android Screen Timeâ€¦');
  const [testingSt, setTestingSt] = useState(false);

  useEffect(() => {
    setUrlDraft(settings.webhookUrl);
    setTokenDraft(settings.secretToken);
    setGeminiDraft(settings.geminiApiKey);
    setNameDraft(settings.userName);
  }, [settings.webhookUrl, settings.secretToken, settings.geminiApiKey, settings.userName]);

  useEffect(() => {
    checkAllAppPermissions().then(setPermSnap).catch(() => {});
    getHealthConnectStatus().then((s) => setHcStatus(s.message)).catch(() => {});
    getScreenTimeStatus().then((s) => setStStatus(s.message)).catch(() => {});
  }, [activePage]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    return SEARCH_INDEX.filter((item) => {
      const hay = `${item.title} ${item.subtitle} ${item.category} ${item.keywords}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [searchQuery]);

  const handleSaveGemini = async () => {
    Haptics.selectionAsync().catch(() => {});
    await onUpdateSettings({
      ...settings,
      geminiApiKey: geminiDraft.trim(),
      userName: nameDraft.trim() || 'Rishi',
    });
    setGeminiStatus({ ok: true, text: 'Saved! Tap â€œTest Gemini Keyâ€ to verify.' });
  };

  const handleTestGemini = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setTestingGemini(true);
    await onUpdateSettings({
      ...settings,
      geminiApiKey: geminiDraft.trim(),
      userName: nameDraft.trim() || 'Rishi',
    });
    const res = await testGeminiApiKey(geminiDraft.trim(), settings.aiModel);
    setTestingGemini(false);
    setGeminiStatus({ ok: res.ok, text: res.message });
  };

  const saveWebhook = async () => {
    Haptics.selectionAsync().catch(() => {});
    const next: AppSettings = {
      ...settings,
      webhookUrl: urlDraft.trim(),
      secretToken: tokenDraft.trim(),
    };
    await onUpdateSettings(next);
    setSheetStatus({ ok: true, text: 'Saved credentials. Tap â€œTest Connectionâ€ to verify.' });
  };

  const handleTestSheet = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setTestingSheet(true);
    const next: AppSettings = {
      ...settings,
      webhookUrl: urlDraft.trim(),
      secretToken: tokenDraft.trim(),
    };
    await onUpdateSettings(next);
    const res = await pingSheetsWebhook(next);
    setTestingSheet(false);
    setSheetStatus({
      ok: res.ok,
      text: res.ok ? `${res.message ?? 'Connected!'} âœ“` : res.error ?? 'Connection failed.',
    });
  };

  const updateReminderSetting = async (patch: Partial<AppSettings>) => {
    Haptics.selectionAsync().catch(() => {});
    const next = { ...settings, ...patch };
    await onUpdateSettings(next);
    const res = await syncPersistentReminders(next, todayEntry, friendName);
    if (!res.granted && (next.morningReminderEnabled || next.eveningReminderEnabled)) {
      Alert.alert(
        'Notifications Permission Needed',
        'Enable notifications in Android Settings so your daily check-in reminders arrive.'
      );
    }
  };

  const handlePreviewCall = async (mode: 'morning' | 'evening') => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const scheduledNative = await onPreviewIncomingCall(mode);
    if (scheduledNative) {
      Alert.alert(
        'Incoming Call Scheduled (5s)',
        `${friendName} will ring your phone in 5 seconds for a missed ${mode} check-in! Lock your phone or stay here to test it.`
      );
    }
  };

  const handleTestNotification = async (mode: 'morning' | 'evening') => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const ok = await sendTestReminderNotification(mode);
    if (ok) {
      const targetLabel =
        settings.notificationLaunchMode === 'ai'
          ? 'Voice Check-In'
          : mode === 'morning'
            ? 'Morning Check-In'
            : 'Evening Wrap-Up';
      Alert.alert(
        'Test Notification Scheduled',
        `A ${mode} reminder will fire in 3 seconds. Tap it to jump straight into ${targetLabel}!`
      );
    } else {
      Alert.alert('Permission Required', 'Allow notifications to test reminders.');
    }
  };

  const handleTestEnforcerPing = async () => {
    Haptics.selectionAsync().catch(() => {});
    const phraseBank = await loadPhraseBank().catch(() => []);
    const picked = pickReminderPhrase({
      tag: 'Lazy / Excuses',
      tone: 'hard',
      phraseBank,
      seed: Date.now(),
    });
    const shame = pickShameDismissLabel(Date.now());
    const ok = await triggerTestEnforcerNotificationSafe(
      'REALITY CHECK Â· EXECUTE NOW',
      picked.text,
      'morning',
      shame
    );
    if (!ok) {
      Alert.alert(
        'Android Only',
        'Un-swipeable notifications with forced-choice buttons run natively on Android.'
      );
    }
  };

  const handleTestHealthConnect = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setTestingHc(true);
    const res = await fetchTodayStepsFromHealthConnect();
    setTestingHc(false);
    setHcStatus(res.message);
  };

  const handleTestScreenTime = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setTestingSt(true);
    const res = await fetchTodayScreenTime();
    setTestingSt(false);
    setStStatus(res.message);
  };

  const bumpTarget = async (
    key:
      | 'baseMaintenance'
      | 'targetSteps'
      | 'targetCalories'
      | 'targetProtein'
      | 'goalWeight'
      | 'targetScreenTime',
    delta: number,
    min: number,
    max: number
  ) => {
    Haptics.selectionAsync().catch(() => {});
    const current = settings[key];
    const nextVal = Math.min(max, Math.max(min, Number((current + delta).toFixed(1))));
    await onUpdateSettings({ ...settings, [key]: nextVal });
  };

  const realityInterval = settings.realityCheckIntervalMinutes ?? 30;
  const customReminders: CustomReminderItem[] = Array.isArray(settings.customReminders)
    ? settings.customReminders
    : DEFAULT_CUSTOM_REMINDERS;

  const to12hParts = (h24: number, m: number): { hour12: string; minute: string; ampm: 'AM' | 'PM' } => {
    const ampm: 'AM' | 'PM' = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return { hour12: String(h12), minute: String(m).padStart(2, '0'), ampm };
  };

  const from12hParts = (hour12Str: string, minStr: string, ampm: 'AM' | 'PM'): { h: number; m: number } => {
    const rawH = Math.max(1, Math.min(12, parseInt(hour12Str, 10) || 12));
    const rawM = Math.max(0, Math.min(59, parseInt(minStr, 10) || 0));
    const h = ampm === 'AM' ? (rawH === 12 ? 0 : rawH) : rawH === 12 ? 12 : rawH + 12;
    return { h, m: rawM };
  };

  const openCustomTimeModal = (slot: 'morning' | 'evening' | 'bedtime') => {
    Haptics.selectionAsync().catch(() => {});
    const curH =
      slot === 'morning'
        ? settings.morningHour
        : slot === 'evening'
          ? settings.eveningHour
          : settings.bedtimeHour;
    const curM =
      slot === 'morning'
        ? settings.morningMinute
        : slot === 'evening'
          ? settings.eveningMinute
          : settings.bedtimeMinute;
    const p = to12hParts(curH, curM);
    setTimeModal({ open: true, slot, ...p });
  };

  const commitCustomTimeModal = async () => {
    const { h, m } = from12hParts(timeModal.hour12, timeModal.minute, timeModal.ampm);
    if (timeModal.slot === 'morning') {
      await updateReminderSetting({ morningHour: h, morningMinute: m });
    } else if (timeModal.slot === 'evening') {
      await updateReminderSetting({ eveningHour: h, eveningMinute: m });
    } else {
      await updateReminderSetting({ bedtimeHour: h, bedtimeMinute: m });
    }
    setTimeModal((prev) => ({ ...prev, open: false }));
  };

  const openAddCustomReminder = () => {
    Haptics.selectionAsync().catch(() => {});
    setCustomModal({
      open: true,
      editingId: null,
      title: '',
      message: '',
      hour12: '9',
      minute: '00',
      ampm: 'PM',
      days: [0, 1, 2, 3, 4, 5, 6],
      intensity: 'shame',
      phraseTag: 'Lazy / Excuses',
    });
  };

  const openEditCustomReminder = (item: CustomReminderItem) => {
    Haptics.selectionAsync().catch(() => {});
    const p = to12hParts(item.hour, item.minute);
    setCustomModal({
      open: true,
      editingId: item.id,
      title: item.title,
      message: item.message,
      hour12: p.hour12,
      minute: p.minute,
      ampm: p.ampm,
      days: item.days?.length ? item.days : [0, 1, 2, 3, 4, 5, 6],
      intensity: item.intensity ?? 'shame',
      phraseTag: item.phraseTag ?? null,
    });
  };

  const saveCustomReminder = async () => {
    const cleanTitle = customModal.title.trim();
    if (!cleanTitle) return;
    const { h, m } = from12hParts(customModal.hour12, customModal.minute, customModal.ampm);
    const days = customModal.days.length > 0 ? [...customModal.days].sort() : [0, 1, 2, 3, 4, 5, 6];
    let nextList: CustomReminderItem[];
    if (customModal.editingId) {
      nextList = customReminders.map((r) =>
        r.id === customModal.editingId
          ? {
              ...r,
              title: cleanTitle,
              message: customModal.message.trim(),
              hour: h,
              minute: m,
              days,
              intensity: customModal.intensity,
              phraseTag: customModal.phraseTag,
            }
          : r
      );
    } else {
      nextList = [
        ...customReminders,
        {
          id: `rem-${Date.now()}`,
          title: cleanTitle,
          message: customModal.message.trim(),
          hour: h,
          minute: m,
          days,
          enabled: true,
          intensity: customModal.intensity,
          phraseTag: customModal.phraseTag,
        },
      ];
    }
    await updateReminderSetting({ customReminders: nextList });
    setCustomModal((prev) => ({ ...prev, open: false }));
  };

  const toggleCustomReminder = async (id: string, enabled: boolean) => {
    const nextList = customReminders.map((r) => (r.id === id ? { ...r, enabled } : r));
    await updateReminderSetting({ customReminders: nextList });
  };

  const deleteCustomReminder = (item: CustomReminderItem) => {
    Alert.alert('Delete Reminder?', `Remove â€œ${item.title}â€ (${formatTime12h(item.hour, item.minute)})?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          const nextList = customReminders.filter((r) => r.id !== item.id);
          updateReminderSetting({ customReminders: nextList }).catch(() => {});
        },
      },
    ]);
  };

  const formatDaysLabel = (days: number[]) => {
    if (!days || days.length === 7) return 'Daily';
    if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) return 'Weekdays';
    if (days.length === 2 && days.includes(0) && days.includes(6)) return 'Weekends';
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return days.map((d) => names[d]).join(', ');
  };
  const activeModelLabel =
    AI_MODEL_OPTIONS.find((m) => m.id === settings.aiModel)?.label ?? 'Gemini 4 Hydrogen';
  const remindersValue =
    settings.hourlyRealityCheckEnabled !== false
      ? `Every ${realityInterval}m`
      : formatTime12h(settings.morningHour, settings.morningMinute);
  const enforcementValue =
    settings.overdueLockScope === 'total_phone' ? 'Total Lock' : 'Blocked Apps';
  const loopValue = `${settings.coachingTone === 'hard' ? 'Hard' : 'Gentle'} Â· ${formatTime12h(
    settings.bedtimeHour,
    settings.bedtimeMinute
  ).replace(':00 ', ' ')}`;
  const targetsValue = `${settings.targetCalories} kcal Â· ${settings.targetProtein}g`;
  const sheetsValue =
    pendingCount > 0
      ? `${pendingCount} pending`
      : settings.webhookUrl
        ? 'Connected'
        : 'Set up';
  const permsReady = !permSnap?.supported || permSnap.missingCoreCount === 0;
  const permsValue = !permSnap?.supported
    ? 'Android'
    : permSnap.missingCoreCount === 0
      ? 'Ready'
      : `${permSnap.missingCoreCount} missing`;

  const renderSubpageBar = (title: string) => (
    <View style={styles.subBar}>
      <Pressable
        onPress={() => setPage('root')}
        hitSlop={HIT_SLOP.sm}
        style={({ pressed }) => [styles.subBackBtn, pressed && { opacity: 0.7 }]}
      >
        <Ionicons name="chevron-back" size={19} color={Palette.teal} />
        <Text style={styles.subBackText}>Settings</Text>
      </Pressable>
      <Text style={styles.subBarTitle} numberOfLines={1}>
        {title}
      </Text>
      <View style={{ width: 72 }} />
    </View>
  );

  // ============================================================================
  // SUBPAGE 1: REMINDERS & CALLS
  // ============================================================================
  if (activePage === 'reminders') {
    return (
      <View style={styles.container}>
        {renderSubpageBar(PAGE_TITLES.reminders)}
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.sectionHeader}>REALITY CHECK PULSE (8 AM â€“ 12 AM)</Text>
          <View style={styles.groupCard}>
            <View style={styles.switchRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.rowTitle}>Waking Reality Checks</Text>
                <Text style={styles.rowSub}>
                  Rotates your Phrase Bank & goals so time never slips away unnoticed
                </Text>
              </View>
              <Switch
                value={settings.hourlyRealityCheckEnabled !== false}
                onValueChange={(v) => updateReminderSetting({ hourlyRealityCheckEnabled: v })}
                trackColor={{ false: Palette.sand, true: Palette.teal }}
                thumbColor={Palette.cream}
              />
            </View>

            {settings.hourlyRealityCheckEnabled !== false && (
              <>
                <View style={styles.insetDivider} />
                <View style={styles.paddedBlock}>
                  <Text style={styles.microLabel}>PING FREQUENCY</Text>
                  <View style={styles.segmentedRow}>
                    {REALITY_INTERVALS.map((mins) => {
                      const active = realityInterval === mins;
                      return (
                        <Pressable
                          key={mins}
                          onPress={() =>
                            updateReminderSetting({ realityCheckIntervalMinutes: mins })
                          }
                          style={[styles.segBtn, active && styles.segBtnActive]}
                        >
                          <Text style={[styles.segText, active && styles.segTextActive]}>
                            {mins === 60 ? '1 hr' : `${mins}m`}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </>
            )}

            <View style={styles.insetDivider} />
            <View style={styles.switchRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.rowTitle}>Pending Task Nudges (4, 6 & 8 PM)</Text>
                <Text style={styles.rowSub}>
                  Names exact unfinished tasks in your To-Do list until cleared
                </Text>
              </View>
              <Switch
                value={settings.pendingTaskRemindersEnabled !== false}
                onValueChange={(v) =>
                  updateReminderSetting({
                    pendingTaskRemindersEnabled: v,
                    pendingTaskReminderHours:
                      settings.pendingTaskReminderHours?.length > 0
                        ? settings.pendingTaskReminderHours
                        : [16, 18, 20],
                  })
                }
                trackColor={{ false: Palette.sand, true: Palette.teal }}
                thumbColor={Palette.cream}
              />
            </View>

            <View style={styles.insetDivider} />
            <View style={styles.switchRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.rowTitle}>Anti-Relapse Wake-Check</Text>
                <Text style={styles.rowSub}>
                  T+10m & T+25m 1-tap â€œIâ€™m upâ€ confirmation after morning alarm
                </Text>
              </View>
              <Switch
                value={settings.wakeCheckEnabled}
                onValueChange={(v) => updateReminderSetting({ wakeCheckEnabled: v })}
                trackColor={{ false: Palette.sand, true: Palette.teal }}
                thumbColor={Palette.cream}
              />
            </View>
          </View>
          <Text style={styles.groupFootnote}>
            At 30m intervals, Cadence pings you every half hour from 8:00 AM through 12:00 AM with
            rotating Phrase Bank reminders (auto-folding with 4 / 6 / 8 PM task checks).
          </Text>

          <Text style={styles.sectionHeader}>DAILY CHECK-IN SCHEDULE</Text>
          <View style={styles.groupCard}>
            <View style={styles.switchRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.rowTitle}>Morning Check-In</Text>
                <Text style={styles.rowSub}>
                  Weight Â· Finasteride Â· Sleep ({formatTime12h(settings.morningHour, settings.morningMinute)})
                </Text>
              </View>
              <Switch
                value={settings.morningReminderEnabled}
                onValueChange={(v) => updateReminderSetting({ morningReminderEnabled: v })}
                trackColor={{ false: Palette.sand, true: Palette.teal }}
                thumbColor={Palette.cream}
              />
            </View>
            {settings.morningReminderEnabled && (
              <View style={styles.pillBlock}>
                {MORNING_TIMES.map((t) => {
                  const active = settings.morningHour === t.h && settings.morningMinute === t.m;
                  return (
                    <Pressable
                      key={`${t.h}:${t.m}`}
                      onPress={() =>
                        updateReminderSetting({ morningHour: t.h, morningMinute: t.m })
                      }
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {formatTime12h(t.h, t.m)}
                      </Text>
                    </Pressable>
                  );
                })}
                <Pressable onPress={() => openCustomTimeModal('morning')} style={styles.chip}>
                  <Text style={styles.chipText}>Customâ€¦</Text>
                </Pressable>
              </View>
            )}

            <View style={styles.insetDivider} />

            <View style={styles.switchRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.rowTitle}>Evening Wrap-Up</Text>
                <Text style={styles.rowSub}>
                  Steps Â· Workout Â· Food Â· Mood ({formatTime12h(settings.eveningHour, settings.eveningMinute)})
                </Text>
              </View>
              <Switch
                value={settings.eveningReminderEnabled}
                onValueChange={(v) => updateReminderSetting({ eveningReminderEnabled: v })}
                trackColor={{ false: Palette.sand, true: Palette.teal }}
                thumbColor={Palette.cream}
              />
            </View>
            {settings.eveningReminderEnabled && (
              <View style={styles.pillBlock}>
                {EVENING_TIMES.map((t) => {
                  const active = settings.eveningHour === t.h && settings.eveningMinute === t.m;
                  return (
                    <Pressable
                      key={`${t.h}:${t.m}`}
                      onPress={() =>
                        updateReminderSetting({ eveningHour: t.h, eveningMinute: t.m })
                      }
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {formatTime12h(t.h, t.m)}
                      </Text>
                    </Pressable>
                  );
                })}
                <Pressable onPress={() => openCustomTimeModal('evening')} style={styles.chip}>
                  <Text style={styles.chipText}>Customâ€¦</Text>
                </Pressable>
              </View>
            )}
          </View>

          {/* CUSTOM USER-CONFIGURABLE REMINDERS (INCLUDES 9:00 PM WALK!) */}
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionHeader, { marginTop: 14, marginBottom: 7 }]}>
              CUSTOM REMINDERS ({customReminders.length})
            </Text>
            <Pressable onPress={openAddCustomReminder} hitSlop={HIT_SLOP.sm}>
              <Text style={styles.addCustomLink}>+ Add New</Text>
            </Pressable>
          </View>
          <View style={styles.groupCard}>
            {customReminders.length === 0 ? (
              <Pressable onPress={openAddCustomReminder} style={styles.paddedBlock}>
                <Text style={styles.rowSub}>
                  No custom reminders yet â€” tap â€œ+ Add Newâ€ to schedule your own pings.
                </Text>
              </Pressable>
            ) : (
              customReminders.map((rem, idx) => (
                <React.Fragment key={rem.id}>
                  {idx > 0 && <View style={styles.insetDivider} />}
                  <View style={styles.customRemRow}>
                    <Pressable
                      onPress={() => openEditCustomReminder(rem)}
                      style={{ flex: 1, paddingRight: 8 }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={styles.rowTitle}>{rem.title}</Text>
                        <View style={styles.remTimeBadge}>
                          <Text style={styles.remTimeBadgeText}>
                            {formatTime12h(rem.hour, rem.minute)}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.rowSub} numberOfLines={2}>
                        {formatDaysLabel(rem.days)} Â·{' '}
                        {rem.intensity === 'shame' ? 'Shame Enforcer' : 'Standard Ping'}
                        {rem.phraseTag ? ` Â· ${rem.phraseTag}` : ''}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => deleteCustomReminder(rem)}
                      hitSlop={HIT_SLOP.sm}
                      style={{ padding: 6 }}
                    >
                      <Ionicons name="trash-outline" size={16} color={Palette.inkMuted} />
                    </Pressable>
                    <Switch
                      value={rem.enabled}
                      onValueChange={(v) => toggleCustomReminder(rem.id, v)}
                      trackColor={{ false: Palette.sand, true: Palette.teal }}
                      thumbColor={Palette.cream}
                    />
                  </View>
                </React.Fragment>
              ))
            )}
          </View>
          <Text style={styles.groupFootnote}>
            Tap any custom reminder to edit its exact time, repeat days, intensity, or Phrase Bank tag.
          </Text>

          <Text style={styles.sectionHeader}>FOLLOW-UP NAGS & CALLS</Text>
          <View style={styles.groupCard}>
            <View style={styles.switchRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.rowTitle}>Persistent Follow-Up Nags</Text>
                <Text style={styles.rowSub}>
                  Auto-cancels the second you finish logging real data
                </Text>
              </View>
              <Switch
                value={settings.persistentNagEnabled ?? true}
                onValueChange={(v) => updateReminderSetting({ persistentNagEnabled: v })}
                trackColor={{ false: Palette.sand, true: Palette.teal }}
                thumbColor={Palette.cream}
              />
            </View>
            {(settings.persistentNagEnabled ?? true) && (
              <View style={styles.paddedBlock}>
                <Text style={styles.microLabel}>REPEAT EVERY</Text>
                <View style={styles.segmentedRow}>
                  {NAG_INTERVALS.map((mins) => {
                    const active = (settings.nagIntervalMinutes ?? 10) === mins;
                    return (
                      <Pressable
                        key={mins}
                        onPress={() => updateReminderSetting({ nagIntervalMinutes: mins })}
                        style={[styles.segBtn, active && styles.segBtnActive]}
                      >
                        <Text style={[styles.segText, active && styles.segTextActive]}>
                          {mins}m
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Text style={[styles.microLabel, { marginTop: 12 }]}>MAX FOLLOW-UPS</Text>
                <View style={styles.segmentedRow}>
                  {NAG_COUNTS.map((cnt) => {
                    const active = (settings.nagMaxCount ?? 4) === cnt;
                    return (
                      <Pressable
                        key={cnt}
                        onPress={() => updateReminderSetting({ nagMaxCount: cnt })}
                        style={[styles.segBtn, active && styles.segBtnActive]}
                      >
                        <Text style={[styles.segText, active && styles.segTextActive]}>
                          {cnt}Ã—
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            <View style={styles.insetDivider} />

            <View style={styles.switchRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.rowTitle}>Missed Check-In Calls</Text>
                <Text style={styles.rowSub}>
                  {friendName} rings full-screen until you log
                </Text>
              </View>
              <Switch
                value={settings.missedCallEnabled ?? true}
                onValueChange={(v) => updateReminderSetting({ missedCallEnabled: v })}
                trackColor={{ false: Palette.sand, true: Palette.sage }}
                thumbColor={Palette.cream}
              />
            </View>
            {(settings.missedCallEnabled ?? true) && (
              <View style={styles.paddedBlock}>
                <Text style={styles.microLabel}>FIRST CALL AFTER MISSING</Text>
                <View style={styles.segmentedRow}>
                  {CALL_DELAYS.map((mins) => {
                    const active = (settings.missedCallDelayMinutes ?? 20) === mins;
                    return (
                      <Pressable
                        key={mins}
                        onPress={() => updateReminderSetting({ missedCallDelayMinutes: mins })}
                        style={[styles.segBtn, active && styles.segBtnActive]}
                      >
                        <Text style={[styles.segText, active && styles.segTextActive]}>
                          {mins}m
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Pressable
                  onPress={async () => {
                    Haptics.selectionAsync().catch(() => {});
                    const opened = await openFullScreenCallSettingsSafe();
                    if (!opened) {
                      Alert.alert(
                        'Android Full-Screen Calls',
                        'Enable â€œFull-screen notificationsâ€ in App Settings so calls ring over your lock screen.'
                      );
                    }
                  }}
                  style={styles.inlineLinkBtn}
                >
                  <Ionicons name="open-outline" size={14} color={Palette.teal} />
                  <Text style={styles.inlineLinkText}>Android Full-Screen Call Permission</Text>
                </Pressable>
              </View>
            )}
          </View>
        </ScrollView>

        {/* Add / Edit Custom Reminder Modal */}
        <Modal
          visible={customModal.open}
          transparent
          animationType="fade"
          onRequestClose={() => setCustomModal((prev) => ({ ...prev, open: false }))}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <Text style={styles.modalHeading}>
                {customModal.editingId ? 'Edit Custom Reminder' : 'New Custom Reminder'}
              </Text>
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <Text style={styles.microLabel}>TITLE</Text>
                <TextInput
                  value={customModal.title}
                  onChangeText={(txt) => setCustomModal((p) => ({ ...p, title: txt }))}
                  placeholder="e.g. Start Evening Walk"
                  placeholderTextColor={Palette.inkMuted}
                  style={styles.input}
                />

                <Text style={[styles.microLabel, { marginTop: 12 }]}>CUSTOM NOTE (OPTIONAL)</Text>
                <TextInput
                  value={customModal.message}
                  onChangeText={(txt) => setCustomModal((p) => ({ ...p, message: txt }))}
                  placeholder="e.g. Lace up and step outside right now."
                  placeholderTextColor={Palette.inkMuted}
                  multiline
                  style={[styles.input, { minHeight: 56, textAlignVertical: 'top' }]}
                />

                <Text style={[styles.microLabel, { marginTop: 12 }]}>EXACT TIME</Text>
                <View style={styles.timeInputRow}>
                  <TextInput
                    value={customModal.hour12}
                    onChangeText={(t) =>
                      setCustomModal((p) => ({ ...p, hour12: t.replace(/[^0-9]/g, '').slice(0, 2) }))
                    }
                    keyboardType="number-pad"
                    placeholder="9"
                    placeholderTextColor={Palette.inkMuted}
                    style={styles.timeNumInput}
                  />
                  <Text style={styles.timeColon}>:</Text>
                  <TextInput
                    value={customModal.minute}
                    onChangeText={(t) =>
                      setCustomModal((p) => ({ ...p, minute: t.replace(/[^0-9]/g, '').slice(0, 2) }))
                    }
                    keyboardType="number-pad"
                    placeholder="00"
                    placeholderTextColor={Palette.inkMuted}
                    style={styles.timeNumInput}
                  />
                  <View style={styles.ampmWrap}>
                    {(['AM', 'PM'] as const).map((ap) => (
                      <Pressable
                        key={ap}
                        onPress={() => setCustomModal((p) => ({ ...p, ampm: ap }))}
                        style={[styles.ampmBtn, customModal.ampm === ap && styles.ampmBtnActive]}
                      >
                        <Text
                          style={[
                            styles.ampmText,
                            customModal.ampm === ap && styles.ampmTextActive,
                          ]}
                        >
                          {ap}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>

                <Text style={[styles.microLabel, { marginTop: 12 }]}>REPEAT DAYS</Text>
                <View style={styles.daysRow}>
                  {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((letter, idx) => {
                    const active = customModal.days.includes(idx);
                    return (
                      <Pressable
                        key={idx}
                        onPress={() =>
                          setCustomModal((p) => {
                            const has = p.days.includes(idx);
                            const next = has ? p.days.filter((d) => d !== idx) : [...p.days, idx];
                            return { ...p, days: next.length > 0 ? next : [idx] };
                          })
                        }
                        style={[styles.dayDot, active && styles.dayDotActive]}
                      >
                        <Text style={[styles.dayDotText, active && styles.dayDotTextActive]}>
                          {letter}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[styles.microLabel, { marginTop: 12 }]}>INTENSITY</Text>
                <View style={styles.segmentedRow}>
                  {(
                    [
                      { key: 'shame', label: 'Shame Enforcer' },
                      { key: 'normal', label: 'Standard Ping' },
                    ] as const
                  ).map((opt) => (
                    <Pressable
                      key={opt.key}
                      onPress={() => setCustomModal((p) => ({ ...p, intensity: opt.key }))}
                      style={[
                        styles.segBtn,
                        customModal.intensity === opt.key && styles.segBtnActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.segText,
                          customModal.intensity === opt.key && styles.segTextActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.microLabel, { marginTop: 12 }]}>PHRASE BANK ROTATION</Text>
                <View style={styles.pillBlockTight}>
                  <Pressable
                    onPress={() => setCustomModal((p) => ({ ...p, phraseTag: null }))}
                    style={[styles.chip, customModal.phraseTag === null && styles.chipActive]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        customModal.phraseTag === null && styles.chipTextActive,
                      ]}
                    >
                      None
                    </Text>
                  </Pressable>
                  {TRIGGER_SITUATION_TAGS.map((tag) => {
                    const active = customModal.phraseTag === tag;
                    return (
                      <Pressable
                        key={tag}
                        onPress={() => setCustomModal((p) => ({ ...p, phraseTag: tag }))}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>{tag}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>

              <View style={styles.btnRow}>
                <Pressable
                  onPress={() => setCustomModal((p) => ({ ...p, open: false }))}
                  style={styles.secondaryBtn}
                >
                  <Text style={styles.secondaryBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={saveCustomReminder}
                  disabled={!customModal.title.trim()}
                  style={[styles.primaryBtn, !customModal.title.trim() && { opacity: 0.4 }]}
                >
                  <Text style={styles.primaryBtnText}>Save Reminder</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>

        {/* Exact Custom Time Modal (Morning / Evening / Bedtime) */}
        <Modal
          visible={timeModal.open}
          transparent
          animationType="fade"
          onRequestClose={() => setTimeModal((p) => ({ ...p, open: false }))}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <Text style={styles.modalHeading}>
                Set Exact {timeModal.slot === 'morning' ? 'Morning' : timeModal.slot === 'evening' ? 'Evening' : 'Bedtime'} Time
              </Text>
              <View style={styles.timeInputRow}>
                <TextInput
                  value={timeModal.hour12}
                  onChangeText={(t) =>
                    setTimeModal((p) => ({ ...p, hour12: t.replace(/[^0-9]/g, '').slice(0, 2) }))
                  }
                  keyboardType="number-pad"
                  placeholder="9"
                  placeholderTextColor={Palette.inkMuted}
                  style={styles.timeNumInput}
                />
                <Text style={styles.timeColon}>:</Text>
                <TextInput
                  value={timeModal.minute}
                  onChangeText={(t) =>
                    setTimeModal((p) => ({ ...p, minute: t.replace(/[^0-9]/g, '').slice(0, 2) }))
                  }
                  keyboardType="number-pad"
                  placeholder="00"
                  placeholderTextColor={Palette.inkMuted}
                  style={styles.timeNumInput}
                />
                <View style={styles.ampmWrap}>
                  {(['AM', 'PM'] as const).map((ap) => (
                    <Pressable
                      key={ap}
                      onPress={() => setTimeModal((p) => ({ ...p, ampm: ap }))}
                      style={[styles.ampmBtn, timeModal.ampm === ap && styles.ampmBtnActive]}
                    >
                      <Text
                        style={[styles.ampmText, timeModal.ampm === ap && styles.ampmTextActive]}
                      >
                        {ap}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <View style={styles.btnRow}>
                <Pressable
                  onPress={() => setTimeModal((p) => ({ ...p, open: false }))}
                  style={styles.secondaryBtn}
                >
                  <Text style={styles.secondaryBtnText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={commitCustomTimeModal} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>Apply Time</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  // ============================================================================
  // SUBPAGE 2: ENFORCEMENT & PROOF
  // ============================================================================
  if (activePage === 'enforcement') {
    return (
      <View style={styles.container}>
        {renderSubpageBar(PAGE_TITLES.enforcement)}
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <EnforcementProofSettingsCard
            settings={settings}
            onUpdateSettings={(next) => {
              onUpdateSettings(next);
            }}
          />
        </ScrollView>
      </View>
    );
  }

  // ============================================================================
  // SUBPAGE 3: DAILY LOOP & TONE
  // ============================================================================
  if (activePage === 'loop') {
    const isLowFriction = settings.coachingTone === 'low_friction';
    return (
      <View style={styles.container}>
        {renderSubpageBar(PAGE_TITLES.loop)}
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Text style={styles.sectionHeader}>COACHING TONE</Text>
          <View style={styles.toneRow}>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onUpdateSettings({ ...settings, coachingTone: 'hard' });
              }}
              style={[styles.toneCard, !isLowFriction && styles.toneCardActive]}
            >
              <View style={[styles.toneIconBox, !isLowFriction && styles.toneIconBoxActive]}>
                <Ionicons
                  name="flame"
                  size={18}
                  color={!isLowFriction ? Palette.heroStart : Palette.tealMid}
                />
              </View>
              <Text style={[styles.toneTitle, !isLowFriction && { color: Palette.cream }]}>
                Hard Mode
              </Text>
              <Text
                style={[
                  styles.toneSub,
                  !isLowFriction && { color: Palette.cream, opacity: 0.78 },
                ]}
              >
                Blunt, direct, uses your Phrase Bank triggers
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onUpdateSettings({ ...settings, coachingTone: 'low_friction' });
              }}
              style={[styles.toneCard, isLowFriction && styles.toneCardActive]}
            >
              <View style={[styles.toneIconBox, isLowFriction && styles.toneIconBoxActive]}>
                <Ionicons
                  name="leaf"
                  size={18}
                  color={isLowFriction ? Palette.heroStart : Palette.tealMid}
                />
              </View>
              <Text style={[styles.toneTitle, isLowFriction && { color: Palette.cream }]}>
                Low-Friction
              </Text>
              <Text
                style={[
                  styles.toneSub,
                  isLowFriction && { color: Palette.cream, opacity: 0.78 },
                ]}
              >
                Calm, minimal, one small step at a time
              </Text>
            </Pressable>
          </View>

          <Text style={styles.sectionHeader}>NIGHT LOCKDOWN & GHOST ORB</Text>
          <View style={styles.groupCard}>
            <View style={styles.paddedBlock}>
              <Text style={styles.microLabel}>BEDTIME CUTOFF</Text>
              <View style={styles.segmentedRow}>
                {BEDTIME_PRESETS.map((t) => {
                  const active = settings.bedtimeHour === t.h && settings.bedtimeMinute === t.m;
                  return (
                    <Pressable
                      key={`${t.h}-${t.m}`}
                      onPress={() =>
                        updateReminderSetting({ bedtimeHour: t.h, bedtimeMinute: t.m })
                      }
                      style={[styles.segBtn, active && styles.segBtnActive]}
                    >
                      <Text style={[styles.segText, active && styles.segTextActive]}>
                        {formatTime12h(t.h, t.m).replace(':00 ', ' ')}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.insetDivider} />

            <View style={styles.paddedBlock}>
              <Text style={styles.microLabel}>FLOATING TIMER ORB</Text>
              <View style={styles.segmentedRow}>
                {(
                  [
                    { key: 'all', label: 'All Apps' },
                    { key: 'capped', label: 'Capped Only' },
                    { key: 'off', label: 'Off' },
                  ] as const
                ).map((opt) => {
                  const active = (settings.floatingBubbleMode ?? 'all') === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        onUpdateSettings({ ...settings, floatingBubbleMode: opt.key });
                      }}
                      style={[styles.segBtn, active && styles.segBtnActive]}
                    >
                      <Text style={[styles.segText, active && styles.segTextActive]}>
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.insetDivider} />

            <View style={styles.paddedBlock}>
              <Text style={styles.microLabel}>LAUNDRY REMINDER CADENCE</Text>
              <View style={styles.segmentedRow}>
                {LAUNDRY_INTERVALS.map((d) => {
                  const active = (settings.laundryIntervalDays || 4) === d;
                  return (
                    <Pressable
                      key={d}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        onUpdateSettings({ ...settings, laundryIntervalDays: d });
                      }}
                      style={[styles.segBtn, active && styles.segBtnActive]}
                    >
                      <Text style={[styles.segText, active && styles.segTextActive]}>
                        Every {d}d
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
          <Text style={styles.groupFootnote}>
            Ghost Orb shows a subtle translucent timer per app. Tap to switch Today â†” Session;
            double-tap to open Cadence; drag down to Ã— to dismiss.
          </Text>
        </ScrollView>
      </View>
    );
  }

  // ============================================================================
  // SUBPAGE 4: AI COACH & VOICE
  // ============================================================================
  if (activePage === 'ai') {
    return (
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
        keyboardVerticalOffset={Platform.OS === 'android' ? insets.top : 0}
      >
        {renderSubpageBar(PAGE_TITLES.ai)}
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.sectionHeader}>MODEL ROUTING</Text>
          <View style={styles.groupCard}>
            {AI_MODEL_OPTIONS.map((m, idx) => {
              const active = (settings.aiModel ?? 'gemini-4-hydrogen') === m.id;
              return (
                <React.Fragment key={m.id}>
                  {idx > 0 && <View style={styles.insetDivider} />}
                  <Pressable
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      resetModelCooldowns();
                      onUpdateSettings({ ...settings, aiModel: m.id });
                      setGeminiStatus(null);
                    }}
                    style={styles.checkListRow}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>{m.label}</Text>
                    </View>
                    {active && <Ionicons name="checkmark" size={18} color={Palette.terracotta} />}
                  </Pressable>
                </React.Fragment>
              );
            })}
          </View>
          <Text style={styles.groupFootnote}>
            Auto-Fallback Chain:{' '}
            {buildRankedChain(settings.aiModel)
              .map((m) => m.replace('gemini-', ''))
              .join(' â†’ ')}
            {getLastActiveModel() ? ` Â· Last active: ${getLastActiveModel()}` : ''}
          </Text>

          <Text style={styles.sectionHeader}>PROFILE & CREDENTIALS</Text>
          <View style={styles.groupCard}>
            <View style={styles.paddedBlock}>
              <Text style={styles.microLabel}>YOUR NAME</Text>
              <TextInput
                value={nameDraft}
                onChangeText={setNameDraft}
                placeholder="Rishi"
                placeholderTextColor={Palette.inkMuted}
                style={styles.input}
              />

              <Text style={[styles.microLabel, { marginTop: 12 }]}>GEMINI API KEY</Text>
              <TextInput
                value={geminiDraft}
                onChangeText={setGeminiDraft}
                placeholder="AIzaSyâ€¦"
                placeholderTextColor={Palette.inkMuted}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                style={styles.input}
              />

              <View style={styles.btnRow}>
                <Pressable
                  onPress={handleSaveGemini}
                  style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.secondaryBtnText}>Save</Text>
                </Pressable>
                <Pressable
                  onPress={handleTestGemini}
                  disabled={testingGemini}
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                >
                  {testingGemini ? (
                    <ActivityIndicator size="small" color={Palette.cream} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Test Gemini Key</Text>
                  )}
                </Pressable>
              </View>

              {geminiStatus ? (
                <View
                  style={[
                    styles.statusBox,
                    { backgroundColor: geminiStatus.ok ? Palette.sageBg : Palette.crimsonBg },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      { color: geminiStatus.ok ? Palette.sage : Palette.crimson },
                    ]}
                  >
                    {geminiStatus.text}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          <Text style={styles.sectionHeader}>VOICE & LAUNCH BEHAVIOR</Text>
          <View style={styles.groupCard}>
            <View style={styles.switchRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.rowTitle}>Hands-Free Auto-Listen</Text>
                <Text style={styles.rowSub}>
                  Opens mic automatically right after AI finishes speaking
                </Text>
              </View>
              <Switch
                value={settings.voiceAutoListen}
                onValueChange={(v) => {
                  Haptics.selectionAsync().catch(() => {});
                  onUpdateSettings({ ...settings, voiceAutoListen: v });
                }}
                trackColor={{ false: Palette.sand, true: Palette.teal }}
                thumbColor={Palette.cream}
              />
            </View>

            <View style={styles.insetDivider} />

            <View style={styles.paddedBlock}>
              <Text style={styles.microLabel}>CHECK-IN REMINDER TARGET</Text>
              <View style={styles.pillBlockTight}>
                {(
                  [
                    { key: 'manual', label: 'Tap-Only' },
                    { key: 'ai', label: 'Voice Check-In' },
                    { key: 'chat', label: `${friendName}â€™s Chat` },
                  ] as const
                ).map((opt) => {
                  const active = (settings.notificationLaunchMode ?? 'manual') === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        onUpdateSettings({ ...settings, notificationLaunchMode: opt.key });
                      }}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ============================================================================
  // SUBPAGE 5: 2027 TARGETS
  // ============================================================================
  if (activePage === 'targets') {
    const targetItems = [
      {
        label: 'Base Maintenance',
        sub: 'Estimated TDEE baseline',
        value: `${settings.baseMaintenance} kcal`,
        dec: () => bumpTarget('baseMaintenance', -50, 1200, 4000),
        inc: () => bumpTarget('baseMaintenance', 50, 1200, 4000),
      },
      {
        label: 'Target Calories',
        sub: 'Daily calorie intake ceiling',
        value: `${settings.targetCalories} kcal`,
        dec: () => bumpTarget('targetCalories', -100, 1000, 3500),
        inc: () => bumpTarget('targetCalories', 100, 1000, 3500),
      },
      {
        label: 'Target Protein',
        sub: 'Daily protein floor',
        value: `${settings.targetProtein} g`,
        dec: () => bumpTarget('targetProtein', -5, 50, 250),
        inc: () => bumpTarget('targetProtein', 5, 50, 250),
      },
      {
        label: 'Target Steps',
        sub: 'Daily movement goal',
        value: settings.targetSteps.toLocaleString(),
        dec: () => bumpTarget('targetSteps', -1000, 3000, 30000),
        inc: () => bumpTarget('targetSteps', 1000, 3000, 30000),
      },
      {
        label: 'Goal Weight',
        sub: '2027 destination target',
        value: `${settings.goalWeight.toFixed(1)} kg`,
        dec: () => bumpTarget('goalWeight', -0.5, 45, 130),
        inc: () => bumpTarget('goalWeight', 0.5, 45, 130),
      },
      {
        label: 'Screen Time Cap',
        sub: 'Daily total phone limit',
        value: `${(settings.targetScreenTime ?? 4.0).toFixed(1)} hrs`,
        dec: () => bumpTarget('targetScreenTime', -0.5, 0.5, 12),
        inc: () => bumpTarget('targetScreenTime', 0.5, 0.5, 12),
      },
    ];

    return (
      <View style={styles.container}>
        {renderSubpageBar(PAGE_TITLES.targets)}
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Text style={styles.sectionHeader}>DAILY GOALS & CAPS</Text>
          <View style={styles.groupCard}>
            {targetItems.map((row, idx) => (
              <React.Fragment key={row.label}>
                {idx > 0 && <View style={styles.insetDivider} />}
                <View style={styles.targetRow}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={styles.rowTitle}>{row.label}</Text>
                    <Text style={styles.rowSub}>{row.sub}</Text>
                  </View>
                  <Text style={styles.targetVal}>{row.value}</Text>
                  <View style={styles.miniStepper}>
                    <Pressable onPress={row.dec} style={styles.miniBtn}>
                      <Ionicons name="remove" size={16} color={Palette.teal} />
                    </Pressable>
                    <Pressable onPress={row.inc} style={[styles.miniBtn, styles.miniBtnPos]}>
                      <Ionicons name="add" size={16} color={Palette.cream} />
                    </Pressable>
                  </View>
                </View>
              </React.Fragment>
            ))}
          </View>
        </ScrollView>
      </View>
    );
  }

  // ============================================================================
  // SUBPAGE 6: GOOGLE SHEETS & SENSORS
  // ============================================================================
  if (activePage === 'integrations') {
    return (
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
        keyboardVerticalOffset={Platform.OS === 'android' ? insets.top : 0}
      >
        {renderSubpageBar(PAGE_TITLES.integrations)}
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.sectionHeader}>GOOGLE SHEETS SYNC</Text>
          <View style={styles.groupCard}>
            <View style={styles.paddedBlock}>
              <Text style={styles.microLabel}>APPS SCRIPT WEB APP URL</Text>
              <TextInput
                value={urlDraft}
                onChangeText={setUrlDraft}
                placeholder="https://script.google.com/macros/s/â€¦/exec"
                placeholderTextColor={Palette.inkMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
              />

              <Text style={[styles.microLabel, { marginTop: 12 }]}>SECRET TOKEN</Text>
              <TextInput
                value={tokenDraft}
                onChangeText={setTokenDraft}
                placeholder="SECRET_TOKEN from Code.gs"
                placeholderTextColor={Palette.inkMuted}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                style={styles.input}
              />

              <View style={styles.btnRow}>
                <Pressable
                  onPress={saveWebhook}
                  style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.secondaryBtnText}>Save</Text>
                </Pressable>
                <Pressable
                  onPress={handleTestSheet}
                  disabled={testingSheet}
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                >
                  {testingSheet ? (
                    <ActivityIndicator size="small" color={Palette.cream} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Test Connection</Text>
                  )}
                </Pressable>
              </View>

              {sheetStatus ? (
                <View
                  style={[
                    styles.statusBox,
                    { backgroundColor: sheetStatus.ok ? Palette.sageBg : Palette.crimsonBg },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      { color: sheetStatus.ok ? Palette.sage : Palette.crimson },
                    ]}
                  >
                    {sheetStatus.text}
                  </Text>
                </View>
              ) : null}

              {pendingCount > 0 && (
                <Pressable
                  onPress={onSyncPending}
                  disabled={syncingPending}
                  style={[styles.syncQueueBtn, syncingPending && { opacity: 0.7 }]}
                >
                  <Ionicons name="cloud-upload-outline" size={16} color={Palette.cream} />
                  <Text style={styles.syncQueueText}>
                    {syncingPending ? 'Syncingâ€¦' : `Sync ${pendingCount} Pending Entries Now`}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>

          <Text style={styles.sectionHeader}>ANDROID SENSORS</Text>
          <View style={styles.groupCard}>
            <View style={styles.paddedBlock}>
              <Text style={styles.rowTitle}>Google Fit Steps (Health Connect)</Text>
              <Text style={[styles.rowSub, { marginTop: 3 }]}>{hcStatus}</Text>
              <View style={styles.btnRow}>
                <Pressable
                  onPress={handleTestHealthConnect}
                  disabled={testingHc}
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                >
                  {testingHc ? (
                    <ActivityIndicator size="small" color={Palette.cream} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Sync Steps</Text>
                  )}
                </Pressable>
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    const opened = openHealthConnectSettingsSafe();
                    if (!opened) {
                      Alert.alert(
                        'Health Connect',
                        'Open Android Settings â†’ Health Connect to manage permissions.'
                      );
                    }
                  }}
                  style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.secondaryBtnText}>HC Settings</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.insetDivider} />

            <View style={styles.paddedBlock}>
              <Text style={styles.rowTitle}>Phone Screen Time (Usage Access)</Text>
              <Text style={[styles.rowSub, { marginTop: 3 }]}>{stStatus}</Text>
              <View style={styles.btnRow}>
                <Pressable
                  onPress={handleTestScreenTime}
                  disabled={testingSt}
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                >
                  {testingSt ? (
                    <ActivityIndicator size="small" color={Palette.cream} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Sync Screen Time</Text>
                  )}
                </Pressable>
                <Pressable
                  onPress={async () => {
                    Haptics.selectionAsync().catch(() => {});
                    const opened = await openUsageAccessSettingsSafe();
                    if (!opened) {
                      Alert.alert(
                        'Android Usage Access',
                        'Open Android Settings â†’ Apps â†’ Special app access â†’ Usage access â†’ enable Cadence.'
                      );
                    }
                  }}
                  style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.secondaryBtnText}>Usage Settings</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ============================================================================
  // SUBPAGE 7: DIAGNOSTICS & TESTS
  // ============================================================================
  if (activePage === 'diagnostics') {
    return (
      <View style={styles.container}>
        {renderSubpageBar(PAGE_TITLES.diagnostics)}
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Text style={styles.sectionHeader}>LIVE PREVIEWS & TESTS</Text>
          <View style={styles.groupCard}>
            <SettingsNavRow
              icon="notifications-outline"
              label="Test Morning Reminder (3s)"
              value="Notify"
              onPress={() => handleTestNotification('morning')}
            />
            <View style={styles.rowDivider} />
            <SettingsNavRow
              icon="moon-outline"
              label="Test Evening Reminder (3s)"
              value="Notify"
              onPress={() => handleTestNotification('evening')}
            />
            <View style={styles.rowDivider} />
            <SettingsNavRow
              icon="flame-outline"
              label="Test Un-Swipeable Shame Ping"
              value="Android"
              onPress={handleTestEnforcerPing}
            />
            <View style={styles.rowDivider} />
            <SettingsNavRow
              icon="call-outline"
              label="Preview Morning Incoming Call (5s)"
              value={friendName}
              onPress={() => handlePreviewCall('morning')}
            />
            <View style={styles.rowDivider} />
            <SettingsNavRow
              icon="call-outline"
              label="Preview Evening Incoming Call (5s)"
              value={friendName}
              onPress={() => handlePreviewCall('evening')}
            />
            <View style={styles.rowDivider} />
            <SettingsNavRow
              icon="sunny-outline"
              label="Preview Wake-Check Overlay"
              value="Modal"
              onPress={() => onPreviewWakeCheck?.()}
            />
            <View style={styles.rowDivider} />
            <SettingsNavRow
              icon="shield-half-outline"
              label="Preview App Blocker Shield"
              value="Strict"
              onPress={() => onPreviewShield?.('Discord', true)}
            />
            <View style={styles.rowDivider} />
            <SettingsNavRow
              icon="chatbubble-ellipses-outline"
              label={`Simulate Morning Ping â†’ ${friendName}`}
              value="Chat"
              onPress={() => onSimulateNotificationToFriend('morning')}
            />
            <View style={styles.rowDivider} />
            <SettingsNavRow
              icon="chatbubble-ellipses-outline"
              label={`Simulate Evening Ping â†’ ${friendName}`}
              value="Chat"
              onPress={() => onSimulateNotificationToFriend('evening')}
            />
          </View>
        </ScrollView>
      </View>
    );
  }

  // ============================================================================
  // ROOT SETTINGS SCREEN (Apple Settings / Linear / Things 3 Inset-Grouped)
  // ============================================================================
  const initials = (settings.userName || 'R').trim().charAt(0).toUpperCase();

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'web' ? undefined : 'padding'}
      keyboardVerticalOffset={Platform.OS === 'android' ? insets.top : 0}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Global Settings Search Bar */}
        <View style={styles.searchWrap}>
          <Ionicons name="search" size={16} color={Palette.inkMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search reminders, locks, targets, AIâ€¦"
            placeholderTextColor={Palette.inkMuted}
            style={styles.searchInput}
            returnKeyType="search"
          />
          {searchQuery.length > 0 && (
            <Pressable onPress={() => setSearchQuery('')} hitSlop={HIT_SLOP.sm}>
              <Ionicons name="close-circle" size={17} color={Palette.inkMuted} />
            </Pressable>
          )}
        </View>

        {searchQuery.trim().length > 0 ? (
          <View>
            <Text style={styles.sectionHeader}>
              MATCHING SETTINGS ({searchResults.length})
            </Text>
            {searchResults.length > 0 ? (
              <View style={styles.groupCard}>
                {searchResults.map((item, idx) => (
                  <React.Fragment key={item.id}>
                    {idx > 0 && <View style={styles.rowDivider} />}
                    <Pressable
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setSearchQuery('');
                        if (item.targetPage === 'permissions') {
                          onOpenPermissions?.();
                        } else if (item.targetPage === 'darkMode') {
                          onUpdateSettings({ ...settings, darkMode: !settings.darkMode });
                        } else {
                          setPage(item.targetPage);
                        }
                      }}
                      style={({ pressed }) => [
                        styles.navRow,
                        pressed && { backgroundColor: Palette.surfaceAlt },
                      ]}
                    >
                      <View style={styles.iconBadge}>
                        <Ionicons name={item.icon} size={17} color={Palette.tealMid} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.navLabel} numberOfLines={1}>
                          {item.title}
                        </Text>
                        <Text style={styles.navSub} numberOfLines={1}>
                          {item.category} Â· {item.subtitle}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={15} color={Palette.inkMuted} />
                    </Pressable>
                  </React.Fragment>
                ))}
              </View>
            ) : (
              <View style={styles.emptySearch}>
                <Ionicons name="search-outline" size={26} color={Palette.inkMuted} />
                <Text style={styles.emptySearchText}>
                  No settings match â€œ{searchQuery.trim()}â€
                </Text>
              </View>
            )}
          </View>
        ) : (
          <>
            {/* Profile & System Guard Status Card */}
            <Pressable
              onPress={() => setPage('ai')}
              style={({ pressed }) => [styles.profileCard, pressed && { opacity: 0.92 }]}
            >
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarText}>{initials}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.profileName} numberOfLines={1}>
                  {settings.userName || 'Rishi'}
                </Text>
                <Text style={styles.profileMeta} numberOfLines={1}>
                  Coach {friendName} Â· {activeModelLabel}
                </Text>
              </View>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  Haptics.selectionAsync().catch(() => {});
                  onOpenPermissions?.();
                }}
                hitSlop={HIT_SLOP.sm}
                style={[
                  styles.healthPill,
                  { backgroundColor: permsReady ? Palette.sageBg : Palette.amberBg },
                ]}
              >
                <View
                  style={[
                    styles.healthDot,
                    { backgroundColor: permsReady ? Palette.sage : Palette.amber },
                  ]}
                />
                <Text
                  style={[
                    styles.healthPillText,
                    { color: permsReady ? Palette.sage : Palette.amber },
                  ]}
                >
                  {permsReady ? 'Guard On' : permsValue}
                </Text>
              </Pressable>
            </Pressable>

            {/* GROUP 1: DISCIPLINE & ACCOUNTABILITY */}
            <Text style={styles.sectionHeader}>DISCIPLINE & ROUTINE</Text>
            <View style={styles.groupCard}>
              <SettingsNavRow
                icon="notifications-outline"
                label="Reminders & Calls"
                value={remindersValue}
                onPress={() => setPage('reminders')}
              />
              <View style={styles.rowDivider} />
              <SettingsNavRow
                icon="shield-outline"
                label="Enforcement & Proof"
                value={enforcementValue}
                onPress={() => setPage('enforcement')}
              />
              <View style={styles.rowDivider} />
              <SettingsNavRow
                icon="repeat-outline"
                label="Daily Loop & Tone"
                value={loopValue}
                onPress={() => setPage('loop')}
              />
            </View>

            {/* GROUP 2: INTELLIGENCE & TARGETS */}
            <Text style={styles.sectionHeader}>AI & TARGETS</Text>
            <View style={styles.groupCard}>
              <SettingsNavRow
                icon="sparkles-outline"
                label="AI Coach & Voice"
                value={activeModelLabel.replace('Gemini ', 'G')}
                onPress={() => setPage('ai')}
              />
              <View style={styles.rowDivider} />
              <SettingsNavRow
                icon="options-outline"
                label="2027 Targets"
                value={targetsValue}
                onPress={() => setPage('targets')}
              />
              <View style={styles.rowDivider} />
              <SettingsNavRow
                icon="cloud-done-outline"
                label="Google Sheets & Sensors"
                value={sheetsValue}
                valueAccent={pendingCount > 0 ? Palette.terracotta : undefined}
                onPress={() => setPage('integrations')}
              />
            </View>

            {/* GROUP 3: SYSTEM & APPEARANCE */}
            <Text style={styles.sectionHeader}>SYSTEM</Text>
            <View style={styles.groupCard}>
              <View style={styles.navRow}>
                <View style={styles.iconBadge}>
                  <Ionicons name="contrast-outline" size={17} color={Palette.tealMid} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.navLabel}>Dark Mode</Text>
                </View>
                <Switch
                  value={Boolean(settings.darkMode)}
                  onValueChange={(v) => {
                    Haptics.selectionAsync().catch(() => {});
                    onUpdateSettings({ ...settings, darkMode: v });
                  }}
                  trackColor={{ false: Palette.sand, true: Palette.teal }}
                  thumbColor={Palette.cream}
                />
              </View>
              {onOpenPermissions && (
                <>
                  <View style={styles.rowDivider} />
                  <SettingsNavRow
                    icon="shield-checkmark-outline"
                    label="Android Permissions"
                    value={permsValue}
                    valueAccent={!permsReady ? Palette.amber : Palette.sage}
                    onPress={onOpenPermissions}
                  />
                </>
              )}
              <View style={styles.rowDivider} />
              <SettingsNavRow
                icon="flask-outline"
                label="Diagnostics & Tests"
                value="Previews"
                onPress={() => setPage('diagnostics')}
              />
            </View>

            <Text style={styles.versionFooter}>
              Cadence v2.13.0 Â· Personal Discipline OS
            </Text>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

interface SettingsNavRowProps {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value?: string;
  valueAccent?: string;
  onPress: () => void;
}

const SettingsNavRow: React.FC<SettingsNavRowProps> = ({
  icon,
  label,
  value,
  valueAccent,
  onPress,
}) => (
  <Pressable
    onPress={onPress}
    style={({ pressed }) => [styles.navRow, pressed && { backgroundColor: Palette.surfaceAlt }]}
  >
    <View style={styles.iconBadge}>
      <Ionicons name={icon} size={17} color={Palette.tealMid} />
    </View>
    <Text style={[styles.navLabel, { flex: 1 }]} numberOfLines={1}>
      {label}
    </Text>
    {value ? (
      <Text
        style={[styles.navValue, valueAccent ? { color: valueAccent } : null]}
        numberOfLines={1}
      >
        {value}
      </Text>
    ) : null}
    <Ionicons name="chevron-forward" size={15} color={Palette.inkMuted} />
  </Pressable>
);

const styles = createDynamicStyles(() =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: Palette.cream,
    },
    content: {
      padding: 16,
      paddingBottom: 42,
    },
    subBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderBottomWidth: 1,
      borderBottomColor: Palette.borderHairline,
      backgroundColor: Palette.cream,
    },
    subBackBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      minWidth: 72,
    },
    subBackText: {
      fontSize: 15,
      fontWeight: '700',
      color: Palette.teal,
    },
    subBarTitle: {
      flex: 1,
      textAlign: 'center',
      fontSize: 15.5,
      fontWeight: '800',
      color: Palette.teal,
      letterSpacing: -0.2,
    },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      backgroundColor: Palette.surface,
      borderRadius: Radius.lg,
      paddingHorizontal: 13,
      paddingVertical: 10,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      marginBottom: 14,
      ...Shadows.pill,
    },
    searchInput: {
      flex: 1,
      fontSize: 14.5,
      color: Palette.ink,
      paddingVertical: 0,
      ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : {}),
    },
    profileCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: Palette.surface,
      borderRadius: Radius.xl,
      padding: 14,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      marginBottom: 8,
      ...Shadows.card,
    },
    avatarCircle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: Palette.teal,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: {
      fontSize: 18,
      fontWeight: '900',
      color: Palette.cream,
    },
    profileName: {
      fontSize: 16.5,
      fontWeight: '800',
      color: Palette.teal,
      letterSpacing: -0.25,
    },
    profileMeta: {
      fontSize: 12,
      fontWeight: '600',
      color: Palette.inkMuted,
      marginTop: 1.5,
    },
    healthPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: Radius.pill,
    },
    healthDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    healthPillText: {
      fontSize: 11,
      fontWeight: '800',
    },
    sectionHeader: {
      fontSize: 10.5,
      fontWeight: '800',
      letterSpacing: 1.1,
      color: Palette.tealMuted,
      marginTop: 14,
      marginBottom: 7,
      marginLeft: 6,
    },
    groupCard: {
      backgroundColor: Palette.surface,
      borderRadius: Radius.xl,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      overflow: 'hidden',
      ...Shadows.card,
    },
    groupFootnote: {
      fontSize: 11.5,
      color: Palette.inkMuted,
      lineHeight: 16.5,
      marginTop: 7,
      marginHorizontal: 6,
    },
    navRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 13,
      paddingHorizontal: 14,
    },
    iconBadge: {
      width: 32,
      height: 32,
      borderRadius: 8,
      backgroundColor: Palette.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    navLabel: {
      fontSize: 14.5,
      fontWeight: '700',
      color: Palette.ink,
      letterSpacing: -0.15,
    },
    navSub: {
      fontSize: 11.5,
      color: Palette.inkMuted,
      marginTop: 1,
    },
    navValue: {
      fontSize: 12.5,
      fontWeight: '600',
      color: Palette.inkMuted,
      maxWidth: 135,
      ...Type.tabular,
    },
    rowDivider: {
      height: 1,
      backgroundColor: Palette.borderHairline,
      marginLeft: 58,
    },
    insetDivider: {
      height: 1,
      backgroundColor: Palette.borderHairline,
      marginLeft: 14,
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 12,
      paddingHorizontal: 14,
    },
    checkListRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 13,
      paddingHorizontal: 14,
    },
    paddedBlock: {
      paddingHorizontal: 14,
      paddingVertical: 13,
    },
    pillBlock: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 7,
      paddingHorizontal: 14,
      paddingBottom: 13,
    },
    pillBlockTight: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 7,
    },
    microLabel: {
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.9,
      color: Palette.tealMuted,
      marginBottom: 7,
    },
    segmentedRow: {
      flexDirection: 'row',
      backgroundColor: Palette.surfaceAlt,
      borderRadius: Radius.md,
      padding: 3,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      gap: 3,
    },
    segBtn: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: Radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segBtnActive: {
      backgroundColor: Palette.teal,
    },
    segText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: Palette.inkSecondary,
      ...Type.tabular,
    },
    segTextActive: {
      color: Palette.cream,
      fontWeight: '800',
    },
    chip: {
      paddingVertical: 7,
      paddingHorizontal: 11,
      borderRadius: Radius.pill,
      backgroundColor: Palette.surfaceAlt,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
    },
    chipActive: {
      backgroundColor: Palette.teal,
      borderColor: Palette.teal,
    },
    chipText: {
      fontSize: 12,
      fontWeight: '700',
      color: Palette.ink,
      ...Type.tabular,
    },
    chipTextActive: {
      color: Palette.cream,
    },
    rowTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: Palette.ink,
    },
    rowSub: {
      fontSize: 11.5,
      color: Palette.inkMuted,
      marginTop: 2,
      lineHeight: 16,
    },
    inlineLinkBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 12,
      paddingVertical: 9,
      paddingHorizontal: 12,
      borderRadius: Radius.md,
      backgroundColor: Palette.surfaceAlt,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      alignSelf: 'flex-start',
    },
    inlineLinkText: {
      fontSize: 12,
      fontWeight: '700',
      color: Palette.teal,
    },
    toneRow: {
      flexDirection: 'row',
      gap: 10,
    },
    toneCard: {
      flex: 1,
      backgroundColor: Palette.surface,
      borderRadius: Radius.xl,
      padding: 14,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      gap: 6,
      ...Shadows.card,
    },
    toneCardActive: {
      backgroundColor: Palette.teal,
      borderColor: Palette.teal,
    },
    toneIconBox: {
      width: 34,
      height: 34,
      borderRadius: 9,
      backgroundColor: Palette.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    toneIconBoxActive: {
      backgroundColor: Palette.cream,
    },
    toneTitle: {
      fontSize: 14.5,
      fontWeight: '800',
      color: Palette.teal,
    },
    toneSub: {
      fontSize: 11.5,
      color: Palette.inkSecondary,
      lineHeight: 16,
    },
    input: {
      backgroundColor: Palette.surfaceAlt,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 13.5,
      color: Palette.ink,
    },
    btnRow: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 12,
    },
    primaryBtn: {
      flex: 1,
      minWidth: 0,
      backgroundColor: Palette.teal,
      paddingVertical: 11,
      paddingHorizontal: 10,
      borderRadius: Radius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryBtnText: {
      fontSize: 12.5,
      fontWeight: '800',
      color: Palette.cream,
      textAlign: 'center',
    },
    secondaryBtn: {
      flex: 1,
      minWidth: 0,
      backgroundColor: Palette.surfaceAlt,
      paddingVertical: 11,
      paddingHorizontal: 10,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      alignItems: 'center',
      justifyContent: 'center',
    },
    secondaryBtnText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: Palette.teal,
      textAlign: 'center',
    },
    statusBox: {
      marginTop: 10,
      padding: 10,
      borderRadius: Radius.md,
    },
    statusText: {
      fontSize: 12,
      fontWeight: '700',
    },
    syncQueueBtn: {
      marginTop: 10,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: Palette.terracotta,
      paddingVertical: 11,
      borderRadius: Radius.md,
    },
    syncQueueText: {
      fontSize: 13,
      fontWeight: '800',
      color: Palette.cream,
    },
    targetRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      paddingHorizontal: 14,
      gap: 10,
    },
    targetVal: {
      fontSize: 13.5,
      fontWeight: '800',
      color: Palette.terracottaDark,
      ...Type.tabular,
    },
    miniStepper: {
      flexDirection: 'row',
      gap: 6,
    },
    miniBtn: {
      width: 32,
      height: 32,
      borderRadius: Radius.sm,
      backgroundColor: Palette.surfaceAlt,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      alignItems: 'center',
      justifyContent: 'center',
    },
    miniBtnPos: {
      backgroundColor: Palette.teal,
      borderColor: Palette.teal,
    },
    emptySearch: {
      backgroundColor: Palette.surface,
      borderRadius: Radius.xl,
      padding: 28,
      alignItems: 'center',
      gap: 8,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
    },
    emptySearchText: {
      fontSize: 13,
      fontWeight: '600',
      color: Palette.inkMuted,
    },
    versionFooter: {
      fontSize: 11.5,
      fontWeight: '600',
      color: Palette.inkMuted,
      textAlign: 'center',
      marginTop: 22,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingRight: 4,
    },
    addCustomLink: {
      fontSize: 12,
      fontWeight: '800',
      color: Palette.terracotta,
      marginTop: 8,
    },
    customRemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      paddingHorizontal: 14,
      gap: 6,
    },
    remTimeBadge: {
      backgroundColor: Palette.tealSoft,
      paddingVertical: 2,
      paddingHorizontal: 7,
      borderRadius: Radius.pill,
    },
    remTimeBadgeText: {
      fontSize: 10.5,
      fontWeight: '800',
      color: Palette.teal,
      ...Type.tabular,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.56)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 20,
    },
    modalCard: {
      width: '100%',
      maxWidth: 400,
      maxHeight: '85%',
      backgroundColor: Palette.cream,
      borderRadius: Radius.xl,
      padding: 18,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
    },
    modalHeading: {
      fontSize: 17,
      fontWeight: '800',
      color: Palette.teal,
      marginBottom: 12,
    },
    timeInputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    timeNumInput: {
      width: 58,
      backgroundColor: Palette.surface,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      paddingVertical: 10,
      textAlign: 'center',
      fontSize: 18,
      fontWeight: '800',
      color: Palette.ink,
      ...Type.tabular,
    },
    timeColon: {
      fontSize: 20,
      fontWeight: '900',
      color: Palette.teal,
    },
    ampmWrap: {
      flexDirection: 'row',
      backgroundColor: Palette.surfaceAlt,
      borderRadius: Radius.md,
      padding: 3,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      marginLeft: 'auto',
    },
    ampmBtn: {
      paddingVertical: 8,
      paddingHorizontal: 14,
      borderRadius: Radius.sm,
    },
    ampmBtnActive: {
      backgroundColor: Palette.teal,
    },
    ampmText: {
      fontSize: 13,
      fontWeight: '800',
      color: Palette.inkSecondary,
    },
    ampmTextActive: {
      color: Palette.cream,
    },
    daysRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: 6,
    },
    dayDot: {
      flex: 1,
      height: 36,
      borderRadius: 18,
      backgroundColor: Palette.surface,
      borderWidth: 1,
      borderColor: Palette.borderHairline,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dayDotActive: {
      backgroundColor: Palette.teal,
      borderColor: Palette.teal,
    },
    dayDotText: {
      fontSize: 12,
      fontWeight: '800',
      color: Palette.inkSecondary,
    },
    dayDotTextActive: {
      color: Palette.cream,
    },
    pressed: {
      transform: [{ scale: 0.98 }],
      opacity: 0.9,
    },
  })
);
