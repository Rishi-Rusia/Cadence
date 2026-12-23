export type WorkoutOption =
  | 'Rest'
  | 'Push'
  | 'Pull'
  | 'Legs'
  | 'Upper'
  | 'Lower'
  | 'Full Body'
  | 'Cardio';

export type DayTypeOption =
  | 'On Plan'
  | 'Maintenance'
  | 'Slightly Off'
  | 'Fast'
  | 'Social / Outing'
  | 'Binge';

export type FinasterideOption = 'Yes' | 'No';

export type TriggerOption =
  | 'On Track'
  | 'Stress'
  | 'Low Mood / Lonely'
  | 'Under-ate Earlier'
  | 'Poor Sleep / Tired'
  | 'Social / Outing'
  | 'Craving / Impulse';

export type CheckInMode = 'morning' | 'evening' | 'full';

export type SyncStatus = 'synced' | 'pending' | 'error' | 'local';

export interface DailyEntry {
  date: string; // YYYY-MM-DD
  weight?: number | null;
  steps?: number | null;
  workout?: WorkoutOption | null;
  calories?: number | null;
  protein?: number | null;
  dayType?: DayTypeOption | null;
  finasteride?: FinasterideOption | null;
  sleep?: number | null;
  trigger?: TriggerOption | null;
  notes?: string | null;
  wakeUpTime?: string | null; // e.g. "7:15 AM"
  screenTime?: number | null; // hours rounded to 1 decimal, e.g. 2.8 (auto-fetched on Android)
  goalsDone?: string | null;  // e.g. "3/4"
  goalScore?: number | null;  // 0..100 percentage
  daySummary?: string | null; // Concise overall summary of how the day went (Col S)
  shower?: boolean | null;    // Daily shower completed (Col T)
  showerAt?: string | null;   // e.g. "9:18 AM"
  roomReset?: boolean | null; // 5-min evening room reset completed (Col U)
  focusHours?: number | null; // Focused deep-work hours logged today (Col V)
  studyMinutes?: number | null; // Exact study minutes logged today (Col W)
  wentToOffice?: boolean | null; // Went to office today (Col X)
  studyLog?: string | null;   // Compact summary of what & how studied today (Col Y)
  loopStatus?: 'full' | 'low_battery' | null;
  morningCompleted?: boolean;
  eveningCompleted?: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt?: string;
  lastError?: string;
  updatedAt: string;
}

export type NotificationLaunchMode = 'chat' | 'ai' | 'manual';

export type CoachingTone = 'hard' | 'low_friction';

export type CustomReminderIntensity = 'normal' | 'shame' | 'call';

export interface CustomReminderItem {
  id: string;
  title: string;
  message: string;
  hour: number; // 0..23
  minute: number; // 0..59
  days: number[]; // 0=Sun..6=Sat
  enabled: boolean;
  intensity: CustomReminderIntensity;
  phraseTag?: string | null; // Optional Phrase Bank tag or null for custom message only
}

export const DEFAULT_CUSTOM_REMINDERS: CustomReminderItem[] = [
  {
    id: 'rem-evening-walk-9pm',
    title: 'Start Evening Walk',
    message: 'Lace up and step outside for your evening walk right now. Hit your step target and clear your head.',
    hour: 21,
    minute: 0,
    days: [0, 1, 2, 3, 4, 5, 6],
    enabled: true,
    intensity: 'shame',
    phraseTag: 'Lazy / Excuses',
  },
];

export type DayPhase = 'morning' | 'work' | 'evening';

export interface BlockedAppConfig {
  packageName: string;
  label: string;
  enabled: boolean;
  nightOnly?: boolean;
  dailyLimitMinutes?: number | null;
  strictLock?: boolean; // Hard lock until 12:00 AM — no undo, no 5-min extension
}

