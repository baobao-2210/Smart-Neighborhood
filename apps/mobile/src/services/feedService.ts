import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import {
  CreateCommentPayload,
  CreatePostPayload,
  FeedFilterType,
  PostComment,
  PostItem,
  ReactionType,
  ReportPostPayload,
  UpdatePostPayload,
} from '@todanpho/shared';
import { API_BASE_URL, apiClient } from './apiClient';
import { useAuthStore } from '@/store/useAuthStore';

export const FEED_KEYS = {
  all: ['feed-posts'] as const,
  list: (filter: FeedFilterType, search: string) =>
    ['feed-posts', filter, search] as const,
  detail: (id: string) => ['feed-post', id] as const,
  reports: ['feed-reports'] as const,
};

export function useFeedRealtime() {
  const queryClient = useQueryClient();
  const { isAuthenticated, accessToken } = useAuthStore();

  useEffect(() => {
    if (!isAuthenticated || !accessToken) return;

    const socket = io(`${API_BASE_URL}/ws/feed`, {
      auth: { token: accessToken },
      transports: ['websocket'],
    });

    const invalidateFeed = () => {
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.reports });
    };

    const events = [
      'post.created',
      'post.updated',
      'post.deleted',
      'post.liked',
      'post.commented',
      'incident.created',
      'incident.accepted',
      'incident.assigned',
      'incident.status_changed',
      'incident.progress_updated',
      'incident.resolved',
      'incident.reopened',
      'incident.closed',
    ];

    const onRealtime = () => {
      invalidateFeed();
      queryClient.invalidateQueries({ queryKey: ['incident-stats'] });
      queryClient.invalidateQueries({ queryKey: ['incident-detail'] });
      queryClient.invalidateQueries({ queryKey: ['incident-leaderboard'] });
      queryClient.invalidateQueries({ queryKey: ['personal-notifications'] });
    };

    events.forEach((evt) => socket.on(evt, onRealtime));

    return () => {
      events.forEach((evt) => socket.off(evt, onRealtime));
      socket.disconnect();
    };
  }, [isAuthenticated, accessToken, queryClient]);
}

export function useFeedPosts(filter: FeedFilterType, search: string) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return useQuery({
    queryKey: FEED_KEYS.list(filter, search),
    queryFn: async () => {
      const res = await apiClient.get('/api/v1/posts', {
        params: { filter, search: search || undefined, page: 1, limit: 30 },
      });
      return res.data.data as PostItem[];
    },
    enabled: isAuthenticated,
  });
}

export function usePostDetail(id: string) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return useQuery({
    queryKey: FEED_KEYS.detail(id),
    queryFn: async () => {
      const res = await apiClient.get(`/api/v1/posts/${id}`);
      return res.data.data as PostItem & { comments: PostComment[] };
    },
    enabled: Boolean(id) && id !== 'create' && isAuthenticated,
  });
}

export async function uploadLocalImages(uris: string[]): Promise<string[]> {
  const uploaded: string[] = [];

  for (const uri of uris) {
    if (!uri.startsWith('file://') && !uri.startsWith('content://')) {
      uploaded.push(uri);
      continue;
    }
    const form = new FormData();
    const filename = uri.split('/').pop() || `photo-${Date.now()}.jpg`;
    const match = /\.(\w+)$/.exec(filename);
    const rawMime = match ? `image/${match[1].toLowerCase()}` : 'image/jpeg';
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

    form.append('file', {
      uri,
      name: filename,
      type: mimeType,
    } as any);

    const res = await apiClient.post('/api/v1/upload', form, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      timeout: 30000,
    });

    const uploadedUrl = res.data?.data?.url || res.data?.url;
    if (!uploadedUrl) {
      throw new Error('Không nhận được đường dẫn ảnh từ máy chủ.');
    }
    uploaded.push(uploadedUrl);
  }
  return uploaded;
}

export function useCreatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreatePostPayload) => {
      const mediaUrls = payload.mediaUrls?.length
        ? await uploadLocalImages(payload.mediaUrls)
        : undefined;
      const res = await apiClient.post('/api/v1/posts', {
        ...payload,
        mediaUrls,
      });
      return res.data.data as PostItem;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.reports });
    },
  });
}

export function useUpdatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      postId,
      payload,
    }: {
      postId: string;
      payload: UpdatePostPayload;
    }) => {
      const res = await apiClient.patch(`/api/v1/posts/${postId}`, payload);
      return res.data.data as PostItem;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.detail(variables.postId) });
    },
  });
}

