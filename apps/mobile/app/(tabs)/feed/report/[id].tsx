import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Image,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  Modal,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import {
  IncidentEvidenceKind,
  ReportCategory,
  ReportPriority,
  ReportStatus,
} from '@todanpho/shared';
import { COLORS, RADIUS, SPACING } from '@/constants/theme';
import { AppButton, AppCard, AppText, Badge } from '@/components';
import { resolveMediaUrl } from '@/services/apiClient';
import {
  useAcceptReport,
  useAcknowledgeReport,
  useAddReportCorrection,
  useAddReportProgress,
  useAssignReport,
  useClassifyReport,
  useConfirmReportClosure,
  useReopenReport,
  useReportAssignees,
  useReportDetail,
  useResolveReport,
  useUpdateReportStatus,
} from '@/services/feedService';
import { isLeaderRole, isOfficerRole, useAuthStore } from '@/store/useAuthStore';
import { formatRelativeTimeVi } from '@/utils/date';

const STATUS_META: Record<
  string,
  { label: string; tone: 'primary' | 'warning' | 'success' | 'danger' | 'neutral' }
> = {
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

const CATEGORY_LABEL: Record<string, string> = {
  ROAD: 'Mặt đường / Ổ gà',
  DRAINAGE: 'Cống / Ngập nước',
  TREE: 'Cây xanh gãy đổ',
  INFRASTRUCTURE: 'Hạ tầng công cộng',
  SANITATION: 'Rác thải / Vệ sinh',
  LIGHTING: 'Đèn chiếu sáng',
  SECURITY: 'An ninh trật tự',
  OTHER: 'Khác',
};

const PRIORITY_LABEL: Record<string, string> = {
  NORMAL: 'Bình thường',
  HIGH: 'Ưu tiên cao',
  URGENT: 'Khẩn cấp',
};

const EVIDENCE_KIND_LABEL: Record<string, string> = {
  INITIAL: 'Ảnh ban đầu',
  PROGRESS: 'Tiến độ xử lý',
  RESULT: 'Sau xử lý',
  RECHECK: 'Kiểm tra lại',
};

export default function ReportDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const canLead = isLeaderRole(user?.role);
  const canProcess = isOfficerRole(user?.role);

  const { data: report, isLoading, refetch } = useReportDetail(id || '');
  const { data: assignees = [] } = useReportAssignees(canLead);

  const acceptReport = useAcceptReport();
  const assignReport = useAssignReport();
  const classifyReport = useClassifyReport();
  const acknowledgeReport = useAcknowledgeReport();
  const addProgress = useAddReportProgress();
  const resolveReport = useResolveReport();
  const confirmClosure = useConfirmReportClosure();
  const reopenReport = useReopenReport();
  const addCorrection = useAddReportCorrection();
  const updateStatus = useUpdateReportStatus();

  const [actionNote, setActionNote] = useState('');
  const [externalUnitInput, setExternalUnitInput] = useState('');
  const [evidenceUris, setEvidenceUris] = useState<string[]>([]);
  const [rating, setRating] = useState(5);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [classifyModalOpen, setClassifyModalOpen] = useState(false);
  const [nextCategory, setNextCategory] = useState<ReportCategory>(ReportCategory.OTHER);
  const [nextPriority, setNextPriority] = useState<ReportPriority>(ReportPriority.NORMAL);

  if (isLoading || !report) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  const st = STATUS_META[report.status] || { label: report.status, tone: 'neutral' as const };
  const isReporter = report.reporterId === user?.id;
  const isAssignee = report.assignedToId === user?.id;
  const isOverdue =
    Boolean(report.nextDueAt) &&
    new Date(report.nextDueAt).getTime() < Date.now() &&
    !['RESOLVED', 'CLOSED', 'REJECTED'].includes(report.status);

  const pickEvidenceImages = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      quality: 0.6,
    });
    if (!res.canceled) {
      setEvidenceUris((prev) => [...prev, ...res.assets.map((a) => a.uri)].slice(0, 4));
    }
  };

  const handleAccept = () => {
    acceptReport.mutate(
      { reportId: report.id, note: actionNote.trim() || undefined },
      {
        onSuccess: () => {
          setActionNote('');
          refetch();
        },
        onError: (e: any) => Alert.alert('Lỗi', e?.response?.data?.message || e?.message),
      },
    );
  };

  const handleReject = () => {
    if (!actionNote.trim()) {
      Alert.alert('Thiếu lý do', 'Vui lòng nhập lý do từ chối vào ô ghi chú.');
      return;
    }
    updateStatus.mutate(
      { reportId: report.id, status: ReportStatus.REJECTED, reason: actionNote.trim() },
      {
        onSuccess: () => {
          setActionNote('');
          refetch();
        },
        onError: (e: any) => Alert.alert('Lỗi', e?.response?.data?.message || e?.message),
      },
    );
  };

  const handleAssign = (assigneeId: string) => {
    assignReport.mutate(
      { reportId: report.id, assignedToId: assigneeId, note: actionNote.trim() || undefined },
      {
        onSuccess: () => {
          setAssignModalOpen(false);
          setActionNote('');
          refetch();
        },
        onError: (e: any) => Alert.alert('Lỗi', e?.response?.data?.message || e?.message),
      },
    );
  };

  const handleAcknowledge = () => {
    acknowledgeReport.mutate(
      { reportId: report.id, note: actionNote.trim() || undefined },
      {
        onSuccess: () => {
          setActionNote('');
          refetch();
        },
        onError: (e: any) => Alert.alert('Lỗi', e?.response?.data?.message || e?.message),
      },
    );
  };

  const handleProgress = () => {
    if (actionNote.trim().length < 2) {
      Alert.alert('Thiếu nội dung', 'Vui lòng nhập nội dung cập nhật tiến độ.');
      return;
    }
    addProgress.mutate(
      { reportId: report.id, note: actionNote.trim(), localImageUris: evidenceUris },
      {
        onSuccess: () => {
          setActionNote('');
          setEvidenceUris([]);
          refetch();
        },
        onError: (e: any) => Alert.alert('Lỗi', e?.response?.data?.message || e?.message),
      },
    );
  };

  const handleWaitingExternal = () => {
    if (!externalUnitInput.trim()) {
      Alert.alert('Thiếu đơn vị phối hợp', 'Vui lòng nhập tên đơn vị bên ngoài đang chờ.');
      return;
    }
    updateStatus.mutate(
      {
        reportId: report.id,
        status: ReportStatus.WAITING_EXTERNAL,
        externalUnit: externalUnitInput.trim(),
        note: actionNote.trim() || undefined,
      },
      {
        onSuccess: () => {
          setActionNote('');
          setExternalUnitInput('');
          refetch();
        },
        onError: (e: any) => Alert.alert('Lỗi', e?.response?.data?.message || e?.message),
      },
    );
  };

  const handleResolve = () => {
    if (actionNote.trim().length < 3) {
      Alert.alert('Thiếu kết quả', 'Vui lòng nhập mô tả kết quả xử lý (tối thiểu 3 ký tự).');
      return;
    }
    resolveReport.mutate(
      {
        reportId: report.id,
        resultNote: actionNote.trim(),
        localImageUris: evidenceUris,
        externalUnit: externalUnitInput.trim() || undefined,
      },
      {
        onSuccess: () => {
          setActionNote('');
          setEvidenceUris([]);
          refetch();
        },
        onError: (e: any) => Alert.alert('Lỗi', e?.response?.data?.message || e?.message),
      },
    );
  };

  const handleConfirmClosure = () => {
    confirmClosure.mutate(
      {
        reportId: report.id,
        rating: isReporter ? rating : undefined,
        feedback: actionNote.trim() || undefined,
      },
      {
        onSuccess: () => {
          setActionNote('');
          refetch();
        },
        onError: (e: any) => Alert.alert('Lỗi', e?.response?.data?.message || e?.message),
      },
    );
  };

  const handleReopen = () => {
    if (actionNote.trim().length < 3) {
      Alert.alert('Thiếu lý do', 'Vui lòng nhập lý do yêu cầu kiểm tra lại (tối thiểu 3 ký tự).');
      return;
    }
    reopenReport.mutate(
      { reportId: report.id, reason: actionNote.trim(), localImageUris: evidenceUris },
      {
        onSuccess: () => {
          setActionNote('');
          setEvidenceUris([]);
          refetch();
        },
        onError: (e: any) => Alert.alert('Lỗi', e?.response?.data?.message || e?.message),
      },
    );
  };

  const handleSelfAssignAndStart = async () => {
    if (!user?.id) return;
    try {
      await assignReport.mutateAsync({
        reportId: report.id,
        assignedToId: user.id,
        note: 'Quản lý Tổ dân phố trực tiếp tiếp nhận xử lý',
      });
      await acknowledgeReport.mutateAsync({
        reportId: report.id,
        note: 'Bắt đầu kiểm tra và xử lý hiện trường',
      });
      refetch();
    } catch (e: any) {
      Alert.alert('Lỗi', e?.response?.data?.message || e?.message || 'Không thể nhận xử lý');
    }
  };

  const handleCorrection = () => {
    if (actionNote.trim().length < 3) {
      Alert.alert('Thiếu nội dung', 'Vui lòng nhập nội dung đính chính lịch sử.');
      return;
    }
    addCorrection.mutate(
      { reportId: report.id, note: actionNote.trim() },
      {
        onSuccess: () => {
          setActionNote('');
          refetch();
        },
        onError: (e: any) => Alert.alert('Lỗi', e?.response?.data?.message || e?.message),
      },
    );
  };

  const evidences: any[] = report.evidences ?? [];
  const attachments: any[] = report.attachments ?? [];

  const stepIndex =
    report.status === 'NEW' || report.status === 'PENDING'
      ? 0
      : report.status === 'ACCEPTED'
        ? 1
        : report.status === 'ASSIGNED'
          ? 2
          : ['IN_PROGRESS', 'WAITING_EXTERNAL', 'REOPENED'].includes(report.status)
            ? 3
            : ['RESOLVED', 'CLOSED'].includes(report.status)
              ? 4
              : 0;

  const STEPS = ['Gửi mới', 'Tiếp nhận', 'Phân công', 'Đang xử lý', 'Hoàn thành'];

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Thanh tiến trình 5 bước minh bạch */}
      {report.status !== 'REJECTED' && (
        <AppCard style={styles.card}>
          <AppText variant="label" color={COLORS.primary}>
            Tiến trình xử lý
          </AppText>
          <View style={styles.stepperRow}>
            {STEPS.map((label, idx) => {
              const done = idx <= stepIndex;
              const current = idx === stepIndex;
              return (
                <View key={label} style={styles.stepItem}>
                  <View
                    style={[
                      styles.stepCircle,
                      done && { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
                      current && { borderWidth: 2.5, borderColor: COLORS.primarySoft },
                    ]}
                  >
                    <AppText
                      variant="caption"
                      semibold
                      color={done ? '#FFFFFF' : COLORS.textMuted}
                      style={{ fontSize: 10 }}
                    >
                      {idx + 1}
                    </AppText>
                  </View>
                  <AppText
                    variant="caption"
                    semibold={current}
                    color={done ? COLORS.textPrimary : COLORS.textMuted}
                    style={{ fontSize: 10.5, textAlign: 'center' }}
                    numberOfLines={1}
                  >
                    {label}
                  </AppText>
                </View>
              );
            })}
          </View>
        </AppCard>
      )}

      {/* Header Card */}
      <AppCard style={styles.card}>
        <View style={styles.rowBetween}>
          <Badge label={report.code || 'PHẢN ÁNH'} tone="primary" />
          <Badge label={st.label} tone={st.tone} />
        </View>

        <View style={styles.metaChips}>
          <Badge label={CATEGORY_LABEL[report.category] || report.category} tone="neutral" />
          <Badge label={PRIORITY_LABEL[report.priority] || report.priority} tone="warning" />
          <Badge
            label={report.visibility === 'PRIVATE' ? 'Riêng tư' : 'Công khai'}
            tone={report.visibility === 'PRIVATE' ? 'warning' : 'success'}
          />
        </View>

        <AppText variant="h2" style={{ fontSize: 19 }}>
          {report.title}
        </AppText>
        <AppText variant="body" color={COLORS.textSecondary}>
          {report.description}
        </AppText>

        {report.addressText || report.latitude ? (
          <View style={styles.infoRow}>
            <Ionicons name="location" size={16} color={COLORS.primary} />
            <AppText variant="caption" color={COLORS.textPrimary} style={{ flex: 1 }}>
              {report.addressText || 'Vị trí GPS'}
              {report.latitude && report.longitude
                ? ` (${Number(report.latitude).toFixed(4)}, ${Number(report.longitude).toFixed(4)})`
                : ''}
            </AppText>
          </View>
        ) : null}

        {isOverdue && (
          <View style={styles.overdueBanner}>
            <Ionicons name="alert-circle" size={18} color={COLORS.danger} />
            <AppText variant="caption" semibold color={COLORS.danger}>
              Quá hạn cập nhật bước {report.nextDueType || 'XỬ LÝ'} (Hạn:{' '}
              {new Date(report.nextDueAt).toLocaleString('vi-VN')})
            </AppText>
          </View>
        )}
      </AppCard>

      {/* Thông tin trách nhiệm minh bạch */}
      <AppCard style={styles.card}>
        <AppText variant="h3" style={{ fontSize: 15 }}>
          Thông tin tiếp nhận & phụ trách
        </AppText>
        <View style={styles.kvRow}>
          <AppText variant="caption" color={COLORS.textMuted}>Người gửi:</AppText>
          <AppText variant="caption" semibold>{report.reporter?.fullName || 'Cư dân'}</AppText>
        </View>
        <View style={styles.kvRow}>
          <AppText variant="caption" color={COLORS.textMuted}>Người tiếp nhận:</AppText>
          <AppText variant="caption" semibold>
            {report.acceptedBy?.fullName || 'Chưa tiếp nhận'}
          </AppText>
        </View>
        <View style={styles.kvRow}>
          <AppText variant="caption" color={COLORS.textMuted}>Người phụ trách:</AppText>
          <AppText variant="caption" semibold color={COLORS.primary}>
            {report.assignedTo
              ? `${report.assignedTo.fullName}${report.assignedTo.staffTitle ? ` (${report.assignedTo.staffTitle})` : ''}`
              : 'Chưa phân công'}
          </AppText>
        </View>
        {report.externalUnit && (
          <View style={styles.kvRow}>
            <AppText variant="caption" color={COLORS.textMuted}>Đơn vị phối hợp:</AppText>
            <AppText variant="caption" semibold color={COLORS.warning}>
              {report.externalUnit}
            </AppText>
          </View>
        )}
        {report.nextDueAt && !['RESOLVED', 'CLOSED', 'REJECTED'].includes(report.status) && (
          <View style={styles.kvRow}>
            <AppText variant="caption" color={COLORS.textMuted}>Hạn cập nhật tiếp theo:</AppText>
            <AppText variant="caption" semibold>
              {new Date(report.nextDueAt).toLocaleString('vi-VN')}
            </AppText>
          </View>
        )}
        {report.residentRating && (
          <View style={styles.kvRow}>
            <AppText variant="caption" color={COLORS.textMuted}>Đánh giá cư dân:</AppText>
            <AppText variant="caption" semibold color={COLORS.warning}>
              {report.residentRating}/5 ★ {report.residentFeedback ? `- ${report.residentFeedback}` : ''}
            </AppText>
          </View>
        )}
      </AppCard>

      {/* Ảnh hiện trường & Bằng chứng xử lý */}
      {(attachments.length > 0 || evidences.length > 0) && (
        <AppCard style={styles.card}>
          <AppText variant="h3" style={{ fontSize: 15 }}>
            Ảnh hiện trường & Bằng chứng xử lý
          </AppText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {(evidences.length > 0 ? evidences : attachments).map((item: any, idx: number) => (
              <View key={item.id || idx} style={styles.evidenceItem}>
                <Image
                  source={{ uri: resolveMediaUrl(item.url) }}
                  style={styles.evidenceImg}
                />
                <AppText variant="caption" color={COLORS.textSecondary} numberOfLines={1}>
                  {EVIDENCE_KIND_LABEL[item.kind] || 'Ảnh đính kèm'}
                </AppText>
              </View>
            ))}
          </ScrollView>
        </AppCard>
      )}

      {/* Bảng thao tác xử lý: chỉ Tổ trưởng và Nhân viên (hoặc Người gửi khi xác nhận kết quả RESOLVED) */}
      {(canProcess || (isReporter && report.status === 'RESOLVED')) &&
        report.status !== 'REJECTED' && (
          <AppCard style={{ ...styles.card, borderColor: COLORS.primary }}>
            <AppText variant="h3" style={{ fontSize: 15 }} color={COLORS.primary}>
              {canProcess ? 'Thao tác xử lý (Tổ trưởng & Nhân viên)' : 'Xác nhận kết quả xử lý'}
            </AppText>

            <TextInput
              style={styles.input}
              placeholder="Nhập ghi chú, kết quả xử lý hoặc lý do..."
              placeholderTextColor={COLORS.textMuted}
              multiline
              value={actionNote}
              onChangeText={setActionNote}
            />

            {(canProcess || (isReporter && report.status === 'RESOLVED')) && (
              <View style={{ gap: 8 }}>
                <TouchableOpacity onPress={pickEvidenceImages} style={styles.attachBtn}>
                  <Ionicons name="images-outline" size={18} color={COLORS.primary} />
                  <AppText variant="caption" semibold color={COLORS.primary}>
                    Đính kèm ảnh bằng chứng ({evidenceUris.length}/4)
                  </AppText>
                </TouchableOpacity>
                {evidenceUris.length > 0 && (
                  <ScrollView horizontal>
                    {evidenceUris.map((u, i) => (
                      <Image
                        key={i}
                        source={{ uri: u }}
                        style={{ width: 64, height: 64, borderRadius: 8, marginRight: 8 }}
                      />
                    ))}
                  </ScrollView>
                )}
              </View>
            )}

            {/* Tổ trưởng & Nhân viên: Tiếp nhận (Tổ trưởng có thêm Từ chối) */}
            {canProcess && (report.status === 'NEW' || report.status === 'PENDING') && (
              <View style={styles.btnRow}>
                <AppButton
                  title="Tiếp nhận"
                  onPress={handleAccept}
                  loading={acceptReport.isPending}
                  style={{ flex: 1 }}
                />
                {canLead && (
                  <AppButton
                    title="Từ chối"
                    variant="danger"
                    onPress={handleReject}
                    loading={updateStatus.isPending}
                    style={{ flex: 1 }}
                  />
                )}
              </View>
            )}

            {/* Tổ trưởng: Phân công / Điều chỉnh phân loại */}
            {canLead &&
              ['ACCEPTED', 'ASSIGNED', 'IN_PROGRESS', 'REOPENED'].includes(report.status) && (
                <View style={{ gap: 8 }}>
                  {(report.status === 'ACCEPTED' || report.status === 'REOPENED') && (
                    <AppButton
                      title="Quản lý trực tiếp xử lý ngay"
                      onPress={handleSelfAssignAndStart}
                      loading={assignReport.isPending || acknowledgeReport.isPending}
                      fullWidth
                      icon={<Ionicons name="flash-outline" size={18} color="#FFFFFF" />}
                    />
                  )}
                  <View style={styles.btnRow}>
                    <AppButton
                      title="Phân công cán bộ"
                      variant="secondary"
                      onPress={() => setAssignModalOpen(true)}
                      style={{ flex: 1 }}
                    />
                    <AppButton
                      title="Điều chỉnh loại"
                      variant="outline"
                      onPress={() => {
                        setNextCategory(report.category);
                        setNextPriority(report.priority);
                        setClassifyModalOpen(true);
                      }}
                      style={{ flex: 1 }}
                    />
                  </View>
                </View>
              )}

            {/* Cán bộ được phân công: Nhận nhiệm vụ */}
            {isAssignee && report.status === 'ASSIGNED' && (
              <AppButton
                title="Xác nhận nhận nhiệm vụ"
                onPress={handleAcknowledge}
                loading={acknowledgeReport.isPending}
                fullWidth
              />
            )}

            {/* Tổ trưởng / Nhân viên phụ trách: Tiến độ / Chờ đơn vị ngoài / Hoàn thành */}
            {(isAssignee || canLead) &&
              ['ASSIGNED', 'IN_PROGRESS', 'WAITING_EXTERNAL', 'REOPENED'].includes(
                report.status,
              ) && (
                <View style={{ gap: 8 }}>
                  <TextInput
                    style={styles.input}
                    placeholder="Tên đơn vị phối hợp bên ngoài (nếu chờ đơn vị ngoài)..."
                    placeholderTextColor={COLORS.textMuted}
                    value={externalUnitInput}
                    onChangeText={setExternalUnitInput}
                  />
                  <View style={styles.btnRow}>
                    <AppButton
                      title="Cập nhật tiến độ"
                      variant="secondary"
                      onPress={handleProgress}
                      loading={addProgress.isPending}
                      style={{ flex: 1 }}
                    />
                    {report.status !== 'WAITING_EXTERNAL' && (
                      <AppButton
                        title="Chờ đơn vị ngoài"
                        variant="outline"
                        onPress={handleWaitingExternal}
                        loading={updateStatus.isPending}
                        style={{ flex: 1 }}
                      />
                    )}
                  </View>
                  <AppButton
                    title="Báo hoàn thành xử lý"
                    onPress={handleResolve}
                    loading={resolveReport.isPending}
                    fullWidth
                  />
                </View>
              )}

            {/* Người gửi hoặc Tổ trưởng xác nhận kết quả khi RESOLVED */}
            {(isReporter || canLead) && report.status === 'RESOLVED' && (
              <View style={{ gap: 8 }}>
                {isReporter && (
                  <View style={styles.ratingRow}>
                    <AppText variant="caption" color={COLORS.textSecondary}>
                      Đánh giá kết quả:
                    </AppText>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <TouchableOpacity key={star} onPress={() => setRating(star)}>
                        <Ionicons
                          name={star <= rating ? 'star' : 'star-outline'}
                          size={24}
                          color={COLORS.warning}
                        />
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
                <View style={styles.btnRow}>
                  <AppButton
                    title="Xác nhận đã giải quyết"
                    onPress={handleConfirmClosure}
                    loading={confirmClosure.isPending}
                    style={{ flex: 1 }}
                  />
                  <AppButton
                    title="Yêu cầu kiểm tra lại"
                    variant="danger"
                    onPress={handleReopen}
                    loading={reopenReport.isPending}
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            )}

            {canLead && report.status === 'CLOSED' && (
              <AppButton
                title="Mở lại để kiểm tra"
                variant="outline"
                onPress={handleReopen}
                loading={reopenReport.isPending}
                fullWidth
              />
            )}

            {canLead && (
              <AppButton
                title="Ghi đính chính lịch sử"
                variant="ghost"
                onPress={handleCorrection}
                loading={addCorrection.isPending}
              />
            )}
          </AppCard>
        )}

      {/* Timeline Lịch sử xử lý minh bạch */}
      <AppCard style={styles.card}>
        <AppText variant="h3" style={{ fontSize: 15 }}>
          Lịch sử xử lý minh bạch ({report.statusHistory?.length ?? 0})
        </AppText>
        {(report.statusHistory ?? []).map((h: any) => (
          <View key={h.id} style={styles.historyItem}>
            <View style={styles.historyDot} />
            <View style={{ flex: 1, gap: 3 }}>
              <View style={styles.rowBetween}>
                <AppText variant="caption" semibold color={COLORS.primary}>
                  {STATUS_META[h.fromStatus]?.label || h.fromStatus} →{' '}
                  {STATUS_META[h.toStatus]?.label || h.toStatus}
                </AppText>
                <AppText variant="caption" color={COLORS.textMuted}>
                  {formatRelativeTimeVi(h.createdAt)}
                </AppText>
              </View>
              <AppText variant="caption" color={COLORS.textSecondary}>
                Thực hiện: {h.changedBy?.fullName || 'Hệ thống'}
                {h.kind === 'CORRECTION' ? ' (Đính chính)' : ''}
                {h.kind === 'REMINDER' ? ' (Nhắc quá hạn)' : ''}
              </AppText>
              {h.note ? (
                <AppText variant="body" style={{ fontSize: 13.5 }}>
                  {h.note}
                </AppText>
              ) : null}
              {Array.isArray(h.attachmentUrls) && h.attachmentUrls.length > 0 && (
                <ScrollView horizontal style={{ marginTop: 4 }}>
                  {h.attachmentUrls.map((u: string, i: number) => (
                    <Image
                      key={i}
                      source={{ uri: resolveMediaUrl(u) }}
                      style={{ width: 64, height: 64, borderRadius: 6, marginRight: 6 }}
                    />
                  ))}
                </ScrollView>
              )}
            </View>
          </View>
        ))}
      </AppCard>

      {/* Modal chọn cán bộ phân công */}
      <Modal visible={assignModalOpen} animationType="slide" presentationStyle="pageSheet">
        <View style={styles.modalWrap}>
          <View style={styles.modalHeader}>
            <AppText variant="h3">Chọn cán bộ phụ trách</AppText>
            <TouchableOpacity onPress={() => setAssignModalOpen(false)}>
              <Ionicons name="close" size={24} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.sm }}>
            {assignees.map((a) => (
              <TouchableOpacity
                key={a.id}
                onPress={() => handleAssign(a.id)}
                style={styles.assigneeItem}
              >
                <AppText variant="body" semibold>{a.fullName}</AppText>
                <AppText variant="caption" color={COLORS.textSecondary}>
                  {a.staffTitle || a.role}
                </AppText>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </Modal>

      {/* Modal điều chỉnh phân loại */}
      <Modal visible={classifyModalOpen} animationType="slide" presentationStyle="pageSheet">
        <View style={styles.modalWrap}>
          <View style={styles.modalHeader}>
            <AppText variant="h3">Điều chỉnh phân loại & Mức độ</AppText>
            <TouchableOpacity onPress={() => setClassifyModalOpen(false)}>
              <Ionicons name="close" size={24} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.md }}>
            <AppText variant="label">Danh mục sự cố</AppText>
            <View style={styles.wrapRow}>
              {Object.values(ReportCategory).map((c) => (
                <TouchableOpacity
                  key={c}
                  onPress={() => setNextCategory(c)}
                  style={[styles.pickChip, nextCategory === c && styles.pickChipActive]}
                >
                  <AppText variant="caption">{CATEGORY_LABEL[c] || c}</AppText>
                </TouchableOpacity>
              ))}
            </View>
            <AppText variant="label">Mức độ ưu tiên</AppText>
            <View style={styles.wrapRow}>
              {Object.values(ReportPriority).map((p) => (
                <TouchableOpacity
                  key={p}
                  onPress={() => setNextPriority(p)}
                  style={[styles.pickChip, nextPriority === p && styles.pickChipActive]}
                >
                  <AppText variant="caption">{PRIORITY_LABEL[p] || p}</AppText>
                </TouchableOpacity>
              ))}
            </View>
            <AppButton
              title="Lưu phân loại"
              onPress={() =>
                classifyReport.mutate(
                  { reportId: report.id, category: nextCategory, priority: nextPriority },
                  {
                    onSuccess: () => {
                      setClassifyModalOpen(false);
                      refetch();
                    },
                  },
                )
              }
              loading={classifyReport.isPending}
              fullWidth
            />
          </ScrollView>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 48 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.background },
  card: { gap: SPACING.sm, padding: SPACING.md },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 4,
    marginTop: 4,
  },
  stepItem: { flex: 1, alignItems: 'center', gap: 4 },
  stepCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  metaChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  overdueBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.dangerLight,
  },
  kvRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  evidenceItem: { marginRight: 10, width: 120, gap: 4 },
  evidenceImg: { width: 120, height: 120, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceAlt },
  input: {
    backgroundColor: COLORS.surfaceAlt,
    color: COLORS.textPrimary,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    fontSize: 14,
    minHeight: 46,
  },
  attachBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  btnRow: { flexDirection: 'row', gap: SPACING.sm },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  historyItem: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  historyDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.primary,
    marginTop: 5,
  },
  modalWrap: { flex: 1, backgroundColor: COLORS.background },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: SPACING.lg,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  assigneeItem: {
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pickChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  pickChipActive: { backgroundColor: COLORS.primaryLight, borderColor: COLORS.primary },
});
