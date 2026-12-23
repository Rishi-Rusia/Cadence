import React, { useRef } from 'react';
import {
  Animated,
  GestureResponderEvent,
  Pressable,
  PressableProps,
  StyleProp,
  ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { DURATION, EASE_OUT, PRESS_RETENTION, useReducedMotion } from '../theme/motion';

export interface TactilePressableProps extends Omit<PressableProps, 'style'> {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
  haptic?: 'none' | 'selection' | 'light' | 'medium';
}

/**
 * Tactile native-driver pressable:
 * - Scales smoothly to 0.97 on press-in (110ms strong ease-out)
 * - Releases crisply without spring overshoot
 * - Respects OS Reduce Motion and retains press inside a 12dp buffer
 */
export const TactilePressable: React.FC<TactilePressableProps> = ({
  children,
  style,
  containerStyle,
  scaleTo = 0.97,
  haptic = 'none',
  disabled,
  onPress,
  onPressIn,
  onPressOut,
  ...rest
}) => {
  const reducedMotion = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;

  const handlePressIn = (e: GestureResponderEvent) => {
    if (!reducedMotion && !disabled) {
      Animated.timing(scale, {
        toValue: scaleTo,
        duration: DURATION.press,
        easing: EASE_OUT,
        useNativeDriver: true,
      }).start();
    }
    onPressIn?.(e);
  };

  const handlePressOut = (e: GestureResponderEvent) => {
    if (!reducedMotion) {
      Animated.timing(scale, {
        toValue: 1,
        duration: DURATION.fast,
        easing: EASE_OUT,
        useNativeDriver: true,
      }).start();
    }
    onPressOut?.(e);
  };

  const handlePress = (e: GestureResponderEvent) => {
    if (haptic === 'selection') {
      Haptics.selectionAsync().catch(() => {});
    } else if (haptic === 'light') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    } else if (haptic === 'medium') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
    onPress?.(e);
  };

  return (
    <Animated.View style={[containerStyle, { transform: [{ scale }] }]}>
      <Pressable
        disabled={disabled}
        pressRetentionOffset={PRESS_RETENTION}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onPress={handlePress}
        style={style}
        {...rest}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
};
