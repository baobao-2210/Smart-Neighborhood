import React, { useEffect, useRef } from 'react';
import {
  Animated,
  View,
  StyleSheet,
  Image,
  TouchableOpacity,
  Alert,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PostCategory, PostItem, ReactionType } from '@todanpho/shared';
import { COLORS, RADIUS, SPACING } from '@/constants/theme';
import { AppCard } from './AppCard';
import { AppText } from './AppText';
import { Avatar } from './Avatar';
import { Badge } from './Badge';
import { formatRelativeTimeVi, getRoleLabel } from '@/utils/date';
import { isLeaderRole, useAuthStore } from '@/store/useAuthStore';
import { resolveMediaUrl } from '@/services/apiClient';

const INCIDENT_STATUS_VI: Record<string, { label: string; tone: 'primary' | 'warning' | 'success' | 'danger' | 'neutral' }> = {
  NEW: { label: 'Bước 1/3: Chờ tiếp nhận', tone: 'warning' },
  PENDING: { label: 'Bước 1/3: Chờ tiếp nhận', tone: 'warning' },
  ACCEPTED: { label: 'Bước 2/3: Đang xử lý', tone: 'primary' },
  ASSIGNED: { label: 'Bước 2/3: Đang xử lý', tone: 'primary' },
  IN_PROGRESS: { label: 'Bước 2/3: Đang xử lý', tone: 'primary' },
  WAITING_EXTERNAL: { label: 'Bước 2/3: Chờ đơn vị ngoài', tone: 'warning' },
  RESOLVED: { label: 'Bước 3/3: Đã xử lý xong', tone: 'success' },
  REOPENED: { label: 'Bước 2/3: Kiểm tra lại', tone: 'danger' },
  REJECTED: { label: 'Đã từ chối', tone: 'danger' },
  CLOSED: { label: 'Bước 3/3: Hoàn tất', tone: 'success' },
};

interface FeedPostCardProps {
  post: PostItem;
  onPressDetail?: () => void;
  onPressIncident?: () => void;
  onReact: (type: ReactionType) => void;
  onMessageAuthor?: () => void;
  onTogglePin?: () => void;
  onEdit?: () => void;
  onReportPost?: () => void;
  onDelete?: () => void;
  showFullContent?: boolean;
}

// Gộp Thích và Tim thành một nút tương tác duy nhất
const PRIMARY_REACTION = {
  icon: 'heart' as keyof typeof Ionicons.glyphMap,
  label: 'Thích',
  color: COLORS.danger,
};

