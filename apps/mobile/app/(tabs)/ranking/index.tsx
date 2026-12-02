import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  View,
  StyleSheet,
  ScrollView,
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
import { formatRelativeTimeVi } from '@/utils/date';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const RANK_COLOR = ['#D97706', '#64748B', '#B45309'];

export default function RankingScreen() {
  const router = useRouter();
  useFeedRealtime();

  const { data, isLoading, isRefetching, refetch } = useReportLeaderboard();
  const [activeTab, setActiveTab] = useState<'LEADERBOARD' | 'RESOLVED'>('LEADERBOARD');
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 280,
      useNativeDriver: true,
    }).start();
  }, [fadeAnim, activeTab]);

  const switchTab = (next: 'LEADERBOARD' | 'RESOLVED') => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    fadeAnim.setValue(0.35);
    setActiveTab(next);
  };

  const topReporters = data?.topReportersThisWeek ?? [];
  const resolvedList = data?.resolvedIncidents ?? [];

  const podiumOrder = [topReporters[1], topReporters[0], topReporters[2]].filter(Boolean);
  const restReporters = topReporters.slice(3);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.headerIconBox}>
            <Ionicons name="trophy" size={20} color={COLORS.primary} />
          </View>
          <View>
            <AppText variant="h2" style={{ fontSize: 19 }}>
              BXH — Tổ Dân Phố Số
            </AppText>
            <AppText variant="caption" color={COLORS.textSecondary}>
              Đóng góp tuần này & vấn đề đã giải quyết
            </AppText>
          </View>
        </View>
      </View>

      {/* Pill Tabs giống Stitch */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => switchTab('LEADERBOARD')}
          style={[styles.tabBtn, activeTab === 'LEADERBOARD' && styles.tabBtnActive]}
        >
          <AppText
            variant="caption"
            semibold
            color={activeTab === 'LEADERBOARD' ? COLORS.textInverse : COLORS.textSecondary}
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
            variant="caption"
            semibold
            color={activeTab === 'RESOLVED' ? COLORS.textInverse : COLORS.textSecondary}
          >
            Vấn đề đã giải quyết ({resolvedList.length})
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
                <AppText variant="h3" style={{ fontSize: 16 }}>
                  Top 3 đóng góp tuần này
                </AppText>
                <Badge label="Thi đua tổ dân phố" tone="primary" />
              </View>

              {topReporters.length === 0 ? (
                <EmptyState
                  icon="trophy-outline"
                  title="Chưa có phản ánh nào trong tuần"
                  description="Hãy chụp ảnh phản ánh vấn đề đầu tiên trong tổ dân phố tuần này."
                />
              ) : (
                <>
                  {/* Podium Top 3 */}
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
                            <AppText variant="caption" semibold color={COLORS.textInverse}>
                              #{item.rank}
                            </AppText>
                          </View>
                          <Avatar
                            name={item.fullName}
                            uri={item.avatarUrl}
                            size={isFirst ? 52 : 44}
                          />
                          <AppText
                            variant="caption"
                            semibold
                            numberOfLines={1}
                            style={{ textAlign: 'center' }}
                          >
                            {item.fullName}
                          </AppText>
                          <AppText variant="caption" semibold color={COLORS.primary}>
                            {item.weeklyCount} phản ánh
                          </AppText>
                          <AppText variant="caption" color={COLORS.secondary} style={{ fontSize: 11 }}>
                            {item.resolvedCount} đã xong
                          </AppText>
                        </AppCard>
                      );
                    })}
                  </View>

                  {/* Hạng 4 trở đi */}
                  {restReporters.map((item) => (
                    <AppCard key={item.userId} style={styles.rankCard}>
                      <AppText variant="label" color={COLORS.textMuted} style={{ width: 28 }}>
                        {String(item.rank).padStart(2, '0')}
                      </AppText>
                      <Avatar name={item.fullName} uri={item.avatarUrl} size={40} />
                      <View style={{ flex: 1 }}>
                        <AppText variant="body" semibold>
                          {item.fullName}
                        </AppText>
                        <AppText variant="caption" color={COLORS.textSecondary}>
                          Đã xử lý: {item.resolvedCount} việc
                        </AppText>
                      </View>
                      <AppText variant="body" semibold color={COLORS.primary}>
                        {item.weeklyCount} bài
                      </AppText>
                    </AppCard>
                  ))}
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
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  headerIconBox: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceAlt,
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
  },
  podiumCard: {
    flex: 1,
    alignItems: 'center',
    padding: SPACING.md,
    gap: 6,
  },
  podiumFirst: {
    borderColor: COLORS.accent,
    borderWidth: 1.5,
    paddingVertical: SPACING.lg,
  },
  podiumRank: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
  },
  rankCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    padding: SPACING.md,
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
