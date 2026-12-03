import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  View,
  StyleSheet,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Image,
  Switch,
  Alert,
  ActivityIndicator,
  Modal,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import {
  PostCategory,
  PostType,
  ReportCategory,
  ReportPriority,
  ReportVisibility,
} from '@todanpho/shared';
import { COLORS, RADIUS, SPACING } from '@/constants/theme';
import { AppButton, AppCard, AppText, Avatar, Badge } from '@/components';
import {
  LocationPickerModal,
  SelectedLocation,
} from '@/components/LocationPickerModal';
import {
  AnalyzeIncidentImageResult,
  cachePhotoBase64,
  consumePendingInitialPhotos,
  DetectedIssueOption,
  getCachedPhotoBase64,
  useAnalyzeIncidentImage,
  useCreatePost,
  useGenerateIncidentDraft,
} from '@/services/feedService';
import { isLeaderRole, isOfficerRole, useAuthStore } from '@/store/useAuthStore';
import { getRoleLabel } from '@/utils/date';

const INCIDENT_CATEGORIES: { key: ReportCategory; label: string }[] = [
  { key: ReportCategory.ROAD, label: 'Mặt đường / Ổ gà' },
  { key: ReportCategory.DRAINAGE, label: 'Cống / Ngập nước' },
  { key: ReportCategory.LIGHTING, label: 'Đèn đường' },
  { key: ReportCategory.SANITATION, label: 'Rác thải / Vệ sinh' },
  { key: ReportCategory.TREE, label: 'Cây xanh gãy đổ' },
  { key: ReportCategory.INFRASTRUCTURE, label: 'Hạ tầng công cộng' },
  { key: ReportCategory.SECURITY, label: 'An ninh trật tự' },
  { key: ReportCategory.OTHER, label: 'Vấn đề khác' },
];