export function FeedPostCard({
  post,
  onPressDetail,
  onPressIncident,
  onReact,
  onMessageAuthor,
  onTogglePin,
  onEdit,
  onReportPost,
  onDelete,
  showFullContent = false,
}: FeedPostCardProps) {
  const currentUser = useAuthStore((s) => s.user);
  const canLead = isLeaderRole(currentUser?.role);
  const canDelete = canLead || post.authorId === currentUser?.id;

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(12)).current;
  const heartScale = useRef(new Animated.Value(1)).current;

  const handleReactPress = () => {
    Animated.sequence([
      Animated.spring(heartScale, { toValue: 1.35, useNativeDriver: true, speed: 45 }),
      Animated.spring(heartScale, { toValue: 1, useNativeDriver: true, speed: 30 }),
    ]).start();
    onReact('LIKE');
  };

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 240,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 240,
        useNativeDriver: true,
      }),
    ]).start();
  }, [fadeAnim, slideAnim]);

  const handleMoreActions = () => {
    const options: {
      text: string;
      onPress?: () => void;
      style?: 'destructive' | 'cancel';
    }[] = [];

    if (post.authorId === currentUser?.id && onEdit) {
      options.push({
        text: 'Chỉnh sửa bài viết',
        onPress: onEdit,
      });
    }
    if (canLead && onTogglePin) {
      options.push({
        text: post.isPinned ? 'Bỏ ghim bài viết' : 'Ghim lên đầu bảng tin',
        onPress: onTogglePin,
      });
    }
    if (post.authorId !== currentUser?.id && onReportPost) {
      options.push({
        text: 'Báo cáo bài viết vi phạm',
        onPress: onReportPost,
      });
    }
    if (canDelete && onDelete) {
      options.push({
        text: 'Xóa bài viết',
        style: 'destructive',
        onPress: () =>
          Alert.alert('Xác nhận xóa', 'Bạn có chắc muốn xóa bài viết này?', [
            { text: 'Hủy', style: 'cancel' },
            { text: 'Xóa', style: 'destructive', onPress: onDelete },
          ]),
      });
    }
    options.push({ text: 'Đóng', style: 'cancel' });

    Alert.alert('Tùy chọn bài viết', undefined, options);
  };

  return (
    <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
      <AppCard style={styles.card}>
      {post.isPinned && (
        <View style={styles.pinnedRow}>
          <Ionicons name="pin" size={14} color={COLORS.primary} />
          <AppText variant="label" color={COLORS.primary} style={styles.pinnedText}>
            Bài viết được ghim bởi Ban điều hành
          </AppText>
        </View>
      )}

      {/* Header */}
      <View style={styles.header}>
        <Avatar
          name={post.author.fullName}
          uri={post.author.avatarUrl}
          size={44}
          isOfficial={post.isOfficial}
        />
        <View style={styles.authorMeta}>
          <View style={styles.authorNameRow}>
            <AppText variant="h3" numberOfLines={1} style={styles.authorName}>
              {post.author.fullName}
            </AppText>
            {post.isOfficial && (
              <Badge
                label="Ban điều hành"
                tone="primary"
                style={styles.officialBadge}
              />
            )}
            {post.incidentReport && (
              <Badge
                label={`${post.incidentReport.code || 'Sự cố'} • ${INCIDENT_STATUS_VI[post.incidentReport.status]?.label || post.incidentReport.status}`}
                tone={INCIDENT_STATUS_VI[post.incidentReport.status]?.tone || 'danger'}
                style={styles.officialBadge}
              />
            )}
            {post.category === PostCategory.WARNING && !post.incidentReport && (
              <Badge
                label="Cảnh báo"
                tone="danger"
                style={styles.officialBadge}
              />
            )}
          </View>
          <AppText variant="caption" color={COLORS.textSecondary}>
            {getRoleLabel(post.author.role, post.author.staffTitle)} •{' '}
            {formatRelativeTimeVi(post.createdAt)}
          </AppText>
        </View>

        <TouchableOpacity onPress={handleMoreActions} hitSlop={10}>
          <Ionicons name="ellipsis-horizontal" size={20} color={COLORS.textSecondary} />
        </TouchableOpacity>
      </View>

      {/* Content */}
      <TouchableOpacity
        activeOpacity={onPressDetail ? 0.85 : 1}
        onPress={onPressDetail}
        disabled={!onPressDetail}
      >
        {post.title ? (
          <AppText variant="h3" style={styles.postTitle}>
            {post.title}
          </AppText>
        ) : null}
        <AppText
          variant="bodyLarge"
          style={styles.content}
          numberOfLines={showFullContent ? undefined : 6}
        >
          {post.content}
        </AppText>
      </TouchableOpacity>

      {post.locationName ? (
        <View style={styles.locationRow}>
          <Ionicons name="location-outline" size={14} color="#0C4A6E" />
          <AppText variant="caption" semibold color="#0C4A6E" style={{ marginLeft: 4 }}>
            {post.locationName}
          </AppText>
        </View>
      ) : null}

      {/* Media Gallery */}
      {post.media.length > 0 && (
        <ScrollView
          horizontal={post.media.length > 1}
          showsHorizontalScrollIndicator={false}
          style={styles.mediaScroll}
          contentContainerStyle={styles.mediaContainer}
        >
          {post.media.map((m) => (
            <TouchableOpacity
              key={m.id}
              activeOpacity={0.9}
              onPress={onPressDetail}
              disabled={!onPressDetail}
            >
              <Image
                source={{ uri: resolveMediaUrl(m.url) }}
                style={[
                  styles.mediaImage,
                  post.media.length === 1 ? styles.singleImage : styles.multiImage,
                ]}
              />
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {post.incidentReport && (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={onPressIncident || onPressDetail}
          style={styles.incidentFooterBox}
        >
          <View style={{ flex: 1 }}>
            <AppText variant="caption" color={COLORS.textSecondary}>
              {post.incidentReport.assignedTo ? 'Phụ trách: ' : 'Chưa phân công cán bộ xử lý'}
              {post.incidentReport.assignedTo ? (
                <AppText variant="caption" bold color={COLORS.textPrimary}>
                  {post.incidentReport.assignedTo.fullName}
                </AppText>
              ) : null}
            </AppText>
          </View>
          <View style={styles.trackProgressBtn}>
            <AppText variant="caption" bold color="#FFFFFF" style={{ fontSize: 12 }}>
              Theo dõi tiến trình →
            </AppText>
          </View>
        </TouchableOpacity>
      )}

      {/* Stats */}
      <View style={styles.statsRow}>
        <AppText variant="caption" color={COLORS.textSecondary}>
          {post.reactionCount} lượt tương tác
        </AppText>
        <TouchableOpacity onPress={onPressDetail} disabled={!onPressDetail}>
          <AppText variant="caption" color={COLORS.textSecondary}>
            {post.commentCount} bình luận
          </AppText>
        </TouchableOpacity>
      </View>

      {/* Actions */}
      <View style={styles.actionBar}>
        <View style={styles.reactionGroup}>
          {(() => {
            const active = Boolean(post.userReaction);
            const reactionToToggle: ReactionType =
              post.userReaction === 'LIKE' ? 'LIKE' : 'HEART';
            return (
              <TouchableOpacity
                onPress={() => {
                  Animated.sequence([
                    Animated.spring(heartScale, { toValue: 1.35, useNativeDriver: true, speed: 45 }),
                    Animated.spring(heartScale, { toValue: 1, useNativeDriver: true, speed: 30 }),
                  ]).start();
                  onReact(reactionToToggle);
                }}
                style={[
                  styles.actionBtn,
                  styles.likeBtnTint,
                  active && styles.likeBtnActive,
                ]}
              >
                <Animated.View style={{ transform: [{ scale: heartScale }] }}>
                  <Ionicons
                    name={active ? PRIMARY_REACTION.icon : (`${PRIMARY_REACTION.icon}-outline` as any)}
                    size={16}
                    color="#E11D48"
                  />
                </Animated.View>
                <AppText
                  variant="caption"
                  semibold
                  color="#9F1239"
                  style={styles.actionLabel}
                >
                  {PRIMARY_REACTION.label}
                </AppText>
              </TouchableOpacity>
            );
          })()}

          {onMessageAuthor && post.authorId !== currentUser?.id && (
            <TouchableOpacity onPress={onMessageAuthor} style={[styles.actionBtn, styles.messageBtnTint]}>
              <Ionicons name="paper-plane-outline" size={15} color="#15803D" />
              <AppText
                variant="caption"
                semibold
                color="#14532D"
                style={styles.actionLabel}
              >
                Nhắn tin
              </AppText>
            </TouchableOpacity>
          )}
        </View>

        {onPressDetail && (
          <TouchableOpacity onPress={onPressDetail} style={[styles.actionBtn, styles.commentBtnTint]}>
            <Ionicons name="chatbubble-outline" size={16} color="#0369A1" />
            <AppText
              variant="caption"
              semibold
              color="#0C4A6E"
              style={styles.actionLabel}
            >
              Bình luận
            </AppText>
          </TouchableOpacity>
        )}
      </View>
      </AppCard>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: SPACING.md,
  },
  pinnedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
    paddingBottom: SPACING.xs,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  pinnedText: {
    marginLeft: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  authorMeta: {
    flex: 1,
    marginLeft: SPACING.md,
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  authorName: {
    flexShrink: 1,
  },
  officialBadge: {
    paddingVertical: 2,
  },
  postTitle: {
    marginBottom: 4,
  },
  content: {
    lineHeight: 23,
    marginBottom: SPACING.md,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E0F2FE',
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    alignSelf: 'flex-start',
    marginBottom: SPACING.md,
  },
  incidentFooterBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    borderRadius: 14,
    marginBottom: SPACING.sm,
  },
  trackProgressBtn: {
    backgroundColor: '#0C3B66',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
  },
  mediaScroll: {
    marginBottom: SPACING.md,
  },
  mediaContainer: {
    gap: SPACING.sm,
  },
  mediaImage: {
    borderRadius: 16,
    backgroundColor: COLORS.surfaceAlt,
  },
  singleImage: {
    width: 320,
    height: 200,
    resizeMode: 'cover',
  },
  multiImage: {
    width: 240,
    height: 180,
    resizeMode: 'cover',
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: SPACING.sm,
  },
  reactionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  likeBtnTint: {
    backgroundColor: '#FFE4E6',
    borderColor: '#FECDD3',
  },
  likeBtnActive: {
    backgroundColor: '#FECDD3',
    borderColor: '#FB7185',
  },
  messageBtnTint: {
    backgroundColor: '#DCFCE7',
    borderColor: '#BBF7D0',
  },
  commentBtnTint: {
    backgroundColor: '#E0F2FE',
    borderColor: '#BAE6FD',
  },
  actionLabel: {
    marginLeft: 4,
  },
});
