import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Radius, Shadows, Type, createDynamicStyles } from '../theme/colors';
import { DURATION, EASE_OUT, HIT_SLOP, useReducedMotion } from '../theme/motion';
import { TactilePressable } from './TactilePressable';

interface CircularStepsCardProps {
  steps: number | null;
  targetSteps: number;
  caloriesPerStep: number;
  googleFitConnected: boolean;
  isShowingLiveFit: boolean;
  refreshingSteps: boolean;
  onRefreshGoogleFit: () => void;
  onPressCard?: () => void;
}

const RING_SIZE = 114;
const STROKE = 10;

export const CircularStepsCard: React.FC<CircularStepsCardProps> = ({
  steps,
  targetSteps,
  caloriesPerStep,
  googleFitConnected,
  isShowingLiveFit,
  refreshingSteps,
  onRefreshGoogleFit,
  onPressCard,
}) => {
  const reducedMotion = useReducedMotion();
  const safeSteps = steps ?? 0;
  const safeTarget = Math.max(1, targetSteps);
  const rawPct = Math.min(100, (safeSteps / safeTarget) * 100);
  const displayPct = Math.round(rawPct);
  const remaining = Math.max(0, safeTarget - safeSteps);
  const stepBurn = Math.round(safeSteps * caloriesPerStep);
  const goalHit = safeSteps >= safeTarget;

  const progressAnim = useRef(new Animated.Value(reducedMotion ? rawPct : 0)).current;

  useEffect(() => {
    if (reducedMotion) {
      progressAnim.setValue(rawPct);
      return;
    }
    Animated.timing(progressAnim, {
      toValue: rawPct,
      duration: DURATION.chart,
      easing: EASE_OUT,
      useNativeDriver: true,
    }).start();
  }, [rawPct, progressAnim, reducedMotion]);

  // Exact clockwise circular fill from 12 o'clock (0% -> 100%)
  const rightRotate = progressAnim.interpolate({
    inputRange: [0, 50, 100],
    outputRange: ['-135deg', '45deg', '45deg'],
    extrapolate: 'clamp',
  });

  const leftRotate = progressAnim.interpolate({
    inputRange: [0, 50, 100],
    outputRange: ['-135deg', '-135deg', '45deg'],
    extrapolate: 'clamp',
  });

  const ringColor = goalHit ? Palette.sage : Palette.terracotta;

  return (
    <TactilePressable
      onPress={onPressCard}
      disabled={!onPressCard}
      haptic="selection"
      scaleTo={0.98}
      containerStyle={styles.cardWrap}
      style={styles.card}
    >
      {/* Circular Progress Ring */}
      <View style={styles.ringContainer}>
        <View style={styles.trackCircle} />

        {/* Right Half (0% -> 50%) */}
        <View style={styles.rightHalfClip}>
          <Animated.View
            style={[
              styles.halfRingRight,
              {
                borderTopColor: ringColor,
                borderRightColor: ringColor,
                transform: [{ rotate: rightRotate }],
              },
            ]}
          />
        </View>

        {/* Left Half (50% -> 100%) */}
        <View style={styles.leftHalfClip}>
          <Animated.View
            style={[
              styles.halfRingLeft,
              {
                borderBottomColor: ringColor,
                borderLeftColor: ringColor,
                transform: [{ rotate: leftRotate }],
              },
            ]}
          />
        </View>

        {/* Center Readout */}
        <View style={styles.ringCenter}>
          <Ionicons
            name="footsteps"
            size={15}
            color={goalHit ? Palette.sage : Palette.terracotta}
          />
          <Text style={styles.ringCount} numberOfLines={1} adjustsFontSizeToFit>
            {safeSteps.toLocaleString()}
          </Text>
          <Text style={[styles.ringPct, goalHit && { color: Palette.sage }]}>
            {displayPct}%
          </Text>
        </View>
      </View>

      {/* Right Details Column */}
      <View style={styles.infoCol}>
        <View style={styles.topHeader}>
          <Text style={styles.eyebrow}>DAILY STEPS</Text>
          {googleFitConnected || steps != null ? (
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                onRefreshGoogleFit();
              }}
              disabled={refreshingSteps}
              hitSlop={HIT_SLOP.sm}
              style={({ pressed }) => [styles.fitLiveBadge, pressed && { opacity: 0.75 }]}
            >
              <Ionicons name="heart" size={10} color={Palette.sage} />
              <Text style={styles.fitLiveText}>
                {refreshingSteps ? 'Syncing…' : isShowingLiveFit ? 'Fit Live' : 'Fit ↻'}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                onRefreshGoogleFit();
              }}
              disabled={refreshingSteps}
              hitSlop={HIT_SLOP.sm}
              style={({ pressed }) => [styles.fitConnectBadge, pressed && { opacity: 0.75 }]}
            >
              <Ionicons name="fitness-outline" size={10} color={Palette.terracottaDark} />
              <Text style={styles.fitConnectText}>
                {refreshingSteps ? 'Connecting…' : 'Connect Fit'}
              </Text>
            </Pressable>
          )}
        </View>

        <Text style={styles.targetHeadline}>
          {goalHit ? 'Step Goal Hit' : `${remaining.toLocaleString()} steps to go`}
        </Text>
        <Text style={styles.targetSub}>
          Target {safeTarget.toLocaleString()} steps
        </Text>

        <View style={styles.pillRow}>
          <View style={styles.burnPill}>
            <Ionicons name="flame-outline" size={12} color={Palette.terracottaDark} />
            <Text style={styles.burnText}>+{stepBurn} kcal</Text>
          </View>
        </View>
      </View>
    </TactilePressable>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  cardWrap: {
    marginBottom: 16,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    ...Shadows.card,
  },
  ringContainer: {
    width: RING_SIZE,
    height: RING_SIZE,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackCircle: {
    position: 'absolute',
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_SIZE / 2,
    borderWidth: STROKE,
    borderColor: Palette.surfaceAlt,
  },
  rightHalfClip: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: RING_SIZE / 2,
    height: RING_SIZE,
    overflow: 'hidden',
  },
  leftHalfClip: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: RING_SIZE / 2,
    height: RING_SIZE,
    overflow: 'hidden',
  },
  halfRingRight: {
    position: 'absolute',
    top: 0,
    left: -RING_SIZE / 2,
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_SIZE / 2,
    borderWidth: STROKE,
    borderBottomColor: 'transparent',
    borderLeftColor: 'transparent',
  },
  halfRingLeft: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_SIZE / 2,
    borderWidth: STROKE,
    borderTopColor: 'transparent',
    borderRightColor: 'transparent',
  },
  ringCenter: {
    width: RING_SIZE - STROKE * 2 - 4,
    height: RING_SIZE - STROKE * 2 - 4,
    borderRadius: (RING_SIZE - STROKE * 2 - 4) / 2,
    backgroundColor: Palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  ringCount: {
    fontSize: 19,
    fontWeight: '800',
    color: Palette.teal,
    marginTop: 1,
    letterSpacing: -0.5,
    ...Type.tabular,
  },
  ringPct: {
    fontSize: 11,
    fontWeight: '800',
    color: Palette.terracotta,
    ...Type.tabular,
  },
  infoCol: {
    flex: 1,
    justifyContent: 'center',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginBottom: 4,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    color: Palette.terracotta,
  },
  targetHeadline: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: Palette.teal,
    ...Type.tabular,
  },
  targetSub: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Palette.inkSecondary,
    marginTop: 2,
    ...Type.tabular,
  },
  pillRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  burnPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.surfaceAlt,
    borderWidth: 1,
    borderColor: Palette.borderHairline,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: Radius.pill,
  },
  burnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: Palette.terracottaDark,
    ...Type.tabular,
  },
  fitLiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.sageBg,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: Radius.pill,
  },
  fitLiveText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: Palette.sage,
  },
  fitConnectBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Palette.terracottaSoft,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: Radius.pill,
  },
  fitConnectText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: Palette.terracottaDark,
  },
}));
