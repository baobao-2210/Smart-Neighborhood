import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, RADIUS, SPACING } from '@/constants/theme';
import { AppButton, AppCard, AppText, Avatar } from '@/components';
import { FeedPostCard } from '@/components/FeedPostCard';
import {
  useAddComment,
  usePostDetail,
  useToggleReaction,
} from '@/services/feedService';
import { formatRelativeTimeVi } from '@/utils/date';

export default function PostDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { data: post, isLoading } = usePostDetail(id || '');
  const toggleReaction = useToggleReaction();
  const addComment = useAddComment();
  const [commentText, setCommentText] = useState('');

  if (isLoading || !post) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  const handleSendComment = () => {
    if (!commentText.trim()) return;
    addComment.mutate(
      { postId: post.id, payload: { content: commentText.trim() } },
      { onSuccess: () => setCommentText('') },
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <FeedPostCard
        post={post}
        onPressIncident={
          post.incidentReport?.id
            ? () => router.push(`/(tabs)/feed/report/${post.incidentReport!.id}` as any)
            : undefined
        }
        onReact={(type) => toggleReaction.mutate({ postId: post.id, type })}
      />

      {post.incidentReport && (
        <AppButton
          title={`Theo dõi tiến trình phản ánh (${post.incidentReport.code || ''})`}
          onPress={() => router.push(`/(tabs)/feed/report/${post.incidentReport!.id}` as any)}
          fullWidth
          icon={<Ionicons name="shield-checkmark-outline" size={18} color={COLORS.textInverse} />}
        />
      )}

      <AppCard style={{ gap: SPACING.sm }}>
        <AppText variant="h3" style={{ fontSize: 15 }}>
          Bình luận ({post.comments?.length ?? 0})
        </AppText>

        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            placeholder="Viết bình luận..."
            placeholderTextColor={COLORS.textMuted}
            value={commentText}
            onChangeText={setCommentText}
          />
          <TouchableOpacity
            onPress={handleSendComment}
            disabled={addComment.isPending}
            style={styles.sendBtn}
          >
            <Ionicons name="send" size={18} color={COLORS.textInverse} />
          </TouchableOpacity>
        </View>

        {(post.comments ?? []).map((c) => (
          <View key={c.id} style={styles.commentItem}>
            <Avatar name={c.author.fullName} uri={c.author.avatarUrl} size={32} />
            <View style={{ flex: 1 }}>
              <View style={styles.rowBetween}>
                <AppText variant="caption" semibold>{c.author.fullName}</AppText>
                <AppText variant="caption" color={COLORS.textMuted}>
                  {formatRelativeTimeVi(c.createdAt)}
                </AppText>
              </View>
              <AppText variant="body" style={{ fontSize: 13.5 }}>
                {c.content}
              </AppText>
            </View>
          </View>
        ))}
      </AppCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.background },
  inputRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: {
    flex: 1,
    backgroundColor: COLORS.surfaceAlt,
    color: COLORS.textPrimary,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentItem: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.divider,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between' },
});
