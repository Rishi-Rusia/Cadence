import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';

interface WakeCheckModalProps {
  visible: boolean;
  step: 1 | 2;
  phrase: string;
  onConfirmAwake: () => void;
  onExpired: () => void;
  onClose?: () => void;
}

const WINDOW_SECONDS = 60;

export const WakeCheckModal: React.FC<WakeCheckModalProps> = ({
  visible,
  step,
  phrase,
  onConfirmAwake,
  onExpired,
  onClose,
}) => {
  const [secondsLeft, setSecondsLeft] = useState(WINDOW_SECONDS);

  useEffect(() => {
    if (!visible) {
      setSecondsLeft(WINDOW_SECONDS);
      return;
    }
    setSecondsLeft(WINDOW_SECONDS);
    const id = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          onExpired();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [visible, step, onExpired]);

  const pct = Math.round((secondsLeft / WINDOW_SECONDS) * 100);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <Ionicons name="sunny" size={28} color={Palette.cream} />
          </View>
          <Text style={styles.eyebrow}>
            WAKE-CHECK {step}/2 · {step === 1 ? 'T+10 MIN' : 'T+25 MIN'}
          </Text>
          <Text style={styles.title}>Still awake & out of bed?</Text>
          <Text style={styles.phrase}>{phrase}</Text>

          <View style={styles.timerRow}>
            <Text style={styles.timerLabel}>Confirm before alarm re-rings</Text>
            <Text style={styles.timerVal}>{secondsLeft}s</Text>
          </View>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${pct}%` }]} />
          </View>

          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              onConfirmAwake();
            }}
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
          >
            <Ionicons name="checkmark-circle" size={20} color={Palette.cream} />
            <Text style={styles.primaryText}>I’m Up & Moving</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(9, 10, 13, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xxl,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    ...Shadows.hero,
  },
  iconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Palette.teal,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  eyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: Palette.terracotta,
    ...Type.tabular,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: Palette.teal,
    marginTop: 6,
    textAlign: 'center',
  },
  phrase: {
    fontSize: 14,
    color: Palette.inkSecondary,
    textAlign: 'center',
    lineHeight: 21,
    marginTop: 10,
    marginBottom: 20,
  },
  timerRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  timerLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.inkMuted,
  },
  timerVal: {
    fontSize: 12,
    fontWeight: '800',
    color: Palette.terracotta,
    ...Type.tabular,
  },
  track: {
    width: '100%',
    height: 6,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surfaceAlt,
    overflow: 'hidden',
    marginBottom: 20,
  },
  fill: {
    height: '100%',
    backgroundColor: Palette.terracotta,
    borderRadius: Radius.pill,
  },
  primaryBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Palette.teal,
    paddingVertical: 15,
    borderRadius: Radius.lg,
    ...Shadows.pill,
  },
  primaryText: {
    fontSize: 15.5,
    fontWeight: '800',
    color: Palette.cream,
  },
  pressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
}));
