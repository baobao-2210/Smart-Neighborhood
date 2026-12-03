export const COLORS = {
  // Modern Civic Indigo & Crisp White Design System
  primary: '#2563EB',       // Soft Royal Blue (dịu mắt, tươi và rõ nét)
  primaryLight: '#EFF6FF',  // Whisper Sky Blue tint cho pill/active
  primarySoft: '#BFDBFE',
  primaryDark: '#1E3A8A',
  secondary: '#059669',     // Refined Emerald
  secondaryLight: '#ECFDF5',
  accent: '#F59E0B',        // Warm Amber

  success: '#059669',
  successLight: '#ECFDF5',
  warning: '#D97706',
  warningLight: '#FFFBEB',
  danger: '#E11D48',        // Modern Rose Red
  dangerLight: '#FFF1F2',

  background: '#F3F6FA',    // Ultra-clean Cool Mist Canvas
  surface: '#FFFFFF',       // Pure Crisp White Cards (tương phản sang trọng)
  surfaceAlt: '#F8FAFC',    // Subtle Alabaster Input / Inner Card

  textPrimary: '#090D16',   // Đen mực đậm, tương phản cao
  textSecondary: '#334155', // Xám than đậm, dễ đọc
  textMuted: '#526075',     // Xám đậm vừa (không bị chìm trên nền trắng)
  textInverse: '#FFFFFF',   // Crisp White

  border: '#E2E8F0',        // Clean Hairline Border
  divider: '#F1F5F9',
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 9999,
} as const;

export const TYPOGRAPHY = {
  h1: { fontSize: 24, lineHeight: 32, fontWeight: '700' as const },
  h2: { fontSize: 20, lineHeight: 28, fontWeight: '600' as const },
  h3: { fontSize: 18, lineHeight: 26, fontWeight: '600' as const },
  bodyLarge: { fontSize: 16, lineHeight: 24, fontWeight: '500' as const },
  body: { fontSize: 14.5, lineHeight: 22, fontWeight: '400' as const },
  caption: { fontSize: 12.5, lineHeight: 18, fontWeight: '500' as const },
  label: { fontSize: 12.5, lineHeight: 17, fontWeight: '600' as const },
} as const;
