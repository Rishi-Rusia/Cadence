import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { DayTypeColors, Palette, Radius, Shadows, createDynamicStyles } from '../theme/colors';
import {
  AppSettings,
  CALORIE_PRESETS,
  CheckInMode,
  DAY_TYPE_OPTIONS,
  DailyEntry,
  DailyGoalItem,
  DayTypeOption,
  FinasterideOption,
  GOAL_DEADLINE_PRESETS,
  GoalCategory,
  GoalPriority,
  PROTEIN_PRESETS,
  QUICK_NOTE_TAGS,
  SLEEP_PRESETS,
  STEP_PRESETS,
  TRIGGER_OPTIONS,
  TriggerOption,
  WORKOUT_OPTIONS,
  WorkoutOption,
} from '../types/fitness';
import { StepperCard } from '../components/StepperCard';
import { TactileChip } from '../components/TactileChip';
import { WakeUpTimePicker } from '../components/WakeUpTimePicker';
import { formatReadableDate, getLocalDateKey } from '../services/storage';
import { fetchTodayStepsFromHealthConnect } from '../services/healthConnect';
import { formatHoursAsHM } from '../services/screenTime';
import { captureLivePhotoSafe, verifyPhotoWithGemini } from '../services/proofOfWork';

interface CheckInModalProps {
  visible: boolean;
  mode: CheckInMode;
  dateKey: string;
  initialEntry?: DailyEntry;
  lastKnownWeight: number;
  liveGoogleFitSteps?: number | null;
  liveScreenTimeHours?: number | null;
  screenTimeConnected?: boolean;
  settings: AppSettings;
  goalsForDate?: DailyGoalItem[];
  onQuickAddGoal?: (params: {
    date: string;
    title: string;
    priority: GoalPriority;
    category: GoalCategory;
    deadline: string | null;
  }) => Promise<void>;
  onDeleteGoal?: (goalId: string) => Promise<void>;
  onClose: () => void;
  onRefreshScreenTime?: () => void;
  onComplete: (
    dateKey: string,
    mode: CheckInMode,
    patch: Partial<DailyEntry>,
    fieldsToSync: (keyof DailyEntry)[]
  ) => Promise<{ synced: boolean; message: string }>;
}

type StepKey =
  | 'wakeUp'
  | 'weight'
  | 'finasteride'
  | 'sleep'
  | 'todayGoals'
  | 'steps'
  | 'workout'
  | 'nutrition'
  | 'dayType'
  | 'mood';

const STEP_LISTS: Record<CheckInMode, StepKey[]> = {
  morning: ['wakeUp', 'weight', 'finasteride', 'sleep', 'todayGoals'],
  evening: ['steps', 'workout', 'nutrition', 'dayType', 'mood'],
  full: ['wakeUp', 'weight', 'finasteride', 'sleep', 'steps', 'workout', 'nutrition', 'dayType', 'mood'],
};

const STEP_META: Record<StepKey, { title: string; subtitle: string; icon: keyof typeof Ionicons.glyphMap }> = {
  wakeUp: {
    title: 'Wake-Up Time',
    subtitle: 'Tap “I Just Woke Up”, pick a preset, or type your exact time.',
    icon: 'alarm-outline',
  },
  weight: {
    title: 'Morning Weight',
    subtitle: 'Tap to adjust from your last weigh-in, or skip.',
    icon: 'scale-outline',
  },
  finasteride: {
    title: 'Daily Finasteride',
    subtitle: 'One tap to keep your adherence streak alive.',
    icon: 'medkit-outline',
  },
  sleep: {
    title: 'Last Night’s Sleep',
    subtitle: 'Poor sleep strongly predicts evening cravings.',
    icon: 'moon-outline',
  },
  todayGoals: {
    title: 'Today’s To-Do List',
    subtitle: 'Add a couple things to get done today with an optional deadline (or skip).',
    icon: 'checkbox-outline',
  },
  steps: {
    title: 'Today’s Steps',
    subtitle: 'Pull automatically from Health Connect or tap a preset.',
    icon: 'footsteps-outline',
  },
  workout: {
    title: 'Workout Session',
    subtitle: 'Tap what you trained today.',
    icon: 'barbell-outline',
  },
  nutrition: {
    title: 'Calories & Protein',
    subtitle: 'Tap closest presets and fine-tune with +/- buttons.',
    icon: 'nutrition-outline',
  },
  dayType: {
    title: 'How Did Diet Go?',
    subtitle: 'Automatically color-codes your 2027 Google Sheet.',
    icon: 'ribbon-outline',
  },
  mood: {
    title: 'Trigger & Quick Tags',
    subtitle: 'Spot patterns without typing a journal.',
    icon: 'sparkles-outline',
  },
};

