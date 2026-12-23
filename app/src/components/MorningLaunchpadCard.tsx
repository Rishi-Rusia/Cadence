import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { HIT_SLOP } from '../theme/motion';
import { MorningLaunchpadState } from '../types/fitness';
import { getLaunchpadProgress } from '../services/dailyLoop';

interface MorningLaunchpadCardProps {
  launchpad: MorningLaunchpadState;
  laundryDue: boolean;
  laundryLabel: string;
  compactWhenDone?: boolean;
  shieldActive?: boolean;
  onToggleStep: (
    key: 'brushShower' | 'freshClothes' | 'makeBed' | 'leftForOffice' | 'lowBatteryRinse' | 'lowBatteryWeight'
  ) => void;
  onToggleLowBattery: () => void;
  onCompleteShowerFromTimer: () => void;
}

const SHOWER_DURATION_SEC = 5 * 60;

function formatMMSS(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const MorningLaunchpadCard: React.FC<MorningLaunchpadCardProps> = ({
  launchpad,
  laundryDue,
  laundryLabel,
  compactWhenDone = true,
  shieldActive = false,
  onToggleStep,
  onToggleLowBattery,
  onCompleteShowerFromTimer,
}) => {
  const progress = getLaunchpadProgress(launchpad);
  const [expanded, setExpanded] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const [timerRunning, setTimerRunning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(SHOWER_DURATION_SEC);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  // Collapse into a sleek done bar once completed (unless user explicitly expands it)
  if (progress.complete && compactWhenDone && !expanded) {
    return (
      <Pressable
        onPress={() => {
          Haptics.selectionAsync().catch(() => {});
          setExpanded(true);
        }}
        style={({ pressed }) => [styles.doneBar, pressed && styles.pressed]}
      >
        <View style={styles.doneIcon}>
          <Ionicons name="checkmark-done" size={16} color={Palette.white} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.doneTitle}>
            {progress.isLowBattery ? 'Low-Battery Floor Done' : 'Morning Launchpad Cleared'}
          </Text>
          <Text style={styles.doneSub}>
            {progress.done}/{progress.total} complete · Morning gate unlocked
          </Text>
        </View>
        <Ionicons name="chevron-down" size={17} color={Palette.sage} />
      </Pressable>
    );
  }

  const pct = Math.round((progress.done / progress.total) * 100);

  return (
    <View style={styles.card}>
      {/* Top Header */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.eyebrowRow}>
            <Text style={styles.eyebrow}>MORNING LAUNCHPAD</Text>
            {shieldActive && !progress.complete && (
              <View style={styles.gateBadge}>
                <Ionicons name="shield-half" size={10} color={Palette.terracottaDark} />
                <Text style={styles.gateBadgeText}>Apps locked</Text>
              </View>
            )}
          </View>
          <Text style={styles.title}>
            {launchpad.lowBatteryMode
              ? `Low-Battery Floor · ${progress.done}/${progress.total}`
              : `${progress.done} of ${progress.total} done`}
          </Text>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onToggleLowBattery();
            }}
            hitSlop={HIT_SLOP.sm}
            style={[
              styles.lowBattPill,
              launchpad.lowBatteryMode && styles.lowBattPillActive,
            ]}
          >
            <Ionicons
              name={launchpad.lowBatteryMode ? 'battery-half' : 'battery-half-outline'}
              size={13}
              color={launchpad.lowBatteryMode ? Palette.cream : Palette.tealMid}
            />
            <Text
              style={[
                styles.lowBattText,
                launchpad.lowBatteryMode && styles.lowBattTextActive,
              ]}
            >
              {launchpad.lowBatteryMode ? 'Low-Batt ON' : 'Heavy Day?'}
            </Text>
          </Pressable>

          {progress.complete && (
            <Pressable
              onPress={() => setExpanded(false)}
              hitSlop={HIT_SLOP.sm}
              style={styles.collapseBtn}
            >
              <Ionicons name="chevron-up" size={16} color={Palette.inkMuted} />
            </Pressable>
          )}
        </View>
      </View>

      {/* Thin Progress Track */}
      <View style={styles.track}>
        <View
          style={[
            styles.trackFill,
            {
              width: `${pct}%`,
              backgroundColor: progress.complete ? Palette.sage : Palette.terracotta,
            },
          ]}
        />
      </View>

      {launchpad.lowBatteryMode ? (
        <View style={styles.stepList}>
          <Text style={styles.lowBattHint}>
            Minimum viable morning — zero guilt, keeps your streak alive without lying to yourself.
          </Text>
          <StepRow
            checked={launchpad.lowBatteryRinse}
            icon="water-outline"
            title="2-minute rinse / splash water"
            subtitle="Feet on floor, hit the sink or quick shower"
            onPress={() => onToggleStep('lowBatteryRinse')}
          />
          <StepRow
            checked={launchpad.lowBatteryWeight}
            icon="scale-outline"
            title="Step on scale & log weight"
            subtitle="Takes 5 seconds — unlocks your phone"
            onPress={() => onToggleStep('lowBatteryWeight')}
          />
        </View>
      ) : (
        <View style={styles.stepList}>
          {/* Step 1: Brush & Shower + inline optional 5-min timer */}
          <View>
            <View style={styles.rowWrap}>
              <Pressable
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  onToggleStep('brushShower');
                }}
                style={({ pressed }) => [
                  styles.stepRow,
                  { flex: 1 },
                  launchpad.brushShower && styles.stepRowDone,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <View style={[styles.check, launchpad.brushShower && styles.checkDone]}>
                  {launchpad.brushShower && (
                    <Ionicons name="checkmark" size={14} color={Palette.white} />
                  )}
                </View>
                <Ionicons
                  name="water-outline"
                  size={17}
                  color={launchpad.brushShower ? Palette.sage : Palette.terracotta}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    style={[styles.stepTitle, launchpad.brushShower && styles.stepTitleDone]}
                  >
                    Brush teeth & shower
                  </Text>
                  <Text style={styles.stepSub}>Syncs to Sheet · resets morning fog</Text>
                </View>
                {!launchpad.brushShower && (
                  <Pressable
                    onPress={(e) => {
                      e.stopPropagation();
                      Haptics.selectionAsync().catch(() => {});
                      setTimerOpen((v) => !v);
                    }}
                    hitSlop={HIT_SLOP.sm}
                    style={styles.timerChip}
                  >
                    <Ionicons name="timer-outline" size={12} color={Palette.teal} />
                    <Text style={styles.timerChipText}>
                      {timerRunning ? formatMMSS(secondsLeft) : '5m'}
                    </Text>
                  </Pressable>
                )}
              </Pressable>
            </View>

            {timerOpen && !launchpad.brushShower && (
              <View style={styles.timerDrawer}>
                <Text style={styles.timerDigits}>{formatMMSS(secondsLeft)}</Text>
                <View style={styles.timerBtns}>
                  <Pressable
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      if (secondsLeft === 0) setSecondsLeft(SHOWER_DURATION_SEC);
                      setTimerRunning((r) => !r);
                    }}
                    style={styles.timerBtnSecondary}
                  >
                    <Ionicons
                      name={timerRunning ? 'pause' : 'play'}
                      size={14}
                      color={Palette.teal}
                    />
                    <Text style={styles.timerBtnSecondaryText} numberOfLines={1}>
                      {timerRunning ? 'Pause' : secondsLeft === 0 ? 'Restart' : 'Start'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                      setTimerRunning(false);
                      setTimerOpen(false);
                      onCompleteShowerFromTimer();
                    }}
                    style={styles.timerBtnPrimary}
                  >
                    <Ionicons name="checkmark" size={14} color={Palette.cream} />
                    <Text style={styles.timerBtnPrimaryText}>Done</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>

          {/* Step 2: Fresh clothes */}
          <StepRow
            checked={launchpad.freshClothes}
            icon="shirt-outline"
            title="Wear fresh clothes"
            subtitle={laundryDue ? `Laundry heads-up: ${laundryLabel}` : 'No staying in sleep clothes'}
            warnSubtitle={laundryDue && !launchpad.freshClothes}
            onPress={() => onToggleStep('freshClothes')}
          />

          {/* Step 3: Make bed */}
          <StepRow
            checked={launchpad.makeBed}
            icon="bed-outline"
            title="Make your bed"
            subtitle="Closes the loop on going back to sleep"
            onPress={() => onToggleStep('makeBed')}
          />

          {/* Step 4: Left for office */}
          <StepRow
            checked={launchpad.leftForOffice}
            icon="briefcase-outline"
            title="Head out to the office"
            subtitle="Tap once you leave home"
            onPress={() => onToggleStep('leftForOffice')}
          />
        </View>
      )}
    </View>
  );
};

