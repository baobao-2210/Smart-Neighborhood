import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  View,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Image,
  LayoutAnimation,
  Platform,
  UIManager,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS, SPACING } from '@/constants/theme';
import { AppCard, AppText, Avatar, Badge, EmptyState } from '@/components';
import { resolveMediaUrl } from '@/services/apiClient';
import { useFeedRealtime, useReportLeaderboard } from '@/services/feedService';
import { useAuthStore } from '@/store/useAuthStore';
import { formatRelativeTimeVi } from '@/utils/date';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const RANK_COLOR = ['#D97706', '#475569', '#B45309'];

export default function RankingScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  useFeedRealtime();

  const { data, isLoading, isRefetching, refetch } = useReportLeaderboard();
  const [activeTab, setActiveTab] = useState<'LEADERBOARD' | 'RESOLVED'>('LEADERBOARD');
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const accentAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 280,
      useNativeDriver: true,
    }).start();
  }, [fadeAnim, activeTab]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(accentAnim, { toValue: 1, duration: 2000, useNativeDriver: false }),
        Animated.timing(accentAnim, { toValue: 2, duration: 2000, useNativeDriver: false }),
        Animated.timing(accentAnim, { toValue: 0, duration: 2000, useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [accentAnim]);

  const logoColor = accentAnim.interpolate({
    inputRange: [0, 1, 2],
    outputRange: ['#1D4ED8', '#D97706', '#059669'],
  });

  const switchTab = (next: 'LEADERBOARD' | 'RESOLVED') => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    fadeAnim.setValue(0.35);
    setActiveTab(next);
  };

  const topReporters = data?.topReportersThisWeek ?? [];
  const resolvedList = data?.resolvedIncidents ?? [];

  const podiumOrder = [topReporters[1], topReporters[0], topReporters[2]].filter(Boolean);
  const restReporters = topReporters.slice(3);
  const myRank = topReporters.find((r) => r.userId === user?.id);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Floating Header nổi bật đồng bộ */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.headerIconBox}>
            <Ionicons name="trophy" size={22} color={COLORS.primary} />
            <View style={styles.sparkleDot} />
          </View>
          <View style={{ flex: 1 }}>
            <AppText variant="h2" color="#FFFFFF" style={{ fontSize: 18 }}>
              BXH — Tổ Dân Phố Số
            </AppText>
            <AppText variant="caption" color="#E0F2FE" numberOfLines={1}>
              Đóng góp tuần này & vấn đề đã giải quyết
            </AppText>
          </View>
        </View>
      </View>

      {/* Pill Tabs nổi bật */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => switchTab('LEADERBOARD')}
          style={[styles.tabBtn, activeTab === 'LEADERBOARD' && styles.tabBtnActive]}
        >
          <AppText
            variant="body"
            semibold
            color={activeTab === 'LEADERBOARD' ? COLORS.textInverse : COLORS.textSecondary}
            numberOfLines={1}
            style={{ fontSize: 13.5 }}
          >
            Người phản ánh nhiều ({topReporters.length})
          </AppText>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => switchTab('RESOLVED')}
          style={[styles.tabBtn, activeTab === 'RESOLVED' && styles.tabBtnActive]}
        >
          <AppText
            variant="body"
            semibold
            color={activeTab === 'RESOLVED' ? COLORS.textInverse : COLORS.textSecondary}
            numberOfLines={1}
            style={{ fontSize: 13.5 }}
          >
            Đã giải quyết ({resolvedList.length})
          </AppText>
        </TouchableOpacity>
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <Animated.ScrollView
          style={{ opacity: fadeAnim }}
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={() => {
                void refetch();
              }}
              tintColor={COLORS.primary}
            />
          }
        >
          {activeTab === 'LEADERBOARD' ? (
            <>
              <View style={styles.rowBetween}>
                <AppText variant="h2" style={{ fontSize: 19 }}>
                  🏆 Top 3 đóng góp tuần này
                </AppText>
                <Badge label="Thi đua khu phố" tone="primary" />
              </View>

              {topReporters.length === 0 ? (
                <EmptyState
                  icon="trophy-outline"
                  title="Chưa có phản ánh nào trong tuần"
                  description="Hãy chụp ảnh phản ánh vấn đề đầu tiên trong tổ dân phố tuần này."
                />
              ) : (
                <>
                  {/* Podium Top 3 kích thước lớn nổi bật */}
                  <View style={styles.podiumRow}>
                    {podiumOrder.map((item) => {
                      const isFirst = item.rank === 1;
                      const medal = RANK_COLOR[item.rank - 1] || COLORS.primary;
                      return (
                        <AppCard
                          key={item.userId}
                          style={{
                            ...styles.podiumCard,
                            ...(isFirst ? styles.podiumFirst : {}),
                          }}
                        >
                          <View style={[styles.podiumRank, { backgroundColor: medal }]}>
                            <AppText variant="body" bold color={COLORS.textInverse} style={{ fontSize: isFirst ? 14 : 13 }}>
                              #{item.rank}
                            </AppText>
                          </View>
                          <Avatar
                            name={item.fullName}
                            uri={item.avatarUrl}
                            size={isFirst ? 72 : 58}
                          />
                          <AppText
                            variant="body"
                            bold
                            numberOfLines={2}
                            style={{ textAlign: 'center', fontSize: isFirst ? 15 : 13.5, lineHeight: 19 }}
                          >
                            {item.fullName}
                          </AppText>
                          <AppText
                            variant="h3"
                            bold
                            color={COLORS.primary}
                            style={{ fontSize: isFirst ? 16 : 14.5 }}
                          >
                            {item.weeklyCount} phản ánh
                          </AppText>
                          <AppText variant="caption" semibold color={COLORS.secondary} style={{ fontSize: 12 }}>
                            {item.resolvedCount} đã xong
                          </AppText>
                        </AppCard>
                      );
                    })}
                  </View>

                  {/* Hạng 4 trở đi */}
                  {restReporters.map((item) => (
                    <AppCard key={item.userId} style={styles.rankCard}>
                      <AppText variant="h3" bold color={COLORS.textMuted} style={{ width: 34, fontSize: 18 }}>
                        {String(item.rank).padStart(2, '0')}
                      </AppText>
                      <Avatar name={item.fullName} uri={item.avatarUrl} size={50} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <AppText variant="h3" style={{ fontSize: 16 }}>
                          {item.fullName}
                        </AppText>
                        <AppText variant="caption" color={COLORS.textSecondary} style={{ fontSize: 13 }}>
                          Đã xử lý: {item.resolvedCount} việc
                        </AppText>
                      </View>
                      <Badge label={`${item.weeklyCount} bài`} tone="primary" />
                    </AppCard>
                  ))}

                  {/* Thẻ Hạng của bạn giống Stitch */}
                  <AppCard style={styles.myRankCard}>
                    <View style={styles.rowBetween}>
                      <AppText variant="label" color={COLORS.primary}>
                        Hạng của bạn ({user?.fullName || 'Cư dân'})
                      </AppText>
                      <Badge
                        label={myRank ? `Hạng #${myRank.rank}` : 'Chưa có bài tuần này'}
                        tone={myRank ? 'success' : 'neutral'}
                      />
                    </View>
                    <AppText variant="caption" color={COLORS.textSecondary}>
                      {myRank
                        ? `Bạn đã đóng góp ${myRank.weeklyCount} phản ánh trong tuần (${myRank.resolvedCount} đã xử lý).`
                        : 'Chụp ảnh phản ánh vấn đề khu phố để cùng đóng góp xây dựng tổ dân phố văn minh.'}
                    </AppText>
                  </AppCard>
                </>
              )}

              {/* Các việc đã xử lý gần đây */}
              {resolvedList.length > 0 && (
                <View style={styles.sectionBlock}>
                  <View style={styles.rowBetween}>
                    <AppText variant="h3" style={{ fontSize: 16 }}>
                      Việc đã được xử lý
                    </AppText>
                    <TouchableOpacity onPress={() => switchTab('RESOLVED')}>
                      <AppText variant="caption" semibold color={COLORS.primary}>
                        Xem tất cả →
                      </AppText>
                    </TouchableOpacity>
                  </View>
                  {resolvedList.slice(0, 3).map((r) => (
                    <TouchableOpacity
                      key={r.id}
                      activeOpacity={0.85}
                      onPress={() => router.push(`/(tabs)/feed/report/${r.id}` as any)}
                    >
                      <AppCard style={styles.resolvedMiniCard}>
                        <View style={styles.rowBetween}>
                          <Badge label={r.code || 'SC'} tone="primary" />
                          <Badge
                            label={r.status === 'CLOSED' ? 'Đã đóng' : 'Đã xử lý'}
                            tone="success"
                          />
                        </View>
                        <AppText variant="body" semibold numberOfLines={2}>
                          {r.title}
                        </AppText>
                        <AppText variant="caption" color={COLORS.textSecondary}>
                          Người đăng: {r.reporter?.fullName || 'Cư dân'}
                          {r.assignedTo ? ` • Xử lý: ${r.assignedTo.fullName}` : ''}
                        </AppText>
                      </AppCard>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </>
          ) : resolvedList.length === 0 ? (
            <EmptyState
              icon="checkmark-done-outline"
              title="Chưa có việc nào hoàn thành"
              description="Các phản ánh của người dân sau khi được xử lý xong sẽ hiển thị minh bạch tại đây."
            />
          ) : (
            resolvedList.map((r) => {
              const proofUrl = r.evidences?.[0]?.url;
              return (
                <TouchableOpacity
                  key={r.id}
                  activeOpacity={0.85}
                  onPress={() => router.push(`/(tabs)/feed/report/${r.id}` as any)}
                >
                  <AppCard style={styles.resolvedCard}>
                    <View style={styles.rowBetween}>
                      <Badge label={r.code || 'PHẢN ÁNH'} tone="primary" />
                      <Badge
                        label={r.status === 'CLOSED' ? 'Đã xác nhận đóng' : 'Đã xử lý xong'}
                        tone="success"
                      />
                    </View>

                    <AppText variant="h3" style={{ fontSize: 16 }}>
                      {r.title}
                    </AppText>

                    <AppText variant="body" color={COLORS.textSecondary} numberOfLines={3}>
                      {r.description}
                    </AppText>

                    {proofUrl && (
                      <Image
                        source={{ uri: resolveMediaUrl(proofUrl) }}
                        style={styles.proofImg}
                      />
                    )}

                    <View style={styles.resolvedMeta}>
                      <AppText variant="caption" color={COLORS.textSecondary}>
                        Người đăng: {r.reporter?.fullName || 'Cư dân'}
                        {r.assignedTo ? ` • Phụ trách: ${r.assignedTo.fullName}` : ''}
                      </AppText>
                      <AppText variant="caption" color={COLORS.textMuted}>
                        Hoàn thành: {formatRelativeTimeVi(r.resolvedAt || r.updatedAt)}
                      </AppText>
                    </View>

                    <View style={styles.rowBetween}>
                      {r.residentRating ? (
                        <AppText variant="caption" semibold color={COLORS.warning}>
                          ★ {r.residentRating}/5
                        </AppText>
                      ) : (
                        <View />
                      )}
                      <AppText variant="caption" semibold color={COLORS.primary}>
                        Xem kết quả & lịch sử →
                      </AppText>
                    </View>
                  </AppCard>
                </TouchableOpacity>
              );
            })
          )}
        </Animated.ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: SPACING.md,
    marginTop: SPACING.xs,
    marginBottom: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: 11,
    backgroundColor: COLORS.primary,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#3B82F6',
    ...Platform.select({
      ios: {
        shadowColor: '#1E3A8A',
        shadowOffset: { width: 0, height: 5 },
        shadowOpacity: 0.25,
        shadowRadius: 12,
      },
      android: {
        elevation: 6,
      },
    }),
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, flex: 1 },
  headerIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  sparkleDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: COLORS.accent,
    borderWidth: 2,
    borderColor: COLORS.primary,
  },
  tabRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.xs,
    marginBottom: SPACING.xs,
    padding: 4,
    backgroundColor: '#FFFFFF',
    borderRadius: RADIUS.full,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: RADIUS.full,
  },
  tabBtnActive: {
    backgroundColor: COLORS.primary,
  },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 120 },
  podiumRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: SPACING.sm,
    marginTop: 4,
  },
  podiumCard: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: SPACING.lg,
    paddingHorizontal: SPACING.sm,
    minHeight: 185,
    justifyContent: 'center',
    gap: 8,
  },
  podiumFirst: {
    borderColor: COLORS.accent,
    borderWidth: 2,
    minHeight: 218,
    paddingVertical: SPACING.xl,
  },
  podiumRank: {
    paddingHorizontal: 12,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  rankCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.lg,
  },
  myRankCard: {
    gap: 6,
    padding: SPACING.md,
    borderColor: COLORS.primarySoft,
    backgroundColor: COLORS.primaryLight,
  },
  sectionBlock: { gap: SPACING.sm, marginTop: SPACING.sm },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  resolvedMiniCard: { gap: 6, padding: SPACING.md },
  resolvedCard: { gap: SPACING.sm, padding: SPACING.md },
  proofImg: {
    width: '100%',
    height: 170,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceAlt,
  },
  resolvedMeta: { gap: 2 },
});
