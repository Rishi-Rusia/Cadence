import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { AppSettings, LaundryState, RoomResetState } from '../types/fitness';
import {
  getLaundryStatus,
  getMinutesUntilBedtime,
  getRoomResetCount,
  getWasherRemainingSeconds,
  isRoomResetComplete,
} from '../services/dailyLoop';
import { formatTime12h } from '../services/notifications';
import { getLocalDateKey } from '../services/storage';

interface EveningResetCardProps {
  roomReset: RoomResetState;
  laundry: LaundryState;
  settings: AppSettings;
  onToggleRoomItem: (key: 'trash' | 'hamper' | 'deskClear') => void;
  onStartWasher: () => void;
  onMarkLaundryDone: () => void;
  onPreviewShield?: () => void;
}

function formatCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const EveningResetCard: React.FC<EveningResetCardProps> = ({
  roomReset,
  laundry,
  settings,
  onToggleRoomItem,
  onStartWasher,
  onMarkLaundryDone,
  onPreviewShield,
}) => {
  const resetCount = getRoomResetCount(roomReset);
  const resetDone = isRoomResetComplete(roomReset);
  const laundryStatus = getLaundryStatus(laundry, settings.laundryIntervalDays || 4);
  const bedInfo = getMinutesUntilBedtime(settings);
  const cutoffStr = formatTime12h(settings.bedtimeHour, settings.bedtimeMinute);
  const washedToday = laundry.lastWashedDate === getLocalDateKey();

  const [expanded, setExpanded] = useState(false);
  const [roomTimerRunning, setRoomTimerRunning] = useState(false);
  const [roomSec, setRoomSec] = useState(5 * 60);
  const [washerSec, setWasherSec] = useState(() => getWasherRemainingSeconds(laundry));

  useEffect(() => {
    setWasherSec(getWasherRemainingSeconds(laundry));
    if (!laundry.machineStartedAt) return;
    const id = setInterval(() => {
      setWasherSec(getWasherRemainingSeconds(laundry));
    }, 1000);
    return () => clearInterval(id);
  }, [laundry]);

  useEffect(() => {
    if (!roomTimerRunning) return;
    const id = setInterval(() => {
      setRoomSec((prev) => {
        if (prev <= 1) {
          setRoomTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [roomTimerRunning]);

  const washerRunning = Boolean(laundry.machineStartedAt && washerSec > 0);
  const washerFinished = Boolean(laundry.machineStartedAt && washerSec === 0);
  const includeLaundryInCount = laundryStatus.isDue || washerRunning || washerFinished || washedToday;
  const totalCount = includeLaundryInCount ? 4 : 3;
  const doneCount = resetCount + (includeLaundryInCount && washedToday ? 1 : 0);
  const allCleared = resetDone && (!laundryStatus.isDue || washedToday) && !washerRunning && !washerFinished;

  // Compact done bar once evening reset is cleared (tap to expand)
  if (allCleared && !expanded) {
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
          <Text style={styles.doneTitle}>Evening Reset Cleared</Text>
          <Text style={styles.doneSub}>
            {doneCount}/{totalCount} done · {bedInfo.isInNightLockdown ? 'Night Lockdown active' : `Bedtime ${cutoffStr}`}
          </Text>
        </View>
        <Ionicons name="chevron-down" size={17} color={Palette.sage} />
      </Pressable>
    );
  }

  const pct = Math.round((doneCount / totalCount) * 100);

  const todoItems: {
    key: 'trash' | 'hamper' | 'deskClear';
    title: string;
    subtitle: string;
  }[] = [
    {
      key: 'trash',
      title: 'Trash in bin',
      subtitle: 'Clear wrappers, cups & bottles',
    },
    {
      key: 'hamper',
      title: 'Clothes in hamper',
      subtitle: 'Nothing left on floor or chair',
    },
    {
      key: 'deskClear',
      title: 'Clear desk & bed',
      subtitle: 'Ready for tomorrow morning',
    },
  ];

  const laundrySub = washerFinished
    ? 'Cycle finished — hang clothes now'
    : washerRunning
      ? `Washing · ${Math.ceil(washerSec / 60)}m left`
      : washedToday
        ? 'Washed today'
        : laundryStatus.label;

  const laundryWarn = !washedToday && (washerFinished || laundryStatus.level === 'red' || laundryStatus.level === 'amber');

  return (
    <View style={styles.card}>
      {/* Compact To-Do Header */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.eyebrowRow}>
            <Text style={styles.eyebrow}>EVENING RESET</Text>
            <Pressable
              disabled={!bedInfo.isInNightLockdown || !onPreviewShield}
              onPress={() => onPreviewShield?.()}
              style={[
                styles.bedPill,
                bedInfo.isInNightLockdown && styles.bedPillLocked,
              ]}
            >
              <Ionicons
                name={bedInfo.isInNightLockdown ? 'lock-closed' : 'moon-outline'}
                size={10}
                color={bedInfo.isInNightLockdown ? Palette.cream : Palette.tealMid}
              />
              <Text
                style={[
                  styles.bedPillText,
                  bedInfo.isInNightLockdown && { color: Palette.cream },
                ]}
              >
                {bedInfo.isInNightLockdown ? 'LOCKED' : cutoffStr}
              </Text>
            </Pressable>
          </View>
          <Text style={styles.title}>
            {doneCount} of {totalCount} done
          </Text>
        </View>

        <View style={styles.headerActions}>
          {!resetDone && (
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                if (roomSec === 0) setRoomSec(5 * 60);
                setRoomTimerRunning((r) => !r);
              }}
              style={styles.timerChip}
            >
              <Ionicons
                name={roomTimerRunning ? 'pause' : 'timer-outline'}
                size={12}
                color={Palette.teal}
              />
              <Text style={styles.timerChipText}>
                {roomTimerRunning || roomSec < 300 ? formatCountdown(roomSec) : '5m'}
              </Text>
            </Pressable>
          )}
          {allCleared && (
            <Pressable onPress={() => setExpanded(false)} style={styles.collapseBtn}>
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
              backgroundColor: allCleared ? Palette.sage : Palette.terracotta,
            },
          ]}
        />
      </View>

      {/* Clean Vertical To-Do Checklist */}
      <View style={styles.todoList}>
        {todoItems.map((item) => {
          const done = roomReset[item.key];
          return (
            <Pressable
              key={item.key}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onToggleRoomItem(item.key);
              }}
              style={({ pressed }) => [
                styles.todoRow,
                done && styles.todoRowDone,
                pressed && { opacity: 0.85 },
              ]}
            >
              <View style={[styles.checkbox, done && styles.checkboxDone]}>
                {done && <Ionicons name="checkmark" size={14} color={Palette.white} />}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.todoTitle, done && styles.todoTitleDone]}>
                  {item.title}
                </Text>
                <Text style={styles.todoSub}>{item.subtitle}</Text>
              </View>
            </Pressable>
          );
        })}

        {/* Laundry To-Do Row */}
        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
            onMarkLaundryDone();
          }}
          style={({ pressed }) => [
            styles.todoRow,
            washedToday && !washerRunning && !washerFinished && styles.todoRowDone,
            pressed && { opacity: 0.85 },
          ]}
        >
          <View
            style={[
              styles.checkbox,
              washedToday && !washerRunning && !washerFinished && styles.checkboxDone,
            ]}
          >
            {washedToday && !washerRunning && !washerFinished && (
              <Ionicons name="checkmark" size={14} color={Palette.white} />
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              style={[
                styles.todoTitle,
                washedToday && !washerRunning && !washerFinished && styles.todoTitleDone,
              ]}
            >
              {washerFinished ? 'Hang laundry' : 'Run laundry'}
            </Text>
            <Text
              style={[
                styles.todoSub,
                laundryWarn && { color: Palette.crimson, fontWeight: '700' },
              ]}
            >
              {laundrySub}
            </Text>
          </View>
          {!washerRunning && !washerFinished && !washedToday && (
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onStartWasher();
              }}
              style={styles.inlineActionBtn}
            >
              <Ionicons name="sync-outline" size={12} color={Palette.teal} />
              <Text style={styles.inlineActionText}>75m</Text>
            </Pressable>
          )}
        </Pressable>
      </View>
    </View>
  );
};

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
    borderColor: Palette.borderHairline,
    marginBottom: 16,
    ...Shadows.card,
  },
  headerRow: {
    flexDirection: 'row',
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
  bedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.surfaceAlt,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 2,
    paddingHorizontal: 7,
    borderRadius: Radius.pill,
  },
  bedPillLocked: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  bedPillText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: Palette.tealMid,
    ...Type.tabular,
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
  timerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.surfaceAlt,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: Radius.pill,
  },
  timerChipText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: Palette.teal,
    ...Type.tabular,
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
  todoList: {
    gap: 8,
  },
  todoRow: {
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
  todoRowDone: {
    backgroundColor: Palette.sageBg,
    borderColor: 'rgba(28, 124, 84, 0.25)',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: Palette.tealMid,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxDone: {
    backgroundColor: Palette.sage,
    borderColor: Palette.sage,
  },
  todoTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: Palette.ink,
    letterSpacing: -0.15,
  },
  todoTitleDone: {
    textDecorationLine: 'line-through',
    color: Palette.inkMuted,
  },
  todoSub: {
    fontSize: 11.5,
    color: Palette.inkSecondary,
    marginTop: 1,
  },
  inlineActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderSubtle,
    paddingVertical: 6,
    paddingHorizontal: 9,
    borderRadius: Radius.sm,
  },
  inlineActionText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: Palette.teal,
    ...Type.tabular,
  },
  pressed: {
    transform: [{ scale: 0.98 }],
    opacity: 0.9,
  },
}));