interface StepRowProps {
  checked: boolean;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  warnSubtitle?: boolean;
  onPress: () => void;
}

const StepRow: React.FC<StepRowProps> = ({
  checked,
  icon,
  title,
  subtitle,
  warnSubtitle,
  onPress,
}) => (
  <Pressable
    onPress={() => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      onPress();
    }}
    style={({ pressed }) => [
      styles.stepRow,
      checked && styles.stepRowDone,
      pressed && { opacity: 0.85 },
    ]}
  >
    <View style={[styles.check, checked && styles.checkDone]}>
      {checked && <Ionicons name="checkmark" size={14} color={Palette.white} />}
    </View>
    <Ionicons name={icon} size={17} color={checked ? Palette.sage : Palette.tealMid} />
    <View style={{ flex: 1 }}>
      <Text style={[styles.stepTitle, checked && styles.stepTitleDone]}>{title}</Text>
      <Text
        style={[
          styles.stepSub,
          warnSubtitle && { color: Palette.amber, fontWeight: '700' },
        ]}
      >
        {subtitle}
      </Text>
    </View>
  </Pressable>
);

const styles = createDynamicStyles(() => StyleSheet.create({
  doneBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: Palette.sageBg,
    borderRadius: Radius.lg,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: 'rgba(28, 124, 84, 0.22)',
    marginBottom: 14,
  },
  doneIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Palette.sage,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: Palette.sage,
    letterSpacing: -0.15,
  },
  doneSub: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Palette.inkSecondary,
    ...Type.tabular,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: Palette.accentBorder,
    marginBottom: 16,
    ...Shadows.card,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.15,
    color: Palette.terracotta,
  },
  gateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: Palette.terracottaSoft,
    paddingVertical: 2,
    paddingHorizontal: 7,
    borderRadius: Radius.pill,
  },
  gateBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: Palette.terracottaDark,
  },
  title: {
    fontSize: 17.5,
    fontWeight: '800',
    letterSpacing: -0.35,
    color: Palette.teal,
    marginTop: 2,
    ...Type.tabular,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  lowBattPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surfaceAlt,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  lowBattPillActive: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  lowBattText: {
    fontSize: 11,
    fontWeight: '800',
    color: Palette.tealMid,
  },
  lowBattTextActive: {
    color: Palette.cream,
  },
  collapseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.surfaceAlt,
  },
  track: {
    height: 5,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surfaceAlt,
    overflow: 'hidden',
    marginTop: 12,
    marginBottom: 12,
  },
  trackFill: {
    height: '100%',
    borderRadius: Radius.pill,
  },
  lowBattHint: {
    fontSize: 12,
    color: Palette.inkSecondary,
    lineHeight: 17,
    marginBottom: 4,
  },
  stepList: {
    gap: 8,
  },
  rowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: Palette.surfaceAlt,
    borderRadius: Radius.md,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  stepRowDone: {
    backgroundColor: Palette.sageBg,
    borderColor: 'rgba(28, 124, 84, 0.25)',
  },
  check: {
    width: 23,
    height: 23,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: Palette.tealMid,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkDone: {
    backgroundColor: Palette.sage,
    borderColor: Palette.sage,
  },
  stepTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: Palette.ink,
    letterSpacing: -0.15,
  },
  stepTitleDone: {
    textDecorationLine: 'line-through',
    color: Palette.inkMuted,
  },
  stepSub: {
    fontSize: 11.5,
    color: Palette.inkSecondary,
    marginTop: 1,
  },
  timerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: Palette.surface,
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.borderSubtle,
  },
  timerChipText: {
    fontSize: 11,
    fontWeight: '800',
    color: Palette.teal,
    ...Type.tabular,
  },
  timerDrawer: {
    marginTop: 6,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: Palette.surfaceAlt,
    borderRadius: Radius.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  timerDigits: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.6,
    color: Palette.teal,
    ...Type.tabular,
  },
  timerBtns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  timerBtnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Palette.surface,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Palette.borderSubtle,
  },
  timerBtnSecondaryText: {
    fontSize: 12,
    fontWeight: '800',
    color: Palette.teal,
  },
  timerBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.teal,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: Radius.sm,
  },
  timerBtnPrimaryText: {
    fontSize: 12,
    fontWeight: '800',
    color: Palette.cream,
  },
  pressed: {
    transform: [{ scale: 0.98 }],
    opacity: 0.9,
  },
}));
