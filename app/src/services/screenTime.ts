import { NativeModules, Platform } from 'react-native';

export interface AppUsageItem {
  packageName: string;
  appName: string;
  totalMillis: number;
  minutes: number;
  hours: number;
  formatted: string;
  opens: number;
  sharePercent: number;
}

export interface ScreenTimeResult {
  available: boolean;
  permissionGranted: boolean;
  hours?: number;
  minutes?: number;
  totalOpens?: number;
  formatted?: string;
  apps?: AppUsageItem[];
  message: string;
}

interface NativeScreenTimeModule {
  hasUsageAccessPermission: () => Promise<boolean>;
  openUsageAccessSettings: () => Promise<boolean>;
  getScreenTimeForRange: (
    startMillis: number,
    endMillis: number
  ) => Promise<{
    permissionGranted: boolean;
    totalMillis: number;
    totalHours: number;
    totalMinutes?: number;
    totalOpens?: number;
    formatted: string;
    apps?: AppUsageItem[];
  }>;
}

function getNativeModule(): NativeScreenTimeModule | null {
  if (Platform.OS !== 'android') return null;
  const mod = (NativeModules as { ScreenTimeModule?: NativeScreenTimeModule }).ScreenTimeModule;
  if (mod && typeof mod.getScreenTimeForRange === 'function') {
    return mod;
  }
  return null;
}

function getDayBoundsMillis(dateKey?: string): { startMs: number; endMs: number } {
  const now = new Date();
  let start: Date;
  let end: Date;

  if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    const [y, m, d] = dateKey.split('-').map(Number);
    start = new Date(y, m - 1, d, 0, 0, 0, 0);
    end = new Date(y, m - 1, d, 23, 59, 59, 999);
    if (end.getTime() > now.getTime()) end = now;
  } else {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    end = now;
  }

  return { startMs: start.getTime(), endMs: end.getTime() };
}

