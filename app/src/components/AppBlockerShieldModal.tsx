import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Type, createDynamicStyles } from '../theme/colors';
import { getCountdownToMidnight, getCountdownToTime } from '../services/appBlocker';
import { formatTime12h } from '../services/notifications';

interface AppBlockerShieldModalProps {
  visible: boolean;
  appLabel: string;
  packageName: string;
  reasonLabel: string;
  phrase: string;
  isStrict?: boolean;
  isPreview?: boolean;
  morningHour?: number;
  morningMinute?: number;
  onGoToLaunchpad: () => void;
  onExecuteOverdue?: (target: 'morning' | 'evening' | 'goals' | 'home') => void;
  onEmergencyUnlock: (packageName: string, reason: string) => void;
  onClose: () => void;
}

const COOLDOWN_SEC = 15;

export const AppBlockerShieldModal: React.FC<AppBlockerShieldModalProps> = ({
  visible,
  appLabel,
  packageName,
  reasonLabel,
  phrase,
  isStrict = false,
  isPreview = false,
  morningHour = 9,
  morningMinute = 0,
  onGoToLaunchpad,
  onExecuteOverdue,
  onEmergencyUnlock,
  onClose,
}) => {
  const lowerReason = reasonLabel.toLowerCase();
  const isNightLockdown = lowerReason.includes('night lockdown');
  const isStudyLock = lowerReason.includes('study lock');
  const isMorningOverdue = lowerReason.includes('morning overdue');
  const isEveningOverdue = lowerReason.includes('evening overdue');
  const isTasksOverdue = lowerReason.includes('tasks unfinished');
  const isPenaltyLock = lowerReason.includes('penalty lock');
  const wakeTimeLabel = formatTime12h(morningHour, morningMinute);

  const [emergencyStage, setEmergencyStage] = useState<'idle' | 'counting' | 'ready'>('idle');
  const [secondsLeft, setSecondsLeft] = useState(COOLDOWN_SEC);
  const [reasonDraft, setReasonDraft] = useState('');
  const [countdownLabel, setCountdownLabel] = useState(() =>
    isNightLockdown
      ? getCountdownToTime(morningHour, morningMinute).label
      : getCountdownToMidnight().label
  );

  useEffect(() => {
    if (!visible) {
      setEmergencyStage('idle');
      setSecondsLeft(COOLDOWN_SEC);
      setReasonDraft('');
      return;
    }
    const refreshCountdown = () => {
      setCountdownLabel(
        isNightLockdown
          ? getCountdownToTime(morningHour, morningMinute).label
          : getCountdownToMidnight().label
      );
    };
    refreshCountdown();
    if (!isStrict) return;
    const id = setInterval(refreshCountdown, 15_000);
    return () => clearInterval(id);
  }, [visible, isStrict, isNightLockdown, morningHour, morningMinute]);

  useEffect(() => {
    if (isStrict || emergencyStage !== 'counting') return;
    const id = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setEmergencyStage('ready');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [emergencyStage, isStrict]);

  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={() => {
        if (isPreview) onClose();
        else onGoToLaunchpad();
      }}
    >
      <LinearGradient
        colors={
          isStrict
            ? ['#140608', '#220A0E', '#0B0C10']
            : [Palette.tealDark, Palette.heroStart, Palette.heroEnd]
        }
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={styles.root}
      >
        <KeyboardAvoidingView
          style={styles.inner}
          behavior={Platform.OS === 'web' ? undefined : 'padding'}
        >
          {isPreview && (
            <View style={[styles.previewBanner, isStrict && styles.previewBannerStrict]}>
              <Text style={styles.previewBannerText}>
                {isStrict ? 'HARD LOCK PREVIEW' : 'SHIELD PREVIEW'}
              </Text>
            </View>
          )}

          <View style={[styles.shieldCircle, isStrict && styles.shieldCircleStrict]}>
            <Ionicons
              name={isStrict ? 'lock-closed' : 'shield-half'}
              size={44}
              color={isStrict ? '#F87171' : Palette.terracotta}
            />
          </View>

          <Text style={[styles.reason, isStrict && { color: '#F87171' }]}>
            {isStrict
              ? isStudyLock
                ? 'STUDY LOCK · NO BYPASS'
                : isNightLockdown
                  ? 'NIGHT LOCKDOWN · NO BYPASS'
                  : isPenaltyLock
                    ? 'PENALTY LOCK · 3 STRIKES'
                    : isMorningOverdue
                      ? 'MORNING OVERDUE · LOCKED'
                      : isEveningOverdue
                        ? 'EVENING OVERDUE · LOCKED'
                        : isTasksOverdue
                          ? 'TASKS UNFINISHED · LOCKED'
                          : 'HARD LOCK · NO UNDO · NO EXTENSION'
              : reasonLabel.toUpperCase()}
          </Text>
          <Text style={styles.appName}>
            {isStrict ? `${appLabel} is shut down` : `${appLabel} is paused`}
          </Text>

          {isStrict && (
            <View style={styles.midnightPill}>
              <Ionicons name="time-outline" size={14} color="#FCA5A5" />
              <Text style={styles.midnightText}>
                {isStudyLock
                  ? 'Unlocks when study timer hits 00:00'
                  : isNightLockdown
                    ? `Unlocks at ${wakeTimeLabel} · ${countdownLabel} left`
                    : isPenaltyLock
                      ? reasonLabel
                      : isMorningOverdue
                        ? 'Unlocks the second Morning Check-In & Launchpad are done'
                        : isEveningOverdue
                          ? 'Unlocks the second Evening Wrap-Up is logged'
                          : isTasksOverdue
                            ? 'Unlocks when Must-Do tasks are done or Study Timer starts'
                            : `Unlocks at 12:00 AM · ${countdownLabel} left`}
              </Text>
            </View>
          )}

          <View style={[styles.phraseBox, isStrict && styles.phraseBoxStrict]}>
            <Text style={styles.phraseText}>“{phrase}”</Text>
          </View>

          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              if (isPreview) {
                onClose();
              } else if (isMorningOverdue && onExecuteOverdue) {
                onExecuteOverdue(lowerReason.includes('launchpad') ? 'home' : 'morning');
              } else if (isEveningOverdue && onExecuteOverdue) {
                onExecuteOverdue('evening');
              } else if (isTasksOverdue && onExecuteOverdue) {
                onExecuteOverdue('goals');
              } else {
                onGoToLaunchpad();
              }
            }}
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
          >
            <Ionicons
              name={isStrict ? 'arrow-forward' : 'checkmark-done'}
              size={19}
              color={Palette.heroStart}
            />
            <Text style={styles.primaryBtnText}>
              {isPreview
                ? 'Close Preview'
                : isMorningOverdue
                  ? lowerReason.includes('launchpad')
                    ? 'Finish Morning Launchpad Now'
                    : 'Complete Morning Check-In Now'
                  : isEveningOverdue
                    ? 'Complete Evening Wrap-Up Now'
                    : isTasksOverdue
                      ? 'Open Pending Tasks Now'
                      : reasonLabel === 'Morning Gate'
                        ? 'Finish Morning Gate to Unlock'
                        : 'Back to Cadence'}
            </Text>
          </Pressable>

          {isStrict ? (
            <Text style={styles.strictFootnote}>
              {isStudyLock
                ? 'Strict study timer is active. No 5-minute bypass or exit — finish the timer to unlock.'
                : isNightLockdown
                  ? `Night Lockdown is active until ${wakeTimeLabel}. No 5-minute bypass — opens automatically at ${wakeTimeLabel} with your fresh daily limit.`
                  : isPenaltyLock
                    ? 'Hit your daily Strike limit by dismissing accountability pings. Wait out the 60-minute penalty.'
                    : isMorningOverdue || isEveningOverdue || isTasksOverdue
                      ? 'Overdue lockdown is active with zero 5-minute bypass. Complete the overdue action to unlock immediately.'
                      : 'Daily limit reached. No 5-minute bypass is available — this lock resets automatically at midnight.'}
            </Text>
          ) : (
            <>
              {emergencyStage === 'idle' && (
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setSecondsLeft(COOLDOWN_SEC);
                    setEmergencyStage('counting');
                  }}
                  style={styles.ghostBtn}
                >
                  <Text style={styles.ghostBtnText}>Emergency 5-min unlock (15s pause)</Text>
                </Pressable>
              )}

              {emergencyStage !== 'idle' && (
                <View style={styles.emergencyCard}>
                  <Text style={styles.emergencyTitle}>
                    {emergencyStage === 'counting'
                      ? `Pause & breathe… ${secondsLeft}s`
                      : 'Still sure you need 5 minutes?'}
                  </Text>
                  <TextInput
                    value={reasonDraft}
                    onChangeText={setReasonDraft}
                    placeholder="Optional 1-line reason (logged locally)…"
                    placeholderTextColor="rgba(243,241,236,0.45)"
                    style={styles.reasonInput}
                  />
                  <View style={styles.emergencyBtns}>
                    <Pressable
                      onPress={() => setEmergencyStage('idle')}
                      style={styles.stayLockedBtn}
                    >
                      <Text style={styles.stayLockedText}>Stay Locked</Text>
                    </Pressable>
                    <Pressable
                      disabled={emergencyStage !== 'ready'}
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                        onEmergencyUnlock(packageName, reasonDraft);
                      }}
                      style={[
                        styles.unlockBtn,
                        emergencyStage !== 'ready' && { opacity: 0.35 },
                      ]}
                    >
                      <Text style={styles.unlockBtnText}>
                        {emergencyStage === 'ready' ? 'Unlock 5m' : `Wait ${secondsLeft}s`}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </>
          )}
        </KeyboardAvoidingView>
      </LinearGradient>
    </Modal>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  root: {
    flex: 1,
  },
  inner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  previewBanner: {
    marginBottom: 20,
    backgroundColor: Palette.heroGlass,
    borderWidth: 1,
    borderColor: Palette.heroGlassBorder,
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
  },
  previewBannerStrict: {
    backgroundColor: 'rgba(248, 113, 113, 0.14)',
    borderColor: 'rgba(248, 113, 113, 0.35)',
  },
  previewBannerText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.4,
    color: Palette.heroText,
  },
  shieldCircle: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: Palette.heroGlass,
    borderWidth: 1.5,
    borderColor: Palette.heroGlassBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  shieldCircleStrict: {
    backgroundColor: 'rgba(248, 113, 113, 0.12)',
    borderColor: 'rgba(248, 113, 113, 0.45)',
  },
  reason: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.5,
    color: Palette.terracotta,
    textAlign: 'center',
  },
  appName: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.6,
    color: Palette.heroText,
    marginTop: 6,
    textAlign: 'center',
  },
  midnightPill: {
    marginTop: 14,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(248, 113, 113, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.32)',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
  },
  midnightText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FECACA',
    flexShrink: 1,
    textAlign: 'center',
    ...Type.tabular,
  },
  phraseBox: {
    marginTop: 22,
    marginBottom: 28,
    width: '100%',
    maxWidth: 360,
    backgroundColor: Palette.heroGlass,
    borderWidth: 1,
    borderColor: Palette.heroEdge,
    borderRadius: Radius.xl,
    padding: 18,
  },
  phraseBoxStrict: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderColor: 'rgba(248, 113, 113, 0.25)',
  },
  phraseText: {
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 24,
    color: Palette.heroText,
    textAlign: 'center',
  },
  primaryBtn: {
    width: '100%',
    maxWidth: 360,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Palette.heroText,
    paddingVertical: 15,
    paddingHorizontal: 16,
    borderRadius: Radius.lg,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: Palette.heroStart,
    flexShrink: 1,
    textAlign: 'center',
  },
  strictFootnote: {
    marginTop: 16,
    maxWidth: 320,
    fontSize: 11.5,
    color: 'rgba(254, 202, 202, 0.68)',
    textAlign: 'center',
    lineHeight: 17,
  },
  ghostBtn: {
    marginTop: 18,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  ghostBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.heroTextMuted,
  },
  emergencyCard: {
    marginTop: 18,
    width: '100%',
    maxWidth: 360,
    backgroundColor: 'rgba(0,0,0,0.28)',
    borderWidth: 1,
    borderColor: Palette.heroGlassBorder,
    borderRadius: Radius.lg,
    padding: 14,
    gap: 10,
  },
  emergencyTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: Palette.heroText,
    textAlign: 'center',
    ...Type.tabular,
  },
  reasonInput: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: Palette.heroEdge,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Palette.cream,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : {}),
  },
  emergencyBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  stayLockedBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
    borderRadius: Radius.sm,
    backgroundColor: Palette.heroGlass,
  },
  stayLockedText: {
    fontSize: 13,
    fontWeight: '800',
    color: Palette.heroText,
  },
  unlockBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 11,
    borderRadius: Radius.sm,
    backgroundColor: Palette.terracotta,
  },
  unlockBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: Palette.white,
    ...Type.tabular,
  },
  pressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
}));
