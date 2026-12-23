import { Platform } from 'react-native';

export interface HealthConnectResult {
  available: boolean;
  permissionGranted?: boolean;
  steps?: number;
  message: string;
}

interface HealthConnectModule {
  initialize: () => Promise<boolean>;
  getGrantedPermissions?: () => Promise<Array<{ accessType: string; recordType: string }>>;
  openHealthConnectSettings?: () => void;
  requestPermission: (
    permissions: Array<{ accessType: 'read' | 'write'; recordType: string }>
  ) => Promise<Array<{ accessType: string; recordType: string }>>;
  aggregateRecord: (request: {
    recordType: string;
    timeRangeFilter: {
      operator: 'between';
      startTime: string;
      endTime: string;
    };
  }) => Promise<{ COUNT_TOTAL?: number }>;
}

function getNativeHealthConnect(): HealthConnectModule | null {
  if (Platform.OS !== 'android') return null;
  try {
    // Loaded lazily so Expo Go never crashes when the native module isn't linked
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-health-connect') as HealthConnectModule;
    if (mod && typeof mod.initialize === 'function') {
      return mod;
    }
    return null;
  } catch {
    return null;
  }
}

function getDayBounds(dateKey?: string): { startTime: string; endTime: string } {
  const now = new Date();
  let start: Date;
  let end: Date;

  if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    const [y, m, d] = dateKey.split('-').map(Number);
    start = new Date(y, m - 1, d, 0, 0, 0, 0);
    end = new Date(y, m - 1, d, 23, 59, 59, 999);
    if (end > now) end = now;
  } else {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    end = now;
  }

  return {
    startTime: start.toISOString(),
    endTime: end.toISOString(),
  };
}

export function openHealthConnectSettingsSafe(): boolean {
  const hc = getNativeHealthConnect();
  if (hc && typeof hc.openHealthConnectSettings === 'function') {
    try {
      hc.openHealthConnectSettings();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function getHealthConnectStatus(): Promise<{
  supported: boolean;
  message: string;
}> {
  if (Platform.OS !== 'android') {
    return {
      supported: false,
      message: 'Google Fit / Health Connect is Android-only.',
    };
  }

  const hc = getNativeHealthConnect();
  if (!hc) {
    return {
      supported: false,
      message: 'Requires Android APK build (unavailable in Expo Go).',
    };
  }

  try {
    const initialized = await hc.initialize();
    if (!initialized) {
      return {
        supported: false,
        message: 'Install Google Health Connect & enable “Sync Fit with Health Connect” in Google Fit.',
      };
    }
    return {
      supported: true,
      message: 'Ready — make sure “Sync Fit with Health Connect” is ON in Google Fit settings.',
    };
  } catch {
    return {
      supported: false,
      message: 'Health Connect unavailable on this device.',
    };
  }
}

/**
 * Silently reads today's steps from Google Fit via Health Connect ONLY if permission
 * is already granted — safe to call automatically on Home mount & app foreground.
 */
export async function readTodayStepsSilent(dateKey?: string): Promise<HealthConnectResult> {
  const hc = getNativeHealthConnect();
  if (!hc) {
    return { available: false, permissionGranted: false, message: 'Health Connect unavailable.' };
  }

  try {
    const initialized = await hc.initialize();
    if (!initialized) {
      return { available: false, permissionGranted: false, message: 'Health Connect not installed.' };
    }

    if (typeof hc.getGrantedPermissions === 'function') {
      const granted = await hc.getGrantedPermissions();
      const hasSteps = granted.some((p) => p.recordType === 'Steps' && p.accessType === 'read');
      if (!hasSteps) {
        return {
          available: true,
          permissionGranted: false,
          message: 'Tap to connect Google Fit steps.',
        };
      }
    }

    const { startTime, endTime } = getDayBounds(dateKey);
    const aggregate = await hc.aggregateRecord({
      recordType: 'Steps',
      timeRangeFilter: { operator: 'between', startTime, endTime },
    });

    const total = Math.round(aggregate?.COUNT_TOTAL ?? 0);
    return {
      available: true,
      permissionGranted: true,
      steps: total,
      message: `Live from Google Fit (${total.toLocaleString()} steps)`,
    };
  } catch {
    return {
      available: true,
      permissionGranted: false,
      message: 'Tap to connect Google Fit steps.',
    };
  }
}

/**
 * Interactive step sync: prompts for Steps permission if needed, then returns live steps.
 */
export async function fetchTodayStepsFromHealthConnect(
  dateKey?: string
): Promise<HealthConnectResult> {
  const hc = getNativeHealthConnect();
  if (!hc) {
    return {
      available: false,
      permissionGranted: false,
      message: 'Auto-steps requires the Android APK. Tap a preset pill below!',
    };
  }

  try {
    const initialized = await hc.initialize();
    if (!initialized) {
      return {
        available: false,
        permissionGranted: false,
        message: 'Install Google Health Connect from Play Store and enable sync in Google Fit.',
      };
    }

    const granted = await hc.requestPermission([
      { accessType: 'read', recordType: 'Steps' },
    ]);

    const hasSteps = granted.some((p) => p.recordType === 'Steps');
    if (!hasSteps) {
      return {
        available: true,
        permissionGranted: false,
        message: 'Steps permission was not granted in Health Connect.',
      };
    }

    const { startTime, endTime } = getDayBounds(dateKey);
    const aggregate = await hc.aggregateRecord({
      recordType: 'Steps',
      timeRangeFilter: { operator: 'between', startTime, endTime },
    });

    const total = Math.round(aggregate?.COUNT_TOTAL ?? 0);
    return {
      available: true,
      permissionGranted: true,
      steps: total,
      message: `Synced ${total.toLocaleString()} steps from Google Fit / Health Connect.`,
    };
  } catch (err) {
    return {
      available: false,
      permissionGranted: false,
      message:
        err instanceof Error
          ? `Health Connect unavailable (${err.message}).`
          : 'Could not read Google Fit steps.',
    };
  }
}
