import React, { useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Shadows, createDynamicStyles } from '../theme/colors';
import { WAKE_UP_PRESETS } from '../types/fitness';
import {
  getNowWakeUpTime,
  normalizeWakeUpTime,
  shiftWakeUpTime,
  splitWakeUpTime,
} from '../services/screenTime';

interface WakeUpTimePickerProps {
  value: string | null;
  onChange: (next: string) => void;
  showNowButton?: boolean;
  compact?: boolean;
  hint?: string;
}

export const WakeUpTimePicker: React.FC<WakeUpTimePickerProps> = ({
  value,
  onChange,
  showNowButton = true,
  compact = false,
  hint,
}) => {
  const initialSplit = splitWakeUpTime(value);
  const [manualOpen, setManualOpen] = useState(false);
  const [hourDraft, setHourDraft] = useState(initialSplit.hour12);
  const [minDraft, setMinDraft] = useState(initialSplit.minute);
  const [periodDraft, setPeriodDraft] = useState<'AM' | 'PM'>(initialSplit.period);
  const [manualError, setManualError] = useState<string | null>(null);

  useEffect(() => {
    const parts = splitWakeUpTime(value);
    setHourDraft(parts.hour12);
    setMinDraft(parts.minute);
    setPeriodDraft(parts.period);
  }, [value]);

  const nowLabel = getNowWakeUpTime();

  const handleLogNow = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const nowStr = getNowWakeUpTime();
    onChange(nowStr);
    setManualError(null);
  };

  const handleShift = (deltaMins: number) => {
    Haptics.selectionAsync().catch(() => {});
    onChange(shiftWakeUpTime(value, deltaMins));
    setManualError(null);
  };

  const handleSelectPreset = (preset: string) => {
    Haptics.selectionAsync().catch(() => {});
    onChange(preset);
    setManualError(null);
  };

  const handleApplyManual = () => {
    const hNum = parseInt(hourDraft.replace(/[^0-9]/g, ''), 10);
    const mNum = parseInt(minDraft.replace(/[^0-9]/g, '') || '0', 10);
    if (Number.isNaN(hNum) || hNum < 1 || hNum > 12 || Number.isNaN(mNum) || mNum < 0 || mNum > 59) {
      setManualError('Enter hour (1–12) and minute (00–59).');
      return;
    }
    const formatted = normalizeWakeUpTime(
      `${hNum}:${String(mNum).padStart(2, '0')} ${periodDraft}`
    );
    if (!formatted) {
      setManualError('Invalid time.');
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setManualError(null);
    onChange(formatted);
    setManualOpen(false);
  };

  return (
    <View style={[styles.card, compact && styles.cardCompact]}>
      {/* Big Readout + Manual Edit Toggle */}
      <View style={styles.topRow}>
        <View>
          <Text style={styles.eyebrow}>WAKE-UP TIME</Text>
          <Text style={styles.bigValue}>{value ?? 'Not logged'}</Text>
        </View>
        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setManualOpen((o) => !o);
            setManualError(null);
          }}
          style={({ pressed }) => [
            styles.manualToggleBtn,
            manualOpen && styles.manualToggleBtnActive,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons
            name={manualOpen ? 'close-outline' : 'create-outline'}
            size={15}
            color={manualOpen ? Palette.cream : Palette.teal}
          />
          <Text
            style={[
              styles.manualToggleText,
              manualOpen && styles.manualToggleTextActive,
            ]}
          >
            {manualOpen ? 'Close' : 'Type Time'}
          </Text>
        </Pressable>
      </View>

      {/* Primary 1-Tap "I Just Woke Up" Button */}
      {showNowButton && (
        <Pressable
          onPress={handleLogNow}
          style={({ pressed }) => [styles.nowBtn, pressed && styles.pressed]}
        >
          <Ionicons name="sunny" size={18} color={Palette.cream} />
          <Text style={styles.nowBtnText}>I Just Woke Up · {nowLabel}</Text>
        </Pressable>
      )}

      {/* Optional Manual Exact Time Editor (Hour : Min + AM/PM) */}
      {manualOpen && (
        <View style={styles.manualBox}>
          <Text style={styles.manualLabel}>SET EXACT TIME MANUALLY</Text>
          <View style={styles.manualInputRow}>
            <TextInput
              value={hourDraft}
              onChangeText={(t) => setHourDraft(t.replace(/[^0-9]/g, '').slice(0, 2))}
              keyboardType="number-pad"
              placeholder="7"
              placeholderTextColor={Palette.inkMuted}
              style={styles.timeBoxInput}
              maxLength={2}
            />
            <Text style={styles.colon}>:</Text>
            <TextInput
              value={minDraft}
              onChangeText={(t) => setMinDraft(t.replace(/[^0-9]/g, '').slice(0, 2))}
              keyboardType="number-pad"
              placeholder="15"
              placeholderTextColor={Palette.inkMuted}
              style={styles.timeBoxInput}
              maxLength={2}
            />
            <View style={styles.periodToggle}>
              {(['AM', 'PM'] as const).map((p) => {
                const active = periodDraft === p;
                return (
                  <Pressable
                    key={p}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setPeriodDraft(p);
                    }}
                    style={[styles.periodBtn, active && styles.periodBtnActive]}
                  >
                    <Text
                      style={[
                        styles.periodBtnText,
                        active && styles.periodBtnTextActive,
                      ]}
                    >
                      {p}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable
              onPress={handleApplyManual}
              style={({ pressed }) => [styles.applyBtn, pressed && styles.pressed]}
            >
              <Text style={styles.applyBtnText}>Set</Text>
            </Pressable>
          </View>
          {manualError ? <Text style={styles.errorText}>{manualError}</Text> : null}
        </View>
      )}

      {/* Tactile Minute Nudgers (-15m, -5m, +5m, +15m) */}
      <View style={styles.stepperRow}>
        {[
          { label: '-15m', delta: -15 },
          { label: '-5m', delta: -5 },
          { label: '+5m', delta: 5 },
          { label: '+15m', delta: 15 },
        ].map((btn) => {
          const isPos = btn.delta > 0;
          return (
            <Pressable
              key={btn.label}
              onPress={() => handleShift(btn.delta)}
              style={({ pressed }) => [
                styles.stepBtn,
                isPos ? styles.stepBtnPos : styles.stepBtnNeg,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.stepBtnText, isPos && styles.stepBtnTextPos]}>
                {btn.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Quick Click-Only Time Presets */}
      <View style={styles.presetWrap}>
        {WAKE_UP_PRESETS.map((preset) => {
          const active = value === preset;
          return (
            <Pressable
              key={preset}
              onPress={() => handleSelectPreset(preset)}
              style={({ pressed }) => [
                styles.presetChip,
                active && styles.presetChipActive,
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.presetText,
                  active && styles.presetTextActive,
                ]}
              >
                {preset}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  card: {
    backgroundColor: Palette.surface,
    borderRadius: 10,
    padding: 20,
    borderWidth: 1.5,
    borderColor: Palette.sand,
    ...Shadows.card,
  },
  cardCompact: {
    padding: 14,
    borderRadius: 8,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    color: Palette.terracotta,
  },
  bigValue: {
    fontSize: 32,
    fontWeight: '800',
    color: Palette.teal,
    marginTop: 2,
    letterSpacing: -0.5,
  },
  manualToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 4,
    backgroundColor: Palette.cream,
    borderWidth: 1.5,
    borderColor: Palette.sand,
  },
  manualToggleBtnActive: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  manualToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: Palette.teal,
  },
  manualToggleTextActive: {
    color: Palette.cream,
  },
  nowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Palette.terracotta,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 6,
    marginBottom: 14,
    ...Shadows.pill,
  },
  nowBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: Palette.cream,
  },
  manualBox: {
    backgroundColor: Palette.cream,
    borderRadius: 6,
    padding: 12,
    borderWidth: 1.5,
    borderColor: Palette.sandDark,
    marginBottom: 14,
  },
  manualLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
    color: Palette.tealMuted,
    marginBottom: 8,
  },
  manualInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  timeBoxInput: {
    width: 48,
    height: 40,
    backgroundColor: Palette.surface,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Palette.sand,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '800',
    color: Palette.teal,
  },
  colon: {
    fontSize: 18,
    fontWeight: '800',
    color: Palette.teal,
  },
  periodToggle: {
    flexDirection: 'row',
    backgroundColor: Palette.surface,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Palette.sand,
    overflow: 'hidden',
    marginLeft: 2,
  },
  periodBtn: {
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  periodBtnActive: {
    backgroundColor: Palette.teal,
  },
  periodBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: Palette.teal,
  },
  periodBtnTextActive: {
    color: Palette.cream,
  },
  applyBtn: {
    marginLeft: 'auto',
    backgroundColor: Palette.terracotta,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 6,
  },
  applyBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: Palette.cream,
  },
  errorText: {
    marginTop: 6,
    fontSize: 11,
    fontWeight: '700',
    color: Palette.crimson,
  },
  stepperRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  stepBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnNeg: {
    backgroundColor: Palette.cream,
    borderWidth: 1.5,
    borderColor: Palette.sand,
  },
  stepBtnPos: {
    backgroundColor: Palette.teal,
  },
  stepBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: Palette.teal,
  },
  stepBtnTextPos: {
    color: Palette.cream,
  },
  presetWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  presetChip: {
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 4,
    backgroundColor: Palette.cream,
    borderWidth: 1.5,
    borderColor: Palette.sand,
  },
  presetChipActive: {
    backgroundColor: Palette.terracotta,
    borderColor: Palette.terracotta,
  },
  presetText: {
    fontSize: 12,
    fontWeight: '700',
    color: Palette.ink,
  },
  presetTextActive: {
    color: Palette.white,
  },
  hint: {
    marginTop: 12,
    fontSize: 12,
    color: Palette.inkSecondary,
    textAlign: 'center',
  },
  pressed: {
    transform: [{ scale: 0.96 }],
    opacity: 0.9,
  },
}));
