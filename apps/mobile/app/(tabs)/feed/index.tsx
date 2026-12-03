import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  View,
  StyleSheet,
  FlatList,
  ScrollView,
  Image,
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
import { resolveMediaUrl } from '@/services/apiClient';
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

const FILTERS: {
  key: FeedFilterType | 'REPORTS_ONLY';
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  bg: string;
  color: string;
}[] = [
  { key: 'ALL', label: 'Tất cả', icon: 'grid', bg: '#E2E8F0', color: '#0C3B66' },
  { key: 'REPORTS_ONLY', label: 'Sự cố', icon: 'warning-outline', bg: '#FEF3C7', color: '#78350F' },
  { key: 'OFFICIAL', label: 'Ban điều hành', icon: 'shield-checkmark-outline', bg: '#E0F2FE', color: '#0C3B66' },
  { key: 'WARNING', label: 'Cảnh báo', icon: 'alert-circle-outline', bg: '#FFE4E6', color: '#9F1239' },
  { key: 'LIFE', label: 'Đời sống', icon: 'leaf-outline', bg: '#DCFCE7', color: '#14532D' },
  { key: 'PINNED', label: 'Đã ghim', icon: 'pin-outline', bg: '#EDE9FE', color: '#4C1D95' },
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
  const { data: officialPoolPosts = [] } = useFeedPosts('OFFICIAL', '');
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
    outputRange: ['#2563EB', '#3B82F6', '#38BDF8'],
  });

  const animatedHeaderBlue = accentAnim.interpolate({
    inputRange: [0, 1, 2],
    outputRange: ['#2563EB', '#3B82F6', '#2B6CB0'],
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

  const getAlertCircleTheme = (post: PostItem): { icon: keyof typeof Ionicons.glyphMap; color: string; bg: string } => {
    const text = `${post.title || ''} ${post.content || ''}`.toLowerCase();
    if (text.includes('điện') || text.includes('nước')) {
      return { icon: 'flash', color: '#D97706', bg: '#FEF3C7' };
    }
    if (text.includes('ngập') || text.includes('phong tỏa')) {
      return { icon: 'water', color: '#0284C7', bg: '#E0F2FE' };
    }
    if (text.includes('muỗi') || text.includes('phun')) {
      return { icon: 'bug', color: '#059669', bg: '#D1FAE5' };
    }
    if (text.includes('rác')) {
      return { icon: 'trash', color: '#7C3AED', bg: '#EDE9FE' };
    }
    if (text.includes('thời tiết') || text.includes('bão') || text.includes('mưa')) {
      return { icon: 'thunderstorm', color: '#E11D48', bg: '#FFE4E6' };
    }
    return { icon: 'megaphone', color: COLORS.primary, bg: COLORS.primaryLight };
  };

  const ALERT_CARD_WIDTH = Dimensions.get('window').width - SPACING.lg * 2;
  const ALERT_CARD_GAP = 10;

  // Chỉ lấy thông báo trực tiếp từ Tổ trưởng & Nhân viên (không lấy bài cư dân)
  const officerAlerts = useMemo(
    () =>
      officialPoolPosts.filter(
        (p) => isOfficerRole(p.author?.role) && (p.category === 'WARNING' || p.isOfficial),
      ),
    [officialPoolPosts],
  );

  const renderFacebookHeader = () => {
    return (
      <View style={styles.homeHeaderContainer}>
        {/* Tìm kiếm & Bộ lọc (trôi theo khi lướt bài viết) */}
        <View style={styles.filterSection}>
          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={17} color="#0C3B66" />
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
                  activeOpacity={0.85}
                  onPress={() => {
                    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                    setFilter(item.key);
                  }}
                  style={[
                    styles.chip,
                    { backgroundColor: active ? '#0C3B66' : item.bg },
                    active && styles.chipActive,
                  ]}
                >
                  <Ionicons
                    name={item.icon}
                    size={14}
                    color={active ? '#FFFFFF' : item.color}
                  />
                  <AppText
                    variant="caption"
                    semibold
                    color={active ? '#FFFFFF' : item.color}
                    numberOfLines={1}
                  >
                    {item.label}
                  </AppText>
                </TouchableOpacity>
              );
            }}
          />
        </View>

        {/* Mỗi thông báo của Tổ trưởng / Nhân viên là 1 nút bo tròn riêng, lướt ngang sang thông báo tiếp theo */}
        <View style={styles.alertCarouselWrap}>
          <View style={styles.storyHeaderRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={styles.sectionMiniLogo}>
                <Ionicons name="business" size={13} color="#FFFFFF" />
              </View>
              <AppText variant="label" color={COLORS.textPrimary} style={{ fontSize: 13.5 }}>
                Thông báo mỗi ngày
              </AppText>
              <Badge label={`${officerAlerts.length}`} tone="primary" />
              {officerAlerts.length > 1 && (
                <AppText variant="caption" color={COLORS.textMuted} style={{ fontSize: 11 }}>
                  • Lướt ngang
                </AppText>
              )}
            </View>
            {isOfficer && (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => router.push('/(tabs)/feed/alert-create' as any)}
              >
                <Animated.View style={[styles.storyAddHeaderBtn, { backgroundColor: animatedAccentColor }]}>
                  <Ionicons name="add" size={15} color="#FFFFFF" />
                  <AppText variant="caption" semibold color="#FFFFFF" style={{ fontSize: 11.5 }}>
                    Đăng thông báo
                  </AppText>
                </Animated.View>
              </TouchableOpacity>
            )}
          </View>

          {officerAlerts.length === 0 ? (
            <TouchableOpacity
              activeOpacity={isOfficer ? 0.85 : 1}
              onPress={() => {
                if (isOfficer) router.push('/(tabs)/feed/alert-create' as any);
              }}
              style={[styles.alertBtnCard, { width: ALERT_CARD_WIDTH }]}
            >
              <View style={styles.alertBtnLogoBox}>
                <Ionicons name="business" size={23} color="#FFFFFF" />
                <View style={styles.alertLogoDot} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="label" bold color={COLORS.textPrimary} style={{ fontSize: 14 }}>
                  {isOfficer ? 'Chưa có thông báo — Bấm để đăng mới' : 'Chưa có thông báo mới hôm nay'}
                </AppText>
                <AppText variant="caption" color="#92400E" numberOfLines={1}>
                  Thông báo sinh hoạt từ Ban điều hành Tổ dân phố
                </AppText>
              </View>
              <Ionicons name="chevron-forward-circle" size={28} color="#D97706" />
            </TouchableOpacity>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToInterval={ALERT_CARD_WIDTH + ALERT_CARD_GAP}
              decelerationRate="fast"
              contentContainerStyle={{ gap: ALERT_CARD_GAP, paddingVertical: 2 }}
            >
              {officerAlerts.map((alertPost, index) => (
                <TouchableOpacity
                  key={alertPost.id}
                  activeOpacity={0.85}
                  onPress={() => router.push(`/(tabs)/feed/post/${alertPost.id}` as any)}
                  style={[styles.alertBtnCard, { width: ALERT_CARD_WIDTH }]}
                >
                  <View style={styles.alertBtnLogoBox}>
                    <Ionicons name="business" size={23} color="#FFFFFF" />
                    <View
                      style={[
                        styles.alertLogoDot,
                        alertPost.isPinned && { backgroundColor: COLORS.danger },
                      ]}
                    />
                  </View>

                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <AppText variant="caption" bold color="#B45309" style={{ fontSize: 11.5 }}>
                        {alertPost.author?.fullName || 'Ban điều hành'} • {formatRelativeTimeVi(alertPost.createdAt)}
                      </AppText>
                      {officerAlerts.length > 1 && (
                        <AppText variant="caption" bold color="#92400E" style={{ fontSize: 11 }}>
                          ({index + 1}/{officerAlerts.length})
                        </AppText>
                      )}
                    </View>
                    <AppText
                      variant="label"
                      bold
                      color={COLORS.textPrimary}
                      numberOfLines={2}
                      style={{ fontSize: 14.5, lineHeight: 20 }}
                    >
                      {alertPost.title || 'Thông báo khu vực'}
                    </AppText>
                  </View>

                  <Ionicons name="chevron-forward-circle" size={28} color="#D97706" />
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>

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
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Top Header màu xanh dương chuyển sắc nhẹ */}
      <Animated.View style={[styles.topHeader, { backgroundColor: animatedHeaderBlue }]}>
        <View style={styles.headerLeft}>
          <View style={styles.brandIconBox}>
            <Ionicons name="business" size={22} color={COLORS.primary} />
            <View style={styles.brandSparkleDot} />
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.brandTitleRow}>
              <AppText variant="label" color="#FFFFFF" bold style={{ fontSize: 15, letterSpacing: 0.4 }}>
                SMART{' '}
              </AppText>
              <AppText variant="label" color="#FDE047" bold style={{ fontSize: 15, letterSpacing: 0.4 }}>
                NEIGHBORHOOD
              </AppText>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 }}>
              <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#34D399' }} />
              <AppText variant="caption" color="#E0F2FE" numberOfLines={1} style={{ fontSize: 12 }}>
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
            <Ionicons name="notifications-outline" size={20} color="#FFFFFF" />
            {unreadCount > 0 && (
              <View style={styles.notifBadge}>
                <AppText variant="label" color="#FFFFFF" style={{ fontSize: 9, lineHeight: 11 }}>
                  {unreadCount > 99 ? '99+' : unreadCount}
                </AppText>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.push('/(tabs)/profile' as any)}
            style={styles.headerAvatarWrap}
          >
            <Avatar
              name={user?.fullName || 'CD'}
              uri={user?.avatarUrl}
              size={34}
              isOfficial={isOfficer}
            />
          </TouchableOpacity>
        </View>
      </Animated.View>

      <FlatList
        data={isLoading || loadingReports ? [] : unifiedFeed}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={renderFacebookHeader()}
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
            isLoading || loadingReports ? (
              <View style={[styles.center, { paddingVertical: 40 }]}>
                <ActivityIndicator size="large" color={COLORS.primary} />
              </View>
            ) : (
              <EmptyState
                icon="newspaper-outline"
                title="Chưa có bài viết nào"
                description="Hãy là người đầu tiên chia sẻ thông tin hoặc gửi phản ánh cho tổ dân phố."
                actionLabel="Đăng bài ngay"
                onAction={() => router.push('/(tabs)/feed/create')}
              />
            )
          }
        />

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
  headerLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: SPACING.sm },
  brandIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.18,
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
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#F59E0B',
    borderWidth: 2,
    borderColor: COLORS.primary,
  },
  brandTitleRow: { flexDirection: 'row', alignItems: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  headerAvatarWrap: {
    borderRadius: 20,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.85)',
  },
  sosIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  notifBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  filterSection: {
    gap: SPACING.sm,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.full,
    height: 40,
  },
  searchInput: { flex: 1, marginLeft: SPACING.sm, fontSize: 13, color: COLORS.textPrimary },
  chipRow: { gap: SPACING.sm, alignItems: 'center', paddingVertical: 2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADIUS.full,
    flexShrink: 0,
  },
  chipActive: {
    ...Platform.select({
      ios: {
        shadowColor: '#0C3B66',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.2,
        shadowRadius: 4,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  listContent: { padding: SPACING.lg, paddingBottom: 120 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },

  homeHeaderContainer: { gap: SPACING.md, marginBottom: SPACING.md },
  alertCarouselWrap: {
    gap: SPACING.sm,
  },
  storyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  storyAddHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
  },
  sectionMiniLogo: {
    width: 24,
    height: 24,
    borderRadius: 8,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertBtnCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: '#FEF9C3',
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: '#F59E0B',
    paddingHorizontal: SPACING.md,
    paddingVertical: 14,
    ...Platform.select({
      ios: {
        shadowColor: '#D97706',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.16,
        shadowRadius: 8,
      },
      android: {
        elevation: 5,
      },
    }),
  },
  alertBtnLogoBox: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    ...Platform.select({
      ios: {
        shadowColor: '#1E3A8A',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.24,
        shadowRadius: 6,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  alertLogoDot: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 13,
    height: 13,
    borderRadius: 6.5,
    backgroundColor: '#F59E0B',
    borderWidth: 2,
    borderColor: '#FEF9C3',
  },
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