export const DEFAULT_BLOCKED_APPS: BlockedAppConfig[] = [
  { packageName: 'com.instagram.android', label: 'Instagram', enabled: true, dailyLimitMinutes: 45, strictLock: false },
  { packageName: 'com.google.android.youtube', label: 'YouTube', enabled: true, dailyLimitMinutes: 60, strictLock: false },
  { packageName: 'com.reddit.frontpage', label: 'Reddit', enabled: true, dailyLimitMinutes: 30, strictLock: false },
  { packageName: 'com.discord', label: 'Discord', enabled: true, nightOnly: true, dailyLimitMinutes: 180, strictLock: true },
  { packageName: 'com.twitter.android', label: 'X / Twitter', enabled: true, dailyLimitMinutes: 30, strictLock: false },
  { packageName: 'com.android.chrome', label: 'Chrome', enabled: false, dailyLimitMinutes: null, strictLock: false },
  { packageName: 'in.swiggy.android', label: 'Swiggy', enabled: false, nightOnly: true, dailyLimitMinutes: null, strictLock: false },
  { packageName: 'com.application.zomato', label: 'Zomato', enabled: false, nightOnly: true, dailyLimitMinutes: null, strictLock: false },
];

export type AiModelId =
  | 'gemini-4-hydrogen'
  | 'gemini-3.8-flash'
  | 'gemini-3.5-flash'
  | 'gemini-4-carbon'
  | 'gemini-4-neon';

export const AI_MODEL_OPTIONS: { id: AiModelId; label: string; tag: string }[] = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', tag: 'Primary' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', tag: 'Fast Free' },
  { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', tag: 'Stable' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', tag: 'Paid' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon', tag: 'Paid' },
];

export interface AppSettings {
  webhookUrl: string;
  secretToken: string;
  geminiApiKey: string;
  aiModel: AiModelId;
  userName: string;
  notificationLaunchMode: NotificationLaunchMode;
  voiceAutoListen: boolean;
  morningReminderEnabled: boolean;
  morningHour: number;
  morningMinute: number;
  eveningReminderEnabled: boolean;
  eveningHour: number;
  eveningMinute: number;
  persistentNagEnabled: boolean;
  nagIntervalMinutes: number;
  nagMaxCount: number;
  missedCallEnabled: boolean;
  missedCallDelayMinutes: number;
  baseMaintenance: number;
  caloriesPerStep: number;
  targetSteps: number;
  targetCalories: number;
  targetProtein: number;
  startingWeight: number;
  goalWeight: number;
  targetScreenTime: number;
  // Daily Loop, Lockdown & Tone Mode
  darkMode?: boolean;
  coachingTone: CoachingTone;
  bedtimeHour: number;
  bedtimeMinute: number;
  bedtimeLockdownEnabled: boolean;
  wakeCheckEnabled: boolean;
  slumpRemindersEnabled: boolean;
  hourlyRealityCheckEnabled?: boolean;
  realityCheckIntervalMinutes?: number; // 15 | 30 | 45 | 60 (default 30)
  customReminders?: CustomReminderItem[];
  pendingTaskRemindersEnabled: boolean;
  pendingTaskReminderHours: number[]; // e.g. [16, 18, 20] -> 4 PM, 6 PM, 8 PM
  laundryIntervalDays: number;
  appBlockerEnabled: boolean;
  morningGateLockEnabled: boolean;
  dailyCapLockEnabled: boolean;
  floatingBubbleMode?: 'all' | 'capped' | 'off';
  blockedApps: BlockedAppConfig[];
  // Military Enforcement & Accountability Controls (all configurable in Settings)
  overdueLockEnabled?: boolean;
  overdueLockScope?: 'blocked' | 'total_phone';
  taskOverdueLockEnabled?: boolean;
  taskLockHour?: number; // 16 | 18 | 20
  repeatCallIntervalMinutes?: number; // 15 | 20 | 25 | 30
  maxCallSnoozes?: number; // 0 | 1 | 2
  strictCallNoDecline?: boolean;
  unswipeableNotificationsEnabled?: boolean;
  strikePenaltyThreshold?: number; // 2 | 3 | 5
  // Proof-of-Work Verification Controls (all configurable in Settings)
  proofCameraHabitsEnabled?: boolean; // Live camera + Gemini Vision for Bed / Shower / Clothes / Room
  proofCameraScaleRequired?: boolean; // Require scale photo for Weight in Morning Check-In
  proofStepAlarmEnabled?: boolean; // Walk N steps to silence morning check-in alarm
  proofStepAlarmCount?: number; // 25 | 40 | 60
  proofOfficeLocationEnabled?: boolean; // Require Office GPS / Wi-Fi to mark Went to Office
  officeLat?: number | null;
  officeLng?: number | null;
  officeRadiusMeters?: number;
  officeWifiSsid?: string;
  proofTaskOutputEnabled?: boolean; // Require 1-sentence output or laptop photo to complete Must-Do tasks
}

