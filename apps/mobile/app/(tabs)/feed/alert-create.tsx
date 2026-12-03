import React, { useState } from 'react';
import {
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { PostCategory, PostType, PostVisibility } from '@todanpho/shared';
import { COLORS, RADIUS, SPACING } from '@/constants/theme';
import { AppButton, AppCard, AppText, Badge } from '@/components';
import { useCreatePost } from '@/services/feedService';
import { isOfficerRole, useAuthStore } from '@/store/useAuthStore';

interface AlertTemplate {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  bg: string;
  defaultTitle: string;
  defaultContent: string;
}

const ALERT_TEMPLATES: AlertTemplate[] = [
  {
    key: 'POWER_WATER',
    label: 'Cắt điện / Cắt nước',
    icon: 'flash-outline',
    color: '#D97706',
    bg: '#FEF3C7',
    defaultTitle: 'Thông báo tạm ngừng cung cấp điện / nước sinh hoạt',
    defaultContent:
      'Kính báo bà con trong khu vực: dự kiến sẽ tạm ngừng cung cấp điện/nước để bảo trì kỹ thuật. Đề nghị các hộ gia đình chủ động tích trữ nước và sắp xếp sinh hoạt phù hợp.',
  },
  {
    key: 'FLOOD_BLOCK',
    label: 'Ngập đường / Phong tỏa',
    icon: 'water-outline',
    color: '#0284C7',
    bg: '#E0F2FE',
    defaultTitle: 'Cảnh báo ngập úng / tạm phong tỏa tuyến đường',
    defaultContent:
      'Hiện tại tuyến đường/ngõ trong khu vực đang bị ngập hoặc tạm phong tỏa phục vụ thi công. Bà con vui lòng di chuyển theo lộ trình thay thế và đảm bảo an toàn.',
  },
  {
    key: 'MOSQUITO',
    label: 'Phun thuốc diệt muỗi',
    icon: 'bug-outline',
    color: '#059669',
    bg: '#D1FAE5',
    defaultTitle: 'Lịch phun thuốc diệt muỗi phòng dịch tại Tổ dân phố',
    defaultContent:
      'Ban điều hành thông báo lịch phun thuốc diệt muỗi phòng sốt xuất huyết trong khu vực. Đề nghị các hộ dân che đậy thực phẩm, nguồn nước và mở cửa phối hợp với tổ y tế.',
  },
  {
    key: 'GARBAGE',
    label: 'Đổi lịch thu gom rác',
    icon: 'trash-outline',
    color: '#7C3AED',
    bg: '#EDE9FE',
    defaultTitle: 'Thông báo thay đổi lịch thu gom rác thải sinh hoạt',
    defaultContent:
      'Kính báo bà con: lịch thu gom rác sinh hoạt tại khu vực có điều chỉnh tạm thời. Vui lòng tập kết rác đúng giờ và đúng nơi quy định để giữ gìn vệ sinh chung.',
  },
  {
    key: 'WEATHER',
    label: 'Thời tiết nguy hiểm',
    icon: 'thunderstorm-outline',
    color: '#E11D48',
    bg: '#FFE4E6',
    defaultTitle: 'Cảnh báo thời tiết nguy hiểm (mưa bão / gió giật)',
    defaultContent:
      'Dự báo khu vực có mưa lớn, dông lốc nguy hiểm. Đề nghị bà con chằng chống nhà cửa, kiểm tra mái tôn/chậu cây ban công và hạn chế di chuyển khi thời tiết xấu.',
  },
];

export default function DailyAlertCreateScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const canPostAlert = isOfficerRole(user?.role);
  const createPost = useCreatePost();

  const [selectedKey, setSelectedKey] = useState<string>(ALERT_TEMPLATES[0].key);
  const [title, setTitle] = useState(ALERT_TEMPLATES[0].defaultTitle);
  const [affectedArea, setAffectedArea] = useState('');
  const [timeRange, setTimeRange] = useState('');
  const [content, setContent] = useState(ALERT_TEMPLATES[0].defaultContent);
  const [isPinned, setIsPinned] = useState(true);
  const [mediaUris, setMediaUris] = useState<string[]>([]);

  const handleSelectTemplate = (tpl: AlertTemplate) => {
    setSelectedKey(tpl.key);
    setTitle(tpl.defaultTitle);
    setContent(tpl.defaultContent);
  };

  const handlePickImages = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      quality: 0.65,
    });
    if (!res.canceled) {
      setMediaUris((prev) => [...prev, ...res.assets.map((a) => a.uri)].slice(0, 4));
    }
  };

  const handleTakePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Chưa cấp quyền Camera', 'Vui lòng cấp quyền Camera để chụp ảnh thông báo.');
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.65,
    });
    if (!res.canceled && res.assets[0]?.uri) {
      setMediaUris((prev) => [...prev, res.assets[0].uri].slice(0, 4));
    }
  };

  const handleSubmit = () => {
    if (!canPostAlert) {
      Alert.alert('Không có quyền', 'Chỉ Tổ trưởng hoặc Nhân viên mới được đăng cảnh báo khu vực.');
      return;
    }
    if (title.trim().length < 5) {
      Alert.alert('Thiếu tiêu đề', 'Vui lòng nhập tiêu đề cảnh báo rõ ràng (tối thiểu 5 ký tự).');
      return;
    }
    if (content.trim().length < 10) {
      Alert.alert('Thiếu nội dung', 'Vui lòng nhập nội dung thông báo chi tiết cho cư dân.');
      return;
    }

    const activeTpl = ALERT_TEMPLATES.find((t) => t.key === selectedKey);
    const metaLines: string[] = [];
    if (activeTpl) metaLines.push(`• Nhóm cảnh báo: ${activeTpl.label}`);
    if (affectedArea.trim()) metaLines.push(`• Phạm vi ảnh hưởng: ${affectedArea.trim()}`);
    if (timeRange.trim()) metaLines.push(`• Thời gian dự kiến: ${timeRange.trim()}`);
    metaLines.push(`• Khu vực: ${user?.neighborhoodName || 'Tổ dân phố hiện tại'}`);

    const fullContent = `${metaLines.join('\n')}\n\n${content.trim()}`;

    createPost.mutate(
      {
        type: PostType.NORMAL,
        category: PostCategory.WARNING,
        visibility: PostVisibility.PUBLIC,
        title: title.trim(),
        content: fullContent,
        locationName: affectedArea.trim() || user?.neighborhoodName || undefined,
        isOfficial: true,
        isPinned,
        mediaUrls: mediaUris.length > 0 ? mediaUris : undefined,
      },
      {
        onSuccess: () => {
          Alert.alert(
            'Đã phát cảnh báo',
            'Thông báo đời sống đã được gửi tới đúng cư dân trong khu vực.',
            [{ text: 'Về bảng tin', onPress: () => router.back() }],
          );
        },
        onError: (err: any) => {
          const raw = err?.response?.data?.message || err?.message;
          Alert.alert('Không thể đăng cảnh báo', Array.isArray(raw) ? raw.join('\n') : raw);
        },
      },
    );
  };

  if (!canPostAlert) {
    return (
      <View style={styles.center}>
        <Ionicons name="shield-outline" size={44} color={COLORS.textMuted} />
        <AppText variant="h3" style={{ marginTop: SPACING.sm }}>
          Chỉ dành cho Tổ trưởng & Nhân viên
        </AppText>
        <AppText variant="caption" color={COLORS.textSecondary} style={{ textAlign: 'center' }}>
          Chức năng phát cảnh báo đời sống theo khu vực chỉ mở cho Ban điều hành Tổ dân phố.
        </AppText>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Banner khu vực */}
      <AppCard style={styles.areaBanner}>
        <View style={styles.areaRow}>
          <View style={styles.areaIconBox}>
            <Ionicons name="megaphone" size={22} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <AppText variant="label" color={COLORS.primary}>
              Cảnh báo đời sống theo khu vực
            </AppText>
            <AppText variant="caption" color={COLORS.textSecondary}>
              Gửi đúng cư dân thuộc: {user?.neighborhoodName || 'Tổ dân phố hiện tại'}
            </AppText>
          </View>
          <Badge label="Chính thức" tone="primary" />
        </View>
      </AppCard>

      {/* Chọn loại thông báo nhanh */}
      <AppCard style={styles.card}>
        <AppText variant="h3" style={{ fontSize: 15 }}>
          1. Chọn loại thông báo sinh hoạt
        </AppText>
        <View style={styles.tplGrid}>
          {ALERT_TEMPLATES.map((tpl) => {
            const active = selectedKey === tpl.key;
            return (
              <TouchableOpacity
                key={tpl.key}
                activeOpacity={0.85}
                onPress={() => handleSelectTemplate(tpl)}
                style={[
                  styles.tplChip,
                  { backgroundColor: active ? tpl.color : tpl.bg, borderColor: tpl.color },
                ]}
              >
                <Ionicons
                  name={tpl.icon}
                  size={16}
                  color={active ? '#FFFFFF' : tpl.color}
                />
                <AppText
                  variant="caption"
                  semibold
                  color={active ? '#FFFFFF' : tpl.color}
                  numberOfLines={1}
                >
                  {tpl.label}
                </AppText>
              </TouchableOpacity>
            );
          })}
        </View>
      </AppCard>

      {/* Nội dung thông báo mỗi ngày */}
      <AppCard style={styles.card}>
        <AppText variant="h3" style={{ fontSize: 15 }}>
          2. Chi tiết thông báo cho cư dân
        </AppText>

        <AppText variant="label" color={COLORS.textSecondary}>
          Tiêu đề thông báo *
        </AppText>
        <TextInput
          style={styles.input}
          placeholder="Nhập tiêu đề thông báo..."
          placeholderTextColor={COLORS.textMuted}
          value={title}
          onChangeText={setTitle}
        />

        <View style={styles.twoCol}>
          <View style={{ flex: 1, gap: 4 }}>
            <AppText variant="label" color={COLORS.textSecondary}>
              Tuyến ngõ / Phạm vi
            </AppText>
            <TextInput
              style={styles.input}
              placeholder="VD: Ngõ 12, 14..."
              placeholderTextColor={COLORS.textMuted}
              value={affectedArea}
              onChangeText={setAffectedArea}
            />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <AppText variant="label" color={COLORS.textSecondary}>
              Thời gian áp dụng
            </AppText>
            <TextInput
              style={styles.input}
              placeholder="VD: 08h - 17h hôm nay"
              placeholderTextColor={COLORS.textMuted}
              value={timeRange}
              onChangeText={setTimeRange}
            />
          </View>
        </View>

        <AppText variant="label" color={COLORS.textSecondary}>
          Nội dung chi tiết *
        </AppText>
        <TextInput
          style={[styles.input, styles.textArea]}
          placeholder="Nhập hướng dẫn cụ thể để bà con chủ động..."
          placeholderTextColor={COLORS.textMuted}
          multiline
          textAlignVertical="top"
          value={content}
          onChangeText={setContent}
        />

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <AppText variant="body" semibold>
              Ghim lên đầu bảng tin
            </AppText>
            <AppText variant="caption" color={COLORS.textMuted}>
              Ưu tiên hiển thị để mọi hộ dân dễ nhìn thấy ngay
            </AppText>
          </View>
          <Switch
            value={isPinned}
            onValueChange={setIsPinned}
            trackColor={{ false: COLORS.border, true: COLORS.primarySoft }}
            thumbColor={isPinned ? COLORS.primary : '#F4F4F5'}
          />
        </View>

        <View style={styles.mediaActionRow}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handlePickImages}
            style={[styles.mediaBtn, styles.mediaBtnOutline]}
          >
            <Ionicons name="images-outline" size={18} color={COLORS.primary} />
            <AppText variant="caption" semibold color={COLORS.primary}>
              Đính kèm ảnh ({mediaUris.length}/4)
            </AppText>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={handleTakePhoto}
            style={[styles.mediaBtn, styles.mediaBtnCamera]}
          >
            <Ionicons name="camera" size={18} color="#FFFFFF" />
            <AppText variant="caption" semibold color="#FFFFFF">
              Chụp ảnh thông báo
            </AppText>
          </TouchableOpacity>
        </View>

        {mediaUris.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {mediaUris.map((u, idx) => (
              <View key={`${u}-${idx}`} style={styles.previewWrap}>
                <Image source={{ uri: u }} style={styles.previewImg} />
                <TouchableOpacity
                  onPress={() => setMediaUris((prev) => prev.filter((_, i) => i !== idx))}
                  style={styles.removeBtn}
                >
                  <Ionicons name="close" size={13} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>
        )}
      </AppCard>

      <AppButton
        title="Phát cảnh báo cho cư dân khu vực"
        onPress={handleSubmit}
        loading={createPost.isPending}
        fullWidth
        icon={<Ionicons name="send" size={18} color="#FFFFFF" />}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 48 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
    backgroundColor: COLORS.background,
    gap: 6,
  },
  areaBanner: {
    padding: SPACING.md,
    borderColor: COLORS.primarySoft,
    backgroundColor: COLORS.primaryLight,
  },
  areaRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  areaIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { padding: SPACING.md, gap: SPACING.sm },
  tplGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  tplChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  twoCol: { flexDirection: 'row', gap: SPACING.sm },
  input: {
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  textArea: { minHeight: 110 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: 4,
  },
  mediaActionRow: { flexDirection: 'row', gap: SPACING.sm },
  mediaBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: RADIUS.md,
  },
  mediaBtnOutline: {
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primarySoft,
  },
  mediaBtnCamera: {
    backgroundColor: COLORS.secondary,
  },
  previewWrap: { position: 'relative', marginRight: 10, marginTop: 4 },
  previewImg: { width: 72, height: 72, borderRadius: 10, backgroundColor: COLORS.surfaceAlt },
  removeBtn: {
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
});
