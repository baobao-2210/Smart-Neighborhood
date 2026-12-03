import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Platform,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  ViewStyle,
  TouchableOpacityProps,
} from 'react-native';
import { COLORS, RADIUS, SPACING } from '@/constants/theme';
import { AppText } from './AppText';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';

interface AppButtonProps extends TouchableOpacityProps {
  title: string;
  variant?: ButtonVariant;
  loading?: boolean;
  icon?: React.ReactNode;
  fullWidth?: boolean;
  style?: ViewStyle;
}

export function AppButton({
  title,
  variant = 'primary',
  loading = false,
  disabled = false,
  icon,
  fullWidth = false,
  style,
  onPressIn,
  onPressOut,
  ...rest
}: AppButtonProps) {
  const isDisabled = disabled || loading;
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const opacityAnim = useRef(new Animated.Value(1)).current;
  const colorAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (variant !== 'primary' || isDisabled) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(colorAnim, { toValue: 1, duration: 2400, useNativeDriver: false }),
        Animated.timing(colorAnim, { toValue: 2, duration: 2400, useNativeDriver: false }),
        Animated.timing(colorAnim, { toValue: 0, duration: 2400, useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [variant, isDisabled, colorAnim]);

  const animatedPrimaryBg = colorAnim.interpolate({
    inputRange: [0, 1, 2],
    outputRange: ['#2563EB', '#3B82F6', '#3898EC'],
  });

  const handlePressIn = (e: any) => {
    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: 0.94,
        useNativeDriver: true,
        speed: 50,
        bounciness: 5,
      }),
      Animated.timing(opacityAnim, {
        toValue: 0.88,
        duration: 90,
        useNativeDriver: true,
      }),
    ]).start();
    onPressIn?.(e);
  };

  const handlePressOut = (e: any) => {
    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: 1,
        useNativeDriver: true,
        speed: 32,
        bounciness: 10,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 140,
        useNativeDriver: true,
      }),
    ]).start();
    onPressOut?.(e);
  };

  const getContainerStyle = (): ViewStyle => {
    switch (variant) {
      case 'secondary':
        return { backgroundColor: COLORS.primaryLight };
      case 'outline':
        return {
          backgroundColor: 'transparent',
          borderWidth: 1.5,
          borderColor: COLORS.primary,
        };
      case 'danger':
        return { backgroundColor: COLORS.danger };
      case 'ghost':
        return { backgroundColor: 'transparent' };
      default:
        return { backgroundColor: COLORS.primary };
    }
  };

  const getTextColor = (): string => {
    switch (variant) {
      case 'secondary':
      case 'outline':
      case 'ghost':
        return COLORS.primary;
      default:
        return COLORS.textInverse;
    }
  };

  return (
    <Animated.View
      style={[
        fullWidth && styles.fullWidth,
        { opacity: opacityAnim, transform: [{ scale: scaleAnim }] },
      ]}
    >
      <Animated.View
        style={[
          styles.baseWrap,
          getContainerStyle(),
          variant === 'primary' && !isDisabled && { backgroundColor: animatedPrimaryBg },
          (variant === 'primary' || variant === 'danger') && styles.elevated,
          fullWidth && styles.fullWidth,
          isDisabled && styles.disabled,
          style,
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.9}
          disabled={isDisabled}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          style={[styles.base, fullWidth && styles.fullWidth]}
          {...rest}
        >
          {loading ? (
            <ActivityIndicator size="small" color={getTextColor()} />
          ) : (
            <>
              {icon}
              <AppText
                variant="body"
                semibold
                color={getTextColor()}
                style={icon ? styles.textWithIcon : undefined}
              >
                {title}
              </AppText>
            </>
          )}
        </TouchableOpacity>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  baseWrap: {
    borderRadius: RADIUS.full,
    overflow: 'hidden',
  },
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.xl,
    borderRadius: RADIUS.full,
    minHeight: 48,
  },
  elevated: {
    ...Platform.select({
      ios: {
        shadowColor: '#1D4ED8',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.2,
        shadowRadius: 8,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  fullWidth: {
    width: '100%',
  },
  disabled: {
    opacity: 0.55,
  },
  textWithIcon: {
    marginLeft: SPACING.sm,
  },
});
