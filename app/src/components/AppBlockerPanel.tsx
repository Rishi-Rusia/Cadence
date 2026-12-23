import React, { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Type, createDynamicStyles } from '../theme/colors';
import { AppSettings, BlockedAppConfig } from '../types/fitness';
import {
  ActiveLockState,
  BlockerPermissions,
  formatCapMinutes,
  getBlockerPermissions,
  getCountdownToMidnight,
  openOverlaySettingsSafe,
} from '../services/appBlocker';

interface AppBlockerPanelProps {
  settings: AppSettings;
  lockState: ActiveLockState;
  onUpdateSettings: (next: AppSettings) => void;
  onPreviewShield: (appLabel?: string, isStrict?: boolean) => void;
  onOpenPermissions?: () => void;
}

const CAP_OPTIONS: (number | null)[] = [null, 30, 45, 60, 90, 120, 180, 240];

export const AppBlockerPanel: React.FC<AppBlockerPanelProps> = ({
  settings,
  lockState,
  onUpdateSettings,
  onPreviewShield,
  onOpenPermissions,
}) => {
  const [expandedPkg, setExpandedPkg] = useState<string | null>(null);
  const [perms, setPerms] = useState<BlockerPermissions>({
    supported: Platform.OS === 'android',
    overlayGranted: false,
    usageGranted: false,
    accessibilityGranted: false,
    exactAlarmsGranted: false,
    batteryOptimizationIgnored: false,
    monitorRunning: false,
  });

  useEffect(() => {
    getBlockerPermissions().then(setPerms).catch(() => {});
  }, []);

  const hasAnyStrictLock = lockState.strictLockedPackages.length > 0;
  const midnight = getCountdownToMidnight();

  const isPkgStrictLocked = (pkg: string) => lockState.strictLockedPackages.includes(pkg);

  const toggleApp = (pkg: string) => {
    if (isPkgStrictLocked(pkg)) return; // Locked until 12:00 AM — no undo
    Haptics.selectionAsync().catch(() => {});
    const nextApps: BlockedAppConfig[] = (settings.blockedApps ?? []).map((a) =>
      a.packageName === pkg ? { ...a, enabled: !a.enabled } : a
    );
    const updated = nextApps.find((a) => a.packageName === pkg);
    if (updated && !updated.enabled && expandedPkg === pkg) {
      setExpandedPkg(null);
    }
    onUpdateSettings({ ...settings, blockedApps: nextApps });
  };

  const toggleNightOnly = (pkg: string) => {
    if (isPkgStrictLocked(pkg)) return;
    Haptics.selectionAsync().catch(() => {});
    const nextApps: BlockedAppConfig[] = (settings.blockedApps ?? []).map((a) =>
      a.packageName === pkg ? { ...a, nightOnly: !a.nightOnly } : a
    );
    onUpdateSettings({ ...settings, blockedApps: nextApps });
  };

  const cycleCap = (pkg: string) => {
    if (isPkgStrictLocked(pkg)) return;
    Haptics.selectionAsync().catch(() => {});
    const nextApps: BlockedAppConfig[] = (settings.blockedApps ?? []).map((a) => {
      if (a.packageName !== pkg) return a;
      const cur = a.dailyLimitMinutes ?? null;
      const idx = CAP_OPTIONS.indexOf(cur);
      const nextVal = CAP_OPTIONS[(idx + 1) % CAP_OPTIONS.length];
      return {
        ...a,
        dailyLimitMinutes: nextVal,
        strictLock: nextVal ? a.strictLock : false,
      };
    });
    onUpdateSettings({ ...settings, blockedApps: nextApps });
  };

  const toggleStrict = (pkg: string) => {
    if (isPkgStrictLocked(pkg)) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const nextApps: BlockedAppConfig[] = (settings.blockedApps ?? []).map((a) => {
      if (a.packageName !== pkg) return a;
      const nextStrict = !a.strictLock;
      return {
        ...a,
        strictLock: nextStrict,
        dailyLimitMinutes: nextStrict && !a.dailyLimitMinutes ? 180 : a.dailyLimitMinutes,
      };
    });
    onUpdateSettings({ ...settings, blockedApps: nextApps });
  };

  const apps = settings.blockedApps ?? [];
  const allCorePermsOn = perms.overlayGranted && perms.usageGranted;

  return (
    <View style={styles.root}>
      {hasAnyStrictLock && (
        <View style={styles.strictBanner}>
          <Ionicons name="lock-closed" size={13} color={Palette.crimson} />
          <Text style={styles.strictBannerText}>
            Hard Lock active ({lockState.strictLockedLabels.join(', ')}). Edits unlock at 12:00 AM ({midnight.label} left).
          </Text>
        </View>
      )}

      {/* Master + 3 Automatic Triggers in one quiet hairline card */}
      <View style={styles.innerCard}>
        <TriggerRow
          label="Blocker active"
          sub={lockState.primaryLabel}
          value={hasAnyStrictLock ? true : settings.appBlockerEnabled}
          disabled={hasAnyStrictLock}
          onChange={(v) => {
            if (hasAnyStrictLock) return;
            onUpdateSettings({ ...settings, appBlockerEnabled: v });
          }}
        />
        <View style={styles.divider} />
        <TriggerRow
          label="Morning Gate"
          sub="Until 4-step Launchpad is cleared"
          value={settings.morningGateLockEnabled}
          disabled={!settings.appBlockerEnabled}
          onChange={(v) => onUpdateSettings({ ...settings, morningGateLockEnabled: v })}
        />
        <View style={styles.divider} />
        <TriggerRow
          label="Daily & App Caps"
          sub={`After ${settings.targetScreenTime.toFixed(1)}h total or app cap`}
          value={hasAnyStrictLock ? true : settings.dailyCapLockEnabled}
          disabled={!settings.appBlockerEnabled || hasAnyStrictLock}
          onChange={(v) => onUpdateSettings({ ...settings, dailyCapLockEnabled: v })}
        />
        <View style={styles.divider} />
        <TriggerRow
          label="Night Lockdown"
          sub="Includes night-only apps after bedtime"
          value={settings.bedtimeLockdownEnabled}
          disabled={!settings.appBlockerEnabled}
          onChange={(v) => onUpdateSettings({ ...settings, bedtimeLockdownEnabled: v })}
        />
      </View>

      {/* Guarded Apps (tap an enabled app to edit gate/cap/hard lock) */}
      <Text style={styles.sectionLabel}>GUARDED APPS</Text>
      <View style={styles.innerCard}>
        {apps.map((app, idx) => {
          const lockedNow = isPkgStrictLocked(app.packageName);
          const isOpen = app.enabled && expandedPkg === app.packageName;
          const metaParts: string[] = [];
          if (!app.enabled) {
            metaParts.push('Off');
          } else if (lockedNow) {
            metaParts.push('Locked · 12 AM');
          } else {
            metaParts.push(app.nightOnly ? 'Night' : 'All');
            metaParts.push(formatCapMinutes(app.dailyLimitMinutes));
            if (app.strictLock) metaParts.push('Hard');
          }

          return (
            <React.Fragment key={app.packageName}>
              <View style={[styles.appRow, lockedNow && styles.appRowLocked]}>
                <Pressable
                  onPress={() => toggleApp(app.packageName)}
                  disabled={lockedNow}
                  hitSlop={6}
                  style={styles.checkWrap}
                >
                  <View
                    style={[
                      styles.check,
                      app.enabled && styles.checkOn,
                      lockedNow && {
                        backgroundColor: Palette.crimson,
                        borderColor: Palette.crimson,
                      },
                    ]}
                  >
                    {lockedNow ? (
                      <Ionicons name="lock-closed" size={10} color={Palette.white} />
                    ) : app.enabled ? (
                      <Ionicons name="checkmark" size={11} color={Palette.cream} />
                    ) : null}
                  </View>
                </Pressable>

                <Pressable
                  onPress={() => {
                    if (!app.enabled) {
                      toggleApp(app.packageName);
                      return;
                    }
                    Haptics.selectionAsync().catch(() => {});
                    setExpandedPkg((prev) =>
                      prev === app.packageName ? null : app.packageName
                    );
                  }}
                  style={styles.appMain}
                >
                  <Text
                    style={[styles.appName, !app.enabled && { color: Palette.inkMuted }]}
                    numberOfLines={1}
                  >
                    {app.label}
                  </Text>
                  <View style={styles.appMetaWrap}>
                    <Text
                      style={[
                        styles.appMeta,
                        lockedNow && { color: Palette.crimson },
                      ]}
                      numberOfLines={1}
                    >
                      {metaParts.join(' · ')}
                    </Text>
                    {app.enabled && (
                      <Ionicons
                        name={isOpen ? 'chevron-up' : 'chevron-down'}
                        size={14}
                        color={Palette.inkMuted}
                      />
                    )}
                  </View>
                </Pressable>
              </View>

              {isOpen && (
                <View style={styles.appChips}>
                  <Pressable
                    onPress={() => toggleNightOnly(app.packageName)}
                    disabled={lockedNow}
                    style={[
                      styles.miniChip,
                      app.nightOnly && styles.miniChipDark,
                      lockedNow && { opacity: 0.5 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.miniChipText,
                        app.nightOnly && { color: Palette.cream },
                      ]}
                    >
                      {app.nightOnly ? 'Night only' : 'All gates'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => cycleCap(app.packageName)}
                    disabled={lockedNow}
                    style={[styles.miniChip, lockedNow && { opacity: 0.5 }]}
                  >
                    <Text style={styles.miniChipText}>
                      Cap: {formatCapMinutes(app.dailyLimitMinutes)}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => toggleStrict(app.packageName)}
                    disabled={lockedNow}
                    style={[
                      styles.miniChip,
                      app.strictLock && styles.miniChipStrict,
                      lockedNow && { opacity: 0.5 },
                    ]}
                  >
                    <Ionicons
                      name={app.strictLock ? 'lock-closed' : 'lock-open-outline'}
                      size={10}
                      color={app.strictLock ? Palette.white : Palette.tealMid}
                    />
                    <Text
                      style={[
                        styles.miniChipText,
                        app.strictLock && { color: Palette.white },
                      ]}
                    >
                      Hard Lock
                    </Text>
                  </Pressable>
                </View>
              )}

              {idx < apps.length - 1 && <View style={styles.divider} />}
            </React.Fragment>
          );
        })}
      </View>

      {/* Android Permissions */}
      {perms.supported && (
        <Pressable
          onPress={() =>
            onOpenPermissions ? onOpenPermissions() : openOverlaySettingsSafe().catch(() => {})
          }
          style={[styles.permBtn, allCorePermsOn && styles.permOk]}
        >
          <Ionicons
            name={allCorePermsOn ? 'checkmark-circle-outline' : 'shield-outline'}
            size={14}
            color={allCorePermsOn ? Palette.sage : Palette.tealMid}
          />
          <Text style={styles.permText}>
            {allCorePermsOn
              ? perms.accessibilityGranted
                ? '0ms Accessibility + Overlay active'
                : 'Core perms active · Tap for 0ms Guard'
              : 'Setup Android permissions'}
          </Text>
        </Pressable>
      )}

      {/* Quiet Preview Buttons */}
      <View style={styles.previewRow}>
        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onPreviewShield('Instagram', false);
          }}
          style={({ pressed }) => [styles.previewBtn, pressed && { opacity: 0.75 }]}
        >
          <Text style={styles.previewBtnText} numberOfLines={1}>
            Preview shield
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            onPreviewShield('Discord', true);
          }}
          style={({ pressed }) => [styles.previewBtn, pressed && { opacity: 0.75 }]}
        >
          <Text style={[styles.previewBtnText, { color: Palette.crimson }]} numberOfLines={1}>
            Preview hard lock
          </Text>
        </Pressable>
      </View>

      <Text style={styles.note}>
        Hard Lock latches until 12:00 AM with no in-app undo. Phone, WhatsApp, Maps & Alarms stay allowed.
      </Text>
    </View>
  );
};

