import React, { useCallback, useEffect, useState } from 'react';
import {
  AppState,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import {
  BlockerPermissions,
  getBlockerPermissions,
  openAccessibilitySettingsSafe,
  openBatteryOptimizationSettingsSafe,
  openExactAlarmSettingsSafe,
  openOverlaySettingsSafe,
} from '../services/appBlocker';
import { openUsageAccessSettingsSafe } from '../services/screenTime';
import { ensureNotificationPermission } from '../services/notifications';

interface PermissionsOnboardingModalProps {
  visible: boolean;
  onClose: () => void;
  onPermissionsChanged?: (allCoreGranted: boolean, missingCount: number) => void;
}

export interface FullPermissionSnapshot {
  supported: boolean;
  notifications: boolean;
  exactAlarms: boolean;
  usage: boolean;
  overlay: boolean;
  accessibility: boolean;
  batteryUnrestricted: boolean;
  missingCoreCount: number;
  allGranted: boolean;
}

export async function checkAllAppPermissions(): Promise<FullPermissionSnapshot> {
  if (Platform.OS !== 'android') {
    return {
      supported: false,
      notifications: true,
      exactAlarms: true,
      usage: true,
      overlay: true,
      accessibility: true,
      batteryUnrestricted: true,
      missingCoreCount: 0,
      allGranted: true,
    };
  }
  const [notif, blocker]: [{ status: string }, BlockerPermissions] = await Promise.all([
    Notifications.getPermissionsAsync().catch(() => ({ status: 'undetermined' })),
    getBlockerPermissions(),
  ]);
  const notifications = notif.status === 'granted';
  const exactAlarms = blocker.exactAlarmsGranted;
  const usage = blocker.usageGranted;
  const overlay = blocker.overlayGranted;
  const accessibility = blocker.accessibilityGranted;
  const batteryUnrestricted = blocker.batteryOptimizationIgnored;

  const missingCoreCount = [usage, overlay, accessibility].filter((v) => !v).length;
  const allGranted =
    notifications && exactAlarms && usage && overlay && accessibility && batteryUnrestricted;
  return {
    supported: true,
    notifications,
    exactAlarms,
    usage,
    overlay,
    accessibility,
    batteryUnrestricted,
    missingCoreCount,
    allGranted,
  };
}

export const PermissionsOnboardingModal: React.FC<PermissionsOnboardingModalProps> = ({
  visible,
  onClose,
  onPermissionsChanged,
}) => {
  const [snap, setSnap] = useState<FullPermissionSnapshot>({
    supported: Platform.OS === 'android',
    notifications: false,
    exactAlarms: false,
    usage: false,
    overlay: false,
    accessibility: false,
    batteryUnrestricted: false,
    missingCoreCount: 2,
    allGranted: false,
  });

  const refresh = useCallback(async () => {
    const next = await checkAllAppPermissions();
    setSnap(next);
    onPermissionsChanged?.(next.missingCoreCount === 0, next.missingCoreCount);
  }, [onPermissionsChanged]);

  useEffect(() => {
    if (!visible) return;
    refresh().catch(() => {});
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh().catch(() => {});
    });
    return () => sub.remove();
  }, [visible, refresh]);

  const items = [
    {
      key: 'usage',
      title: 'Usage Access (Screen Time & Guard)',
      desc: 'Tracks screen time & detects when blocked apps open — no Accessibility permission needed (Google Pay safe).',
      granted: snap.usage,
      core: true,
      icon: 'phone-portrait-outline' as const,
      action: async () => {
        await openUsageAccessSettingsSafe();
      },
    },
    {
      key: 'overlay',
      title: 'Display Over Other Apps',
      desc: 'Draws the full-screen Hard Lock shield and floating Ghost Orb timer over apps.',
      granted: snap.overlay,
      core: true,
      icon: 'layers-outline' as const,
      action: async () => {
        await openOverlaySettingsSafe();
      },
    },
    {
      key: 'accessibility',
      title: '0ms Instant Guard (Accessibility)',
      desc: 'Instant 0ms kick-out on locked apps & Ghost Orb timer. If greyed out: App Info → ⋮ → Allow restricted settings.',
      granted: snap.accessibility,
      core: true,
      icon: 'flash-outline' as const,
      action: async () => {
        await openAccessibilitySettingsSafe();
      },
    },
    {
      key: 'battery',
      title: 'Unrestricted Battery',
      desc: 'Keeps the lightweight background app guard awake so Android doesn’t pause Hard Lock.',
      granted: snap.batteryUnrestricted,
      core: false,
      icon: 'battery-charging-outline' as const,
      action: async () => {
        await openBatteryOptimizationSettingsSafe();
      },
    },
    {
      key: 'notifications',
      title: 'Notifications',
      desc: 'Delivers Morning/Evening check-ins, Wake-Check, and 4 / 6 / 8 PM pending-task nudges.',
      granted: snap.notifications,
      core: false,
      icon: 'notifications-outline' as const,
      action: async () => {
        await ensureNotificationPermission();
        await refresh();
      },
    },
    {
      key: 'exactAlarms',
      title: 'Alarms & Reminders',
      desc: 'Keeps missed check-in calls and reminder pings firing at the exact minute.',
      granted: snap.exactAlarms,
      core: false,
      icon: 'alarm-outline' as const,
      action: async () => {
        await openExactAlarmSettingsSafe();
      },
    },
  ];

  const grantedCount = items.filter((i) => i.granted).length;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <View style={styles.headerBadge}>
            <Ionicons name="shield-half" size={16} color={Palette.terracotta} />
            <Text style={styles.headerBadgeText}>
              {snap.supported ? `${grantedCount}/${items.length} GRANTED` : 'ANDROID SETUP'}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onClose();
            }}
            style={styles.closeBtn}
          >
            <Ionicons name="close" size={20} color={Palette.teal} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <Text style={styles.title}>Enable App Lock & Tracking</Text>
          <Text style={styles.subtitle}>
            Android requires you to toggle these manually once. Tap each row below, turn on{' '}
            <Text style={{ fontWeight: '800', color: Palette.teal }}>Cadence</Text>,
            then press Back — this list ticks itself off automatically.
          </Text>

          {!snap.supported && (
            <View style={styles.webNote}>
              <Ionicons name="information-circle-outline" size={16} color={Palette.tealMid} />
              <Text style={styles.webNoteText}>
                You’re viewing the web preview. Install the Android APK on your phone to grant native permissions and activate the blocker.
              </Text>
            </View>
          )}

          <View style={styles.list}>
            {items.map((item) => (
              <Pressable
                key={item.key}
                disabled={!snap.supported}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  item.action().catch(() => {});
                }}
                style={({ pressed }) => [
                  styles.row,
                  item.granted && styles.rowGranted,
                  pressed && snap.supported && { opacity: 0.85 },
                ]}
              >
                <View style={[styles.iconBox, item.granted && styles.iconBoxGranted]}>
                  <Ionicons
                    name={item.granted ? 'checkmark' : item.icon}
                    size={18}
                    color={item.granted ? Palette.white : Palette.teal}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.rowTitleLine}>
                    <Text style={styles.rowTitle}>{item.title}</Text>
                    {item.core && !item.granted && (
                      <View style={styles.reqPill}>
                        <Text style={styles.reqPillText}>REQUIRED</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.rowDesc}>{item.desc}</Text>
                </View>
                <View style={[styles.actionPill, item.granted && styles.actionPillDone]}>
                  <Text style={[styles.actionText, item.granted && styles.actionTextDone]}>
                    {item.granted ? 'ON' : 'Enable'}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>

          <View style={styles.tipBox}>
            <Ionicons name="bulb-outline" size={15} color={Palette.terracottaDark} />
            <Text style={styles.tipText}>
              <Text style={{ fontWeight: '800' }}>Note on Discord:</Text> By default, Discord is set
              to <Text style={{ fontWeight: '700' }}>Night only</Text> with a{' '}
              <Text style={{ fontWeight: '700' }}>3h daily cap</Text> (Hard Lock until 12 AM once hit).
              During a Study Timer, all distracting apps lock immediately regardless of cap. Change
              per-app rules anytime in <Text style={{ fontWeight: '700' }}>More → Screen</Text>.
            </Text>
          </View>

          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              onClose();
            }}
            style={({ pressed }) => [styles.doneBtn, pressed && { opacity: 0.9 }]}
          >
            <Text style={styles.doneBtnText}>
              {snap.allGranted || !snap.supported ? 'All Set — Continue' : 'I’ll Finish Later'}
            </Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: Palette.cream },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 6,
  },
  headerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 5,
    paddingHorizontal: 11,
    borderRadius: Radius.pill,
  },
  headerBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.9,
    color: Palette.teal,
    ...Type.tabular,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { padding: 20, paddingBottom: 38 },
  title: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.6,
    color: Palette.teal,
  },
  subtitle: {
    fontSize: 13.5,
    color: Palette.inkSecondary,
    lineHeight: 20,
    marginTop: 6,
    marginBottom: 18,
  },
  webNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Palette.surfaceAlt,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    borderRadius: Radius.md,
    padding: 12,
    marginBottom: 14,
  },
  webNoteText: { flex: 1, fontSize: 12, color: Palette.inkSecondary, lineHeight: 17 },
  list: { gap: 10 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    ...Shadows.card,
  },
  rowGranted: {
    backgroundColor: Palette.sageBg,
    borderColor: 'rgba(28, 124, 84, 0.28)',
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 6,
    backgroundColor: Palette.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBoxGranted: {
    backgroundColor: Palette.sage,
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  rowTitle: { fontSize: 14.5, fontWeight: '800', color: Palette.teal },
  reqPill: {
    backgroundColor: Palette.terracottaSoft,
    paddingVertical: 1.5,
    paddingHorizontal: 6,
    borderRadius: Radius.pill,
  },
  reqPillText: { fontSize: 8.5, fontWeight: '800', color: Palette.terracottaDark, letterSpacing: 0.6 },
  rowDesc: { fontSize: 11.5, color: Palette.inkSecondary, lineHeight: 16, marginTop: 2 },
  actionPill: {
    backgroundColor: Palette.teal,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
  },
  actionPillDone: {
    backgroundColor: Palette.sageBg,
  },
  actionText: { fontSize: 11.5, fontWeight: '800', color: Palette.cream },
  actionTextDone: { color: Palette.sage },
  tipBox: {
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: Palette.surfaceAlt,
    borderRadius: Radius.md,
    padding: 12,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
  },
  tipText: { flex: 1, fontSize: 11.5, color: Palette.inkSecondary, lineHeight: 17 },
  doneBtn: {
    marginTop: 22,
    backgroundColor: Palette.teal,
    paddingVertical: 15,
    borderRadius: Radius.lg,
    alignItems: 'center',
    ...Shadows.pill,
  },
  doneBtnText: { fontSize: 15, fontWeight: '800', color: Palette.cream },
}));