export function useToggleReaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ postId, type }: { postId: string; type: ReactionType }) => {
      await apiClient.post(`/api/v1/posts/${postId}/reactions`, { type });
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.detail(variables.postId) });
    },
  });
}

export function useAddComment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      postId,
      payload,
    }: {
      postId: string;
      payload: CreateCommentPayload;
    }) => {
      const res = await apiClient.post(`/api/v1/posts/${postId}/comments`, payload);
      return res.data.data as PostComment;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.detail(variables.postId) });
    },
  });
}

export function useReportPost() {
  return useMutation({
    mutationFn: async ({
      postId,
      payload,
    }: {
      postId: string;
      payload: ReportPostPayload;
    }) => {
      const res = await apiClient.post(`/api/v1/posts/${postId}/report`, payload);
      return res.data.data;
    },
  });
}

export function useStartDirectChat() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (targetUserId: string) => {
      const res = await apiClient.post('/api/v1/conversations', {
        type: 'DIRECT',
        participantIds: [targetUserId],
      });
      return res.data.data as { id: string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });
}

// Temporary in-memory cache so quick-camera photos from Feed pass exact file:// URI & base64 cleanly without URL encoding issues
const photoBase64Cache = new Map<string, string>();
let pendingInitialPhotos: Array<{ uri: string; base64?: string | null }> = [];

export function cachePhotoBase64(uri: string, base64?: string | null) {
  if (uri && base64) {
    photoBase64Cache.set(uri, base64);
  }
}

export function getCachedPhotoBase64(uri: string): string | undefined {
  return photoBase64Cache.get(uri);
}

export function setPendingInitialPhotos(items: Array<{ uri: string; base64?: string | null }>) {
  pendingInitialPhotos = items;
  items.forEach((it) => cachePhotoBase64(it.uri, it.base64));
}

export function consumePendingInitialPhotos(): string[] {
  if (pendingInitialPhotos.length === 0) return [];
  const uris = pendingInitialPhotos.map((it) => it.uri);
  pendingInitialPhotos = [];
  return uris;
}

export interface DetectedIssueOption {
  tempId: string;
  category: string;
  title: string;
  description: string;
  confidence: number;
  suggestedSeverity: 'LOW' | 'MEDIUM' | 'HIGH';
  needsConfirmation: true;
}

export interface AnalyzeIncidentImageResult {
  success: boolean;
  imageQuality: 'CLEAR' | 'BLURRY' | 'UNCERTAIN';
  qualityReason?: string;
  requiresRetake: boolean;
  detectedIssues: DetectedIssueOption[];
  additionalQuestions: string[];
  errorCode?: string;
  message?: string;
}

export interface GeneratedIncidentDraft {
  title: string;
  content: string;
  category: string;
  suggestedSeverity: 'LOW' | 'MEDIUM' | 'HIGH';
}

export function useAnalyzeIncidentImage() {
  return useMutation({
    mutationFn: async (payload: {
      imageBase64: string;
      mimeType?: string;
      userNote?: string;
    }) => {
      const res = await apiClient.post('/api/v1/ai/incidents/analyze-image', payload, {
        timeout: 30000,
      });
      return res.data.data as AnalyzeIncidentImageResult;
    },
  });
}

export function useGenerateIncidentDraft() {
  return useMutation({
    mutationFn: async (payload: {
      confirmedIssues: Array<{
        tempId?: string;
        category: string;
        title: string;
        description: string;
        confidence?: number;
        suggestedSeverity?: 'LOW' | 'MEDIUM' | 'HIGH';
      }>;
      locationName?: string;
      userNote?: string;
      hasPhoto?: boolean;
    }) => {
      const res = await apiClient.post('/api/v1/ai/incidents/generate-draft', payload, {
        timeout: 20000,
      });
      return res.data.data as GeneratedIncidentDraft;
    },
  });
}

export interface AiAssistResult {
  detectedIssues?: string[];
  actionItems?: string[];
  suggestedTitle: string;
  suggestedContent: string;
  guidanceText: string;
  missingInfoChecklist: string[];
  recommendedCategory: string;
  recommendedPriority: string;
}

export function useAiPostAssist() {
  return useMutation({
    mutationFn: async (payload: {
      prompt?: string;
      isReportMode?: boolean;
      locationName?: string;
      hasPhoto?: boolean;
      imageBase64?: string;
      mimeType?: string;
    }) => {
      const res = await apiClient.post('/api/v1/posts/ai-assist', payload, {
        timeout: 30000,
      });
      return res.data.data as AiAssistResult;
    },
  });
}