export const DEFAULT_SETTINGS: AppSettings = {
  webhookUrl: 'https://script.google.com/macros/s/AKfycbxbyXDJfyJZY-g2Ha-YCm-0bqBYTfBoI7xJkbtO4IJ0f6XKg0WEgH41e3eJFWG0hSY73w/exec',
  secretToken: 'rishi-fit-2027-9x4k',
  geminiApiKey: process.env.EXPO_PUBLIC_GEMINI_API_KEY ?? '',
  aiModel: 'gemini-4-hydrogen',
  userName: 'Rishi',
  notificationLaunchMode: 'manual',
  voiceAutoListen: true,
  morningReminderEnabled: true,
  morningHour: 9,
  morningMinute: 0,
  eveningReminderEnabled: true,
  eveningHour: 21,
  eveningMinute: 30,
  persistentNagEnabled: true,
  nagIntervalMinutes: 10,
  nagMaxCount: 4,
  missedCallEnabled: true,
  missedCallDelayMinutes: 20,
  baseMaintenance: 2000,
  caloriesPerStep: 0.035,
  targetSteps: 10000,
  targetCalories: 1700,
  targetProtein: 110,
  startingWeight: 80.5,
  goalWeight: 72.0,
  targetScreenTime: 4.0,
  darkMode: false,
  coachingTone: 'hard',
  bedtimeHour: 0,
  bedtimeMinute: 0,
  bedtimeLockdownEnabled: true,
  wakeCheckEnabled: true,
  slumpRemindersEnabled: true,
  hourlyRealityCheckEnabled: true,
  realityCheckIntervalMinutes: 30,
  customReminders: DEFAULT_CUSTOM_REMINDERS,
  pendingTaskRemindersEnabled: true,
  pendingTaskReminderHours: [16, 18, 20],
  laundryIntervalDays: 4,
  appBlockerEnabled: true,
  morningGateLockEnabled: true,
  dailyCapLockEnabled: true,
  floatingBubbleMode: 'all',
  blockedApps: DEFAULT_BLOCKED_APPS,
  overdueLockEnabled: true,
  overdueLockScope: 'blocked',
  taskOverdueLockEnabled: true,
  taskLockHour: 18,
  repeatCallIntervalMinutes: 20,
  maxCallSnoozes: 2,
  strictCallNoDecline: true,
  unswipeableNotificationsEnabled: true,
  strikePenaltyThreshold: 3,
  proofCameraHabitsEnabled: true,
  proofCameraScaleRequired: false,
  proofStepAlarmEnabled: true,
  proofStepAlarmCount: 40,
  proofOfficeLocationEnabled: false,
  officeLat: null,
  officeLng: null,
  officeRadiusMeters: 200,
  officeWifiSsid: '',
  proofTaskOutputEnabled: true,
};

export const WORKOUT_OPTIONS: { value: WorkoutOption; icon: string; subtitle: string }[] = [
  { value: 'Rest', icon: 'cafe-outline', subtitle: 'Recovery' },
  { value: 'Push', icon: 'barbell-outline', subtitle: 'Chest · Shoulders' },
  { value: 'Pull', icon: 'fitness-outline', subtitle: 'Back · Biceps' },
  { value: 'Legs', icon: 'walk-outline', subtitle: 'Quads · Glutes' },
  { value: 'Upper', icon: 'body-outline', subtitle: 'Upper Body' },
  { value: 'Lower', icon: 'footsteps-outline', subtitle: 'Lower Body' },
  { value: 'Full Body', icon: 'flash-outline', subtitle: 'Total Session' },
  { value: 'Cardio', icon: 'heart-outline', subtitle: 'Run · Cycle' },
];

