import React, { useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Palette, Shadows, createDynamicStyles } from '../theme/colors';

interface TactileChipProps {
  label: string;
  subtitle?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  selected: boolean;
  onPress: () => void;
  accentColor?: string;
  accentBg?: string;
  style?: ViewStyle;
  compact?: boolean;
}

export const TactileChip: React.FC<TactileChipProps> = ({
  label,
  subtitle,
  icon,
  selected,
  onPress,
  accentColor = Palette.teal,
  accentBg,
  style,
  compact = false,
}) => {
  const scale = useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    Animated.spring(scale, {
      toValue: 0.94,
      tension: 200,
      friction: 14,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scale, {
      toValue: 1,
      tension: 160,
      friction: 9,
      useNativeDriver: true,
    }).start();
  };

  const handlePress = () => {
    Haptics.selectionAsync().catch(() => {});
    onPress();
  };

  return (
    <Animated.View style={[{ transform: [{ scale }] }, style]}>
      <Pressable
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={[
          styles.base,
          compact ? styles.compact : styles.regular,
          selected
            ? {
                backgroundColor: accentBg ?? accentColor,
                borderColor: accentColor,
              }
            : styles.unselected,
        ]}
      >
        {icon && (
          <Ionicons
            name={icon}
            size={compact ? 16 : 20}
            color={selected ? (accentBg ? accentColor : Palette.cream) : Palette.teal}
            style={styles.icon}
          />
        )}
        <View style={styles.textWrap}>
          <Text
            numberOfLines={1}
            style={[
              compact ? styles.labelCompact : styles.label,
              selected && {
                color: accentBg ? accentColor : Palette.cream,
                fontWeight: '700',
              },
            ]}
          >
            {label}
          </Text>
          {subtitle ? (
            <Text
              numberOfLines={1}
              style={[
                styles.subtitle,
                selected && {
                  color: accentBg ? accentColor : Palette.sand,
                  opacity: 0.9,
                },
              ]}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  );
};

const styles = createDynamicStyles(() => StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 6,
    ...Shadows.pill,
  },
  regular: {
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  compact: {
    paddingVertical: 9,
    paddingHorizontal: 13,
    borderRadius: 4,
  },
  unselected: {
    backgroundColor: Palette.surface,
    borderColor: Palette.sand,
  },
  icon: {
    marginRight: 8,
  },
  textWrap: {
    flexShrink: 1,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: Palette.ink,
  },
  labelCompact: {
    fontSize: 13,
    fontWeight: '600',
    color: Palette.ink,
  },
  subtitle: {
    fontSize: 11,
    color: Palette.inkSecondary,
    marginTop: 2,
  },
}));
