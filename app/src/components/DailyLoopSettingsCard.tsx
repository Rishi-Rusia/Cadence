import React from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Type, createDynamicStyles } from '../theme/colors';
import { AppSettings } from '../types/fitness';
import { formatTime12h } from '../services/notifications';

interface DailyLoopSettingsCardProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onPreviewWakeCheck: () => void;
  onPreviewShield: () => void;
  onOpenPermissions?: () => void;
}

const BEDTIME_PRESETS = [
  { h: 23, m: 30 },
  { h: 0, m: 0 },
  { h: 0, m: 30 },
  { h: 1, m: 0 },
];

const LAUNDRY_INTERVALS = [3, 4, 5, 7];

export const DailyLoopSettingsCard: React.FC<DailyLoopSettingsCardProps> = ({
  settings,
  onUpdateSettings,
  onPreviewWakeCheck,
  onPreviewShield,
  onOpenPermissions,
}) => {
  const isLowFriction = settings.coachingTone === 'low_friction';

  return (
    <View style={styles.root}>
      {/* Two-Mode Coaching Tone Switch */}
      <Text style={[styles.label, { marginTop: 0 }]}>COACHING TONE</Text>
      <View style={styles.toneRow}>
        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onUpdateSettings({ ...settings, coachingTone: 'hard' });
          }}
          style={[styles.toneBtn, !isLowFriction && styles.toneBtnActive]}
        >
          <Ionicons
            name="flame"
            size={15}
            color={!isLowFriction ? Palette.cream : Palette.tealMid}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.toneTitle, !isLowFriction && { color: Palette.cream }]} numberOfLines={1}>
              Hard Mode
            </Text>
            <Text style={[styles.toneSub, !isLowFriction && { color: Palette.cream, opacity: 0.72 }]}>
              Blunt · uses Phrase Bank
            </Text>
          </View>
        </Pressable>

        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onUpdateSettings({ ...settings, coachingTone: 'low_friction' });
          }}
          style={[styles.toneBtn, isLowFriction && styles.toneBtnActive]}
        >
          <Ionicons
            name="leaf"
            size={15}
            color={isLowFriction ? Palette.cream : Palette.tealMid}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.toneTitle, isLowFriction && { color: Palette.cream }]} numberOfLines={1}>
              Low-Friction
            </Text>
            <Text style={[styles.toneSub, isLowFriction && { color: Palette.cream, opacity: 0.72 }]}>
              Calm · 1 tiny step at a time
            </Text>
          </View>
        </Pressable>
      </View>

      {/* Bedtime Cutoff */}
      <Text style={styles.label}>BEDTIME CUTOFF (NIGHT LOCKDOWN)</Text>
      <View style={styles.pillRow}>
        {BEDTIME_PRESETS.map((t) => {
          const active = settings.bedtimeHour === t.h && settings.bedtimeMinute === t.m;
          return (
            <Pressable
              key={`${t.h}-${t.m}`}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onUpdateSettings({ ...settings, bedtimeHour: t.h, bedtimeMinute: t.m });
              }}
              style={[styles.pill, active && styles.pillActive]}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>
                {formatTime12h(t.h, t.m)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Toggles */}
      <View style={styles.switchList}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>Wake-Check (T+10m & T+25m)</Text>
            <Text style={styles.rowSub}>
              1-tap “I’m up” check so you don’t crash back asleep after 9 AM
            </Text>
          </View>
          <Switch
            value={settings.wakeCheckEnabled}
            onValueChange={(v) => onUpdateSettings({ ...settings, wakeCheckEnabled: v })}
            trackColor={{ false: Palette.sand, true: Palette.teal }}
            thumbColor={Palette.cream}
          />
        </View>

        <View style={styles.switchDivider} />
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>Hourly Reality Check (8 AM – 12 AM)</Text>
            <Text style={styles.rowSub}>
              Rotates your Phrase Bank & goals every waking hour (replaces 3 PM-only ping)
            </Text>
          </View>
          <Switch
            value={settings.hourlyRealityCheckEnabled !== false}
            onValueChange={(v) =>
              onUpdateSettings({ ...settings, hourlyRealityCheckEnabled: v })
            }
            trackColor={{ false: Palette.sand, true: Palette.teal }}
            thumbColor={Palette.cream}
          />
        </View>

        {settings.hourlyRealityCheckEnabled === false && (
          <>
            <View style={styles.switchDivider} />
            <View style={styles.switchRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.rowTitle}>3 PM Slump Reality Check</Text>
                <Text style={styles.rowSub}>
                  Single afternoon Phrase Bank / goal ping when hourly mode is off
                </Text>
              </View>
              <Switch
                value={settings.slumpRemindersEnabled}
                onValueChange={(v) => onUpdateSettings({ ...settings, slumpRemindersEnabled: v })}
                trackColor={{ false: Palette.sand, true: Palette.teal }}
                thumbColor={Palette.cream}
              />
            </View>
          </>
        )}

        <View style={styles.switchDivider} />
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>Pending Task Nudges (4, 6 & 8 PM)</Text>
            <Text style={styles.rowSub}>
              Names exact unfinished tasks in your To-Do list until cleared
            </Text>
          </View>
          <Switch
            value={settings.pendingTaskRemindersEnabled !== false}
            onValueChange={(v) =>
              onUpdateSettings({
                ...settings,
                pendingTaskRemindersEnabled: v,
                pendingTaskReminderHours:
                  settings.pendingTaskReminderHours?.length > 0
                    ? settings.pendingTaskReminderHours
                    : [16, 18, 20],
              })
            }
            trackColor={{ false: Palette.sand, true: Palette.teal }}
            thumbColor={Palette.cream}
          />
        </View>
      </View>

      {/* Floating Timer Bubble Mode */}
      <Text style={styles.label}>FLOATING TIMER ORB</Text>
      <View style={styles.pillRow}>
        {(
          [
            { key: 'all', label: 'All Apps' },
            { key: 'capped', label: 'Capped Apps Only' },
            { key: 'off', label: 'Off' },
          ] as const
        ).map((opt) => {
          const active = (settings.floatingBubbleMode ?? 'all') === opt.key;
          return (
            <Pressable
              key={opt.key}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onUpdateSettings({ ...settings, floatingBubbleMode: opt.key });
              }}
              style={[styles.pill, active && styles.pillActive]}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.rowSub, { marginTop: 6 }]}>
        Translucent circular timer per app · Tap: Today / This session · Double-tap: Open Cadence · Drag to × to hide
      </Text>

      {/* Laundry Interval */}
      <Text style={styles.label}>LAUNDRY REMINDER INTERVAL</Text>
      <View style={styles.pillRow}>
        {LAUNDRY_INTERVALS.map((d) => {
          const active = (settings.laundryIntervalDays || 4) === d;
          return (
            <Pressable
              key={d}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onUpdateSettings({ ...settings, laundryIntervalDays: d });
              }}
              style={[styles.pill, active && styles.pillActive]}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>Every {d}d</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Test Buttons */}
      <View style={styles.btnRow}>
        <Pressable onPress={onPreviewWakeCheck} style={styles.testBtn}>
          <Ionicons name="sunny-outline" size={14} color={Palette.teal} />
          <Text style={styles.testBtnText}>Test Wake-Check</Text>
        </Pressable>
        <Pressable onPress={onPreviewShield} style={styles.testBtn}>
          <Ionicons name="shield-half-outline" size={14} color={Palette.teal} />
          <Text style={styles.testBtnText}>Test Shield</Text>
        </Pressable>
      </View>
      {onOpenPermissions && (
        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onOpenPermissions();
          }}
          style={[styles.testBtn, { marginTop: 8 }]}
        >
          <Ionicons name="shield-checkmark-outline" size={14} color={Palette.terracotta} />
          <Text style={styles.testBtnText}>Android Permissions Checklist</Text>
        </Pressable>
      )}
    </View>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  root: {
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: Palette.tealMuted,
    marginTop: 14,
    marginBottom: 7,
  },
  toneRow: {
    flexDirection: 'row',
    gap: 8,
  },
  toneBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    borderRadius: Radius.md,
    padding: 10,
  },
  toneBtnActive: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  toneTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: Palette.teal,
  },
  toneSub: {
    fontSize: 10,
    fontWeight: '600',
    color: Palette.inkMuted,
    marginTop: 1,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pill: {
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  pillActive: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.inkSecondary,
    ...Type.tabular,
  },
  pillTextActive: {
    color: Palette.cream,
    fontWeight: '700',
  },
  switchList: {
    marginTop: 14,
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    overflow: 'hidden',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  switchDivider: {
    height: 1,
    backgroundColor: Palette.borderHairline,
    marginLeft: 12,
  },
  rowTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Palette.ink,
  },
  rowSub: {
    fontSize: 11,
    color: Palette.inkMuted,
    marginTop: 1,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  testBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: Radius.md,
  },
  testBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: Palette.teal,
    flexShrink: 1,
  },
}));