export const DAY_TYPE_OPTIONS: { value: DayTypeOption; icon: string; desc: string }[] = [
  { value: 'On Plan', icon: 'checkmark-circle-outline', desc: 'Hit target deficit cleanly' },
  { value: 'Maintenance', icon: 'scale-outline', desc: 'Ate around maintenance' },
  { value: 'Fast', icon: 'water-outline', desc: 'Light / fasting day' },
  { value: 'Slightly Off', icon: 'trending-up-outline', desc: 'Minor extra snack or meal' },
  { value: 'Social / Outing', icon: 'restaurant-outline', desc: 'Dinner out or celebration' },
  { value: 'Binge', icon: 'flame-outline', desc: 'Unplanned heavy eating' },
];

export const TRIGGER_OPTIONS: { value: TriggerOption; icon: string }[] = [
  { value: 'On Track', icon: 'sparkles-outline' },
  { value: 'Stress', icon: 'thunderstorm-outline' },
  { value: 'Low Mood / Lonely', icon: 'rainy-outline' },
  { value: 'Under-ate Earlier', icon: 'battery-dead-outline' },
  { value: 'Poor Sleep / Tired', icon: 'moon-outline' },
  { value: 'Social / Outing', icon: 'people-outline' },
  { value: 'Craving / Impulse', icon: 'pizza-outline' },
];

export const QUICK_NOTE_TAGS = [
  'Hydrated well',
  'High energy',
  'Great workout',
  'Late dinner',
  'Cravings at night',
  'Ordered in',
  'Travel / Outing',
  'Felt hungry early',
];

export const SLEEP_PRESETS = [5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0];
export const WAKE_UP_PRESETS = [
  '5:30 AM',
  '6:00 AM',
  '6:30 AM',
  '7:00 AM',
  '7:30 AM',
  '8:00 AM',
  '8:30 AM',
  '9:00 AM',
  '9:30 AM',
  '10:00 AM',
];
export const STEP_PRESETS = [3000, 5000, 7500, 10000, 12500, 15000, 20000];
export const CALORIE_PRESETS = [1200, 1500, 1700, 2000, 2300, 2700, 3200, 4000];
export const PROTEIN_PRESETS = [50, 70, 90, 100, 110, 130, 150];

// ============================================================================
// Daily Goals (Morning To-Do Mission System) & Personal Diary
// ============================================================================

export type GoalPriority = 'must' | 'bonus';
export type GoalCategory = 'Work / Study' | 'Fitness' | 'Personal' | 'Habit';

export interface DailyGoalItem {
  id: string;
  date: string; // YYYY-MM-DD (active display date)
  originDate?: string | null; // Original scheduled date (for Day +1/+2 carryover badge)
  carriedOverDays?: number; // Computed days carried forward
  sprintTaskId?: string | null; // Optional link to a TechSprintTask subtask
  durationMinutes?: number | null; // Optional estimated minutes
  title: string;
  priority: GoalPriority;
  category: GoalCategory;
  deadline?: string | null; // e.g. "2:00 PM"
  done: boolean;
  completedAt?: string | null;
  createdAt?: string;
}

export const GOAL_CATEGORY_OPTIONS: { value: GoalCategory; icon: string }[] = [
  { value: 'Work / Study', icon: 'laptop-outline' },
  { value: 'Fitness', icon: 'barbell-outline' },
  { value: 'Personal', icon: 'person-outline' },
  { value: 'Habit', icon: 'repeat-outline' },
];

export const GOAL_DEADLINE_PRESETS: string[] = [
  '10:00 AM',
  '12:00 PM',
  '2:00 PM',
  '5:00 PM',
  '8:00 PM',
  '10:00 PM',
];

