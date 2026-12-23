import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Shadows, createDynamicStyles } from '../theme/colors';

interface StepperCardProps {
  title: string;
  unit: string;
  value: number | null;
  defaultBase: number;
  min?: number;
  max?: number;
  decimals?: number;
  deltas: number[];
  presets?: number[];
  presetFormatter?: (n: number) => string;
  onChange: (next: number | null) => void;
  allowClear?: boolean;
  hint?: string;
}

export const StepperCard: React.FC<StepperCardProps> = ({
  title,
  unit,
  value,
  defaultBase,
  min = 0,
  max = 999999,
  decimals = 0,
  deltas,
  presets,
  presetFormatter,
  onChange,
  allowClear = true,
  hint,
}) => {
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [draftText, setDraftText] = useState('');
  const valueScale = useRef(new Animated.Value(1)).current;
  const didMount = useRef(false);

  // Tactile spring pop whenever the number updates
  useEffect(() => {
    if (!didMount.current) {
      didMount.current = true;
      return;
    }
    valueScale.setValue(1.09);
    Animated.spring(valueScale, {
      toValue: 1,
      tension: 160,
      friction: 9,
      useNativeDriver: true,
    }).start();
  }, [value, valueScale]);

  const clampAndRound = (raw: number) => {
    const clamped = Math.min(max, Math.max(min, raw));
    const factor = Math.pow(10, decimals);
    return Math.round(clamped * factor) / factor;
  };

  const applyDelta = (delta: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const base = value ?? defaultBase;
    onChange(clampAndRound(base + delta));
  };

  const selectPreset = (preset: number) => {
    Haptics.selectionAsync().catch(() => {});
    onChange(clampAndRound(preset));
  };

  const formatDisplay = (v: number | null) => {
    if (v === null) return '—';
    if (decimals > 0) return v.toFixed(decimals);
    return v.toLocaleString();
  };

  const openManualEdit = () => {
    setDraftText(value !== null ? String(value) : '');
    setEditModalOpen(true);
  };

  const commitManualEdit = () => {
    const cleaned = draftText.trim();
    if (!cleaned) {
      if (allowClear) onChange(null);
      setEditModalOpen(false);
      return;
    }
    const parsed = Number(cleaned);
    if (!Number.isNaN(parsed)) {
      onChange(clampAndRound(parsed));
    }
    setEditModalOpen(false);
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>{title}</Text>
        {allowClear && value !== null && (
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onChange(null);
            }}
            style={styles.clearBtn}
          >
            <Text style={styles.clearText}>Leave blank</Text>
          </Pressable>
        )}
      </View>

      {/* Big tactile display — tap number ONLY if you ever want exact typing */}
      <Pressable onPress={openManualEdit} style={styles.readoutBox}>
        <Animated.Text
          style={[styles.readoutValue, { transform: [{ scale: valueScale }] }]}
        >
          {formatDisplay(value)}
        </Animated.Text>
        <Text style={styles.readoutUnit}>{unit}</Text>
        <View style={styles.tapEditHint}>
          <Ionicons name="pencil-outline" size={12} color={Palette.inkMuted} />
          <Text style={styles.tapEditText}>tap number for exact</Text>
        </View>
      </Pressable>

      {hint ? <Text style={styles.hint}>{hint}</Text> : null}

      {/* Delta tap pills */}
      <View style={styles.deltaRow}>
        {deltas.map((d) => {
          const isPos = d > 0;
          const label = `${isPos ? '+' : ''}${decimals > 0 ? d.toFixed(decimals) : d}`;
          return (
            <Pressable
              key={String(d)}
              onPress={() => applyDelta(d)}
              style={({ pressed }) => [
                styles.deltaBtn,
                isPos ? styles.deltaPos : styles.deltaNeg,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.deltaText, isPos ? styles.deltaPosText : styles.deltaNegText]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* One-tap quick preset pills */}
      {presets && presets.length > 0 && (
        <View style={styles.presetWrap}>
          {presets.map((p) => {
            const isSelected = value !== null && Math.abs(value - p) < 0.001;
            const text = presetFormatter
              ? presetFormatter(p)
              : decimals > 0
                ? p.toFixed(decimals)
                : p.toLocaleString();
            return (
              <Pressable
                key={String(p)}
                onPress={() => selectPreset(p)}
                style={({ pressed }) => [
                  styles.presetPill,
                  isSelected && styles.presetPillSelected,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.presetText, isSelected && styles.presetTextSelected]}>
                  {text}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {/* Optional exact-number modal */}
      <Modal
        visible={editModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setEditModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Exact {title}</Text>
            <TextInput
              value={draftText}
              onChangeText={setDraftText}
              keyboardType={decimals > 0 ? 'decimal-pad' : 'number-pad'}
              placeholder={`Enter ${unit}`}
              placeholderTextColor={Palette.inkMuted}
              autoFocus
              style={styles.modalInput}
              onSubmitEditing={commitManualEdit}
            />
            <View style={styles.modalActions}>
              <Pressable onPress={() => setEditModalOpen(false)} style={styles.modalCancel}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={commitManualEdit} style={styles.modalConfirm}>
                <Text style={styles.modalConfirmText}>Apply</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  card: {
    backgroundColor: Palette.surface,
    borderRadius: 10,
    padding: 18,
    borderWidth: 1.5,
    borderColor: Palette.sand,
    ...Shadows.card,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: Palette.tealMuted,
  },
  clearBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
    backgroundColor: Palette.surfaceAlt,
  },
  clearText: {
    fontSize: 11,
    fontWeight: '600',
    color: Palette.inkSecondary,
  },
  readoutBox: {
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: 8,
    backgroundColor: Palette.cream,
    borderWidth: 1,
    borderColor: Palette.sandLight,
  },
  readoutValue: {
    fontSize: 44,
    fontWeight: '800',
    color: Palette.teal,
    letterSpacing: -1,
  },
  readoutUnit: {
    fontSize: 14,
    fontWeight: '600',
    color: Palette.terracotta,
    marginTop: 2,
  },
  tapEditHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  tapEditText: {
    fontSize: 11,
    color: Palette.inkMuted,
  },
  hint: {
    fontSize: 12,
    color: Palette.inkSecondary,
    textAlign: 'center',
    marginTop: 8,
  },
  deltaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 14,
  },
  deltaBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  deltaNeg: {
    backgroundColor: Palette.surfaceAlt,
    borderColor: Palette.sand,
  },
  deltaPos: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  deltaText: {
    fontSize: 14,
    fontWeight: '700',
  },
  deltaNegText: {
    color: Palette.teal,
  },
  deltaPosText: {
    color: Palette.cream,
  },
  presetWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
    justifyContent: 'center',
  },
  presetPill: {
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: 4,
    backgroundColor: Palette.cream,
    borderWidth: 1.5,
    borderColor: Palette.sand,
  },
  presetPillSelected: {
    backgroundColor: Palette.terracotta,
    borderColor: Palette.terracotta,
  },
  presetText: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.ink,
  },
  presetTextSelected: {
    color: Palette.white,
    fontWeight: '700',
  },
  pressed: {
    transform: [{ scale: 0.94 }],
    opacity: 0.9,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(16, 52, 62, 0.5)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    backgroundColor: Palette.surface,
    borderRadius: 8,
    padding: 20,
    borderWidth: 1.5,
    borderColor: Palette.sand,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Palette.teal,
    marginBottom: 12,
  },
  modalInput: {
    backgroundColor: Palette.cream,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Palette.sandDark,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 20,
    fontWeight: '700',
    color: Palette.ink,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 16,
  },
  modalCancel: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 6,
    backgroundColor: Palette.surfaceAlt,
  },
  modalCancelText: {
    fontWeight: '600',
    color: Palette.inkSecondary,
  },
  modalConfirm: {
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 6,
    backgroundColor: Palette.teal,
  },
  modalConfirmText: {
    fontWeight: '700',
    color: Palette.cream,
  },
}));
