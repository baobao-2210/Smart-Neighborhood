import React from 'react';
import { Stack } from 'expo-router';
import { COLORS } from '@/constants/theme';

export default function FeedLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: COLORS.surface },
        headerTintColor: COLORS.textPrimary,
        headerTitleStyle: { fontWeight: '700' },
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen
        name="create"
        options={{ title: 'Tạo bài viết & Phản ánh AI' }}
      />
      <Stack.Screen
        name="report-create"
        options={{ title: 'Gửi phản ánh sự cố' }}
      />
      <Stack.Screen
        name="alert-create"
        options={{ title: 'Cảnh báo đời sống khu vực' }}
      />
      <Stack.Screen name="post/[id]" options={{ title: 'Chi tiết bài viết' }} />
      <Stack.Screen name="report/[id]" options={{ title: 'Chi tiết & Tiến trình phản ánh' }} />
      <Stack.Screen name="notifications" options={{ headerShown: false }} />
    </Stack>
  );
}
