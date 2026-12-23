import React, { useEffect, useRef, useState } from 'react';
import { Alert, Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Type, createDynamicStyles } from '../theme/colors';
import { FocusSessionState } from '../types/fitness';
import { ForestTreeArt, getGrowthStageLabel } from './ForestTreeArt';

interface StudyLockModalProps {
  session: FocusSessionState;
  displaySeconds: number;
  phrase: string;
  onPause: () => void;
  onResume: () => void;
  onExtendMinutes: (extraMinutes: number) => void;
  onEmergencyAbort: (logElapsed: boolean) => void;
  onFinishNormal: (logElapsed: boolean) => void;
}

const EMERGENCY_HOLD_SECONDS = 15;

function formatCountdown(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const StudyLockModal: React.FC<StudyLockModalProps> = ({
  session,
  displaySeconds,
  phrase,
  onPause,
  onResume,
  onExtendMinutes,
  onEmergencyAbort,
  onFinishNormal,
}) => {
  const total = Math.max(1, session.totalSeconds || session.presetMinutes * 60);
  const elapsed = Math.max(0, total - displaySeconds);
  const elapsedMins = Math.floor(elapsed / 60);
  const progress = Math.min(1, Math.max(0, elapsed / total));
  const pct = Math.round(progress * 100);
  const isPaused = session.paused;
  const isStrict = session.strict !== false;

  // 15-second continuous hold gate for Emergency Mode (anti-impulse escape in Strict Lock)
  const [holdingEmergency, setHoldingEmergency] = useState(false);
  const [holdElapsedMs, setHoldElapsedMs] = useState(0);
  const [showHoldHint, setShowHoldHint] = useState(false);
  const holdTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const holdStartRef = useRef<number>(0);
  const lastHapticSecRef = useRef<number>(0);

  // Subtle living breath animation on the tree container
  const pulseAnim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!session.active || isPaused) {
      pulseAnim.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.035, duration: 2200, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1.0, duration: 2200, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [session.active, isPaused, pulseAnim]);

  const stopHold = () => {
    if (holdTimerRef.current) {
      clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHoldingEmergency(false);
    setHoldElapsedMs(0);
    lastHapticSecRef.current = 0;
  };

  useEffect(() => {
    if (!session.active) {
      stopHold();
      setShowHoldHint(false);
    }
    return () => stopHold();
  }, [session.active]);

  const triggerEmergencyDialog = () => {
    stopHold();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    const actions: { text: string; style?: 'cancel' | 'destructive' | 'default'; onPress?: () => void }[] = [
      { text: 'Keep Studying', style: 'cancel' },
    ];
    if (elapsedMins >= 5) {
      actions.push({
        text: `End & Log ${elapsedMins}m (+1 Strike)`,
        style: 'destructive',
        onPress: () => onEmergencyAbort(true),
      });
    }
    actions.push({
      text: 'Abort & Wilt Tree (+1 Strike)',
      style: 'destructive',
      onPress: () => onEmergencyAbort(false),
    });

    Alert.alert(
      'Emergency Mode Unlocked',
      'Ending a Strict Study Lock early wilts this tree in your forest and logs +1 daily Strike.',
      actions
    );
  };

  const handleEmergencyPressIn = () => {
    setShowHoldHint(true);
    setHoldingEmergency(true);
    holdStartRef.current = Date.now();
    lastHapticSecRef.current = 0;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    if (holdTimerRef.current) clearInterval(holdTimerRef.current);
    holdTimerRef.current = setInterval(() => {
      const ms = Date.now() - holdStartRef.current;
      setHoldElapsedMs(ms);
      const sec = Math.floor(ms / 1000);
      if (sec > 0 && sec % 3 === 0 && sec !== lastHapticSecRef.current) {
        lastHapticSecRef.current = sec;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      }
      if (ms >= EMERGENCY_HOLD_SECONDS * 1000) {
        triggerEmergencyDialog();
      }
    }, 100);
  };

  const handleEmergencyPressOut = () => {
    if (holdElapsedMs < EMERGENCY_HOLD_SECONDS * 1000) {
      stopHold();
    }
  };

  const handleNormalStop = () => {
    Haptics.selectionAsync().catch(() => {});
    if (elapsedMins >= 1) {
      Alert.alert(
        'End Focus Session?',
        `You have studied for ${elapsedMins} minute${elapsedMins === 1 ? '' : 's'}.`,
        [
          { text: 'Keep Going', style: 'cancel' },
          {
            text: `Finish & Log ${elapsedMins}m`,
            onPress: () => onFinishNormal(true),
          },
          {
            text: 'Discard Session',
            style: 'destructive',
            onPress: () => onFinishNormal(false),
          },
        ]
      );
    } else {
      onFinishNormal(false);
    }
  };

  const holdPct = Math.min(100, (holdElapsedMs / (EMERGENCY_HOLD_SECONDS * 1000)) * 100);
  const holdRemainingSec = Math.max(
    0,
    Math.ceil((EMERGENCY_HOLD_SECONDS * 1000 - holdElapsedMs) / 1000)
  );
  const stageLabel = getGrowthStageLabel(progress, false);

  return (
    <Modal
      visible={session.active}
      animationType="fade"
      // Strictly non-dismissable via hardware back button during strict lock
      onRequestClose={() => {
        if (!isStrict) handleNormalStop();
      }}
    >
      <LinearGradient
        colors={
          isPaused
            ? ['#231911', '#352416', '#16100C']
            : ['#1A2115', '#27311D', '#15120E']
        }
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={styles.root}
      >
        <View style={styles.inner}>
          {/* Status Pill */}
          <View style={[styles.statusPill, isPaused && styles.statusPillPaused]}>
            <View style={[styles.dot, isPaused && styles.dotPaused]} />
            <Text style={[styles.statusText, isPaused && styles.statusTextPaused]}>
              {isPaused
                ? isStrict
                  ? 'PAUSED · LOCK STILL ACTIVE'
                  : 'PAUSED'
                : isStrict
                  ? 'STRICT FOREST LOCK · ACTIVE'
                  : 'FOREST FOCUS · ACTIVE'}
            </Text>
          </View>

          {/* Living Growing Tree Ring */}
          <Animated.View
            style={[
              styles.treeStageOuter,
              { transform: [{ scale: pulseAnim }] },
            ]}
          >
            <View style={styles.treeStageInner}>
              <ForestTreeArt
                progress={progress}
                species={session.treeSpecies ?? 'oak'}
                size="lg"
              />
            </View>
          </Animated.View>

          <Text style={styles.stageLabel}>
            {stageLabel.toUpperCase()} · {pct}%
          </Text>

          {/* Countdown Digits */}
          <Text
            style={styles.digits}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.62}
          >
            {formatCountdown(displaySeconds)}
          </Text>

          {/* Progress Bar */}
          <View style={styles.track}>
            <View
              style={[
                styles.trackFill,
                {
                  width: `${pct}%`,
                  backgroundColor: isPaused ? '#FBBF24' : Palette.terracotta,
                },
              ]}
            />
          </View>
          <Text style={styles.metaLine}>
            {session.presetMinutes}m target · {elapsedMins}m elapsed
          </Text>

          {/* Topic + Mode Pill */}
          <View style={styles.topicPill}>
            <Ionicons name="book-outline" size={14} color={Palette.heroText} />
            <Text style={styles.topicText} numberOfLines={1}>
              {session.label || 'Deep Work'}
            </Text>
            <View style={styles.modeTag}>
              <Text style={styles.modeTagText}>{session.mode || 'Coding'}</Text>
            </View>
          </View>

          {phrase ? (
            <View style={styles.phraseBox}>
              <Text style={styles.phraseText}>“{phrase}”</Text>
            </View>
          ) : null}

          {/* Primary Controls Row: Pause/Resume + Extend +15m */}
          <View style={styles.actionsRow}>
            <Pressable
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                if (isPaused) onResume();
                else onPause();
              }}
              style={({ pressed }) => [
                styles.pauseBtn,
                isPaused && styles.resumeBtn,
                pressed && { transform: [{ scale: 0.97 }], opacity: 0.92 },
              ]}
            >
              <Ionicons
                name={isPaused ? 'play' : 'pause'}
                size={18}
                color={isPaused ? Palette.heroStart : Palette.heroText}
              />
              <Text style={[styles.pauseBtnText, isPaused && styles.resumeBtnText]}>
                {isPaused ? 'Resume' : 'Pause'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onExtendMinutes(15);
              }}
              style={({ pressed }) => [
                styles.extendBtn,
                pressed && { transform: [{ scale: 0.97 }], opacity: 0.9 },
              ]}
            >
              <Ionicons name="add-circle-outline" size={17} color={Palette.heroText} />
              <Text style={styles.extendBtnText}>+15m</Text>
            </Pressable>
          </View>

          {/* Emergency Mode (Strict Lock) OR Normal Stop */}
          {isStrict ? (
            <View style={styles.emergencyWrap}>
              <Pressable
                onPressIn={handleEmergencyPressIn}
                onPressOut={handleEmergencyPressOut}
                style={[
                  styles.emergencyBtn,
                  holdingEmergency && styles.emergencyBtnHolding,
                ]}
              >
                <View
                  style={[
                    styles.emergencyFill,
                    { width: `${holdPct}%` },
                  ]}
                />
                <View style={styles.emergencyLabelRow}>
                  <Ionicons
                    name="warning-outline"
                    size={15}
                    color={holdingEmergency ? '#FFFFFF' : 'rgba(248, 113, 113, 0.9)'}
                  />
                  <Text
                    style={[
                      styles.emergencyText,
                      holdingEmergency && { color: '#FFFFFF' },
                    ]}
                  >
                    {holdingEmergency
                      ? `HOLD EMERGENCY END (${holdRemainingSec}s)…`
                      : 'Emergency Mode (Hold 15s)'}
                  </Text>
                </View>
              </Pressable>
              {showHoldHint && !holdingEmergency && (
                <Text style={styles.holdHint}>
                  Keep holding for 15 continuous seconds to break lock (logs +1 Strike & wilts tree).
                </Text>
              )}
            </View>
          ) : (
            <Pressable
              onPress={handleNormalStop}
              style={({ pressed }) => [styles.normalStopBtn, pressed && { opacity: 0.78 }]}
            >
              <Ionicons name="stop-circle-outline" size={16} color={Palette.heroTextMuted} />
              <Text style={styles.normalStopText}>End Focus Session</Text>
            </Pressable>
          )}

          <Text style={styles.footnote}>
            {isStrict
              ? 'Pausing freezes the clock without unlocking apps. Phone calls, alarms & UPI still work.'
              : 'Normal Focus mode tracks your session & grows your tree without locking other apps.'}
          </Text>
        </View>
      </LinearGradient>
    </Modal>
  );
};