export function formatHoursAsHM(hours: number | null | undefined): string {
  if (hours == null || Number.isNaN(hours)) return '—';
  const totalMins = Math.max(0, Math.round(hours * 60));
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export async function getScreenTimeStatus(): Promise<{
  supported: boolean;
  permissionGranted: boolean;
  message: string;
}> {
  if (Platform.OS !== 'android') {
    return {
      supported: false,
      permissionGranted: false,
      message: 'Auto-fetches directly from Android Digital Wellbeing / Usage Access on your phone.',
    };
  }

  const mod = getNativeModule();
  if (!mod) {
    return {
      supported: false,
      permissionGranted: false,
      message: 'Requires the latest Android APK build with native Usage Access.',
    };
  }

  try {
    const granted = await mod.hasUsageAccessPermission();
    return granted
      ? {
          supported: true,
          permissionGranted: true,
          message: 'Connected — screen time auto-fetches from your phone.',
        }
      : {
          supported: true,
          permissionGranted: false,
          message: 'One-time setup: grant Usage Access so your phone screen time syncs automatically.',
        };
  } catch {
    return {
      supported: false,
      permissionGranted: false,
      message: 'Usage Access unavailable on this device.',
    };
  }
}

export async function openUsageAccessSettingsSafe(): Promise<boolean> {
  const mod = getNativeModule();
  if (!mod) return false;
  try {
    return await mod.openUsageAccessSettings();
  } catch {
    return false;
  }
}

/**
 * Silently reads today's phone screen time ONLY when Android Usage Access is already granted.
 */
export async function readTodayScreenTimeSilent(dateKey?: string): Promise<ScreenTimeResult> {
  const mod = getNativeModule();
  if (!mod) {
    return {
      available: false,
      permissionGranted: false,
      message: 'Auto-syncs on your Android phone.',
    };
  }

  try {
    const granted = await mod.hasUsageAccessPermission();
    if (!granted) {
      return {
        available: true,
        permissionGranted: false,
        message: 'Tap to enable Usage Access for automatic screen time.',
      };
    }

    const { startMs, endMs } = getDayBoundsMillis(dateKey);
    const data = await mod.getScreenTimeForRange(startMs, endMs);
    if (!data.permissionGranted) {
      return {
        available: true,
        permissionGranted: false,
        message: 'Usage Access not granted yet.',
      };
    }

    const hours = Number(data.totalHours.toFixed(1));
    return {
      available: true,
      permissionGranted: true,
      hours,
      minutes: data.totalMinutes ?? Math.round(data.totalMillis / 60000),
      totalOpens: data.totalOpens ?? 0,
      formatted: data.formatted,
      apps: Array.isArray(data.apps) ? data.apps : [],
      message: `Phone screen time: ${data.formatted} (${hours.toFixed(1)}h)`,
    };
  } catch (err) {
    return {
      available: true,
      permissionGranted: false,
      message:
        err instanceof Error ? err.message : 'Could not read screen time from phone.',
    };
  }
}

/**
 * Interactive screen time sync: if permission isn't granted yet, opens Android Usage Access settings;
 * otherwise refreshes today's live screen time immediately.
 */
export async function fetchTodayScreenTime(dateKey?: string): Promise<ScreenTimeResult> {
  const mod = getNativeModule();
  if (!mod) {
    return {
      available: false,
      permissionGranted: false,
      message: 'Install the updated Android APK to auto-fetch screen time from your phone.',
    };
  }

  try {
    const granted = await mod.hasUsageAccessPermission();
    if (!granted) {
      await mod.openUsageAccessSettings();
      return {
        available: true,
        permissionGranted: false,
        message:
          'Opened Android Usage Access settings — enable Cadence, then come back!',
      };
    }

    return await readTodayScreenTimeSilent(dateKey);
  } catch (err) {
    return {
      available: false,
      permissionGranted: false,
      message:
        err instanceof Error ? err.message : 'Failed to fetch screen time.',
    };
  }
}

// ============================================================================
// Wake-Up Time formatting, stepping, and manual parsing helpers
// ============================================================================

export function formatDateToWakeUpTime(d: Date): string {
  const h24 = d.getHours();
  const mins = d.getMinutes();
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
}

export function getNowWakeUpTime(): string {
  return formatDateToWakeUpTime(new Date());
}

/**
 * Parses a wake-up time string ("7:15 AM", "07:15", "7.15 am", "19:30") into total minutes from midnight [0..1439].
 */
export function parseWakeUpTimeToMinutes(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/\./g, ':');

  // 12-hour format with AM/PM: "7:15 AM", "7 AM", "07:05PM"
  const m12 = cleaned.match(/^(\d{1,2})(?::(\d{1,2}))?\s*(AM|PM)$/);
  if (m12) {
    let h = Number(m12[1]);
    const min = m12[2] !== undefined ? Number(m12[2]) : 0;
    const period = m12[3];
    if (h < 1 || h > 12 || min < 0 || min > 59) return null;
    if (period === 'AM' && h === 12) h = 0;
    if (period === 'PM' && h !== 12) h += 12;
    return h * 60 + min;
  }

  // 24-hour format without AM/PM: "07:15", "7:30", "14:05"
  const m24 = cleaned.match(/^(\d{1,2}):(\d{1,2})$/);
  if (m24) {
    const h = Number(m24[1]);
    const min = Number(m24[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  }

  return null;
}

export function minutesToWakeUpTime(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
}

export function normalizeWakeUpTime(raw: string | null | undefined): string | null {
  const mins = parseWakeUpTimeToMinutes(raw);
  if (mins === null) return null;
  return minutesToWakeUpTime(mins);
}

export function shiftWakeUpTime(current: string | null | undefined, deltaMinutes: number): string {
  const baseMins = parseWakeUpTimeToMinutes(current) ?? 7 * 60 + 30; // Default 7:30 AM
  return minutesToWakeUpTime(baseMins + deltaMinutes);
}

export function splitWakeUpTime(value: string | null | undefined): {
  hour12: string;
  minute: string;
  period: 'AM' | 'PM';
} {
  const mins = parseWakeUpTimeToMinutes(value);
  if (mins === null) {
    const now = new Date();
    const h24 = now.getHours();
    return {
      hour12: String(h24 % 12 === 0 ? 12 : h24 % 12),
      minute: String(now.getMinutes()).padStart(2, '0'),
      period: h24 >= 12 ? 'PM' : 'AM',
    };
  }
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  return {
    hour12: String(h24 % 12 === 0 ? 12 : h24 % 12),
    minute: String(m).padStart(2, '0'),
    period: h24 >= 12 ? 'PM' : 'AM',
  };
}