export const CheckInModal: React.FC<CheckInModalProps> = ({
  visible,
  mode,
  dateKey,
  initialEntry,
  lastKnownWeight,
  liveGoogleFitSteps = null,
  liveScreenTimeHours = null,
  screenTimeConnected = false,
  settings,
  goalsForDate = [],
  onQuickAddGoal,
  onDeleteGoal,
  onClose,
  onRefreshScreenTime,
  onComplete,
}) => {
  const insets = useSafeAreaInsets();
  const steps = STEP_LISTS[mode];
  const [stepIndex, setStepIndex] = useState(0);
  const [goalDraft, setGoalDraft] = useState('');
  const [goalDeadlineDraft, setGoalDeadlineDraft] = useState<string | null>(null);
  const [stepWarning, setStepWarning] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [doneBanner, setDoneBanner] = useState<{ synced: boolean; message: string } | null>(null);

  // Draft values
  const [wakeUpTime, setWakeUpTime] = useState<string | null>(null);
  const [weight, setWeight] = useState<number | null>(null);
  const [finasteride, setFinasteride] = useState<FinasterideOption | null>(null);
  const [showered, setShowered] = useState<boolean | null>(null);
  const [sleep, setSleep] = useState<number | null>(null);
  const [stepsCount, setStepsCount] = useState<number | null>(null);
  const [workout, setWorkout] = useState<WorkoutOption | null>(null);
  const [calories, setCalories] = useState<number | null>(null);
  const [protein, setProtein] = useState<number | null>(null);
  const [dayType, setDayType] = useState<DayTypeOption | null>(null);
  const [trigger, setTrigger] = useState<TriggerOption | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [customNote, setCustomNote] = useState('');

  // Health Connect UI feedback
  const [hcLoading, setHcLoading] = useState(false);
  const [hcHint, setHcHint] = useState<string | null>(null);
  const [scaleScanning, setScaleScanning] = useState(false);
  const [scaleVerified, setScaleVerified] = useState(false);
  const [scaleHint, setScaleHint] = useState<string | null>(null);

  // Track open transitions so saving mid-modal NEVER resets the form back to step 0
  const wasVisibleRef = useRef(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  // Flowy animation values
  const stepOpacity = useRef(new Animated.Value(1)).current;
  const stepTranslateX = useRef(new Animated.Value(0)).current;
  const stepScale = useRef(new Animated.Value(1)).current;
  const iconBounce = useRef(new Animated.Value(1)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;

  // Saving pulse & Done celebration animations
  const savingFade = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const doneScale = useRef(new Animated.Value(0.6)).current;
  const doneOpacity = useRef(new Animated.Value(0)).current;
  const doneSlideY = useRef(new Animated.Value(22)).current;

  const animateStepEntrance = (direction: 1 | -1) => {
    stepOpacity.setValue(0);
    stepTranslateX.setValue(direction * 34);
    stepScale.setValue(0.97);
    iconBounce.setValue(0.75);

    Animated.parallel([
      Animated.timing(stepOpacity, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(stepTranslateX, {
        toValue: 0,
        tension: 75,
        friction: 11,
        useNativeDriver: true,
      }),
      Animated.spring(stepScale, {
        toValue: 1,
        tension: 80,
        friction: 11,
        useNativeDriver: true,
      }),
      Animated.spring(iconBounce, {
        toValue: 1,
        tension: 120,
        friction: 8,
        useNativeDriver: true,
      }),
    ]).start();
  };

  // Initialize form ONLY when transitioning from closed -> open
  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      setStepIndex(0);
      setSaving(false);
      setDoneBanner(null);
      setHcHint(null);
      setScaleScanning(false);
      setScaleVerified(Boolean(initialEntry?.weight != null));
      setScaleHint(null);

      setWakeUpTime(initialEntry?.wakeUpTime ?? null);
      setWeight(initialEntry?.weight ?? null);
      setFinasteride(initialEntry?.finasteride ?? null);
      setShowered(initialEntry?.shower ?? null);
      setSleep(initialEntry?.sleep ?? null);
      const isToday = dateKey === getLocalDateKey();
      setStepsCount(
        initialEntry?.steps ??
          (isToday && (mode === 'evening' || mode === 'full') ? liveGoogleFitSteps : null)
      );
      setWorkout(initialEntry?.workout ?? null);
      setCalories(initialEntry?.calories ?? null);
      setProtein(initialEntry?.protein ?? null);
      setDayType(initialEntry?.dayType ?? null);
      setTrigger(initialEntry?.trigger ?? null);

      const existingNotes = (initialEntry?.notes ?? '').trim();
      if (existingNotes) {
        const parts = existingNotes.split(' · ').map((s) => s.trim()).filter(Boolean);
        const tags = parts.filter((p) => QUICK_NOTE_TAGS.includes(p));
        const rest = parts.filter((p) => !QUICK_NOTE_TAGS.includes(p));
        setSelectedTags(tags);
        setCustomNote(rest.join(' · '));
      } else {
        setSelectedTags([]);
        setCustomNote('');
      }

      progressAnim.setValue(1 / STEP_LISTS[mode].length);
      animateStepEntrance(1);
    }
    wasVisibleRef.current = visible;
    // Intentionally exclude initialEntry/lastKnownWeight updates while modal is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, mode, dateKey]);

  // Smoothly animate progress bar whenever stepIndex changes
  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: (stepIndex + 1) / steps.length,
      duration: 300,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [stepIndex, steps.length, progressAnim]);

  // Saving overlay fade + breathing pulse
  useEffect(() => {
    if (!saving) {
      savingFade.setValue(0);
      return;
    }
    Animated.timing(savingFade, {
      toValue: 1,
      duration: 200,
      useNativeDriver: true,
    }).start();

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.08,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0.96,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [saving, savingFade, pulseAnim]);

  // Celebratory Done screen entrance
  useEffect(() => {
    if (!doneBanner) return;
    doneScale.setValue(0.55);
    doneOpacity.setValue(0);
    doneSlideY.setValue(24);
    Animated.parallel([
      Animated.spring(doneScale, {
        toValue: 1,
        tension: 65,
        friction: 7,
        useNativeDriver: true,
      }),
      Animated.timing(doneOpacity, {
        toValue: 1,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(doneSlideY, {
        toValue: 0,
        tension: 70,
        friction: 10,
        useNativeDriver: true,
      }),
    ]).start();
  }, [doneBanner, doneScale, doneOpacity, doneSlideY]);

  const currentStepKey = steps[stepIndex] ?? steps[0];
  const meta = STEP_META[currentStepKey];
  const isLastStep = stepIndex === steps.length - 1;

  const currentStepMissing = useMemo((): string | null => {
    switch (currentStepKey) {
      case 'wakeUp':
        return wakeUpTime && wakeUpTime.trim() ? null : 'Log your wake-up time to continue.';
      case 'weight':
        if (weight === null || weight <= 0) {
          return 'Tap a preset, +/-, or scan your scale photo to confirm today’s weight.';
        }
        if (
          Platform.OS === 'android' &&
          settings.proofCameraScaleRequired &&
          !scaleVerified
        ) {
          return 'Scale Photo Proof is ON in Settings — snap a live photo of your scale to continue.';
        }
        return null;
      case 'finasteride':
        return finasteride !== null ? null : 'Select Taken or Missed to continue.';
      case 'sleep':
        return sleep !== null && sleep > 0 ? null : 'Pick last night’s sleep hours to continue.';
      case 'todayGoals':
        return null;
      case 'steps':
        return stepsCount !== null ? null : 'Sync Health Connect or pick today’s steps to continue.';
      case 'workout':
        return workout !== null ? null : 'Pick today’s workout (or Rest) to continue.';
      case 'nutrition':
        if (calories === null && protein === null) return 'Log both calories and protein to continue.';
        if (calories === null) return 'Log today’s calories to continue.';
        if (protein === null) return 'Log today’s protein to continue.';
        return null;
      case 'dayType':
        return dayType !== null ? null : 'Select how diet went today to continue.';
      case 'mood':
        return trigger !== null ? null : 'Select today’s trigger / mood to continue.';
      default:
        return null;
    }
  }, [
    currentStepKey,
    wakeUpTime,
    weight,
    finasteride,
    sleep,
    stepsCount,
    workout,
    calories,
    protein,
    dayType,
    trigger,
    scaleVerified,
    settings.proofCameraScaleRequired,
  ]);

  useEffect(() => {
    if (!currentStepMissing && stepWarning) {
      setStepWarning(null);
    }
  }, [currentStepMissing, stepWarning]);

  const estimatedDeficit = useMemo(() => {
    if (calories === null) return null;
    const stepBurn = (stepsCount ?? 0) * settings.caloriesPerStep;
    return Math.round(settings.baseMaintenance + stepBurn - calories);
  }, [calories, stepsCount, settings]);

  const handlePullHealthConnect = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setHcLoading(true);
    const res = await fetchTodayStepsFromHealthConnect(dateKey);
    setHcLoading(false);
    setHcHint(res.message);
    if (typeof res.steps === 'number') {
      setStepsCount(res.steps);
    }
  };

  const handleScanScalePhoto = async () => {
    if (scaleScanning) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setScaleScanning(true);
    setScaleHint('Opening live camera…');
    const photo = await captureLivePhotoSafe();
    if (!photo.ok) {
      setScaleScanning(false);
      setScaleHint(photo.cancelled ? null : photo.error || 'Could not capture photo.');
      return;
    }
    setScaleHint('Reading scale display via Gemini Vision…');
    const verdict = await verifyPhotoWithGemini({
      kind: 'scale_weight',
      base64Jpeg: photo.base64 || '',
      apiKey: settings.geminiApiKey,
      preferredModel: settings.aiModel,
    });
    setScaleScanning(false);
    if (verdict.passed && typeof verdict.weightKg === 'number') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setWeight(verdict.weightKg);
      setScaleVerified(true);
      setScaleHint(`Scale verified: ${verdict.weightKg.toFixed(1)} kg — ${verdict.reason}`);
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setScaleHint(verdict.reason || 'Could not verify scale reading. Snap closer to the display.');
    }
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const transitionToStep = (nextIndex: number, direction: 1 | -1) => {
    setStepIndex(nextIndex);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    animateStepEntrance(direction);
  };

  const handleNext = () => {
    if (saving) return;
    if (currentStepMissing) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      setStepWarning(currentStepMissing);
      return;
    }
    setStepWarning(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (!isLastStep) {
      transitionToStep(Math.min(steps.length - 1, stepIndex + 1), 1);
    } else {
      handleSubmit();
    }
  };

  const handleBack = () => {
    if (saving) return;
    setStepWarning(null);
    Haptics.selectionAsync().catch(() => {});
    if (stepIndex > 0) {
      transitionToStep(stepIndex - 1, -1);
    } else {
      onClose();
    }
  };

  const handleSubmit = async () => {
    if (saving) return;
    if (currentStepMissing) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      setStepWarning(currentStepMissing);
      return;
    }
    setSaving(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    const combinedNotes = [...selectedTags, customNote.trim()].filter(Boolean).join(' · ');

    const patch: Partial<DailyEntry> = {};
    const fieldsToSync: (keyof DailyEntry)[] = [];

    if (mode === 'morning' || mode === 'full') {
      patch.wakeUpTime = wakeUpTime;
      patch.weight = weight;
      patch.finasteride = finasteride;
      patch.sleep = sleep;
      if (showered !== null) {
        patch.shower = showered;
        fieldsToSync.push('shower');
      }
      const hasRealMorningData = Boolean(
        wakeUpTime && wakeUpTime.trim() && weight !== null && finasteride !== null && sleep !== null
      );
      if (hasRealMorningData) {
        patch.morningCompleted = true;
      }
      fieldsToSync.push('wakeUpTime', 'weight', 'finasteride', 'sleep');
    }

    if (mode === 'evening' || mode === 'full') {
      patch.steps = stepsCount;
      patch.workout = workout;
      patch.calories = calories;
      patch.protein = protein;
      patch.dayType = dayType;
      patch.trigger = trigger;
      patch.notes = combinedNotes || null;
      const isToday = dateKey === getLocalDateKey();
      const autoScreen = isToday
        ? (liveScreenTimeHours ?? initialEntry?.screenTime ?? null)
        : (initialEntry?.screenTime ?? null);
      if (autoScreen != null) {
        patch.screenTime = autoScreen;
        fieldsToSync.push('screenTime');
      }
      const hasRealEveningData = Boolean(
        stepsCount !== null &&
          workout !== null &&
          calories !== null &&
          protein !== null &&
          dayType !== null &&
          trigger !== null
      );
      if (hasRealEveningData) {
        patch.eveningCompleted = true;
      }
      fieldsToSync.push('steps', 'workout', 'calories', 'protein', 'dayType', 'trigger', 'notes');
    }

    try {
      const result = await onComplete(dateKey, mode, patch, fieldsToSync);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setSaving(false);
      setDoneBanner(result);
    } catch {
      setSaving(false);
      setDoneBanner({
        synced: false,
        message: 'Saved locally! Tap “Sync Now” on Today whenever you’re back online.',
      });
    }
  };

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const renderStepBody = () => {
    switch (currentStepKey) {
      case 'wakeUp':
        return (
          <View style={styles.stepStack}>
            <WakeUpTimePicker
              value={wakeUpTime}
              onChange={setWakeUpTime}
              hint="Synced straight to Column O (Wake-Up Time) in your Google Sheet."
            />
          </View>
        );

      case 'weight':
        return (
          <View style={styles.stepStack}>
            <StepperCard
              title="Scale Weight"
              unit="kg"
              value={weight}
              defaultBase={lastKnownWeight}
              min={40}
              max={160}
              decimals={2}
              deltas={[-1, -0.5, -0.1, 0.1, 0.5, 1]}
              presets={[
                Number((lastKnownWeight - 0.5).toFixed(1)),
                Number((lastKnownWeight - 0.2).toFixed(1)),
                Number(lastKnownWeight.toFixed(1)),
                Number((lastKnownWeight + 0.2).toFixed(1)),
                Number((lastKnownWeight + 0.5).toFixed(1)),
              ]}
              onChange={setWeight}
              hint={`Last logged weight: ${lastKnownWeight.toFixed(2)} kg`}
            />
            {Platform.OS === 'android' && (
              <View style={{ marginTop: 10, gap: 6 }}>
                <Pressable
                  disabled={scaleScanning}
                  onPress={handleScanScalePhoto}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    paddingVertical: 11,
                    paddingHorizontal: 14,
                    borderRadius: Radius.md,
                    backgroundColor: scaleVerified ? Palette.sageBg : Palette.surfaceAlt,
                    borderWidth: 1,
                    borderColor: scaleVerified ? Palette.sage : Palette.borderSubtle,
                    opacity: scaleScanning ? 0.65 : 1,
                  }}
                >
                  <Ionicons
                    name={scaleVerified ? 'checkmark-circle' : 'camera'}
                    size={16}
                    color={scaleVerified ? Palette.sage : Palette.teal}
                  />
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '800',
                      color: scaleVerified ? Palette.sage : Palette.teal,
                    }}
                  >
                    {scaleScanning
                      ? 'Scanning Scale…'
                      : scaleVerified
                        ? 'Scale Photo Verified (Re-scan)'
                        : settings.proofCameraScaleRequired
                          ? 'Scan Scale Photo (Required)'
                          : 'Scan Scale Photo (Auto-Fill kg)'}
                  </Text>
                </Pressable>
                {Boolean(scaleHint) && (
                  <Text
                    style={{
                      fontSize: 11.5,
                      color: scaleVerified ? Palette.sage : Palette.terracotta,
                      textAlign: 'center',
                      fontWeight: '600',
                    }}
                  >
                    {scaleHint}
                  </Text>
                )}
              </View>
            )}
          </View>
        );

      case 'finasteride':
        return (
          <View style={{ gap: 14 }}>
            <View style={styles.bigToggleGrid}>
            <Pressable
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                setFinasteride('Yes');
              }}
              style={({ pressed }) => [
                styles.bigChoiceCard,
                finasteride === 'Yes' && styles.bigChoiceYesSelected,
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[
                  styles.bigChoiceIcon,
                  { backgroundColor: finasteride === 'Yes' ? Palette.cream : Palette.sageBg },
                ]}
              >
                <Ionicons
                  name="checkmark-done"
                  size={34}
                  color={finasteride === 'Yes' ? Palette.teal : Palette.sage}
                />
              </View>
              <Text
                style={[
                  styles.bigChoiceTitle,
                  finasteride === 'Yes' && { color: Palette.cream },
                ]}
              >
                Taken
              </Text>
              <Text
                style={[
                  styles.bigChoiceSub,
                  finasteride === 'Yes' && { color: Palette.sand },
                ]}
              >
                Logged as “Yes”
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                setFinasteride('No');
              }}
              style={({ pressed }) => [
                styles.bigChoiceCard,
                finasteride === 'No' && styles.bigChoiceNoSelected,
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[
                  styles.bigChoiceIcon,
                  { backgroundColor: finasteride === 'No' ? Palette.cream : Palette.crimsonBg },
                ]}
              >
                <Ionicons name="close" size={34} color={Palette.crimson} />
              </View>
              <Text
                style={[
                  styles.bigChoiceTitle,
                  finasteride === 'No' && { color: Palette.white },
                ]}
              >
                Skipped
              </Text>
              <Text
                style={[
                  styles.bigChoiceSub,
                  finasteride === 'No' && { color: Palette.crimsonBg },
                ]}
              >
                Logged as “No”
              </Text>
            </Pressable>
            </View>

            {/* Quick 1-Tap Shower Toggle (syncs with Morning Launchpad & Sheet Col T) */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: Palette.surfaceAlt, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: Palette.borderHairline }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                <Ionicons name="water-outline" size={18} color={Palette.terracotta} />
                <View>
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: Palette.teal }}>Showered?</Text>
                  <Text style={{ fontSize: 11, color: Palette.inkSecondary }}>Syncs with Morning Launchpad</Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setShowered(true);
                  }}
                  style={{ paddingVertical: 7, paddingHorizontal: 13, borderRadius: 999, backgroundColor: showered === true ? Palette.sage : Palette.surface, borderWidth: 1, borderColor: Palette.borderHairline }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: showered === true ? Palette.white : Palette.teal }}>Yes</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setShowered(false);
                  }}
                  style={{ paddingVertical: 7, paddingHorizontal: 13, borderRadius: 999, backgroundColor: showered === false ? Palette.teal : Palette.surface, borderWidth: 1, borderColor: Palette.borderHairline }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: showered === false ? Palette.cream : Palette.teal }}>Not yet</Text>
                </Pressable>
              </View>
            </View>
          </View>
        );

      case 'sleep':
        return (
          <StepperCard
            title="Sleep Duration"
            unit="hours"
            value={sleep}
            defaultBase={7.5}
            min={2}
            max={14}
            decimals={1}
            deltas={[-1, -0.5, 0.5, 1]}
            presets={SLEEP_PRESETS}
            presetFormatter={(n) => `${n.toFixed(1)}h`}
            onChange={setSleep}
            hint="Tap a preset pill — 7.0h to 8.0h is the sweet spot."
          />
        );

      case 'todayGoals':
        return (
          <View style={styles.stepStack}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <TextInput
                value={goalDraft}
                onChangeText={setGoalDraft}
                placeholder="Add something to get done today…"
                placeholderTextColor={Palette.inkMuted}
                style={{
                  flex: 1,
                  height: 48,
                  backgroundColor: Palette.surface,
                  borderRadius: 14,
                  borderWidth: 1.5,
                  borderColor: Palette.sand,
                  paddingHorizontal: 14,
                  fontSize: 15,
                  color: Palette.ink,
                }}
                returnKeyType="done"
                onSubmitEditing={() => {
                  const clean = goalDraft.trim();
                  if (!clean || !onQuickAddGoal) return;
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  setGoalDraft('');
                  const dl = goalDeadlineDraft;
                  setGoalDeadlineDraft(null);
                  onQuickAddGoal({
                    date: dateKey,
                    title: clean,
                    priority: 'must',
                    category: 'Personal',
                    deadline: dl,
                  });
                }}
              />
              <Pressable
                onPress={() => {
                  const clean = goalDraft.trim();
                  if (!clean || !onQuickAddGoal) return;
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  setGoalDraft('');
                  const dl = goalDeadlineDraft;
                  setGoalDeadlineDraft(null);
                  onQuickAddGoal({
                    date: dateKey,
                    title: clean,
                    priority: 'must',
                    category: 'Personal',
                    deadline: dl,
                  });
                }}
                style={({ pressed }) => [
                  styles.nextBtn,
                  { flex: 0, paddingHorizontal: 16, height: 48 },
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons name="add" size={20} color={Palette.cream} />
              </Pressable>
            </View>

            <Text style={[styles.miniSectionLabel, { marginTop: 10 }]}>
              OPTIONAL DEADLINE FOR THIS TASK
            </Text>
            <View style={styles.chipFlow}>
              <TactileChip
                label="No deadline"
                selected={goalDeadlineDraft === null}
                onPress={() => setGoalDeadlineDraft(null)}
                compact
              />
              {GOAL_DEADLINE_PRESETS.map((dl) => (
                <TactileChip
                  key={dl}
                  label={dl}
                  selected={goalDeadlineDraft === dl}
                  onPress={() => setGoalDeadlineDraft(dl)}
                  compact
                />
              ))}
            </View>

            {goalsForDate.length > 0 && (
              <View style={{ gap: 8, marginTop: 14 }}>
                <Text style={styles.miniSectionLabel}>
                  TODAY’S TO-DOS ({goalsForDate.length})
                </Text>
                {goalsForDate.map((g) => (
                  <View
                    key={g.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: Palette.surface,
                      paddingVertical: 11,
                      paddingHorizontal: 13,
                      borderRadius: 14,
                      borderWidth: 1.3,
                      borderColor: Palette.sand,
                      gap: 8,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontSize: 14.5,
                          fontWeight: '700',
                          color: Palette.teal,
                        }}
                      >
                        • {g.title}
                      </Text>
                      {g.deadline ? (
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontWeight: '700',
                            color: Palette.terracottaDark,
                            marginTop: 2,
                          }}
                        >
                          Deadline: {g.deadline}
                        </Text>
                      ) : null}
                    </View>
                    {onDeleteGoal && (
                      <Pressable onPress={() => onDeleteGoal(g.id)} hitSlop={8}>
                        <Ionicons name="close-circle" size={18} color={Palette.inkMuted} />
                      </Pressable>
                    )}
                  </View>
                ))}
              </View>
            )}
          </View>
        );

      case 'steps':
        return (
          <View style={styles.stepStack}>
            <Pressable
              onPress={handlePullHealthConnect}
              disabled={hcLoading}
              style={({ pressed }) => [styles.hcBanner, pressed && styles.pressed]}
            >
              <View style={styles.hcIconWrap}>
                {hcLoading ? (
                  <ActivityIndicator size="small" color={Palette.cream} />
                ) : (
                  <Ionicons name="fitness" size={22} color={Palette.cream} />
                )}
              </View>
              <View style={styles.hcTextWrap}>
                <Text style={styles.hcTitle}>Sync from Android Health Connect</Text>
                <Text style={styles.hcSub}>
                  {hcHint ?? 'Tap once to auto-fill today’s step count'}
                </Text>
              </View>
              <Ionicons name="sync-outline" size={20} color={Palette.sand} />
            </Pressable>

            {/* Auto-Fetched Phone Screen Time Readout (No manual typing!) */}
            <Pressable
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onRefreshScreenTime?.();
              }}
              style={({ pressed }) => [
                styles.hcBanner,
                { backgroundColor: Palette.surface, borderWidth: 1.5, borderColor: Palette.sand },
                pressed && styles.pressed,
              ]}
            >
              <View style={[styles.hcIconWrap, { backgroundColor: Palette.tealSoft }]}>
                <Ionicons name="phone-portrait-outline" size={20} color={Palette.teal} />
              </View>
              <View style={styles.hcTextWrap}>
                <Text style={[styles.hcTitle, { color: Palette.teal }]}>
                  Phone Screen Time (Auto-Fetched)
                </Text>
                <Text style={[styles.hcSub, { color: Palette.inkSecondary }]}>
                  {liveScreenTimeHours != null
                    ? `${formatHoursAsHM(liveScreenTimeHours)} (${liveScreenTimeHours.toFixed(1)}h) — auto-syncs to Google Sheets`
                    : screenTimeConnected
                      ? 'Tap to refresh today’s phone screen time'
                      : 'Tap to enable Android Usage Access (no manual entry needed)'}
                </Text>
              </View>
              <Ionicons name="refresh-outline" size={18} color={Palette.teal} />
            </Pressable>

            <StepperCard
              title="Daily Steps"
              unit="steps"
              value={stepsCount}
              defaultBase={settings.targetSteps}
              min={0}
              max={60000}
              decimals={0}
              deltas={[-1000, -500, 500, 1000]}
              presets={STEP_PRESETS}
              presetFormatter={(n) => (n >= 1000 ? `${n / 1000}k` : String(n))}
              onChange={setStepsCount}
              hint={`Target: ${settings.targetSteps.toLocaleString()} steps (+${Math.round(
                (stepsCount ?? 0) * settings.caloriesPerStep
              )} kcal burn)`}
            />
          </View>
        );

      case 'workout':
        return (
          <View style={styles.twoColGrid}>
            {WORKOUT_OPTIONS.map((item) => (
              <View key={item.value} style={styles.twoColItem}>
                <TactileChip
                  label={item.value}
                  subtitle={item.subtitle}
                  icon={item.icon as keyof typeof Ionicons.glyphMap}
                  selected={workout === item.value}
                  onPress={() => setWorkout(item.value)}
                  accentColor={Palette.teal}
                />
              </View>
            ))}
          </View>
        );

      case 'nutrition':
        return (
          <View style={styles.stepStack}>
            {estimatedDeficit !== null && (
              <View
                style={[
                  styles.liveBadge,
                  {
                    backgroundColor: estimatedDeficit >= 0 ? Palette.sageBg : Palette.crimsonBg,
                    borderColor: estimatedDeficit >= 0 ? '#B2D8C4' : '#E4B2AD',
                  },
                ]}
              >
                <Ionicons
                  name={estimatedDeficit >= 0 ? 'trending-down' : 'trending-up'}
                  size={18}
                  color={estimatedDeficit >= 0 ? Palette.sage : Palette.crimson}
                />
                <Text
                  style={[
                    styles.liveBadgeText,
                    { color: estimatedDeficit >= 0 ? Palette.sage : Palette.crimson },
                  ]}
                >
                  Est. Daily Deficit: {estimatedDeficit >= 0 ? `+${estimatedDeficit}` : estimatedDeficit} kcal
                  {protein !== null
                    ? `  ·  Protein ${protein >= settings.targetProtein ? 'Hit ✓' : 'Low'}`
                    : ''}
                </Text>
              </View>
            )}

            <StepperCard
              title="Calories"
              unit="kcal"
              value={calories}
              defaultBase={settings.targetCalories}
              min={0}
              max={9000}
              decimals={0}
              deltas={[-250, -100, 100, 250]}
              presets={CALORIE_PRESETS}
              onChange={setCalories}
            />

            <StepperCard
              title="Protein"
              unit="grams"
              value={protein}
              defaultBase={settings.targetProtein}
              min={0}
              max={350}
              decimals={0}
              deltas={[-20, -10, 10, 20]}
              presets={PROTEIN_PRESETS}
              presetFormatter={(n) => `${n}g`}
              onChange={setProtein}
              hint={`Daily target: ${settings.targetProtein}g`}
            />
          </View>
        );

      case 'dayType':
        return (
          <View style={styles.dayTypeList}>
            {DAY_TYPE_OPTIONS.map((item) => {
              const colors = DayTypeColors[item.value] ?? {
                bg: Palette.sandLight,
                fg: Palette.teal,
                border: Palette.sand,
              };
              const isSelected = dayType === item.value;
              return (
                <Pressable
                  key={item.value}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setDayType(item.value);
                  }}
                  style={({ pressed }) => [
                    styles.dayTypeCard,
                    isSelected
                      ? { backgroundColor: colors.bg, borderColor: colors.fg }
                      : { backgroundColor: Palette.surface, borderColor: Palette.sand },
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={[styles.dayTypeIcon, { backgroundColor: colors.bg }]}>
                    <Ionicons
                      name={item.icon as keyof typeof Ionicons.glyphMap}
                      size={22}
                      color={colors.fg}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.dayTypeTitle, isSelected && { color: colors.fg }]}>
                      {item.value}
                    </Text>
                    <Text style={styles.dayTypeDesc}>{item.desc}</Text>
                  </View>
                  <Ionicons
                    name={isSelected ? 'checkmark-circle' : 'ellipse-outline'}
                    size={22}
                    color={isSelected ? colors.fg : Palette.sandDark}
                  />
                </Pressable>
              );
            })}
          </View>
        );

      case 'mood':
        return (
          <View style={styles.stepStack}>
            <Text style={styles.miniSectionLabel}>PRIMARY TRIGGER / MOOD</Text>
            <View style={styles.chipFlow}>
              {TRIGGER_OPTIONS.map((item) => (
                <TactileChip
                  key={item.value}
                  label={item.value}
                  icon={item.icon as keyof typeof Ionicons.glyphMap}
                  selected={trigger === item.value}
                  onPress={() => setTrigger(item.value)}
                  accentColor={Palette.terracotta}
                  compact
                />
              ))}
            </View>

            <Text style={[styles.miniSectionLabel, { marginTop: 18 }]}>
              ONE-TAP QUICK NOTE TAGS (OPTIONAL)
            </Text>
            <View style={styles.chipFlow}>
              {QUICK_NOTE_TAGS.map((tag) => (
                <TactileChip
                  key={tag}
                  label={tag}
                  selected={selectedTags.includes(tag)}
                  onPress={() => toggleTag(tag)}
                  accentColor={Palette.teal}
                  compact
                />
              ))}
            </View>

            <TextInput
              value={customNote}
              onChangeText={setCustomNote}
              placeholder="Optional extra note (skip typing if tags are enough)..."
              placeholderTextColor={Palette.inkMuted}
              style={styles.optionalNoteInput}
              multiline
            />
          </View>
        );
    }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea}>
        {doneBanner ? (
          <View style={styles.doneContainer}>
            <Animated.View
              style={[
                styles.doneCircle,
                {
                  backgroundColor: doneBanner.synced ? Palette.teal : Palette.terracotta,
                  transform: [{ scale: doneScale }],
                  opacity: doneOpacity,
                },
              ]}
            >
              <Ionicons
                name={doneBanner.synced ? 'cloud-done-outline' : 'checkmark-done'}
                size={48}
                color={Palette.cream}
              />
            </Animated.View>
            <Animated.View
              style={{
                alignItems: 'center',
                opacity: doneOpacity,
                transform: [{ translateY: doneSlideY }],
              }}
            >
              <Text style={styles.doneTitle}>
                {mode === 'morning'
                  ? 'Morning Locked In!'
                  : mode === 'evening'
                    ? 'Day Wrapped Up!'
                    : 'Entry Saved!'}
              </Text>
              <Text style={styles.doneMessage}>{doneBanner.message}</Text>
              <Pressable
                onPress={onClose}
                style={({ pressed }) => [styles.doneBtn, pressed && styles.pressed]}
              >
                <Text style={styles.doneBtnText}>Back to Dashboard</Text>
              </Pressable>
            </Animated.View>
          </View>
        ) : (
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'web' ? undefined : 'padding'}
            keyboardVerticalOffset={Platform.OS === 'android' ? insets.top : 0}
          >
            {/* Top Bar */}
            <View style={styles.topBar}>
              <Pressable onPress={onClose} disabled={saving} style={styles.closeBtn}>
                <Ionicons name="close" size={22} color={Palette.teal} />
              </Pressable>
              <View style={styles.topCenter}>
                <Text style={styles.modePill}>
                  {mode === 'morning'
                    ? 'MORNING CHECK-IN'
                    : mode === 'evening'
                      ? 'EVENING WRAP-UP'
                      : 'FULL ENTRY'}
                  {' · '}
                  {formatReadableDate(dateKey)}
                </Text>
                <Text style={styles.stepCountText}>
                  Step {stepIndex + 1} of {steps.length}
                </Text>
              </View>
              <View style={{ width: 38 }} />
            </View>

            {/* Smoothly Animated Progress Bar */}
            <View style={styles.progressTrack}>
              <Animated.View style={[styles.progressFill, { width: progressWidth }]} />
            </View>

            {/* Animated Step Content */}
            <ScrollView
              ref={scrollRef}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <Animated.View
                style={{
                  opacity: stepOpacity,
                  transform: [{ translateX: stepTranslateX }, { scale: stepScale }],
                }}
              >
                <View style={styles.stepHeader}>
                  <Animated.View
                    style={[styles.stepIconBadge, { transform: [{ scale: iconBounce }] }]}
                  >
                    <Ionicons name={meta.icon} size={22} color={Palette.cream} />
                  </Animated.View>
                  <Text style={styles.stepTitle}>{meta.title}</Text>
                  <Text style={styles.stepSubtitle}>{meta.subtitle}</Text>
                </View>

                {renderStepBody()}
              </Animated.View>
            </ScrollView>

            {stepWarning ? (
              <View style={styles.validationBar}>
                <Ionicons name="alert-circle-outline" size={14} color={Palette.crimson} />
                <Text style={styles.validationText}>{stepWarning}</Text>
              </View>
            ) : null}

            {/* Bottom Controls */}
            <View style={styles.footerBar}>
              <Pressable
                onPress={handleBack}
                disabled={saving}
                style={({ pressed }) => [
                  styles.backBtn,
                  saving && { opacity: 0.5 },
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons name="arrow-back" size={18} color={Palette.teal} />
                <Text style={styles.backBtnText}>{stepIndex === 0 ? 'Cancel' : 'Back'}</Text>
              </Pressable>

              <Pressable
                onPress={handleNext}
                disabled={saving}
                style={({ pressed }) => [
                  styles.nextBtn,
                  isLastStep && styles.submitBtn,
                  currentStepMissing && { opacity: 0.55 },
                  saving && { opacity: 0.85 },
                  pressed && styles.pressed,
                ]}
              >
                {saving ? (
                  <>
                    <ActivityIndicator size="small" color={Palette.cream} />
                    <Text style={styles.nextBtnText}>Syncing...</Text>
                  </>
                ) : (
                  <>
                    <Text style={styles.nextBtnText}>
                      {isLastStep ? 'Save & Sync' : 'Next'}
                    </Text>
                    <Ionicons
                      name={isLastStep ? 'cloud-upload-outline' : 'arrow-forward'}
                      size={18}
                      color={Palette.cream}
                    />
                  </>
                )}
              </Pressable>
            </View>

            {/* Flowy Syncing Overlay while talking to Google Sheets */}
            {saving && (
              <Animated.View style={[styles.savingOverlay, { opacity: savingFade }]}>
                <View style={styles.savingCard}>
                  <Animated.View
                    style={[styles.savingOrb, { transform: [{ scale: pulseAnim }] }]}
                  >
                    <ActivityIndicator size="large" color={Palette.cream} />
                  </Animated.View>
                  <Text style={styles.savingTitle}>Syncing to Google Sheets</Text>
                  <Text style={styles.savingSub}>
                    Saving today’s entry and updating your 7-day average…
                  </Text>
                </View>
              </Animated.View>
            )}
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Palette.cream,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 12,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.sand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topCenter: {
    alignItems: 'center',
  },
  modePill: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    color: Palette.terracotta,
  },
  stepCountText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.inkSecondary,
    marginTop: 2,
  },
  progressTrack: {
    height: 6,
    backgroundColor: Palette.sandLight,
    marginHorizontal: 20,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: Palette.terracotta,
    borderRadius: 2,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  validationBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 18,
    marginBottom: 8,
    paddingVertical: 8,
    paddingHorizontal: 11,
    borderRadius: 6,
    backgroundColor: Palette.crimsonBg,
  },
  validationText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: Palette.crimson,
  },
  stepHeader: {
    alignItems: 'center',
    marginBottom: 22,
    marginTop: 6,
  },
  stepIconBadge: {
    width: 48,
    height: 48,
    borderRadius: 6,
    backgroundColor: Palette.teal,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    ...Shadows.pill,
  },
  stepTitle: {
    fontSize: 25,
    fontWeight: '800',
    color: Palette.teal,
    textAlign: 'center',
  },
  stepSubtitle: {
    fontSize: 14,
    color: Palette.inkSecondary,
    textAlign: 'center',
    marginTop: 4,
    paddingHorizontal: 16,
  },
  stepStack: {
    gap: 14,
  },
  bigToggleGrid: {
    flexDirection: 'row',
    gap: 14,
    marginTop: 10,
  },
  bigChoiceCard: {
    flex: 1,
    backgroundColor: Palette.surface,
    borderRadius: 10,
    paddingVertical: 28,
    paddingHorizontal: 16,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: Palette.sand,
    ...Shadows.card,
  },
  bigChoiceYesSelected: {
    backgroundColor: Palette.teal,
    borderColor: Palette.tealDark,
  },
  bigChoiceNoSelected: {
    backgroundColor: Palette.crimson,
    borderColor: '#86302B',
  },
  bigChoiceIcon: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  bigChoiceTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: Palette.ink,
  },
  bigChoiceSub: {
    fontSize: 12,
    color: Palette.inkSecondary,
    marginTop: 4,
  },
  hcBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.teal,
    borderRadius: 8,
    padding: 14,
    gap: 12,
    ...Shadows.card,
  },
  hcIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 6,
    backgroundColor: Palette.tealMid,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hcTextWrap: {
    flex: 1,
  },
  hcTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Palette.cream,
  },
  hcSub: {
    fontSize: 12,
    color: Palette.sand,
    marginTop: 2,
  },
  twoColGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  twoColItem: {
    width: '48.2%',
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
  },
  liveBadgeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  dayTypeList: {
    gap: 10,
  },
  dayTypeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 8,
    borderWidth: 1.5,
    gap: 12,
    ...Shadows.pill,
  },
  dayTypeIcon: {
    width: 42,
    height: 42,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayTypeTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Palette.ink,
  },
  dayTypeDesc: {
    fontSize: 12,
    color: Palette.inkSecondary,
    marginTop: 2,
  },
  miniSectionLabel: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: Palette.tealMuted,
  },
  chipFlow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionalNoteInput: {
    marginTop: 12,
    backgroundColor: Palette.surface,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Palette.sand,
    padding: 14,
    minHeight: 72,
    textAlignVertical: 'top',
    fontSize: 14,
    color: Palette.ink,
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: Palette.surface,
    borderTopWidth: 1,
    borderTopColor: Palette.sand,
    gap: 12,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 6,
    backgroundColor: Palette.cream,
    borderWidth: 1.5,
    borderColor: Palette.sand,
  },
  backBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: Palette.teal,
  },
  nextBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    borderRadius: 6,
    backgroundColor: Palette.teal,
    ...Shadows.card,
  },
  submitBtn: {
    backgroundColor: Palette.terracotta,
  },
  nextBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: Palette.cream,
  },
  savingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(26, 76, 89, 0.32)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  savingCard: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: Palette.surface,
    borderRadius: 10,
    paddingVertical: 30,
    paddingHorizontal: 24,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: Palette.sand,
    ...Shadows.hero,
  },
  savingOrb: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: Palette.teal,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  savingTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: Palette.teal,
    textAlign: 'center',
  },
  savingSub: {
    fontSize: 13,
    color: Palette.inkSecondary,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 19,
  },
  doneContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  doneCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
    ...Shadows.hero,
  },
  doneTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: Palette.teal,
    textAlign: 'center',
  },
  doneMessage: {
    fontSize: 15,
    color: Palette.inkSecondary,
    textAlign: 'center',
    marginTop: 10,
    lineHeight: 22,
  },
  doneBtn: {
    marginTop: 28,
    backgroundColor: Palette.teal,
    paddingVertical: 15,
    paddingHorizontal: 30,
    borderRadius: 8,
    ...Shadows.card,
  },
  doneBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: Palette.cream,
  },
  pressed: {
    transform: [{ scale: 0.98 }],
    opacity: 0.92,
  },
}));