const TriggerRow: React.FC<{
  label: string;
  sub: string;
  value: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}> = ({ label, sub, value, disabled, onChange }) => (
  <View style={[styles.triggerRow, disabled && { opacity: 0.45 }]}>
    <View style={{ flex: 1, paddingRight: 10 }}>
      <Text style={styles.triggerLabel}>{label}</Text>
      <Text style={styles.triggerSub} numberOfLines={1}>
        {sub}
      </Text>
    </View>
    <Switch
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        Haptics.selectionAsync().catch(() => {});
        onChange(v);
      }}
      trackColor={{ false: Palette.sand, true: Palette.teal }}
      thumbColor={Palette.cream}
    />
  </View>
);

const styles = createDynamicStyles(() => StyleSheet.create({
  root: {
    gap: 10,
  },
  strictBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: Palette.crimsonBg,
    borderRadius: Radius.md,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  strictBannerText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '600',
    color: Palette.crimson,
    lineHeight: 16,
    ...Type.tabular,
  },
  innerCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    overflow: 'hidden',
  },
  triggerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  triggerLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Palette.ink,
  },
  triggerSub: {
    fontSize: 11.5,
    color: Palette.inkMuted,
    marginTop: 1,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.borderHairline,
    marginLeft: 12,
  },
  sectionLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: Palette.tealMuted,
    marginTop: 4,
    marginBottom: -4,
    marginLeft: 2,
  },
  appRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 10,
  },
  appRowLocked: {
    backgroundColor: Palette.crimsonBg,
  },
  checkWrap: {
    padding: 2,
  },
  check: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: Palette.tealMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  appMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minWidth: 0,
  },
  appName: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Palette.ink,
    flexShrink: 1,
  },
  appMetaWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
  },
  appMeta: {
    fontSize: 11.5,
    fontWeight: '500',
    color: Palette.inkMuted,
    ...Type.tabular,
  },
  appChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 12,
    paddingLeft: 42,
    paddingBottom: 10,
  },
  miniChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.cream,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: Radius.pill,
  },
  miniChipDark: {
    backgroundColor: Palette.teal,
    borderColor: Palette.teal,
  },
  miniChipStrict: {
    backgroundColor: Palette.crimson,
    borderColor: Palette.crimson,
  },
  miniChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: Palette.inkSecondary,
    ...Type.tabular,
  },
  permBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: Radius.md,
  },
  permOk: {
    backgroundColor: Palette.sageBg,
    borderColor: Palette.borderHairline,
  },
  permText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.teal,
  },
  previewRow: {
    flexDirection: 'row',
    gap: 8,
  },
  previewBtn: {
    flex: 1,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: Radius.md,
    alignItems: 'center',
  },
  previewBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: Palette.teal,
  },
  note: {
    fontSize: 11,
    color: Palette.inkMuted,
    lineHeight: 15,
    paddingHorizontal: 2,
  },
}));