export type DiaryMood =
  | 'Locked In'
  | 'Fired Up'
  | 'Calm'
  | 'Grateful'
  | 'Reflective'
  | 'Stressed'
  | 'Low';

export interface DiaryEntry {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // e.g. "9:15 PM"
  mood: DiaryMood;
  title: string;
  body: string;
  shareWithSam: boolean;
  syncToSheet: boolean;
  updatedAt: string;
}

export const DIARY_MOOD_OPTIONS: { value: DiaryMood; icon: string }[] = [
  { value: 'Locked In', icon: 'flash-outline' },
  { value: 'Fired Up', icon: 'flame-outline' },
  { value: 'Calm', icon: 'leaf-outline' },
  { value: 'Grateful', icon: 'sunny-outline' },
  { value: 'Reflective', icon: 'journal-outline' },
  { value: 'Stressed', icon: 'thunderstorm-outline' },
  { value: 'Low', icon: 'rainy-outline' },
];

// ============================================================================
// Daily Loop: Morning Launchpad, Room Reset, Laundry, Wake-Check & Tech Sprint
// ============================================================================

export interface MorningLaunchpadState {
  date: string; // YYYY-MM-DD
  brushShower: boolean;
  freshClothes: boolean;
  makeBed: boolean;
  leftForOffice: boolean;
  lowBatteryMode: boolean;
  lowBatteryRinse: boolean;
  lowBatteryWeight: boolean;
  showerStartedAt?: number | null;
  completedAt?: string | null;
}

export interface RoomResetState {
  date: string; // YYYY-MM-DD
  trash: boolean;
  hamper: boolean;
  deskClear: boolean;
  completedAt?: string | null;
}

export interface LaundryState {
  lastWashedDate: string | null; // YYYY-MM-DD
  machineStartedAt: number | null; // epoch ms while washer is running
  cycleMinutes: number; // default 75
  historyDates: string[];
}

export interface WakeCheckState {
  date: string;
  step1Confirmed: boolean; // T+10m
  step2Confirmed: boolean; // T+25m
}

export interface DailyLoopState {
  launchpad: MorningLaunchpadState;
  roomReset: RoomResetState;
  laundry: LaundryState;
  wakeCheck: WakeCheckState;
}

export type StudyMode = 'Coding' | 'Video' | 'Docs' | 'Practice' | 'Revision';

export const STUDY_MODE_OPTIONS: { value: StudyMode; icon: string }[] = [
  { value: 'Coding', icon: 'code-slash-outline' },
  { value: 'Video', icon: 'play-circle-outline' },
  { value: 'Docs', icon: 'document-text-outline' },
  { value: 'Practice', icon: 'barbell-outline' },
  { value: 'Revision', icon: 'repeat-outline' },
];

export type StudyTreeSpecies = 'oak' | 'pine' | 'cedar' | 'bonsai';

export interface StudySessionRecord {
  id: string;
  date: string; // YYYY-MM-DD
  startedAt: number;
  completedAt: number;
  minutes: number;
  plannedMinutes?: number;
  topic: string;
  mode: StudyMode;
  strict?: boolean;
  status?: 'completed' | 'aborted';
  treeSpecies?: StudyTreeSpecies;
}

export interface TechSprintTask {
  id: string;
  dayNumber: number;
  date: string; // YYYY-MM-DD
  topic?: string | null; // Optional day topic header
  title: string;
  durationMinutes: number;
  done: boolean;
  completedAt?: string | null;
}

export interface TechSprint {
  id: string;
  title: string;
  startDate: string; // YYYY-MM-DD
  totalDays: number;
  tasks: TechSprintTask[];
  createdAt: string;
}

export interface FocusSessionState {
  active: boolean;
  paused: boolean;
  presetMinutes: number; // e.g. 25 | 45 | 60 | 90 or custom
  totalSeconds: number;
  remainingSeconds: number;
  startedAt: number | null;
  endAt: number | null; // epoch ms when running (survives screen-off & app restart)
  label: string;
  mode: StudyMode;
  strict: boolean;
  treeSpecies?: StudyTreeSpecies;
}