export default function UnifiedCreateScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    mode?: string;
    openMap?: string;
    fromQuickMedia?: string;
    initialPhotoUri?: string;
  }>();

  const user = useAuthStore((s) => s.user);
  const canOfficer = isOfficerRole(user?.role);
  const canLead = isLeaderRole(user?.role);

  const [isIncident, setIsIncident] = useState(true);
  const [incidentCategory, setIncidentCategory] = useState<ReportCategory>(
    ReportCategory.ROAD,
  );
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [location, setLocation] = useState<SelectedLocation | null>(null);
  const [mapPickerOpen, setMapPickerOpen] = useState(params.openMap === '1');
  const [gpsLoading, setGpsLoading] = useState(false);

  const [isPrivate, setIsPrivate] = useState(false);
  const [isOfficial, setIsOfficial] = useState(false);
  const [isPinned, setIsPinned] = useState(false);

  const [analysis, setAnalysis] = useState<AnalyzeIncidentImageResult | null>(null);
  const [selectedIssueIds, setSelectedIssueIds] = useState<string[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);

  const lastScannedUriRef = useRef<string | null>(null);
  const locationRef = useRef<SelectedLocation | null>(null);
  locationRef.current = location;

  const analyzeImage = useAnalyzeIncidentImage();
  const generateDraft = useGenerateIncidentDraft();
  const createPost = useCreatePost();

  const analyzeImageMutateRef = useRef(analyzeImage.mutate);
  analyzeImageMutateRef.current = analyzeImage.mutate;
  const generateDraftMutateRef = useRef(generateDraft.mutate);
  generateDraftMutateRef.current = generateDraft.mutate;

  const scanColorAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scanColorAnim, { toValue: 1, duration: 1200, useNativeDriver: false }),
        Animated.timing(scanColorAnim, { toValue: 2, duration: 1200, useNativeDriver: false }),
        Animated.timing(scanColorAnim, { toValue: 0, duration: 1200, useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [scanColorAnim]);

  const scanBgColor = scanColorAnim.interpolate({
    inputRange: [0, 1, 2],
    outputRange: ['#EFF6FF', '#F3E8FF', '#ECFDF5'],
  });
  const scanBorderColor = scanColorAnim.interpolate({
    inputRange: [0, 1, 2],
    outputRange: ['#3B82F6', '#8B5CF6', '#10B981'],
  });

  const fetchDeviceLocation = useCallback(async (silent = false) => {
    if (!silent) setGpsLoading(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        if (!silent) {
          Alert.alert('Chưa cấp quyền vị trí', 'Vui lòng cho phép truy cập GPS để gắn vị trí.');
        }
        return null;
      }
      const pos =
        (await Location.getLastKnownPositionAsync()) ||
        (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
      if (!pos) return null;

      let label = `Tọa độ GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`;
      try {
        const [geo] = await Location.reverseGeocodeAsync({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        });
        if (geo) {
          const parts = [geo.streetNumber, geo.street, geo.district].filter(Boolean);
          if (parts.length > 0) label = parts.join(', ');
        }
      } catch {
        // Keep coordinate fallback
      }
      const resolved = {
        locationName: label,
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      };
      setLocation(resolved);
      locationRef.current = resolved;
      return resolved;
    } catch {
      if (!silent) {
        Alert.alert('Không lấy được GPS', 'Vui lòng mở bản đồ để chọn vị trí.');
      }
      return null;
    } finally {
      if (!silent) setGpsLoading(false);
    }
  }, []);

  // Tự động lấy vị trí GPS thật từ thiết bị ngay khi mở màn hình
  useEffect(() => {
    fetchDeviceLocation(true);
  }, [fetchDeviceLocation]);

  const readUriAsBase64 = async (uri: string): Promise<string | undefined> => {
    const cached = getCachedPhotoBase64(uri);
    if (cached) return cached;
    try {
      const resp = await fetch(uri);
      const blob = await resp.blob();
      return await new Promise<string | undefined>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = typeof reader.result === 'string' ? reader.result : undefined;
          resolve(result ? result.replace(/^data:[^;]+;base64,/, '') : undefined);
        };
        reader.onerror = () => resolve(undefined);
        reader.readAsDataURL(blob);
      });
    } catch {
      return undefined;
    }
  };

  const buildInstantContent = (issues: DetectedIssueOption[], locName?: string) => {
    const primary = issues[0];
    const instantTitle =
      issues.length === 1
        ? primary.title
        : `Phản ánh ${issues.length} vấn đề: ${primary.title}`.slice(0, 120);
    const summary = issues.map((it) => it.description.trim()).join(' ');
    const instantContent = [
      locName ? `Tại ${locName}, hình ảnh ghi nhận: ${summary}` : `Hình ảnh ghi nhận: ${summary}`,
      'Kính đề nghị Tổ dân phố kiểm tra hiện trạng và phối hợp xử lý.',
    ].join(' ');
    return { instantTitle, instantContent };
  };

  const runAutoAiScanAndFill = useCallback(
    async (targetUri: string, locName?: string) => {
      const base64 = await readUriAsBase64(targetUri);
      if (!base64) return;
      lastScannedUriRef.current = targetUri;

      const ensuredLocName =
        locName ||
        locationRef.current?.locationName ||
        (await fetchDeviceLocation(true))?.locationName;

      analyzeImageMutateRef.current(
        { imageBase64: base64, mimeType: 'image/jpeg' },
        {
          onSuccess: (res) => {
            setAnalysis(res);
            if (res.success && res.detectedIssues.length > 0) {
              setIsIncident(true);
              setSelectedIssueIds(res.detectedIssues.map((it) => it.tempId));
              setIncidentCategory(res.detectedIssues[0].category as ReportCategory);

              // Điền ngay lập tức nội dung từ kết quả quét ảnh vào bài đăng
              const { instantTitle, instantContent } = buildInstantContent(
                res.detectedIssues,
                ensuredLocName,
              );
              setTitle(instantTitle);
              setContent(instantContent);

              // Sau đó gọi AI trau chuốt lại câu chữ (nếu lỗi vẫn giữ nguyên nội dung vừa điền)
              generateDraftMutateRef.current(
                {
                  confirmedIssues: res.detectedIssues,
                  locationName: ensuredLocName,
                  hasPhoto: true,
                },
                {
                  onSuccess: (draft) => {
                    if (draft.title) setTitle(draft.title);
                    if (draft.content) setContent(draft.content);
                    if (draft.category) setIncidentCategory(draft.category as ReportCategory);
                  },
                },
              );
            } else {
              setSelectedIssueIds((prev) => (prev.length > 0 ? [] : prev));
            }
          },
          onError: (err: any) => {
            const raw = err?.response?.data?.message || err?.message;
            Alert.alert(
              'Không thể quét ảnh',
              Array.isArray(raw) ? raw.join('\n') : raw || 'Bạn có thể tự nhập nội dung bên dưới.',
            );
          },
        },
      );
    },
    [fetchDeviceLocation],
  );

  useEffect(() => {
    if (params.openMap === '1') setMapPickerOpen(true);
    if (params.fromQuickMedia === '1') {
      const quickUris = consumePendingInitialPhotos();
      if (quickUris.length > 0) {
        setMediaUrls((prev) => Array.from(new Set([...quickUris, ...prev])).slice(0, 4));
      }
    }
    if (params.initialPhotoUri) {
      const decoded = decodeURIComponent(params.initialPhotoUri);
      setMediaUrls((prev) => (prev.includes(decoded) ? prev : [decoded, ...prev].slice(0, 4)));
    }
  }, [params.openMap, params.fromQuickMedia, params.initialPhotoUri]);

  // Chụp / chọn ảnh xong là AI tự động quét và điền nội dung luôn
  useEffect(() => {
    const firstUri = mediaUrls[0];
    if (firstUri && firstUri !== lastScannedUriRef.current) {
      runAutoAiScanAndFill(firstUri, location?.locationName);
    } else if (!firstUri && lastScannedUriRef.current !== null) {
      lastScannedUriRef.current = null;
      setAnalysis(null);
      setSelectedIssueIds((prev) => (prev.length > 0 ? [] : prev));
    }
  }, [mediaUrls, location?.locationName, runAutoAiScanAndFill]);

  const handleTakePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Chưa cấp quyền Camera', 'Vui lòng cho phép truy cập Camera để chụp ảnh.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.55,
      base64: true,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      cachePhotoBase64(asset.uri, asset.base64);
      setMediaUrls((prev) => [asset.uri, ...prev].slice(0, 4));
    }
  };

  const handlePickFromLibrary = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      quality: 0.55,
      base64: true,
    });
    if (!result.canceled && result.assets.length > 0) {
      result.assets.forEach((a) => cachePhotoBase64(a.uri, a.base64));
      const uris = result.assets.map((a) => a.uri);
      setMediaUrls((prev) => Array.from(new Set([...uris, ...prev])).slice(0, 4));
    }
  };

  const toggleIssueSelection = (tempId: string) => {
    const nextIds = selectedIssueIds.includes(tempId)
      ? selectedIssueIds.filter((id) => id !== tempId)
      : [...selectedIssueIds, tempId];
    setSelectedIssueIds(nextIds);

    const confirmed: DetectedIssueOption[] = (analysis?.detectedIssues ?? []).filter((it) =>
      nextIds.includes(it.tempId),
    );
    if (confirmed.length > 0) {
      generateDraft.mutate(
        {
          confirmedIssues: confirmed,
          locationName: location?.locationName,
          hasPhoto: mediaUrls.length > 0,
        },
        {
          onSuccess: (draft) => {
            setTitle(draft.title);
            setContent(draft.content);
            setIncidentCategory(draft.category as ReportCategory);
          },
        },
      );
    }
  };

  const handleGetCurrentGps = async () => {
    await fetchDeviceLocation(false);
  };

  const handleOpenPreview = () => {
    if (content.trim().length < 2) {
      Alert.alert('Thiếu nội dung', 'Vui lòng chụp ảnh để AI điền hoặc nhập nội dung bài viết.');
      return;
    }
    if (isIncident && !title.trim()) {
      setTitle(content.trim().slice(0, 80));
    }
    setPreviewOpen(true);
  };

  const submitPost = () => {
    const confirmedIssues = (analysis?.detectedIssues ?? []).filter((it) =>
      selectedIssueIds.includes(it.tempId),
    );
    const finalTitle = title.trim() || content.trim().slice(0, 80);

    createPost.mutate(
      {
        type: isIncident ? PostType.INCIDENT : PostType.NORMAL,
        title: isIncident ? finalTitle : title.trim() || undefined,
        content: content.trim(),
        category: isIncident ? PostCategory.WARNING : PostCategory.LIFE,
        isOfficial: !isIncident && canOfficer ? isOfficial : false,
        isPinned: !isIncident && canLead ? isPinned : false,
        locationName: location?.locationName?.trim() || undefined,
        latitude: location?.latitude,
        longitude: location?.longitude,
        mediaUrls: mediaUrls.length > 0 ? mediaUrls : undefined,
        ...(isIncident
          ? {
              incidentCategory,
              incidentPriority: ReportPriority.NORMAL,
              incidentVisibility: isPrivate
                ? ReportVisibility.PRIVATE
                : ReportVisibility.PUBLIC,
              aiAnalysis: analysis
                ? {
                    imageQuality: analysis.imageQuality,
                    confirmedIssues,
                  }
                : undefined,
            }
          : {}),
      },
      {
        onSuccess: (created) => {
          setPreviewOpen(false);
          if (isIncident && created.incidentReport?.id) {
            Alert.alert(
              'Đã đăng phản ánh thành công',
              `Mã phản ánh ${created.incidentReport.code || ''} đã được ghi nhận.`,
              [
                {
                  text: 'Theo dõi tiến trình',
                  onPress: () =>
                    router.replace(`/(tabs)/feed/report/${created.incidentReport!.id}` as any),
                },
                { text: 'Về bảng tin', onPress: () => router.back() },
              ],
            );
          } else {
            router.back();
          }
        },
        onError: (err: any) => {
          setPreviewOpen(false);
          const msg = err?.response?.data?.message || err?.message;
          Alert.alert(
            'Không thể đăng bài',
            Array.isArray(msg) ? msg.join('\n') : msg || 'Vui lòng thử lại sau.',
          );
        },
      },
    );
  };

  const isAiWorking = analyzeImage.isPending || generateDraft.isPending;
  const categoryLabel =
    INCIDENT_CATEGORIES.find((c) => c.key === incidentCategory)?.label || 'Vấn đề khác';

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Thông tin người đăng */}
      <AppCard style={styles.authorCard}>
        <Avatar
          name={user?.fullName || 'CD'}
          uri={user?.avatarUrl}
          size={42}
          isOfficial={canOfficer}
        />
        <View style={{ marginLeft: SPACING.md, flex: 1 }}>
          <AppText variant="h3" style={{ fontSize: 16 }}>
            {user?.fullName || 'Cư dân'}
          </AppText>
          <AppText variant="caption" color={COLORS.textSecondary}>
            {user ? getRoleLabel(user.role, user.staffTitle) : 'Cư dân'} •{' '}
            {user?.neighborhoodName || 'Tổ dân phố'}
          </AppText>
        </View>
      </AppCard>

      {/* 1. Chụp ảnh / Chọn từ thư viện (chụp là AI tự quét & điền luôn) */}
      <AppCard style={styles.sectionCard}>
        <View style={styles.rowBetween}>
          <AppText variant="h3" style={{ fontSize: 16 }}>
            Hình ảnh ({mediaUrls.length}/4)
          </AppText>
          <AppText variant="caption" color={COLORS.primary}>
            Chụp là AI tự quét & điền nội dung
          </AppText>
        </View>

        <View style={styles.mediaGrid}>
          <TouchableOpacity onPress={handleTakePhoto} style={styles.bigActionBtn}>
            <Ionicons name="camera" size={24} color={COLORS.primary} />
            <AppText variant="body" semibold color={COLORS.primary}>
              Chụp ảnh
            </AppText>
          </TouchableOpacity>

          <TouchableOpacity onPress={handlePickFromLibrary} style={styles.bigActionBtn}>
            <Ionicons name="images" size={24} color={COLORS.secondary} />
            <AppText variant="body" semibold color={COLORS.secondary}>
              Thư viện
            </AppText>
          </TouchableOpacity>
        </View>

        {mediaUrls.length > 0 && (
          <View style={styles.thumbGrid}>
            {mediaUrls.map((uri, idx) => (
              <View key={`${uri}-${idx}`} style={styles.thumbWrap}>
                <Image source={{ uri }} style={styles.thumb} />
                <TouchableOpacity
                  onPress={() => setMediaUrls((prev) => prev.filter((_, i) => i !== idx))}
                  style={styles.removeBtn}
                >
                  <Ionicons name="close-circle" size={22} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {isAiWorking && (
          <Animated.View
            style={[
              styles.aiLoadingBox,
              {
                backgroundColor: scanBgColor,
                borderWidth: 1.5,
                borderColor: scanBorderColor,
              },
            ]}
          >
            <ActivityIndicator size="small" color={COLORS.primary} />
            <AppText variant="caption" semibold color={COLORS.primary}>
              {analyzeImage.isPending
                ? 'AI đang quét hình ảnh tìm vấn đề...'
                : 'AI đang tự soạn & điền nội dung...'}
            </AppText>
          </Animated.View>
        )}
      </AppCard>

      {/* Kết quả AI vừa quét được */}
      {analysis && !isAiWorking && (
        <AppCard style={{ ...styles.sectionCard, borderColor: COLORS.primary }}>
          <View style={styles.rowBetween}>
            <AppText variant="label" color={COLORS.primary}>
              Vấn đề AI phát hiện từ ảnh
            </AppText>
            {mediaUrls[0] && (
              <TouchableOpacity
                onPress={() => runAutoAiScanAndFill(mediaUrls[0], location?.locationName)}
              >
                <AppText variant="caption" semibold color={COLORS.primary}>
                  Quét lại ↻
                </AppText>
              </TouchableOpacity>
            )}
          </View>

          {!analysis.success ? (
            <AppText variant="caption" color={COLORS.warning}>
              {analysis.message || 'Không thể kết nối AI lúc này. Bạn có thể tự nhập nội dung bên dưới.'}
            </AppText>
          ) : analysis.requiresRetake ? (
            <View style={styles.warnBox}>
              <AppText variant="caption" color={COLORS.warning} semibold>
                Ảnh chưa rõ sự cố ({analysis.imageQuality}). Bạn có thể chụp lại ảnh rõ hơn hoặc tự nhập nội dung.
              </AppText>
            </View>
          ) : (
            <>
              {analysis.detectedIssues.map((issue) => {
                const checked = selectedIssueIds.includes(issue.tempId);
                return (
                  <TouchableOpacity
                    key={issue.tempId}
                    activeOpacity={0.85}
                    onPress={() => toggleIssueSelection(issue.tempId)}
                    style={[styles.issueCard, checked && styles.issueCardSelected]}
                  >
                    <Ionicons
                      name={checked ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={checked ? COLORS.primary : COLORS.textMuted}
                    />
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={styles.issueHeader}>
                        <AppText variant="body" semibold style={{ flex: 1, fontSize: 14 }}>
                          {issue.title}
                        </AppText>
                        <Badge
                          label={`${Math.round(issue.confidence * 100)}%`}
                          tone={issue.confidence >= 0.75 ? 'success' : 'warning'}
                        />
                      </View>
                      <AppText variant="caption" color={COLORS.textSecondary}>
                        {issue.description}
                      </AppText>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </>
          )}
        </AppCard>
      )}

      {/* 2. Nội dung bài viết / phản ánh (AI tự điền, người dùng chỉnh sửa tự do) */}
      <AppCard style={styles.sectionCard}>
        <View style={styles.rowBetween}>
          <AppText variant="h3" style={{ fontSize: 16 }}>
            Nội dung đăng bài
          </AppText>
          {analysis?.success && analysis.detectedIssues.length > 0 && (
            <Badge label="AI đã tự điền" tone="success" />
          )}
        </View>

        <TextInput
          style={styles.titleInput}
          placeholder="Tiêu đề bài viết / sự cố..."
          placeholderTextColor={COLORS.textMuted}
          value={title}
          onChangeText={setTitle}
        />

        <TextInput
          style={styles.contentInput}
          placeholder="Chụp ảnh để AI tự điền hoặc nhập nội dung chia sẻ với tổ dân phố..."
          placeholderTextColor={COLORS.textMuted}
          multiline
          maxLength={1000}
          textAlignVertical="top"
          value={content}
          onChangeText={setContent}
        />

        {isIncident && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {INCIDENT_CATEGORIES.map((c) => {
              const active = incidentCategory === c.key;
              return (
                <TouchableOpacity
                  key={c.key}
                  onPress={() => setIncidentCategory(c.key)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <AppText
                    variant="caption"
                    semibold={active}
                    color={active ? COLORS.primary : COLORS.textSecondary}
                  >
                    {c.label}
                  </AppText>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}
      </AppCard>

      {/* 3. Vị trí & Tùy chọn */}
      <AppCard style={styles.sectionCard}>
        <View style={styles.locRow}>
          <TouchableOpacity
            onPress={handleGetCurrentGps}
            style={styles.gpsBtn}
            disabled={gpsLoading}
          >
            {gpsLoading ? (
              <ActivityIndicator size="small" color={COLORS.textInverse} />
            ) : (
              <Ionicons name="locate" size={18} color={COLORS.textInverse} />
            )}
            <AppText variant="caption" semibold color={COLORS.textInverse}>
              Lấy GPS
            </AppText>
          </TouchableOpacity>

          <TouchableOpacity onPress={() => setMapPickerOpen(true)} style={styles.mapBtn}>
            <Ionicons name="map-outline" size={18} color={COLORS.primary} />
            <AppText
              variant="caption"
              semibold
              color={COLORS.primary}
              style={{ flex: 1 }}
              numberOfLines={1}
            >
              {location ? location.locationName : 'Chọn vị trí trên bản đồ'}
            </AppText>
          </TouchableOpacity>
        </View>

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <AppText variant="body" semibold>
              Gửi theo quy trình xử lý sự cố
            </AppText>
            <AppText variant="caption" color={COLORS.textSecondary}>
              Tạo mã SC theo dõi Tổ trưởng tiếp nhận & tiến độ xử lý
            </AppText>
          </View>
          <Switch
            value={isIncident}
            onValueChange={setIsIncident}
            trackColor={{ true: COLORS.primary }}
          />
        </View>

        {isIncident ? (
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <AppText variant="body" semibold>
                Gửi riêng tư
              </AppText>
              <AppText variant="caption" color={COLORS.textSecondary}>
                Chỉ bạn, Tổ trưởng và cán bộ được phân công xem được
              </AppText>
            </View>
            <Switch
              value={isPrivate}
              onValueChange={setIsPrivate}
              trackColor={{ true: COLORS.primary }}
            />
          </View>
        ) : (
          canOfficer && (
            <>
              <View style={styles.switchRow}>
                <AppText variant="body" semibold style={{ flex: 1 }}>
                  Đăng dưới danh nghĩa Ban điều hành
                </AppText>
                <Switch
                  value={isOfficial}
                  onValueChange={setIsOfficial}
                  trackColor={{ true: COLORS.primary }}
                />
              </View>
              {canLead && (
                <View style={styles.switchRow}>
                  <AppText variant="body" semibold style={{ flex: 1 }}>
                    Ghim lên đầu bảng tin
                  </AppText>
                  <Switch
                    value={isPinned}
                    onValueChange={setIsPinned}
                    trackColor={{ true: COLORS.primary }}
                  />
                </View>
              )}
            </>
          )
        )}
      </AppCard>

      <AppButton
        title="Xem trước & Đăng bài"
        onPress={handleOpenPreview}
        loading={createPost.isPending}
        disabled={isAiWorking}
        fullWidth
        icon={<Ionicons name="checkmark-done-outline" size={20} color={COLORS.textInverse} />}
      />

      {/* Modal Xem trước */}
      <Modal visible={previewOpen} animationType="slide" presentationStyle="pageSheet">
        <View style={styles.previewWrap}>
          <View style={styles.previewHeader}>
            <AppText variant="h2">Xem trước trước khi đăng</AppText>
            <TouchableOpacity onPress={() => setPreviewOpen(false)}>
              <Ionicons name="close" size={26} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.md }}>
            <AppCard style={{ gap: SPACING.sm }}>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <Badge
                  label={isIncident ? `Phản ánh: ${categoryLabel}` : 'Bài viết cộng đồng'}
                  tone="primary"
                />
                {isIncident && (
                  <Badge
                    label={isPrivate ? 'Riêng tư' : 'Công khai'}
                    tone={isPrivate ? 'warning' : 'success'}
                  />
                )}
              </View>
              {title.trim() ? <AppText variant="h3">{title.trim()}</AppText> : null}
              <AppText variant="body" color={COLORS.textSecondary}>
                {content.trim()}
              </AppText>
              <AppText variant="caption" color={COLORS.textMuted}>
                📍 Vị trí: {location?.locationName || 'Chưa gắn vị trí cụ thể'}
              </AppText>
            </AppCard>

            {mediaUrls.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {mediaUrls.map((uri, i) => (
                  <Image
                    key={i}
                    source={{ uri }}
                    style={{ width: 160, height: 160, borderRadius: RADIUS.md, marginRight: 8 }}
                  />
                ))}
              </ScrollView>
            )}
          </ScrollView>

          <View style={styles.previewFooter}>
            <AppButton
              title="Chỉnh sửa lại"
              variant="outline"
              onPress={() => setPreviewOpen(false)}
              style={{ flex: 1 }}
            />
            <AppButton
              title="Xác nhận đăng"
              onPress={submitPost}
              loading={createPost.isPending}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </Modal>

      <LocationPickerModal
        visible={mapPickerOpen}
        initialLocation={location}
        onClose={() => setMapPickerOpen(false)}
        onSelect={(loc) => setLocation(loc)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 48 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  authorCard: { flexDirection: 'row', alignItems: 'center', padding: SPACING.md },
  sectionCard: { gap: SPACING.sm, padding: SPACING.md },
  mediaGrid: { flexDirection: 'row', gap: SPACING.sm },
  bigActionBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 16,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  thumbGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  thumbWrap: { width: 84, height: 84, borderRadius: RADIUS.md, overflow: 'hidden', position: 'relative' },
  thumb: { width: '100%', height: '100%' },
  removeBtn: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderRadius: 12,
  },
  aiLoadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primaryLight,
  },
  warnBox: {
    backgroundColor: COLORS.warningLight,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
  },
  issueCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  issueCardSelected: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryLight },
  issueHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  chipRow: { gap: 8, paddingVertical: 4 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.primaryLight, borderColor: COLORS.primary },
  titleInput: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.textPrimary,
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 12,
  },
  contentInput: {
    fontSize: 15,
    color: COLORS.textPrimary,
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    minHeight: 130,
  },
  locRow: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'center' },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: RADIUS.md,
  },
  mapBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: RADIUS.md,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingTop: 4 },
  previewWrap: { flex: 1, backgroundColor: COLORS.background },
  previewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: SPACING.lg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
    backgroundColor: COLORS.surface,
  },
  previewFooter: {
    flexDirection: 'row',
    gap: SPACING.md,
    padding: SPACING.lg,
    borderTopWidth: 1,
    borderTopColor: COLORS.divider,
    backgroundColor: COLORS.surface,
  },
});
