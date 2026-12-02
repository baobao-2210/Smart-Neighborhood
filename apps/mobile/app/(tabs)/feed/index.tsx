import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  View,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
  Modal,
  LayoutAnimation,
  Platform,
  UIManager,
} from 'react-native';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { FeedFilterType, PostItem } from '@todanpho/shared';
import { COLORS, RADIUS, SPACING } from '@/constants/theme';
import { AppButton, AppCard, AppText, Avatar, Badge, EmptyState } from '@/components';
import { FeedPostCard } from '@/components/FeedPostCard';
import {
  setPendingInitialPhotos,
  useDeletePost,
  useFeedPosts,
  useFeedRealtime,
  useReportStatistics,
  useReports,
  useStartDirectChat,
  useTogglePinPost,
  useToggleReaction,
  useUpsertSlaConfig,
} from '@/services/feedService';
import { isLeaderRole, isOfficerRole, useAuthStore } from '@/store/useAuthStore';
import { useMyNotifications } from '@/services/noticeService';
import { formatRelativeTimeVi } from '@/utils/date';

const FILTERS: { key: FeedFilterType | 'REPORTS_ONLY'; label: string }[] = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'REPORTS_ONLY', label: 'Sự cố' },
  { key: 'OFFICIAL', label: 'Ban điều hành' },
  { key: 'WARNING', label: 'Cảnh báo' },
  { key: 'LIFE', label: 'Đời sống' },
  { key: 'PINNED', label: 'Đã ghim' },
];

const STATUS_BADGE: Record<string, { label: string; tone: 'warning' | 'primary' | 'success' | 'danger' | 'neutral' }> = {
  NEW: { label: 'Mới gửi', tone: 'warning' },
  PENDING: { label: 'Chờ tiếp nhận', tone: 'warning' },
  ACCEPTED: { label: 'Đã tiếp nhận', tone: 'primary' },
  ASSIGNED: { label: 'Đã phân công', tone: 'primary' },
  IN_PROGRESS: { label: 'Đang xử lý', tone: 'primary' },
  WAITING_EXTERNAL: { label: 'Chờ đơn vị ngoài', tone: 'warning' },
  RESOLVED: { label: 'Đã xử lý xong', tone: 'success' },
  REOPENED: { label: 'Kiểm tra lại', tone: 'danger' },
  REJECTED: { label: 'Từ chối', tone: 'danger' },
  CLOSED: { label: 'Đã đóng', tone: 'success' },
};

type UnifiedItem =
  | { kind: 'POST'; id: string; createdAt: string; data: PostItem }
  | { kind: 'REPORT'; id: string; createdAt: string; data: any };