const styles = createDynamicStyles(() =>
  StyleSheet.create({
    root: { flex: 1 },
    inner: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 26,
      paddingVertical: 20,
    },
    statusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: 'rgba(255, 231, 189, 0.08)',
      borderWidth: 1,
      borderColor: 'rgba(255, 231, 189, 0.18)',
      paddingVertical: 6,
      paddingHorizontal: 14,
      borderRadius: Radius.pill,
      marginBottom: 18,
    },
    statusPillPaused: {
      backgroundColor: 'rgba(251, 191, 36, 0.14)',
      borderColor: 'rgba(251, 191, 36, 0.35)',
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: '#889063',
    },
    dotPaused: {
      backgroundColor: '#FBBF24',
    },
    statusText: {
      fontSize: 10.5,
      fontWeight: '800',
      letterSpacing: 1.15,
      color: Palette.heroText,
    },
    statusTextPaused: {
      color: '#FDE68A',
    },
    treeStageOuter: {
      width: 184,
      height: 184,
      borderRadius: 92,
      borderWidth: 2.5,
      borderColor: 'rgba(136, 144, 99, 0.48)',
      backgroundColor: 'rgba(136, 144, 99, 0.09)',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 10,
    },
    treeStageInner: {
      width: 164,
      height: 164,
      borderRadius: 82,
      borderWidth: 1,
      borderColor: 'rgba(255, 231, 189, 0.18)',
      backgroundColor: 'rgba(15, 19, 12, 0.5)',
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    stageLabel: {
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 1.2,
      color: '#B5BD8E',
      marginBottom: 4,
      ...Type.tabular,
    },
    digits: {
      fontSize: 58,
      fontWeight: '900',
      letterSpacing: -1.8,
      color: Palette.heroText,
      ...Type.tabular,
    },
    track: {
      width: '100%',
      maxWidth: 300,
      height: 7,
      borderRadius: Radius.pill,
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
      overflow: 'hidden',
      marginTop: 10,
    },
    trackFill: {
      height: '100%',
      borderRadius: Radius.pill,
    },
    metaLine: {
      fontSize: 12,
      fontWeight: '700',
      color: Palette.heroTextMuted,
      marginTop: 7,
      ...Type.tabular,
    },
    topicPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      maxWidth: '100%',
      backgroundColor: 'rgba(255, 231, 189, 0.08)',
      borderWidth: 1,
      borderColor: 'rgba(255, 231, 189, 0.16)',
      paddingVertical: 7,
      paddingHorizontal: 13,
      borderRadius: Radius.pill,
      marginTop: 14,
    },
    topicText: {
      fontSize: 13,
      fontWeight: '700',
      color: Palette.heroText,
      flexShrink: 1,
    },
    modeTag: {
      backgroundColor: 'rgba(136, 144, 99, 0.28)',
      paddingVertical: 2,
      paddingHorizontal: 8,
      borderRadius: Radius.pill,
    },
    modeTagText: {
      fontSize: 10.5,
      fontWeight: '800',
      color: Palette.heroText,
    },
    phraseBox: {
      marginTop: 14,
      paddingHorizontal: 16,
      paddingVertical: 11,
      borderRadius: Radius.lg,
      backgroundColor: 'rgba(255, 231, 189, 0.06)',
      borderWidth: 1,
      borderColor: 'rgba(255, 231, 189, 0.12)',
      width: '100%',
      maxWidth: 330,
    },
    phraseText: {
      fontSize: 13,
      fontWeight: '600',
      fontStyle: 'italic',
      color: Palette.heroText,
      textAlign: 'center',
      lineHeight: 19,
    },
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 18,
    },
    pauseBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 13,
      paddingHorizontal: 26,
      borderRadius: Radius.pill,
      backgroundColor: 'rgba(255, 231, 189, 0.12)',
      borderWidth: 1,
      borderColor: 'rgba(255, 231, 189, 0.26)',
    },
    resumeBtn: {
      backgroundColor: Palette.heroText,
      borderColor: Palette.heroText,
    },
    pauseBtnText: {
      fontSize: 14.5,
      fontWeight: '800',
      color: Palette.heroText,
    },
    resumeBtnText: {
      color: Palette.heroStart,
    },
    extendBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingVertical: 13,
      paddingHorizontal: 16,
      borderRadius: Radius.pill,
      backgroundColor: 'rgba(136, 144, 99, 0.22)',
      borderWidth: 1,
      borderColor: 'rgba(136, 144, 99, 0.42)',
    },
    extendBtnText: {
      fontSize: 14,
      fontWeight: '800',
      color: Palette.heroText,
      ...Type.tabular,
    },
    emergencyWrap: {
      width: '100%',
      maxWidth: 280,
      marginTop: 14,
      alignItems: 'center',
    },
    emergencyBtn: {
      width: '100%',
      height: 42,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: 'rgba(248, 113, 113, 0.35)',
      backgroundColor: 'rgba(220, 38, 38, 0.10)',
      overflow: 'hidden',
      justifyContent: 'center',
      alignItems: 'center',
    },
    emergencyBtnHolding: {
      borderColor: 'rgba(248, 113, 113, 0.85)',
    },
    emergencyFill: {
      position: 'absolute',
      left: 0,
      top: 0,
      bottom: 0,
      backgroundColor: 'rgba(220, 38, 38, 0.72)',
    },
    emergencyLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      zIndex: 1,
    },
    emergencyText: {
      fontSize: 12,
      fontWeight: '800',
      color: 'rgba(248, 113, 113, 0.92)',
      ...Type.tabular,
    },
    holdHint: {
      fontSize: 11,
      color: '#FCA5A5',
      textAlign: 'center',
      marginTop: 6,
      lineHeight: 15,
    },
    normalStopBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 14,
      paddingVertical: 9,
      paddingHorizontal: 18,
      borderRadius: Radius.pill,
      backgroundColor: 'rgba(255, 255, 255, 0.06)',
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.14)',
    },
    normalStopText: {
      fontSize: 12.5,
      fontWeight: '700',
      color: Palette.heroTextMuted,
    },
    footnote: {
      fontSize: 11,
      color: Palette.heroTextMuted,
      textAlign: 'center',
      marginTop: 14,
      lineHeight: 16,
      maxWidth: 300,
    },
  })
);