export function useTogglePinPost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (postId: string) => {
      await apiClient.patch(`/api/v1/posts/${postId}/pin`);
    },
    onSuccess: (_, postId) => {
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.detail(postId) });
    },
  });
}

export function useDeletePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (postId: string) => {
      await apiClient.delete(`/api/v1/posts/${postId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.reports });
    },
  });
}

// ==========================================
// PHẢN ÁNH SỰ CỐ (MODULE 1 REPORTS)
// ==========================================

export function useReports(status?: string) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return useQuery({
    queryKey: [...FEED_KEYS.reports, status || 'ALL'],
    queryFn: async () => {
      const res = await apiClient.get('/api/v1/reports', {
        params: { status: status || undefined, page: 1, limit: 30 },
      });
      return res.data.data as any[];
    },
    enabled: isAuthenticated,
  });
}

export function useCreateReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      title: string;
      description: string;
      category: string;
      visibility: 'PUBLIC' | 'PRIVATE';
      addressText?: string;
      latitude?: number;
      longitude?: number;
    }) => {
      const res = await apiClient.post('/api/v1/reports', payload);
      return res.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.reports });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
    },
  });
}

export function useAcceptReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ reportId, note }: { reportId: string; note?: string }) => {
      const res = await apiClient.patch(`/api/v1/reports/${reportId}/accept`, { note });
      return res.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.reports });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
    },
  });
}

export function useUpdateReportStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      reportId,
      status,
      note,
      externalUnit,
      reason,
    }: {
      reportId: string;
      status: string;
      note?: string;
      externalUnit?: string;
      reason?: string;
    }) => {
      const res = await apiClient.patch(`/api/v1/reports/${reportId}/status`, {
        status,
        note,
        externalUnit,
        reason,
      });
      return res.data.data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.reports });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
      queryClient.invalidateQueries({ queryKey: ['incident-detail', vars.reportId] });
      queryClient.invalidateQueries({ queryKey: ['incident-stats'] });
    },
  });
}

export function useReportDetail(id: string) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return useQuery({
    queryKey: ['incident-detail', id],
    queryFn: async () => {
      const res = await apiClient.get(`/api/v1/reports/${id}`);
      return res.data.data as any;
    },
    enabled: Boolean(id) && isAuthenticated,
  });
}

export function useReportAssignees(enabled: boolean) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return useQuery({
    queryKey: ['incident-assignees'],
    queryFn: async () => {
      const res = await apiClient.get('/api/v1/reports/assignees');
      return res.data.data as Array<{
        id: string;
        fullName: string;
        role: string;
        staffTitle?: string | null;
      }>;
    },
    enabled: enabled && isAuthenticated,
  });
}

export function useReportLeaderboard() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return useQuery({
    queryKey: ['incident-leaderboard'],
    queryFn: async () => {
      const res = await apiClient.get('/api/v1/reports/leaderboard');
      return res.data.data as {
        weekStart: string;
        topReportersThisWeek: Array<{
          rank: number;
          userId: string;
          fullName: string;
          avatarUrl?: string | null;
          role: string;
          staffTitle?: string | null;
          weeklyCount: number;
          resolvedCount: number;
        }>;
        resolvedIncidents: any[];
      };
    },
    enabled: isAuthenticated,
  });
}

export function useReportStatistics() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return useQuery({
    queryKey: ['incident-stats'],
    queryFn: async () => {
      const res = await apiClient.get('/api/v1/reports/statistics');
      return res.data.data as {
        total: number;
        acceptedCount: number;
        inProgressCount: number;
        waitingExternalCount: number;
        completedCount: number;
        overdueCount: number;
        completionRate: number;
        avgAcceptHours: number | null;
        avgResolveHours: number | null;
        slaConfigured: boolean;
        byStatus: Record<string, number>;
      };
    },
    enabled: isAuthenticated,
  });
}

export function useOverdueReports(enabled: boolean) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return useQuery({
    queryKey: ['incident-overdue'],
    queryFn: async () => {
      const res = await apiClient.get('/api/v1/reports/overdue');
      return res.data.data as any[];
    },
    enabled: enabled && isAuthenticated,
  });
}

export function useSlaConfigs(enabled: boolean) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return useQuery({
    queryKey: ['incident-sla-configs'],
    queryFn: async () => {
      const res = await apiClient.get('/api/v1/reports/sla-config');
      return res.data.data as any[];
    },
    enabled: enabled && isAuthenticated,
  });
}

export function useUpsertSlaConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      acceptHours?: number;
      assignHours?: number;
      progressUpdateHours?: number;
      resolveHours?: number;
    }) => {
      const res = await apiClient.put('/api/v1/reports/sla-config', payload);
      return res.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['incident-sla-configs'] });
      queryClient.invalidateQueries({ queryKey: ['incident-stats'] });
    },
  });
}

export function useAssignReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      reportId,
      assignedToId,
      note,
    }: {
      reportId: string;
      assignedToId: string;
      note?: string;
    }) => {
      const res = await apiClient.patch(`/api/v1/reports/${reportId}/assign`, {
        assignedToId,
        note,
      });
      return res.data.data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.reports });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
      queryClient.invalidateQueries({ queryKey: ['incident-detail', vars.reportId] });
      queryClient.invalidateQueries({ queryKey: ['incident-stats'] });
    },
  });
}

export function useClassifyReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      reportId,
      category,
      priority,
      note,
    }: {
      reportId: string;
      category?: string;
      priority?: string;
      note?: string;
    }) => {
      const res = await apiClient.patch(`/api/v1/reports/${reportId}/classify`, {
        category,
        priority,
        note,
      });
      return res.data.data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['incident-detail', vars.reportId] });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.reports });
    },
  });
}

export function useAcknowledgeReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ reportId, note }: { reportId: string; note?: string }) => {
      const res = await apiClient.post(`/api/v1/reports/${reportId}/acknowledge`, { note });
      return res.data.data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['incident-detail', vars.reportId] });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.reports });
      queryClient.invalidateQueries({ queryKey: ['incident-stats'] });
    },
  });
}

export function useAddReportProgress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      reportId,
      note,
      localImageUris,
    }: {
      reportId: string;
      note: string;
      localImageUris?: string[];
    }) => {
      const attachmentUrls = localImageUris?.length
        ? await uploadLocalImages(localImageUris)
        : undefined;
      const res = await apiClient.post(`/api/v1/reports/${reportId}/progress`, {
        note,
        attachmentUrls,
      });
      return res.data.data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['incident-detail', vars.reportId] });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.reports });
    },
  });
}

export function useResolveReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      reportId,
      resultNote,
      localImageUris,
      externalUnit,
    }: {
      reportId: string;
      resultNote: string;
      localImageUris?: string[];
      externalUnit?: string;
    }) => {
      const evidenceUrls = localImageUris?.length
        ? await uploadLocalImages(localImageUris)
        : undefined;
      const res = await apiClient.post(`/api/v1/reports/${reportId}/resolve`, {
        resultNote,
        evidenceUrls,
        externalUnit,
      });
      return res.data.data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['incident-detail', vars.reportId] });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.reports });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
      queryClient.invalidateQueries({ queryKey: ['incident-stats'] });
    },
  });
}

export function useConfirmReportClosure() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      reportId,
      rating,
      feedback,
    }: {
      reportId: string;
      rating?: number;
      feedback?: string;
    }) => {
      const res = await apiClient.post(`/api/v1/reports/${reportId}/confirm-closure`, {
        rating,
        feedback,
      });
      return res.data.data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['incident-detail', vars.reportId] });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.reports });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
      queryClient.invalidateQueries({ queryKey: ['incident-stats'] });
    },
  });
}

export function useReopenReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      reportId,
      reason,
      localImageUris,
    }: {
      reportId: string;
      reason: string;
      localImageUris?: string[];
    }) => {
      const evidenceUrls = localImageUris?.length
        ? await uploadLocalImages(localImageUris)
        : undefined;
      const res = await apiClient.post(`/api/v1/reports/${reportId}/reopen`, {
        reason,
        evidenceUrls,
      });
      return res.data.data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['incident-detail', vars.reportId] });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.reports });
      queryClient.invalidateQueries({ queryKey: FEED_KEYS.all });
      queryClient.invalidateQueries({ queryKey: ['incident-stats'] });
    },
  });
}

export function useAddReportCorrection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ reportId, note }: { reportId: string; note: string }) => {
      const res = await apiClient.post(`/api/v1/reports/${reportId}/corrections`, { note });
      return res.data.data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['incident-detail', vars.reportId] });
    },
  });
}
