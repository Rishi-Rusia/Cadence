import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Type, createDynamicStyles } from '../theme/colors';
import { AppSettings } from '../types/fitness';
import { getCurrentLocationAndWifiSafe } from '../services/proofOfWork';
import { triggerTestEnforcerNotificationSafe } from '../services/appBlocker';
import { loadPhraseBank } from '../services/memoryBanks';
import { pickReminderPhrase, pickShameDismissLabel } from '../services/reminderCopy';

interface EnforcementProofSettingsCardProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
}

const CALL_INTERVALS = [15, 20, 25, 30];
const SNOOZE_LIMITS = [0, 1, 2];
const STRIKE_LIMITS = [2, 3, 5];
const TASK_LOCK_HOURS = [
  { h: 16, label: '4 PM' },
  { h: 18, label: '6 PM' },
  { h: 20, label: '8 PM' },
];
const STEP_COUNTS = [25, 40, 60];

export const EnforcementProofSettingsCard: React.FC<EnforcementProofSettingsCardProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const [capturingOffice, setCapturingOffice] = useState(false);

  const handleSaveOfficeHere = async () => {
    setCapturingOffice(true);
    Haptics.selectionAsync().catch(() => {});
    const res = await getCurrentLocationAndWifiSafe();
    setCapturingOffice(false);
    if (!res.ok) {
      Alert.alert('Could Not Save Office', res.error || 'Enable Location / Wi-Fi and try again.');
      return;
    }
    onUpdateSettings({
      ...settings,
      proofOfficeLocationEnabled: true,
      officeLat: typeof res.lat === 'number' ? res.lat : settings.officeLat ?? null,
      officeLng: typeof res.lng === 'number' ? res.lng : settings.officeLng ?? null,
      officeWifiSsid: res.wifiSsid || settings.officeWifiSsid || '',
      officeRadiusMeters: settings.officeRadiusMeters ?? 200,
    });
    const parts: string[] = [];
    if (res.wifiSsid) parts.push(`Wi-Fi: ${res.wifiSsid}`);
    if (typeof res.lat === 'number' && typeof res.lng === 'number') {
      parts.push(`GPS: ${res.lat.toFixed(4)}, ${res.lng.toFixed(4)}`);
    }
    Alert.alert('Office Saved', `Office proof enabled (${parts.join(' · ')}).`);
  };

  const handleTestEnforcerPing = async () => {
    Haptics.selectionAsync().catch(() => {});
    const phraseBank = await loadPhraseBank().catch(() => []);
    const picked = pickReminderPhrase({
      tag: 'Lazy / Excuses',
      tone: 'hard',
      phraseBank,
      seed: Date.now(),
    });
    const shame = pickShameDismissLabel(Date.now());
    const ok = await triggerTestEnforcerNotificationSafe(
      'REALITY CHECK · EXECUTE NOW',
      picked.text,
      'morning',
      shame
    );
    if (!ok) {
      Alert.alert(
        'Android Only',
        'Un-swipeable notifications with forced-choice buttons run natively on Android.'
      );
    }
  };

  const officeSavedSummary =
    settings.officeWifiSsid || (settings.officeLat != null && settings.officeLng != null)
      ? [
          settings.officeWifiSsid ? `Wi-Fi "${settings.officeWifiSsid}"` : null,
          settings.officeLat != null && settings.officeLng != null
            ? `GPS (${settings.officeLat.toFixed(3)}, ${settings.officeLng.toFixed(3)})`
            : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : 'No office saved yet';

  return (
    <View style={styles.root}>
      {/* SECTION 1: OVERDUE PHONE LOCKDOWN */}
      <Text style={[styles.label, { marginTop: 0 }]}>OVERDUE LOCKDOWN</Text>
      <View style={styles.switchList}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>Zero-Open Overdue Lockdown</Text>
            <Text style={styles.rowSub}>
              Hard-locks apps automatically 20m past Morning/Evening deadline — even if you never open Cadence
            </Text>
          </View>
          <Switch
            value={settings.overdueLockEnabled !== false}
            onValueChange={(v) => onUpdateSettings({ ...settings, overdueLockEnabled: v })}
            trackColor={{ false: Palette.sand, true: Palette.teal }}
            thumbColor={Palette.cream}
          />
        </View>

        <View style={styles.switchDivider} />
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>Unfinished Task / Sprint Study Lock</Text>
            <Text style={styles.rowSub}>
              Locks distracting apps after cutoff if Must-Do tasks remain or an active Sprint has 0m studied (auto-clears after Evening Wrap-Up)
            </Text>
          </View>
          <Switch
            value={settings.taskOverdueLockEnabled !== false}
            onValueChange={(v) => onUpdateSettings({ ...settings, taskOverdueLockEnabled: v })}
            trackColor={{ false: Palette.sand, true: Palette.teal }}
            thumbColor={Palette.cream}
          />
        </View>
      </View>

      <Text style={styles.label}>OVERDUE LOCK SCOPE</Text>
      <View style={styles.pillRow}>
        {(
          [
            { key: 'blocked', label: 'Blocked Apps List' },
            { key: 'total_phone', label: 'Total Phone Lock' },
          ] as const
        ).map((opt) => {
          const active = (settings.overdueLockScope ?? 'blocked') === opt.key;
          return (
            <Pressable
              key={opt.key}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onUpdateSettings({ ...settings, overdueLockScope: opt.key });
              }}
              style={[styles.pill, active && styles.pillActive]}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>{opt.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.helperSub}>
        Total Phone Lock still keeps Phone, SMS, Maps, Google Pay/UPI/Banking, Camera & Settings unlocked.
      </Text>

      {settings.taskOverdueLockEnabled !== false && (
        <>
          <Text style={styles.label}>TASK LOCK CUTOFF HOUR</Text>
          <View style={styles.pillRow}>
            {TASK_LOCK_HOURS.map((item) => {
              const active = (settings.taskLockHour ?? 18) === item.h;
              return (
                <Pressable
                  key={item.h}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onUpdateSettings({ ...settings, taskLockHour: item.h });
                  }}
                  style={[styles.pill, active && styles.pillActive]}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      {/* SECTION 2: REPEATING CALLS & UN-SWIPEABLE PINGS */}
      <Text style={styles.label}>REPEATING CALLS & UN-SWIPEABLE PINGS</Text>
      <View style={styles.switchList}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>Remove Free “Decline” on Calls</Text>
            <Text style={styles.rowSub}>
              Only allows Execute Now or limited delays; repeating calls loop all day until logged
            </Text>
          </View>
          <Switch
            value={settings.strictCallNoDecline !== false}
            onValueChange={(v) => onUpdateSettings({ ...settings, strictCallNoDecline: v })}
            trackColor={{ false: Palette.sand, true: Palette.teal }}
            thumbColor={Palette.cream}
          />
        </View>

        <View style={styles.switchDivider} />
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>Un-Swipeable Shame-Button Pings</Text>
            <Text style={styles.rowSub}>
              Full Phrase Bank text · cannot swipe away · must tap Execute or admit surrender (logs Strike)
            </Text>
          </View>
          <Switch
            value={settings.unswipeableNotificationsEnabled !== false}
            onValueChange={(v) =>
              onUpdateSettings({ ...settings, unswipeableNotificationsEnabled: v })
            }
            trackColor={{ false: Palette.sand, true: Palette.teal }}
            thumbColor={Palette.cream}
          />
        </View>
      </View>

      <Text style={styles.label}>REPEAT CALL INTERVAL (UNTIL LOGGED)</Text>
      <View style={styles.pillRow}>
        {CALL_INTERVALS.map((m) => {
          const active = (settings.repeatCallIntervalMinutes ?? 20) === m;
          return (
            <Pressable
              key={m}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onUpdateSettings({ ...settings, repeatCallIntervalMinutes: m });
              }}
              style={[styles.pill, active && styles.pillActive]}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>Every {m}m</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.dualRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>MAX CALL DELAYS</Text>
          <View style={styles.pillRow}>
            {SNOOZE_LIMITS.map((n) => {
              const active = (settings.maxCallSnoozes ?? 2) === n;
              return (
                <Pressable
                  key={n}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onUpdateSettings({ ...settings, maxCallSnoozes: n });
                  }}
                  style={[styles.pill, active && styles.pillActive]}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>
                    {n === 0 ? 'None' : `${n}x`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ flex: 1 }}>
          <Text style={styles.label}>STRIKES → 60M LOCK</Text>
          <View style={styles.pillRow}>
            {STRIKE_LIMITS.map((n) => {
              const active = (settings.strikePenaltyThreshold ?? 3) === n;
              return (
                <Pressable
                  key={n}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onUpdateSettings({ ...settings, strikePenaltyThreshold: n });
                  }}
                  style={[styles.pill, active && styles.pillActive]}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>{n}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      <Pressable onPress={handleTestEnforcerPing} style={[styles.actionBtn, { marginTop: 10 }]}>
        <Ionicons name="notifications-outline" size={14} color={Palette.terracotta} />
        <Text style={styles.actionBtnText}>Test Un-Swipeable Shame Ping</Text>
      </Pressable>

      {/* SECTION 3: PROOF-OF-WORK VERIFICATION */}
      <Text style={styles.label}>PROOF-OF-WORK VERIFICATION</Text>
      <View style={styles.switchList}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>Live Camera Proof (Morning Habits)</Text>
            <Text style={styles.rowSub}>
              Gemini Vision checks live photo for Shower, Fresh Clothes & Made Bed (deleted instantly)
            </Text>
          </View>
          <Switch
            value={settings.proofCameraHabitsEnabled !== false}
            onValueChange={(v) => onUpdateSettings({ ...settings, proofCameraHabitsEnabled: v })}
            trackColor={{ false: Palette.sand, true: Palette.teal }}
            thumbColor={Palette.cream}
          />
        </View>

        <View style={styles.switchDivider} />
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>Require Scale Photo for Weight</Text>
            <Text style={styles.rowSub}>
              Reads exact kg from your weighing scale display in Morning Check-In
            </Text>
          </View>
          <Switch
            value={Boolean(settings.proofCameraScaleRequired)}
            onValueChange={(v) => onUpdateSettings({ ...settings, proofCameraScaleRequired: v })}
            trackColor={{ false: Palette.sand, true: Palette.teal }}
            thumbColor={Palette.cream}
          />
        </View>

        <View style={styles.switchDivider} />
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>Walk Steps to Silence Morning Call</Text>
            <Text style={styles.rowSub}>
              Must physically walk out of bed before Morning Alarm unlocks Execute button
            </Text>
          </View>
          <Switch
            value={settings.proofStepAlarmEnabled !== false}
            onValueChange={(v) => onUpdateSettings({ ...settings, proofStepAlarmEnabled: v })}
            trackColor={{ false: Palette.sand, true: Palette.teal }}
            thumbColor={Palette.cream}
          />
        </View>

        <View style={styles.switchDivider} />
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>Office GPS / Wi-Fi Proof</Text>
            <Text style={styles.rowSub}>
              Verifies you are physically at Office before marking “Head out to office” ({officeSavedSummary})
            </Text>
          </View>
          <Switch
            value={Boolean(settings.proofOfficeLocationEnabled)}
            onValueChange={(v) => onUpdateSettings({ ...settings, proofOfficeLocationEnabled: v })}
            trackColor={{ false: Palette.sand, true: Palette.teal }}
            thumbColor={Palette.cream}
          />
        </View>

        <View style={styles.switchDivider} />
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.rowTitle}>Must-Do Task Output Proof</Text>
            <Text style={styles.rowSub}>
              Requires 1 specific sentence or laptop/notes photo verified by Gemini before checking off
            </Text>
          </View>
          <Switch
            value={settings.proofTaskOutputEnabled !== false}
            onValueChange={(v) => onUpdateSettings({ ...settings, proofTaskOutputEnabled: v })}
            trackColor={{ false: Palette.sand, true: Palette.teal }}
            thumbColor={Palette.cream}
          />
        </View>
      </View>

      {settings.proofStepAlarmEnabled !== false && (
        <>
          <Text style={styles.label}>MORNING ALARM STEP REQUIREMENT</Text>
          <View style={styles.pillRow}>
            {STEP_COUNTS.map((n) => {
              const active = (settings.proofStepAlarmCount ?? 40) === n;
              return (
                <Pressable
                  key={n}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onUpdateSettings({ ...settings, proofStepAlarmCount: n });
                  }}
                  style={[styles.pill, active && styles.pillActive]}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>{n} steps</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      <Pressable
        disabled={capturingOffice}
        onPress={handleSaveOfficeHere}
        style={[styles.actionBtn, { marginTop: 10 }, capturingOffice && { opacity: 0.6 }]}
      >
        <Ionicons name="location-outline" size={14} color={Palette.teal} />
        <Text style={styles.actionBtnText}>
          {capturingOffice ? 'Capturing GPS / Wi-Fi…' : 'Save Current Location & Wi-Fi as Office'}
        </Text>
      </Pressable>
    </View>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  root: {
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  label: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.05,
    color: Palette.tealMuted,
    marginTop: 16,
    marginBottom: 7,
    marginLeft: 4,
  },
  helperSub: {
    fontSize: 11,
    color: Palette.inkMuted,
    marginTop: 6,
    lineHeight: 15,
  },
  dualRow: {
    flexDirection: 'row',
    gap: 10,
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
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    overflow: 'hidden',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  switchDivider: {
    height: 1,
    backgroundColor: Palette.borderHairline,
    marginLeft: 14,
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
    lineHeight: 15,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: Radius.md,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: Palette.teal,
  },
}));
