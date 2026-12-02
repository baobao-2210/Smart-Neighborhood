import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Platform,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Tabs, useRouter, useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS } from '@/constants/theme';
import { AppText } from '@/components';
import { InAppNotificationBanner } from '@/components/InAppNotificationBanner';
import { useMyNotifications } from '@/services/noticeService';
import { useAuthStore } from '@/store/useAuthStore';

function CustomBottomTabBar({ state, descriptors, navigation }: any) {
  const router = useRouter();
  const segments = useSegments();
  const insets = useSafeAreaInsets();
  const { data: notifData } = useMyNotifications();
  const unreadCount = notifData?.unreadCount ?? 0;
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1, duration: 1800, useNativeDriver: false }),
        Animated.timing(pulseAnim, { toValue: 2, duration: 1800, useNativeDriver: false }),
        Animated.timing(pulseAnim, { toValue: 0, duration: 1800, useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulseAnim]);

  const centerBgColor = pulseAnim.interpolate({
    inputRange: [0, 1, 2],
    outputRange: ['#1D4ED8', '#7C3AED', '#0EA5E9'],
  });

  const ringColor = pulseAnim.interpolate({
    inputRange: [0, 1, 2],
    outputRange: ['#BFDBFE', '#DDD6FE', '#A5F3FC'],
  });

  // Ẩn thanh bottom nổi khi đang ở màn hình chi tiết/form (nhắn tin chi tiết, tạo bài, chi tiết phản ánh, thông báo)
  const leaf = segments[segments.length - 1];
  const hideBar =
    segments.length >= 3 &&
    (leaf === 'create' ||
      leaf === 'notifications' ||
      leaf === '[id]' ||
      leaf === 'report-create');
  if (hideBar) return null;

  const visibleRoutes = [
    { name: 'feed', href: '/(tabs)/feed', label: 'Bản tin', icon: 'newspaper-outline', activeIcon: 'newspaper' },
    { name: 'connect', href: '/(tabs)/connect', label: 'Tin nhắn', icon: 'chatbox-ellipses-outline', activeIcon: 'chatbox-ellipses', badge: unreadCount },
    { name: '__CREATE__', href: '/(tabs)/feed/create', label: 'Đăng bài', isCenter: true },
    { name: 'ranking/index', href: '/(tabs)/ranking', label: 'BXH', icon: 'trophy-outline', activeIcon: 'trophy' },
    { name: 'profile/index', href: '/(tabs)/profile', label: 'Cá nhân', icon: 'person-outline', activeIcon: 'person' },
  ];

  const activeRouteName = state?.routes?.[state?.index ?? 0]?.name;

  const handleCenterPress = () => {
    Animated.sequence([
      Animated.spring(scaleAnim, { toValue: 0.9, useNativeDriver: true, speed: 40 }),
      Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, speed: 30 }),
    ]).start();
    router.push('/(tabs)/feed/create' as any);
  };

  return (
    <View style={styles.floatingContainer} pointerEvents="box-none">
      <View
        style={[
          styles.barWrap,
          {
            marginBottom: Math.max(insets.bottom, 10) + 12,
          },
        ]}
      >
        {visibleRoutes.map((item) => {
          if (item.isCenter) {
            return (
              <TouchableOpacity
                key="center-create"
                activeOpacity={0.9}
                onPress={handleCenterPress}
                style={styles.centerSlot}
              >
                <Animated.View
                  style={[
                    styles.centerCircle,
                    {
                      backgroundColor: centerBgColor,
                      borderColor: ringColor,
                      transform: [{ scale: scaleAnim }],
                    },
                  ]}
                >
                  <Ionicons name="camera-outline" size={25} color={COLORS.textInverse} />
                </Animated.View>
                <AppText
                  variant="caption"
                  semibold
                  color={COLORS.primary}
                  style={styles.centerLabel}
                >
                  {item.label}
                </AppText>
              </TouchableOpacity>
            );
          }

          const routeIndex = state?.routes?.findIndex((r: any) => r.name === item.name) ?? -1;
          const focused = activeRouteName === item.name;
          const route = routeIndex >= 0 ? state.routes[routeIndex] : null;

          const onPress = () => {
            if (navigation?.emit && route) {
              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!focused && !event.defaultPrevented) {
                navigation.navigate(route.name);
              }
              return;
            }
            if (!focused) {
              router.navigate(item.href as any);
            }
          };

          return (
            <TouchableOpacity
              key={item.name}
              activeOpacity={0.8}
              onPress={onPress}
              style={styles.tabSlot}
            >
              <View style={[styles.iconPill, focused && styles.iconPillActive]}>
                <Ionicons
                  name={(focused ? item.activeIcon : item.icon) as any}
                  size={21}
                  color={focused ? COLORS.primary : COLORS.textMuted}
                />
                {item.badge && item.badge > 0 ? (
                  <View style={styles.badge}>
                    <AppText variant="label" color="#FFFFFF" style={{ fontSize: 9, lineHeight: 11 }}>
                      {item.badge > 99 ? '99+' : item.badge}
                    </AppText>
                  </View>
                ) : null}
              </View>
              <AppText
                variant="caption"
                semibold={focused}
                color={focused ? COLORS.primary : COLORS.textMuted}
                style={{ fontSize: 11 }}
              >
                {item.label}
              </AppText>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const router = useRouter();
  const { isAuthenticated, isHydrated } = useAuthStore();

  useEffect(() => {
    if (isHydrated && !isAuthenticated) {
      router.replace('/(auth)/login');
    }
  }, [isHydrated, isAuthenticated, router]);

  return (
    <View style={{ flex: 1 }}>
      <InAppNotificationBanner />
      <Tabs
        screenOptions={{ headerShown: false }}
        tabBar={(props) => <CustomBottomTabBar {...props} />}
      >
        <Tabs.Screen name="feed" options={{ title: 'Bản tin' }} />
        <Tabs.Screen name="connect" options={{ title: 'Tin nhắn' }} />
        <Tabs.Screen name="ranking/index" options={{ title: 'BXH' }} />
        <Tabs.Screen name="profile/index" options={{ title: 'Cá nhân' }} />
        <Tabs.Screen name="notice/index" options={{ href: null }} />
        <Tabs.Screen name="map/index" options={{ href: null }} />
        <Tabs.Screen name="residents/index" options={{ href: null }} />
      </Tabs>
    </View>
  );
}

const styles = StyleSheet.create({
  floatingContainer: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 0,
  },
  barWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    backgroundColor: '#FFFFFF',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingTop: 10,
    paddingBottom: 10,
    paddingHorizontal: 8,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.12,
        shadowRadius: 20,
      },
      android: {
        elevation: 12,
      },
    }),
  },
  tabSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  iconPill: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
    position: 'relative',
  },
  iconPillActive: {
    backgroundColor: COLORS.primaryLight,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  centerSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: -24,
    gap: 2,
  },
  centerCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: COLORS.primary,
    borderWidth: 3.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: COLORS.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.28,
        shadowRadius: 6,
      },
      android: {
        elevation: 6,
      },
    }),
  },
  centerLabel: {
    fontSize: 11,
  },
});
