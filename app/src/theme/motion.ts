import { useEffect, useState } from 'react';
import { AccessibilityInfo, Easing } from 'react-native';

/**
 * Design-engineered motion primitives:
 * - Strong ease-out cubic-bezier(0.23, 1, 0.32, 1) for decisive, immediate UI motion
 * - Critically damped settle curves with zero cartoonish bounce
 * - Reduced-motion aware across Android, iOS, and Web
 */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);

export const DURATION = {
  press: 110,
  fast: 160,
  normal: 220,
  chart: 500,
} as const;

export const HIT_SLOP = {
  sm: { top: 8, bottom: 8, left: 8, right: 8 },
  md: { top: 12, bottom: 12, left: 12, right: 12 },
} as const;

export const PRESS_RETENTION = {
  top: 12,
  bottom: 12,
  left: 12,
  right: 12,
} as const;

let cachedReduceMotion: boolean | null = null;

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(cachedReduceMotion ?? false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        cachedReduceMotion = enabled;
        if (mounted) setReduced(enabled);
      })
      .catch(() => {});

    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      cachedReduceMotion = enabled;
      if (mounted) setReduced(enabled);
    });

    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  return reduced;
}
