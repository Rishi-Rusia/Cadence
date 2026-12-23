import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  Vibration,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Shadows, createDynamicStyles } from '../theme/colors';
import { startNativeCallAlarm, stopNativeCallAlarm } from '../services/notifications';
import {
  startStepChallengeSafe,
  stopStepChallengeSafe,
  subscribeStepChallenge,
} from '../services/proofOfWork';

interface IncomingCallModalProps {
  visible: boolean;
  mode: 'morning' | 'evening';
  callerName: string;
  userName?: string;
  strictNoDecline?: boolean;
  stepAlarmEnabled?: boolean;
  stepAlarmTarget?: number;
  remainingSnoozes?: number;
  onPickUp: () => void;
  onSnooze: () => void;
  onDecline: () => void;
}

export const IncomingCallModal: React.FC<IncomingCallModalProps> = ({
  visible,
  mode,
  callerName,
  userName = 'Rishi',
  strictNoDecline = true,
  stepAlarmEnabled = false,
  stepAlarmTarget = 40,
  remainingSnoozes = 2,
  onPickUp,
  onSnooze,
  onDecline,
}) => {
  const [alarmMuted, setAlarmMuted] = useState(false);
  const [stepsWalked, setStepsWalked] = useState(0);
  const [stepSensorActive, setStepSensorActive] = useState(false);
  const requireSteps = Platform.OS === 'android' && mode === 'morning' && stepAlarmEnabled && stepAlarmTarget > 0;
  const stepsUnlocked = !requireSteps || !stepSensorActive || stepsWalked >= stepAlarmTarget;
  const ring1Scale = useRef(new Animated.Value(1)).current;
  const ring1Opacity = useRef(new Animated.Value(0.45)).current;
  const ring2Scale = useRef(new Animated.Value(1)).current;
  const ring2Opacity = useRef(new Animated.Value(0.35)).current;
  const pickupBounce = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      setAlarmMuted(false);
      setStepsWalked(0);
      setStepSensorActive(false);
      stopStepChallengeSafe().catch(() => {});
      stopNativeCallAlarm().catch(() => {});
      try {
        Speech.stop();
      } catch {
        // Ignore
      }
      if (Platform.OS !== 'web') {
        Vibration.cancel();
      }
      return;
    }

    if (Platform.OS === 'android') {
      Vibration.vibrate([0, 750, 550, 750, 900], true);
      startNativeCallAlarm(mode, callerName, userName).catch(() => {});
    } else if (Platform.OS === 'web') {
      const script =
        mode === 'morning'
          ? `Hey ${userName}! Check-in alarm from ${callerName}. You missed your morning check-in. Pick up to log your weight and finasteride.`
          : `Hey ${userName}! Check-in alarm from ${callerName}. You still haven't logged your evening wrap-up.`;
      try {
        Speech.speak(script, { language: 'en-IN', rate: 1.02 });
      } catch {
        // Ignore
      }
    }

    const makeRipple = (
      scaleVal: Animated.Value,
      opVal: Animated.Value,
      delay: number
    ) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.parallel([
            Animated.timing(scaleVal, {
              toValue: 1.75,
              duration: 1500,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(opVal, {
              toValue: 0,
              duration: 1500,
              useNativeDriver: true,
            }),
          ]),
          Animated.parallel([
            Animated.timing(scaleVal, { toValue: 1, duration: 0, useNativeDriver: true }),
            Animated.timing(opVal, { toValue: 0.45, duration: 0, useNativeDriver: true }),
          ]),
        ])
      );

    const bounceAnim = Animated.loop(
      Animated.sequence([
        Animated.timing(pickupBounce, {
          toValue: -8,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(pickupBounce, {
          toValue: 0,
          duration: 420,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.delay(350),
      ])
    );

    const r1 = makeRipple(ring1Scale, ring1Opacity, 0);
    const r2 = makeRipple(ring2Scale, ring2Opacity, 650);
    r1.start();
    r2.start();
    bounceAnim.start();

    return () => {
      r1.stop();
      r2.stop();
      bounceAnim.stop();
      stopNativeCallAlarm().catch(() => {});
      try {
        Speech.stop();
      } catch {
        // Ignore
      }
      if (Platform.OS !== 'web') {
        Vibration.cancel();
      }
    };
  }, [visible, mode, callerName, userName, ring1Scale, ring1Opacity, ring2Scale, ring2Opacity, pickupBounce]);

  useEffect(() => {
    if (!visible || !requireSteps) {
      setStepSensorActive(false);
      setStepsWalked(0);
      stopStepChallengeSafe().catch(() => {});
      return;
    }
    let mounted = true;
    const unsub = subscribeStepChallenge((ev) => {
      if (!mounted) return;
      setStepsWalked(ev.steps);
      if (ev.done) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    });
    startStepChallengeSafe(stepAlarmTarget)
      .then((started) => {
        if (mounted) setStepSensorActive(started);
      })
      .catch(() => {
        if (mounted) setStepSensorActive(false);
      });
    return () => {
      mounted = false;
      unsub();
      stopStepChallengeSafe().catch(() => {});
    };
  }, [visible, requireSteps, stepAlarmTarget]);

  const silenceAlarm = () => {
    stopNativeCallAlarm().catch(() => {});
    try {
      Speech.stop();
    } catch {
      // Ignore
    }
    if (Platform.OS !== 'web') {
      Vibration.cancel();
    }
  };

  const initial = (callerName.trim()[0] || 'S').toUpperCase();
  const isMorning = mode === 'morning';

  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (remainingSnoozes > 0) onSnooze();
      }}
    >
      <LinearGradient
        colors={['#131B2B', '#2F4A63', '#131B2B']}
        start={{ x: 0.15, y: 0 }}
        end={{ x: 0.85, y: 1 }}
        style={styles.root}
      >
        <SafeAreaView style={styles.safe}>
          {/* Top Incoming Label */}
          <View style={styles.topHeader}>
            <View style={styles.badge}>
              <View style={styles.pulseDot} />
              <Text style={styles.badgeText}>VOICE ALARM · CHECK-IN CALL</Text>
            </View>
          </View>

          {/* Caller Center */}
          <View style={styles.center}>
            <View style={styles.avatarWrap}>
              <Animated.View
                style={[
                  styles.ripple,
                  {
                    transform: [{ scale: ring1Scale }],
                    opacity: ring1Opacity,
                  },
                ]}
              />
              <Animated.View
                style={[
                  styles.ripple,
                  {
                    transform: [{ scale: ring2Scale }],
                    opacity: ring2Opacity,
                  },
                ]}
              />
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarLetter}>{initial}</Text>
              </View>
            </View>

            <Text style={styles.callerName}>{callerName}</Text>
            <Text style={styles.ringingLabel}>is calling you…</Text>

            <View style={styles.reasonPill}>
              <Ionicons
                name={isMorning ? 'sunny-outline' : 'moon-outline'}
                size={15}
                color="#CFEAE0"
              />
              <Text style={styles.reasonText}>
                {isMorning ? 'Missed Morning Check-In' : 'Missed Evening Wrap-Up'}
              </Text>
            </View>

            <Text style={styles.helperCopy}>
              {requireSteps && !stepsUnlocked
                ? `Get out of bed and walk ${stepAlarmTarget} steps to unlock Check-In.`
                : isMorning
                  ? 'Pick up and log Wake-Up, Weight, Finasteride & Sleep now.'
                  : 'Pick up and lock in today’s Steps, Calories, Workout & Mood.'}
            </Text>

            {requireSteps && stepSensorActive && (
              <View style={styles.stepBox}>
                <Ionicons
                  name={stepsUnlocked ? 'checkmark-circle' : 'footsteps'}
                  size={16}
                  color={stepsUnlocked ? '#86EFAC' : '#FFE7BD'}
                />
                <Text style={styles.stepBoxText}>
                  {stepsUnlocked
                    ? `STEP PROOF CLEARED (${stepsWalked}/${stepAlarmTarget})`
                    : `WALK TO SILENCE · ${stepsWalked} / ${stepAlarmTarget} STEPS`}
                </Text>
              </View>
            )}
          </View>

          {/* Bottom Controls: Mute + Snooze + Decline / Pick Up */}
          <View style={styles.bottomArea}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {!strictNoDecline && (
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    if (alarmMuted) {
                      setAlarmMuted(false);
                      startNativeCallAlarm(mode, callerName, userName).catch(() => {});
                    } else {
                      setAlarmMuted(true);
                      silenceAlarm();
                    }
                  }}
                  style={({ pressed }) => [styles.snoozePill, pressed && styles.pressed]}
                >
                  <Ionicons
                    name={alarmMuted ? 'volume-mute-outline' : 'volume-high-outline'}
                    size={16}
                    color={Palette.white}
                  />
                  <Text style={styles.snoozeText}>{alarmMuted ? 'Unmute' : 'Mute Alarm'}</Text>
                </Pressable>
              )}

              {remainingSnoozes > 0 && (
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    silenceAlarm();
                    onSnooze();
                  }}
                  style={({ pressed }) => [styles.snoozePill, pressed && styles.pressed]}
                >
                  <Ionicons name="time-outline" size={16} color={Palette.white} />
                  <Text style={styles.snoozeText}>
                    Delay 10m ({remainingSnoozes} left)
                  </Text>
                </Pressable>
              )}
            </View>

            <View style={styles.buttonsRow}>
              {!strictNoDecline && (
                <View style={styles.btnCol}>
                  <Pressable
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                      silenceAlarm();
                      onDecline();
                    }}
                    style={({ pressed }) => [
                      styles.roundBtn,
                      styles.declineBtn,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons
                      name="call"
                      size={30}
                      color={Palette.white}
                      style={{ transform: [{ rotate: '135deg' }] }}
                    />
                  </Pressable>
                  <Text style={styles.btnLabel}>Decline</Text>
                </View>
              )}

              <View style={styles.btnCol}>
                <Animated.View style={{ transform: [{ translateY: stepsUnlocked ? pickupBounce : 0 }] }}>
                  <Pressable
                    disabled={!stepsUnlocked}
                    onPress={() => {
                      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
                        () => {}
                      );
                      silenceAlarm();
                      onPickUp();
                    }}
                    style={({ pressed }) => [
                      styles.roundBtn,
                      styles.answerBtn,
                      !stepsUnlocked && { opacity: 0.38 },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons name={stepsUnlocked ? 'call' : 'lock-closed'} size={30} color={Palette.white} />
                  </Pressable>
                </Animated.View>
                <Text style={styles.btnLabel}>
                  {stepsUnlocked ? 'Execute Check-In' : `Walk ${stepAlarmTarget - stepsWalked} more`}
                </Text>
              </View>
            </View>
          </View>
        </SafeAreaView>
      </LinearGradient>
    </Modal>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  root: {
    flex: 1,
  },
  safe: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 34,
    justifyContent: 'space-between',
  },
  topHeader: {
    alignItems: 'center',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 4,
  },
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#CFEAE0',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
    color: Palette.white,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarWrap: {
    width: 170,
    height: 170,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  ripple: {
    position: 'absolute',
    width: 116,
    height: 116,
    borderRadius: 58,
    backgroundColor: '#5B91A3',
  },
  avatarCircle: {
    width: 116,
    height: 116,
    borderRadius: 58,
    backgroundColor: '#2F4A63',
    borderWidth: 3,
    borderColor: '#CFEAE0',
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.hero,
  },
  avatarLetter: {
    fontSize: 48,
    fontWeight: '800',
    color: Palette.white,
  },
  callerName: {
    fontSize: 34,
    fontWeight: '800',
    color: Palette.white,
    letterSpacing: -0.5,
  },
  ringingLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: '#CFEAE0',
    marginTop: 2,
  },
  reasonPill: {
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(207, 234, 224, 0.14)',
    paddingVertical: 8,
    paddingHorizontal: 15,
    borderRadius: 4,
  },
  reasonText: {
    fontSize: 13,
    fontWeight: '700',
    color: Palette.white,
  },
  helperCopy: {
    marginTop: 12,
    fontSize: 13.5,
    color: '#CFEAE0',
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 290,
  },
  stepBox: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 231, 189, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 231, 189, 0.35)',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 6,
  },
  stepBoxText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6,
    color: '#FFE7BD',
  },
  bottomArea: {
    alignItems: 'center',
    gap: 28,
  },
  snoozePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 4,
  },
  snoozeText: {
    fontSize: 13,
    fontWeight: '700',
    color: Palette.white,
  },
  buttonsRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingHorizontal: 18,
  },
  btnCol: {
    alignItems: 'center',
    gap: 9,
  },
  roundBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.hero,
  },
  declineBtn: {
    backgroundColor: '#D93838',
  },
  answerBtn: {
    backgroundColor: '#2A7B67',
  },
  btnLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#CFEAE0',
  },
  pressed: {
    transform: [{ scale: 0.94 }],
    opacity: 0.92,
  },
}));
