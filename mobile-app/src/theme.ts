import { Platform } from 'react-native';

/** The phone's serif face. Android calls it 'serif'; iPhone has no such name, so Georgia. */
const SERIF = Platform.OS === 'ios' ? 'Georgia' : 'serif';
/**
 * "Mughal evening": a deep wine background with gold and teal, kept dark so it
 * is easy on the eyes while driving at night. Gold marks the main action and
 * the title, teal marks the second action and picked places.
 */
export const colors = {
  background: '#2A0F1E',
  surface: '#3A1829',
  surfaceRaised: '#4A2236',
  border: '#9A6579',
  text: '#F6EBDD',
  textMuted: '#C9A9A0',
  accent: '#D9A441',
  accentText: '#2A0F1E',
  secondary: '#1F5C63',
  secondaryText: '#F6EBDD',
  good: '#6FCF97',
  danger: '#FF7A7A',
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

export const radius = { md: 10, lg: 12 };

export const type = {
  // Titles use the phone's serif face, like the lettering of an old travel journal.
  hero: { fontFamily: SERIF, fontSize: 34, fontWeight: '700' as const, color: colors.accent },
  title: { fontFamily: SERIF, fontSize: 24, fontWeight: '700' as const, color: colors.text },
  heading: { fontSize: 18, fontWeight: '700' as const, color: colors.text },
  body: { fontSize: 16, lineHeight: 24, color: colors.text },
  // The story text on the driving screen is read at a glance, so it is large.
  story: { fontSize: 19, lineHeight: 29, color: colors.text },
  small: { fontSize: 13, lineHeight: 19, color: colors.textMuted },
};