export default function FeedScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const isOfficer = isOfficerRole(user?.role);
  const canLead = isLeaderRole(user?.role);
  useFeedRealtime();

  const [filter, setFilter] = useState<FeedFilterType | 'REPORTS_ONLY'>('ALL');
  const [search, setSearch] = useState('');
  const [slaModalOpen, setSlaModalOpen] = useState(false);
  const [acceptHours, setAcceptHours] = useState('24');
  const [assignHours, setAssignHours] = useState('24');
  const [progressHours, setProgressHours] = useState('48');
  const [resolveHours, setResolveHours] = useState('72');

  const apiFilter: FeedFilterType = filter === 'REPORTS_ONLY' ? 'ALL' : filter;
  const { data: posts = [], isLoading, isRefetching, refetch } = useFeedPosts(apiFilter, search);
  const { data: reports = [], isLoading: loadingReports, refetch: refetchReports } = useReports();
  const { data: stats } = useReportStatistics();
  const { data: notifData, refetch: refetchNotifs } = useMyNotifications();
  const unreadCount = notifData?.unreadCount ?? 0;

  const accentAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(accentAnim, { toValue: 1, duration: 2200, useNativeDriver: false }),
        Animated.timing(accentAnim, { toValue: 2, duration: 2200, useNativeDriver: false }),
        Animated.timing(accentAnim, { toValue: 0, duration: 2200, useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [accentAnim]);

  const animatedAccentColor = accentAnim.interpolate({
    inputRange: [0, 1, 2],
    outputRange: ['#1D4ED8', '#7C3AED', '#059669'],
  });

  const toggleReaction = useToggleReaction();
  const togglePin = useTogglePinPost();
  const deletePost = useDeletePost();
  const upsertSla = useUpsertSlaConfig();
  const startDirectChat = useStartDirectChat();

  const handleMessageAuthor = (authorId: string, authorName?: string) => {
    startDirectChat.mutate(authorId, {
      onSuccess: (conv) => {
        router.push({
          pathname: '/(tabs)/connect/[id]',
          params: { id: conv.id, title: authorName || 'Trò chuyện' },
        } as any);
      },
      onError: (err: any) => {
        const raw = err?.response?.data?.message || err?.message;
        const msg = Array.isArray(raw)
          ? raw.join('\n')
          : raw || 'Không thể mở cuộc trò chuyện với cư dân này.';
        Alert.alert('Không thể nhắn tin', msg);
      },
    });
  };

  const unifiedFeed = useMemo<UnifiedItem[]>(() => {
    const linkedPostIds = new Set(posts.map((p) => p.id));
    const q = search.trim().toLowerCase();
    const standaloneReports = reports.filter((r: any) => {
      if (r.postId && linkedPostIds.has(r.postId)) return false;
      if (!q) return true;
      return (
        r.title?.toLowerCase().includes(q) ||
        r.description?.toLowerCase().includes(q) ||
        r.addressText?.toLowerCase().includes(q)
      );
    });

    if (filter === 'REPORTS_ONLY') {
      const incidentPosts: UnifiedItem[] = posts
        .filter((p) => Boolean(p.incidentReport))
        .map((p) => ({
          kind: 'POST' as const,
          id: `post-${p.id}`,
          createdAt: p.createdAt,
          data: p,
        }));
      const legacyReports: UnifiedItem[] = standaloneReports.map((r: any) => ({
        kind: 'REPORT' as const,
        id: `report-${r.id}`,
        createdAt: r.createdAt,
        data: r,
      }));
      return [...incidentPosts, ...legacyReports].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    }

    const postItems: UnifiedItem[] = posts.map((p) => ({
      kind: 'POST' as const,
      id: `post-${p.id}`,
      createdAt: p.createdAt,
      data: p,
    }));

    if (filter === 'ALL') {
      const reportItems: UnifiedItem[] = standaloneReports.map((r: any) => ({
        kind: 'REPORT' as const,
        id: `report-${r.id}`,
        createdAt: r.createdAt,
        data: r,
      }));
      return [...postItems, ...reportItems].sort((a, b) => {
        if (a.kind === 'POST' && a.data.isPinned && !(b.kind === 'POST' && b.data.isPinned)) return -1;
        if (b.kind === 'POST' && b.data.isPinned && !(a.kind === 'POST' && a.data.isPinned)) return 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
    }

    return postItems;
  }, [posts, reports, filter, search]);

  const handleRefreshAll = () => {
    refetch();
    refetchReports();
    refetchNotifs();
  };

  const handleQuickLiveCamera = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Chưa cấp quyền Camera',
          'Vui lòng cho phép ứng dụng truy cập máy ảnh để chụp ảnh hiện trường và đăng lên cộng đồng.',
        );
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.55,
        base64: true,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        setPendingInitialPhotos([
          { uri: result.assets[0].uri, base64: result.assets[0].base64 },
        ]);
        // Chuyển ngay sang màn hình đăng bài kèm ảnh vừa chụp
        router.push('/(tabs)/feed/create?fromQuickMedia=1' as any);
      }
    } catch {
      Alert.alert('Không thể mở Camera', 'Vui lòng thử lại sau.');
    }
  };

  const handlePickFromGallery = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        quality: 0.55,
        base64: true,
      });
      if (!result.canceled && result.assets.length > 0) {
        setPendingInitialPhotos(
          result.assets.map((a) => ({ uri: a.uri, base64: a.base64 })),
        );
        router.push('/(tabs)/feed/create?fromQuickMedia=1' as any);
      }
    } catch {
      router.push('/(tabs)/feed/create');
    }
  };

  const renderFacebookHeader = () => (
    <View style={styles.homeHeaderContainer}>
      {/* 2-column KPI Summary Cards giống thiết kế Stitch */}
      {stats && (
        <View style={styles.kpiRow}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => router.push('/(tabs)/ranking' as any)}
            style={styles.kpiTouch}
          >
            <AppCard style={styles.kpiCard}>
              <View style={styles.kpiHeader}>
                <AppText variant="caption" color={COLORS.textSecondary} numberOfLines={1}>
                  Đã xử lý
                </AppText>
                <View style={[styles.kpiDot, { backgroundColor: COLORS.success }]} />
              </View>
              <View style={styles.kpiValueRow}>
                <AppText variant="h1" color={COLORS.primary} style={{ fontSize: 24 }}>
                  {stats.completedCount}
                </AppText>
                <AppText variant="caption" color={COLORS.success} semibold>
                  {stats.completionRate}% hoàn tất
                </AppText>
              </View>
            </AppCard>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
              setFilter('REPORTS_ONLY');
            }}
            style={styles.kpiTouch}
          >
            <AppCard style={styles.kpiCard}>
              <View style={styles.kpiHeader}>
                <AppText variant="caption" color={COLORS.textSecondary} numberOfLines={1}>
                  Đang theo dõi
                </AppText>
                <View style={[styles.kpiDot, { backgroundColor: COLORS.warning }]} />
              </View>
              <View style={styles.kpiValueRow}>
                <AppText variant="h1" color={COLORS.textPrimary} style={{ fontSize: 24 }}>
                  {stats.inProgressCount + stats.acceptedCount}
                </AppText>
                <AppText
                  variant="caption"
                  color={stats.overdueCount > 0 ? COLORS.danger : COLORS.warning}
                  semibold
                >
                  {stats.overdueCount > 0 ? `${stats.overdueCount} quá hạn` : 'đúng tiến độ'}
                </AppText>
              </View>
            </AppCard>
          </TouchableOpacity>
        </View>
      )}

      {/* Facebook-style Unified Composer Box */}
      <AppCard style={styles.composerCard}>
        <Animated.View
          style={{
            height: 4,
            borderRadius: 4,
            backgroundColor: animatedAccentColor,
            marginBottom: 2,
          }}
        />
        {/* Hàng trên: Avatar + Ô nhập bài viết + NÚT CAMERA CHỤP TRỰC TIẾP SÁT BÊN */}
        <View style={styles.composerInputRow}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => router.push('/(tabs)/feed/create')}
            style={styles.composerTouchArea}
          >
            <Avatar
              name={user?.fullName || 'CD'}
              uri={user?.avatarUrl}
              size={40}
              isOfficial={isOfficer}
            />
            <View style={styles.composerPlaceholder}>
              <AppText variant="body" color={COLORS.textMuted} numberOfLines={1}>
                Hôm nay khu phố ta có gì mới, anh/chị?
              </AppText>
            </View>
          </TouchableOpacity>

          {/* Nút camera real live sát bên ô bài viết */}
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handleQuickLiveCamera}
            style={styles.liveCameraBtn}
          >
            <Ionicons name="camera" size={21} color={COLORS.primary} />
            <View style={styles.liveDotSmall} />
          </TouchableOpacity>
        </View>

        {/* Hàng dưới: 3 nút thao tác thoáng, không bị cắt chữ */}
        <View style={styles.composerActionsRow}>
          <TouchableOpacity
            onPress={handleQuickLiveCamera}
            style={[styles.composerPill, { borderColor: COLORS.success, backgroundColor: COLORS.successLight }]}
          >
            <Ionicons name="camera" size={16} color={COLORS.success} />
            <AppText variant="caption" semibold color={COLORS.success} numberOfLines={1}>
              Chụp ảnh
            </AppText>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handlePickFromGallery}
            style={[styles.composerPill, { borderColor: COLORS.primarySoft, backgroundColor: COLORS.primaryLight }]}
          >
            <Ionicons name="images-outline" size={16} color={COLORS.primary} />
            <AppText variant="caption" semibold color={COLORS.primary} numberOfLines={1}>
              Thư viện
            </AppText>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/(tabs)/feed/create?mode=REPORT' as any)}
            style={[styles.composerPill, { borderColor: COLORS.danger, backgroundColor: COLORS.dangerLight }]}
          >
            <Ionicons name="warning-outline" size={16} color={COLORS.danger} />
            <AppText variant="caption" semibold color={COLORS.danger} numberOfLines={1}>
              Báo sự cố
            </AppText>
          </TouchableOpacity>
        </View>
      </AppCard>

      {filter === 'REPORTS_ONLY' && stats && (
        <AppCard style={{ marginTop: SPACING.md, gap: SPACING.sm }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <AppText variant="label" color={COLORS.primary}>
              Thống kê xử lý minh bạch
            </AppText>
            {canLead && (
              <TouchableOpacity onPress={() => setSlaModalOpen(true)}>
                <AppText variant="caption" semibold color={COLORS.warning}>
                  Cấu hình SLA ⚙
                </AppText>
              </TouchableOpacity>
            )}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Badge label={`Tổng: ${stats.total}`} tone="neutral" />
            <Badge label={`Tiếp nhận: ${stats.acceptedCount}`} tone="primary" />
            <Badge label={`Đang xử lý: ${stats.inProgressCount}`} tone="primary" />
            <Badge label={`Chờ đơn vị ngoài: ${stats.waitingExternalCount}`} tone="warning" />
            <Badge label={`Hoàn thành: ${stats.completedCount} (${stats.completionRate}%)`} tone="success" />
            <Badge label={`Quá hạn: ${stats.overdueCount}`} tone={stats.overdueCount > 0 ? 'danger' : 'neutral'} />
          </View>
          <AppText variant="caption" color={COLORS.textSecondary}>
            {stats.avgAcceptHours !== null ? `TB tiếp nhận: ${stats.avgAcceptHours}h` : 'TB tiếp nhận: Chưa đủ dữ liệu'}
            {' • '}
            {stats.avgResolveHours !== null ? `TB xử lý: ${stats.avgResolveHours}h` : 'TB xử lý: Chưa đủ dữ liệu'}
            {!stats.slaConfigured ? ' • Chưa cấu hình hạn SLA' : ''}
          </AppText>
        </AppCard>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Top Header nổi bật với Logo chuyển màu */}
      <View style={styles.topHeader}>
        <View style={styles.headerLeft}>
          <Animated.View
            style={[
              styles.brandIconBox,
              { backgroundColor: animatedAccentColor },
            ]}
          >
            <Ionicons name="business" size={21} color="#FFFFFF" />
            <View style={styles.brandSparkleDot} />
          </Animated.View>
          <View style={{ flex: 1 }}>
            <View style={styles.brandTitleRow}>
              <AppText variant="label" color={COLORS.textPrimary} bold style={{ fontSize: 14.5, letterSpacing: 0.3 }}>
                SMART{' '}
              </AppText>
              <AppText variant="label" color={COLORS.primary} bold style={{ fontSize: 14.5, letterSpacing: 0.3 }}>
                NEIGHBORHOOD
              </AppText>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.success }} />
              <AppText variant="caption" color={COLORS.textSecondary} numberOfLines={1} style={{ fontSize: 12 }}>
                {user?.neighborhoodName || 'Tổ dân phố 12 - P. Dịch Vọng Hậu'}
              </AppText>
            </View>
          </View>
        </View>

        <View style={styles.headerRight}>
          <TouchableOpacity
            onPress={() => router.push('/(tabs)/feed/notifications' as any)}
            style={styles.sosIconBtn}
          >
            <Ionicons name="notifications-outline" size={20} color={COLORS.primary} />
            {unreadCount > 0 && (
              <View style={styles.notifBadge}>
                <AppText variant="label" color="#FFFFFF" style={{ fontSize: 9, lineHeight: 11 }}>
                  {unreadCount > 99 ? '99+' : unreadCount}
                </AppText>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => router.push('/(tabs)/profile' as any)}>
            <Avatar
              name={user?.fullName || 'CD'}
              uri={user?.avatarUrl}
              size={34}
              isOfficial={isOfficer}
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* Search & Unified Filter Chips */}
      <View style={styles.filterSection}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={17} color={COLORS.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Tìm bài viết, thông báo, sự cố, tác giả..."
            placeholderTextColor={COLORS.textMuted}
            value={search}
            onChangeText={setSearch}
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          )}
        </View>

        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={FILTERS}
          keyExtractor={(item) => item.key}
          contentContainerStyle={styles.chipRow}
          renderItem={({ item }) => {
            const active = filter === item.key;
            return (
              <TouchableOpacity
                onPress={() => {
                  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                  setFilter(item.key);
                }}
                style={[styles.chip, active && styles.chipActive]}
              >
                <AppText
                  variant="caption"
                  semibold={active}
                  color={active ? COLORS.primary : COLORS.textSecondary}
                  numberOfLines={1}
                >
                  {item.label}
                </AppText>
              </TouchableOpacity>
            );
          }}
        />
      </View>

      {isLoading || loadingReports ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <FlatList
          data={unifiedFeed}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={renderFacebookHeader}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={handleRefreshAll}
              tintColor={COLORS.primary}
            />
          }
          renderItem={({ item }) => {
            if (item.kind === 'POST') {
              return (
                <FeedPostCard
                  post={item.data}
                  onPressDetail={() => router.push(`/(tabs)/feed/post/${item.data.id}` as any)}
                  onPressIncident={
                    item.data.incidentReport?.id
                      ? () => router.push(`/(tabs)/feed/report/${item.data.incidentReport!.id}` as any)
                      : undefined
                  }
                  onReact={(type) => toggleReaction.mutate({ postId: item.data.id, type })}
                  onMessageAuthor={() =>
                    handleMessageAuthor(item.data.authorId, item.data.author?.fullName)
                  }
                  onTogglePin={() => togglePin.mutate(item.data.id)}
                  onDelete={() => deletePost.mutate(item.data.id)}
                />
              );
            }

            const r = item.data;
            const st = STATUS_BADGE[r.status] || { label: r.status, tone: 'neutral' };
            return (
              <AppCard style={styles.reportCard}>
                <View style={styles.reportTop}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Badge label="Phản ánh sự cố" tone="danger" />
                    <Badge label={st.label} tone={st.tone} />
                  </View>
                  <AppText variant="caption" color={COLORS.textMuted}>
                    {formatRelativeTimeVi(r.createdAt)}
                  </AppText>
                </View>

                <AppText variant="h3" style={styles.reportTitle}>
                  {r.title}
                </AppText>

                {r.addressText ? (
                  <View style={styles.reportLocationRow}>
                    <Ionicons name="location" size={14} color={COLORS.danger} />
                    <AppText variant="caption" color={COLORS.textSecondary} style={{ marginLeft: 4 }}>
                      {r.addressText}
                    </AppText>
                  </View>
                ) : null}

                <AppText variant="body" color={COLORS.textSecondary} numberOfLines={4}>
                  {r.description}
                </AppText>

                <View style={styles.reportFooter}>
                  <Badge
                    label={r.visibility === 'PRIVATE' ? 'Riêng tư' : 'Công khai'}
                    tone={r.visibility === 'PRIVATE' ? 'warning' : 'primary'}
                  />
                  <TouchableOpacity onPress={() => router.push(`/(tabs)/feed/report/${r.id}` as any)}>
                    <AppText variant="caption" semibold color={COLORS.primary}>
                      Chi tiết & Tiến trình →
                    </AppText>
                  </TouchableOpacity>
                </View>
              </AppCard>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              icon="newspaper-outline"
              title="Chưa có bài viết nào"
              description="Hãy là người đầu tiên chia sẻ thông tin hoặc gửi phản ánh cho tổ dân phố."
              actionLabel="Đăng bài ngay"
              onAction={() => router.push('/(tabs)/feed/create')}
            />
          }
        />
      )}

      {/* Modal Cấu hình SLA cho Tổ trưởng */}
      <Modal visible={slaModalOpen} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.background, padding: SPACING.lg, gap: SPACING.md }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <AppText variant="h2">Cấu hình thời hạn SLA (giờ)</AppText>
            <TouchableOpacity onPress={() => setSlaModalOpen(false)}>
              <Ionicons name="close" size={24} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>
          <AppText variant="caption" color={COLORS.textSecondary}>
            Thiết lập số giờ tối đa cho từng giai đoạn xử lý trong tổ dân phố:
          </AppText>
          <AppText variant="label">Hạn tiếp nhận (giờ)</AppText>
          <TextInput style={styles.searchBox} keyboardType="numeric" value={acceptHours} onChangeText={setAcceptHours} />
          <AppText variant="label">Hạn phân công (giờ)</AppText>
          <TextInput style={styles.searchBox} keyboardType="numeric" value={assignHours} onChangeText={setAssignHours} />
          <AppText variant="label">Hạn cập nhật tiến độ (giờ)</AppText>
          <TextInput style={styles.searchBox} keyboardType="numeric" value={progressHours} onChangeText={setProgressHours} />
          <AppText variant="label">Hạn xử lý dự kiến (giờ)</AppText>
          <TextInput style={styles.searchBox} keyboardType="numeric" value={resolveHours} onChangeText={setResolveHours} />
          <AppButton
            title="Lưu cấu hình SLA"
            loading={upsertSla.isPending}
            onPress={() => {
              upsertSla.mutate(
                {
                  acceptHours: Number(acceptHours) || undefined,
                  assignHours: Number(assignHours) || undefined,
                  progressUpdateHours: Number(progressHours) || undefined,
                  resolveHours: Number(resolveHours) || undefined,
                },
                {
                  onSuccess: () => {
                    setSlaModalOpen(false);
                    Alert.alert('Đã lưu', 'Cấu hình SLA đã được cập nhật.');
                  },
                },
              );
            }}
            fullWidth
          />
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: SPACING.md,
    marginTop: SPACING.xs,
    marginBottom: 2,
    paddingHorizontal: SPACING.md,
    paddingVertical: 11,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#DBEAFE',
    ...Platform.select({
      ios: {
        shadowColor: '#1D4ED8',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 12,
      },
      android: {
        elevation: 5,
      },
    }),
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: SPACING.sm },
  brandIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    ...Platform.select({
      ios: {
        shadowColor: '#1D4ED8',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.25,
        shadowRadius: 6,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  brandSparkleDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: COLORS.accent,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  brandTitleRow: { flexDirection: 'row', alignItems: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  sosIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  notifBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  filterSection: {
    backgroundColor: COLORS.background,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.sm,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginHorizontal: SPACING.lg,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.full,
    height: 40,
    marginBottom: SPACING.sm,
  },
  searchInput: { flex: 1, marginLeft: SPACING.sm, fontSize: 13, color: COLORS.textPrimary },
  chipRow: { paddingHorizontal: SPACING.lg, gap: SPACING.sm, alignItems: 'center' },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  chipActive: { backgroundColor: COLORS.primaryLight, borderColor: COLORS.primary, borderWidth: 1.5 },
  listContent: { padding: SPACING.lg, paddingBottom: 120 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },

  homeHeaderContainer: { gap: SPACING.md, marginBottom: SPACING.md },
  kpiRow: { flexDirection: 'row', gap: SPACING.sm },
  kpiTouch: { flex: 1 },
  kpiCard: { padding: SPACING.md, gap: 6 },
  kpiHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  kpiDot: { width: 8, height: 8, borderRadius: 4 },
  kpiValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  broadcastCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    gap: SPACING.sm,
    backgroundColor: COLORS.surface,
    borderColor: '#5C3D12',
  },
  broadcastIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.warningLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  broadcastLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.danger },
  listenPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
  },

  composerCard: { padding: SPACING.md, gap: SPACING.md },
  composerInputRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  composerTouchArea: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  composerPlaceholder: {
    flex: 1,
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  liveCameraBtn: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  liveDotSmall: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#22C55E',
  },
  composerActionsRow: { flexDirection: 'row', gap: SPACING.sm },
  composerPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: RADIUS.md,
    borderWidth: 1,
  },

  reportCard: { marginBottom: SPACING.md, gap: SPACING.xs, borderColor: COLORS.danger },
  reportTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  reportTitle: { marginBottom: 2 },
  reportLocationRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  reportFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: SPACING.sm,
    paddingTop: SPACING.xs,
    borderTopWidth: 1,
    borderTopColor: COLORS.divider,
  },

  fab: {
    position: 'absolute',
    right: SPACING.lg,
    bottom: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 11,
    borderRadius: RADIUS.full,
    elevation: 6,
  },
});
