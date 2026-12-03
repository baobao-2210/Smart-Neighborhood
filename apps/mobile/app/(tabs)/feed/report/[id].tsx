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
  useClassifyReport,
  useConfirmReportClosure,
  useReopenReport,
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

  const acceptReport = useAcceptReport();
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
  const [classifyModalOpen, setClassifyModalOpen] = useState(false);
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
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
  const isReporter = (report.reporterId ?? report.reporter?.id) === user?.id;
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

  const takeEvidencePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Chưa cấp quyền Camera', 'Vui lòng cho phép truy cập Camera để chụp ảnh kết quả.');
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.65,
    });
    if (!res.canceled && res.assets[0]?.uri) {
      setEvidenceUris((prev) => [...prev, res.assets[0].uri].slice(0, 4));
      if (!actionNote.trim() && ['IN_PROGRESS', 'WAITING_EXTERNAL'].includes(report.status)) {
        setActionNote('Đã khắc phục xong, đính kèm ảnh kết quả thực tế.');
      }
    }
  };

  const removeEvidenceUri = (index: number) => {
    setEvidenceUris((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleAccept = () => {
    acceptReport.mutate(
      { reportId: report.id, note: actionNote.trim() || undefined },
      {
        onSuccess: () => {
          setActionNote('');
          setPresetMenuOpen(false);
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
        rating: isReporter || canLead ? rating : undefined,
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

  const handleStartProcessing = () => {
    updateStatus.mutate(
      {
        reportId: report.id,
        status: ReportStatus.IN_PROGRESS,
        note: actionNote.trim() || `${user?.fullName || 'Cán bộ'} đang tiến hành xử lý`,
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

  const evidences: any[] = report.evidences ?? [];
  const attachments: any[] = report.attachments ?? [];

  const stepIndex =
    report.status === 'NEW' || report.status === 'PENDING'
      ? 0
      : ['RESOLVED', 'CLOSED'].includes(report.status)
        ? 2
        : 1;

  const STEPS = ['1. Tiếp nhận', '2. Chụp KQ', '3. Hoàn tất'];

  const isStep1Accept = ['NEW', 'PENDING'].includes(report.status);
  const isStep2Process = ['ACCEPTED', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_EXTERNAL', 'REOPENED'].includes(
    report.status,
  );

  const actionCardTitle = !canProcess
    ? 'Xác nhận kết quả xử lý'
    : isStep1Accept
      ? 'Bước 1/2 • Tiếp nhận phản ánh'
      : isStep2Process
        ? 'Bước 2/2 • Xử lý & Chụp kết quả'
        : 'Kết quả & Đóng phản ánh';

  const handleStepBack = (targetIdx: number) => {
    if (!canProcess || targetIdx >= stepIndex || updateStatus.isPending) return;
    const targetStatus = targetIdx === 0 ? ReportStatus.PENDING : ReportStatus.ACCEPTED;
    Alert.alert(
      'Quay lại bước trước',
      `Chuyển trạng thái phản ánh quay lại "${STEPS[targetIdx]}"?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Quay lại',
          onPress: () => {
            updateStatus.mutate(
              {
                reportId: report.id,
                status: targetStatus,
                note: `Quay lại bước ${STEPS[targetIdx]}`,
              },
              {
                onSuccess: () => {
                  setPresetMenuOpen(false);
                  refetch();
                },
                onError: (e: any) => Alert.alert('Lỗi', e?.response?.data?.message || e?.message),
              },
            );
          },
        },
      ],
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Thanh tiến trình 4 bước minh bạch (nhấn vào bước trước để quay lại) */}
      {report.status !== 'REJECTED' && (
        <AppCard style={styles.card}>
          <View style={styles.rowBetween}>
            <AppText variant="label" color={COLORS.primary}>
              Tiến trình xử lý
            </AppText>
            {canProcess && stepIndex > 0 && (
              <AppText variant="caption" color={COLORS.textMuted} style={{ fontSize: 11 }}>
                Chạm bước trước để quay lại
              </AppText>
            )}
          </View>
          <View style={styles.stepperRow}>
            {STEPS.map((label, idx) => {
              const done = idx <= stepIndex;
              const current = idx === stepIndex;
              const canJumpBack = canProcess && idx < stepIndex;
              return (
                <TouchableOpacity
                  key={label}
                  activeOpacity={canJumpBack ? 0.7 : 1}
                  disabled={!canJumpBack || updateStatus.isPending}
                  onPress={() => handleStepBack(idx)}
                  style={styles.stepItem}
                >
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
                </TouchableOpacity>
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

      {/* Thẻ tóm tắt kết quả cho cư dân khi đã xử lý xong (RESOLVED bởi người khác gửi, hoặc đã CLOSED) */}
      {!canProcess &&
        ['RESOLVED', 'CLOSED'].includes(report.status) &&
        !(isReporter && report.status === 'RESOLVED') && (
          <AppCard style={{ ...styles.card, borderColor: COLORS.success }}>
            <AppText variant="h3" style={{ fontSize: 15 }} color={COLORS.success}>
              Kết quả xử lý phản ánh
            </AppText>
            <AppText variant="body" color={COLORS.textSecondary}>
              {report.status === 'RESOLVED'
                ? 'Sự cố đã được Tổ trưởng / Nhân viên xử lý xong và đang chờ người gửi phản ánh hoặc Tổ trưởng xác nhận đóng.'
                : 'Phản ánh này đã được xử lý xong và xác nhận đóng.'}
            </AppText>
            {report.residentRating ? (
              <AppText variant="caption" semibold color={COLORS.warning}>
                Đánh giá hài lòng: {report.residentRating}/5 ★
                {report.residentFeedback ? ` — "${report.residentFeedback}"` : ''}
              </AppText>
            ) : null}
          </AppCard>
        )}

      {/* Bảng thao tác xử lý: chỉ Tổ trưởng và Nhân viên (hoặc Người gửi khi xác nhận kết quả RESOLVED) */}
      {(canProcess || (isReporter && report.status === 'RESOLVED')) &&
        report.status !== 'REJECTED' && (
          <AppCard style={{ ...styles.card, borderColor: COLORS.primary }}>
            <AppText variant="h3" style={{ fontSize: 15 }} color={COLORS.primary}>
              {actionCardTitle}
            </AppText>

            {/* Thanh chọn nhanh chỉ hiện ở Bước 1 (Tiếp nhận) và Bước 2 (Chụp kết quả) */}
            {canProcess &&
              (isStep1Accept || isStep2Process) &&
              (() => {
                const presets = isStep1Accept
                  ? [
                      'Đã tiếp nhận, chuẩn bị đi xử lý',
                      'Đã ghi nhận phản ánh của cư dân',
                      'Đang kiểm tra xác minh hiện trường',
                    ]
                  : [
                      'Đã khắc phục xong, hiện trường an toàn',
                      'Đã dọn dẹp / sửa chữa hoàn tất',
                      'Đã thay thế / bảo trì thiết bị xong',
                      'Đang chờ vật tư / đơn vị kỹ thuật',
                    ];
                const selectedPreset = presets.find((p) => p === actionNote.trim());
                return (
                  <View style={styles.presetMenuWrap}>
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => setPresetMenuOpen((v) => !v)}
                      style={styles.presetMenuBar}
                    >
                      <Ionicons name="list-outline" size={18} color={COLORS.primary} />
                      <AppText
                        variant="caption"
                        semibold={Boolean(selectedPreset)}
                        color={selectedPreset ? COLORS.textPrimary : COLORS.primary}
                        numberOfLines={1}
                        style={{ flex: 1 }}
                      >
                        {selectedPreset ||
                          (isStep1Accept
                            ? 'Chọn nhanh ghi chú tiếp nhận...'
                            : 'Chọn nhanh mẫu kết quả xử lý...')}
                      </AppText>
                      <Ionicons
                        name={presetMenuOpen ? 'chevron-up' : 'chevron-down'}
                        size={18}
                        color={COLORS.primary}
                      />
                    </TouchableOpacity>

                    {presetMenuOpen && (
                      <View style={styles.presetDropdown}>
                        {presets.map((preset, idx) => {
                          const active = actionNote.trim() === preset;
                          return (
                            <TouchableOpacity
                              key={preset}
                              activeOpacity={0.8}
                              onPress={() => {
                                setActionNote(preset);
                                setPresetMenuOpen(false);
                              }}
                              style={[
                                styles.presetOption,
                                idx < presets.length - 1 && styles.presetOptionBorder,
                                active && styles.presetOptionActive,
                              ]}
                            >
                              <AppText
                                variant="caption"
                                semibold={active}
                                color={active ? COLORS.primary : COLORS.textPrimary}
                                style={{ flex: 1 }}
                              >
                                {preset}
                              </AppText>
                              {active && (
                                <Ionicons name="checkmark" size={16} color={COLORS.primary} />
                              )}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </View>
                );
              })()}

            {/* Ô nhập ghi chú (chỉ hiện khi người dùng hiện tại có thao tác cần nhập) */}
            {((canProcess && (isStep1Accept || isStep2Process)) ||
              ((isReporter || canLead) && ['RESOLVED', 'CLOSED'].includes(report.status))) && (
              <TextInput
                style={styles.input}
                placeholder={
                  isStep1Accept
                    ? 'Nhập ghi chú tiếp nhận hoặc lý do từ chối...'
                    : isStep2Process
                      ? 'Nhập mô tả kết quả đã sửa chữa / khắc phục...'
                      : 'Nhập nhận xét, đánh giá hoặc lý do kiểm tra lại...'
                }
                placeholderTextColor={COLORS.textMuted}
                multiline
                value={actionNote}
                onChangeText={setActionNote}
              />
            )}

            {canProcess && !isReporter && !canLead && report.status === 'RESOLVED' && (
              <AppText variant="caption" color={COLORS.textSecondary}>
                Đã báo hoàn thành — đang chờ cư dân gửi phản ánh hoặc Tổ trưởng xác nhận đóng.
              </AppText>
            )}

            {/* Đính kèm & Chụp ảnh kết quả: chỉ hiện ở Bước 2 (hoặc khi xác nhận kết quả RESOLVED) */}
            {((canProcess && isStep2Process) || (isReporter && report.status === 'RESOLVED')) && (
              <View style={{ gap: 8 }}>
                <View style={styles.evidenceActionRow}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={pickEvidenceImages}
                    style={[styles.attachBtn, styles.attachBtnOutline]}
                  >
                    <Ionicons name="images-outline" size={18} color={COLORS.primary} />
                    <AppText variant="caption" semibold color={COLORS.primary} numberOfLines={1}>
                      Đính kèm ({evidenceUris.length}/4)
                    </AppText>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={takeEvidencePhoto}
                    style={[styles.attachBtn, styles.cameraBtn]}
                  >
                    <Ionicons name="camera" size={18} color="#FFFFFF" />
                    <AppText variant="caption" semibold color="#FFFFFF" numberOfLines={1}>
                      Chụp ảnh kết quả
                    </AppText>
                  </TouchableOpacity>
                </View>

                {evidenceUris.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    {evidenceUris.map((u, i) => (
                      <View key={`${u}-${i}`} style={styles.previewWrap}>
                        <Image source={{ uri: u }} style={styles.previewImg} />
                        <TouchableOpacity
                          onPress={() => removeEvidenceUri(i)}
                          style={styles.removePreviewBtn}
                        >
                          <Ionicons name="close" size={13} color="#FFFFFF" />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </ScrollView>
                )}
              </View>
            )}

            {/* BƯỚC 1: Tiếp nhận phản ánh */}
            {canProcess && isStep1Accept && (
              <View style={{ gap: 8 }}>
                <AppButton
                  title="Tiếp nhận phản ánh"
                  onPress={handleAccept}
                  loading={acceptReport.isPending}
                  fullWidth
                  icon={<Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" />}
                />
                {canLead && (
                  <AppButton
                    title="Từ chối phản ánh"
                    variant="danger"
                    onPress={handleReject}
                    loading={updateStatus.isPending}
                    fullWidth
                  />
                )}
              </View>
            )}

            {/* BƯỚC 2: Xử lý & Chụp ảnh kết quả -> Hoàn thành */}
            {canProcess && isStep2Process && (
              <View style={{ gap: 8 }}>
                <AppButton
                  title="Hoàn thành xử lý"
                  onPress={handleResolve}
                  loading={resolveReport.isPending}
                  fullWidth
                  icon={<Ionicons name="checkmark-done-outline" size={18} color="#FFFFFF" />}
                />
                <AppButton
                  title="Cập nhật tiến độ"
                  variant="secondary"
                  onPress={handleProgress}
                  loading={addProgress.isPending}
                  fullWidth
                />
              </View>
            )}

            {/* Người gửi hoặc Tổ trưởng xác nhận kết quả khi RESOLVED */}
            {(isReporter || canLead) && report.status === 'RESOLVED' && (
              <View style={{ gap: 8 }}>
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

            {canLead && ['RESOLVED', 'CLOSED'].includes(report.status) && (
              <AppButton
                title="Ghi đính chính lịch sử"
                variant="ghost"
                onPress={handleCorrection}
                loading={addCorrection.isPending}
                fullWidth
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
  presetMenuWrap: {
    gap: 4,
  },
  presetMenuBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SPACING.md + 2,
    paddingVertical: 11,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primarySoft,
  },
  presetDropdown: {
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  presetOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
  },
  presetOptionBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  presetOptionActive: {
    backgroundColor: COLORS.primaryLight,
  },
  evidenceActionRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  attachBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
  },
  attachBtnOutline: {
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primarySoft,
  },
  cameraBtn: {
    backgroundColor: COLORS.secondary,
  },
  previewWrap: {
    position: 'relative',
    marginRight: 10,
    marginTop: 4,
  },
  previewImg: {
    width: 68,
    height: 68,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceAlt,
  },
  removePreviewBtn: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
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
