/**
 * Centralized Theme System with optional runtime Dark Mode.
 *  - 'espressoMoss':  Color Hunt palette (#432B1D / #354024 / #889063 / #FFE7BD) — default
 *  - 'obsidianEmber': Warm Alabaster (#F3F1EC), Deep Obsidian (#121418), Signal Ember (#D45B2C)
 *  - 'midnightMint':  Original Color Hunt palette (#131B2B / #2F4A63 / #5B91A3 / #CFEAE0)
 */

export type ThemeId = 'espressoMoss' | 'obsidianEmber' | 'midnightMint';
export type ColorMode = 'light' | 'dark';

export const ACTIVE_THEME: ThemeId = 'espressoMoss';

export interface ChatThemeTokens {
  headerNavy: string;
  headerDark: string;
  accentSlate: string;
  accentOcean: string;
  accentLight: string;
  onlineDot: string;
  wallpaper: string;
  bubbleOut: string;
  bubbleIn: string;
  ink: string;
  timeOut: string;
  timeIn: string;
  tickRead: string;
  datePillBg: string;
  datePillText: string;
  noticeBg: string;
  noticeText: string;
}

export interface ThemeTokens {
  teal: string;
  terracotta: string;
  sand: string;
  cream: string;

  tealDark: string;
  tealMid: string;
  tealMuted: string;
  tealSoft: string;

  terracottaDark: string;
  terracottaSoft: string;

  sandLight: string;
  sandDark: string;

  surface: string;
  surfaceAlt: string;
  white: string;

  // Always-dark hero / overlay surface tokens (stay elevated dark slate in both light & dark mode)
  heroStart: string;
  heroEnd: string;
  heroText: string;

  borderHairline: string;
  borderSubtle: string;
  accentBorder: string;
  heroEdge: string;
  heroGlass: string;
  heroGlassBorder: string;
  heroDivider: string;
  heroTextMuted: string;

  ink: string;
  inkSecondary: string;
  inkMuted: string;

  sage: string;
  sageBg: string;
  crimson: string;
  crimsonBg: string;
  amber: string;
  amberBg: string;
  sky: string;
  skyBg: string;

  chat: ChatThemeTokens;
}

const MIDNIGHT_MINT: ThemeTokens = {
  teal: '#131B2B',
  terracotta: '#5B91A3',
  sand: '#B6D4CE',
  cream: '#CFEAE0',

  tealDark: '#0B111C',
  tealMid: '#2F4A63',
  tealMuted: '#4E6B84',
  tealSoft: '#DCEAF0',

  terracottaDark: '#2F4A63',
  terracottaSoft: '#DFF1EC',

  sandLight: '#D8ECE6',
  sandDark: '#8BB3BC',

  surface: '#FAFEFC',
  surfaceAlt: '#E7F4EF',
  white: '#FFFFFF',

  heroStart: '#131B2B',
  heroEnd: '#2F4A63',
  heroText: '#CFEAE0',

  borderHairline: 'rgba(19, 27, 43, 0.085)',
  borderSubtle: 'rgba(19, 27, 43, 0.14)',
  accentBorder: 'rgba(91, 145, 163, 0.35)',
  heroEdge: 'rgba(207, 234, 224, 0.18)',
  heroGlass: 'rgba(207, 234, 224, 0.13)',
  heroGlassBorder: 'rgba(207, 234, 224, 0.28)',
  heroDivider: 'rgba(207, 234, 224, 0.18)',
  heroTextMuted: 'rgba(207, 234, 224, 0.72)',

  ink: '#131B2B',
  inkSecondary: '#355068',
  inkMuted: '#607B8E',

  sage: '#247863',
  sageBg: '#D4EFE5',
  crimson: '#C24650',
  crimsonBg: '#F9E2E4',
  amber: '#AE7027',
  amberBg: '#F7EBD8',
  sky: '#2F4A63',
  skyBg: '#D8E7F1',

  chat: {
    headerNavy: '#131B2B',
    headerDark: '#0B111C',
    accentSlate: '#2F4A63',
    accentOcean: '#5B91A3',
    accentLight: '#CFEAE0',
    onlineDot: '#CFEAE0',
    wallpaper: '#E4F1ED',
    bubbleOut: '#CFEAE0',
    bubbleIn: '#FFFFFF',
    ink: '#131B2B',
    timeOut: '#2F4A63',
    timeIn: '#5C788C',
    tickRead: '#5B91A3',
    datePillBg: '#D2E4DF',
    datePillText: '#2F4A63',
    noticeBg: '#F4FAF8',
    noticeText: '#2F4A63',
  },
};

const OBSIDIAN_EMBER: ThemeTokens = {
  teal: '#121418',
  terracotta: '#D45B2C',
  sand: '#D8D3C8',
  cream: '#F3F1EC',

  tealDark: '#090A0D',
  tealMid: '#262A33',
  tealMuted: '#666B75',
  tealSoft: '#E6E8EC',

  terracottaDark: '#A8421B',
  terracottaSoft: '#FBEAE2',

  sandLight: '#E7E3DA',
  sandDark: '#9A958A',

  surface: '#FFFFFF',
  surfaceAlt: '#EAE7DF',
  white: '#FFFFFF',

  heroStart: '#121418',
  heroEnd: '#262A33',
  heroText: '#F3F1EC',

  borderHairline: 'rgba(18, 20, 24, 0.08)',
  borderSubtle: 'rgba(18, 20, 24, 0.14)',
  accentBorder: 'rgba(212, 91, 44, 0.3)',
  heroEdge: 'rgba(255, 255, 255, 0.13)',
  heroGlass: 'rgba(255, 255, 255, 0.1)',
  heroGlassBorder: 'rgba(255, 255, 255, 0.22)',
  heroDivider: 'rgba(255, 255, 255, 0.14)',
  heroTextMuted: 'rgba(243, 241, 236, 0.68)',

  ink: '#121418',
  inkSecondary: '#4B505B',
  inkMuted: '#7B808B',

  sage: '#1C7C54',
  sageBg: '#DCF3E7',
  crimson: '#C83E46',
  crimsonBg: '#FCE6E8',
  amber: '#B56E1A',
  amberBg: '#FBF0DC',
  sky: '#2B5B84',
  skyBg: '#E3EEF8',

  chat: {
    headerNavy: '#121418',
    headerDark: '#090A0D',
    accentSlate: '#262A33',
    accentOcean: '#D45B2C',
    accentLight: '#F3F1EC',
    onlineDot: '#22C55E',
    wallpaper: '#ECEAE3',
    bubbleOut: '#F8E7DD',
    bubbleIn: '#FFFFFF',
    ink: '#121418',
    timeOut: '#7A4C38',
    timeIn: '#7B808B',
    tickRead: '#D45B2C',
    datePillBg: '#DFDCD3',
    datePillText: '#4B505B',
    noticeBg: '#F7F5F0',
    noticeText: '#4B505B',
  },
};

const OBSIDIAN_EMBER_DARK: ThemeTokens = {
  teal: '#F2EFE9',          // Warm Ivory (headings, active pills, primary buttons)
  terracotta: '#F07342',    // Bright Signal Ember for crisp contrast on dark slate
  sand: '#2E3440',          // Subtle slate divider/border
  cream: '#0B0D11',         // True Matte Obsidian canvas & dark text on ivory pills

  tealDark: '#050608',
  tealMid: '#B7BDC9',
  tealMuted: '#8C93A2',
  tealSoft: '#222834',

  terracottaDark: '#F89B74',
  terracottaSoft: 'rgba(240, 115, 66, 0.16)',

  sandLight: '#222732',
  sandDark: '#525A6A',

  surface: '#141820',       // Elevated charcoal card
  surfaceAlt: '#1D222C',    // Recessed graphite inputs/rows/chips
  white: '#FFFFFF',

  heroStart: '#1D222D',     // Elevated obsidian-slate hero gradient
  heroEnd: '#12161F',
  heroText: '#F2EFE9',      // Always crisp ivory on dark hero cards & overlays

  borderHairline: 'rgba(255, 255, 255, 0.08)',
  borderSubtle: 'rgba(255, 255, 255, 0.15)',
  accentBorder: 'rgba(240, 115, 66, 0.35)',
  heroEdge: 'rgba(255, 255, 255, 0.12)',
  heroGlass: 'rgba(255, 255, 255, 0.09)',
  heroGlassBorder: 'rgba(255, 255, 255, 0.2)',
  heroDivider: 'rgba(255, 255, 255, 0.12)',
  heroTextMuted: 'rgba(242, 239, 233, 0.68)',

  ink: '#F2EFE9',
  inkSecondary: '#A8B0BE',
  inkMuted: '#737B8B',

  sage: '#34C785',
  sageBg: 'rgba(52, 199, 133, 0.16)',
  crimson: '#F2636B',
  crimsonBg: 'rgba(242, 99, 107, 0.16)',
  amber: '#F0A442',
  amberBg: 'rgba(240, 164, 66, 0.16)',
  sky: '#60A5FA',
  skyBg: 'rgba(96, 165, 250, 0.16)',

  chat: {
    headerNavy: '#141820',
    headerDark: '#0B0D11',
    accentSlate: '#222834',
    accentOcean: '#F07342',
    accentLight: '#F2EFE9',
    onlineDot: '#34C785',
    wallpaper: '#0B0E13',
    bubbleOut: '#2A1E19',
    bubbleIn: '#161B24',
    ink: '#F2EFE9',
    timeOut: '#D1A08C',
    timeIn: '#8C93A2',
    tickRead: '#F07342',
    datePillBg: '#1C212C',
    datePillText: '#A8B0BE',
    noticeBg: '#141820',
    noticeText: '#A8B0BE',
  },
};

const ESPRESSO_MOSS: ThemeTokens = {
  // Core 4 Color Hunt roles (#432B1D / #354024 / #889063 / #FFE7BD)
  teal: '#432B1D',          // Deep Espresso Brown (headings, active dock/pills, primary ink)
  terracotta: '#889063',    // Muted Olive Sage (eyebrows, step ring, energetic accents)
  sand: '#DFC79F',          // Warm toasted cream border
  cream: '#FFE7BD',         // Warm Butter Cream canvas & text on dark surfaces

  // Harmonious derived shades
  tealDark: '#2A1A11',
  tealMid: '#354024',       // Deep Forest Moss (hero gradient & strong secondary accent)
  tealMuted: '#6E5A49',
  tealSoft: '#EFE0C3',

  terracottaDark: '#555E3A',
  terracottaSoft: '#E5E7D3',

  sandLight: '#F4DFB8',
  sandDark: '#B39B76',

  // Layered warm surfaces floating cleanly over #FFE7BD
  surface: '#FFF7E8',
  surfaceAlt: '#F3DFBA',
  white: '#FFFFFF',

  heroStart: '#432B1D',
  heroEnd: '#354024',
  heroText: '#FFE7BD',

  borderHairline: 'rgba(67, 43, 29, 0.11)',
  borderSubtle: 'rgba(67, 43, 29, 0.19)',
  accentBorder: 'rgba(136, 144, 99, 0.48)',
  heroEdge: 'rgba(255, 231, 189, 0.2)',
  heroGlass: 'rgba(255, 231, 189, 0.13)',
  heroGlassBorder: 'rgba(255, 231, 189, 0.28)',
  heroDivider: 'rgba(255, 231, 189, 0.18)',
  heroTextMuted: 'rgba(255, 231, 189, 0.74)',

  ink: '#432B1D',
  inkSecondary: '#5F4636',
  inkMuted: '#836C5A',

  sage: '#3E5729',
  sageBg: '#E1E7D1',
  crimson: '#A83B32',
  crimsonBg: '#F8DDD8',
  amber: '#9F6217',
  amberBg: '#F9E4C0',
  sky: '#4C6B67',
  skyBg: '#DCE7E4',

  chat: {
    headerNavy: '#432B1D',
    headerDark: '#2A1A11',
    accentSlate: '#354024',
    accentOcean: '#889063',
    accentLight: '#FFE7BD',
    onlineDot: '#A8B878',
    wallpaper: '#F8E3BC',
    bubbleOut: '#E4E7D1',
    bubbleIn: '#FFF8EB',
    ink: '#432B1D',
    timeOut: '#555E3A',
    timeIn: '#7D6755',
    tickRead: '#354024',
    datePillBg: '#EAD4AD',
    datePillText: '#5F4636',
    noticeBg: '#FFF4DF',
    noticeText: '#5F4636',
  },
};

const ESPRESSO_MOSS_DARK: ThemeTokens = {
  teal: '#FFE7BD',          // Warm Butter Cream (headings, active pills, primary buttons)
  terracotta: '#A3AC7A',    // Luminous Olive Sage accent on dark espresso
  sand: '#3A2E24',          // Warm roasted border
  cream: '#14100C',         // Deep Roasted Espresso canvas & dark text on cream pills

  tealDark: '#0B0806',
  tealMid: '#B9C096',       // Soft sage-cream secondary icon/label tone
  tealMuted: '#A89680',
  tealSoft: '#2E251C',

  terracottaDark: '#C6CEA4',
  terracottaSoft: 'rgba(136, 144, 99, 0.2)',

  sandLight: '#282018',
  sandDark: '#695847',

  surface: '#1F1812',       // Elevated dark espresso card
  surfaceAlt: '#2A2119',    // Recessed walnut inputs/rows/chips
  white: '#FFFFFF',

  heroStart: '#354024',     // Deep Forest Moss → Deep Espresso hero gradient
  heroEnd: '#2A1B12',
  heroText: '#FFE7BD',

  borderHairline: 'rgba(255, 231, 189, 0.09)',
  borderSubtle: 'rgba(255, 231, 189, 0.16)',
  accentBorder: 'rgba(136, 144, 99, 0.42)',
  heroEdge: 'rgba(255, 231, 189, 0.15)',
  heroGlass: 'rgba(255, 231, 189, 0.1)',
  heroGlassBorder: 'rgba(255, 231, 189, 0.22)',
  heroDivider: 'rgba(255, 231, 189, 0.14)',
  heroTextMuted: 'rgba(255, 231, 189, 0.72)',

  ink: '#FFE7BD',
  inkSecondary: '#D2BEA0',
  inkMuted: '#998772',

  sage: '#9AB26E',
  sageBg: 'rgba(136, 144, 99, 0.22)',
  crimson: '#E67367',
  crimsonBg: 'rgba(230, 115, 103, 0.18)',
  amber: '#E8A84C',
  amberBg: 'rgba(232, 168, 76, 0.18)',
  sky: '#7FA8A2',
  skyBg: 'rgba(127, 168, 162, 0.18)',

  chat: {
    headerNavy: '#1F1812',
    headerDark: '#14100C',
    accentSlate: '#354024',
    accentOcean: '#A3AC7A',
    accentLight: '#FFE7BD',
    onlineDot: '#9AB26E',
    wallpaper: '#14100C',
    bubbleOut: '#2B341E',
    bubbleIn: '#231B14',
    ink: '#FFE7BD',
    timeOut: '#B9C096',
    timeIn: '#998772',
    tickRead: '#A3AC7A',
    datePillBg: '#2A2119',
    datePillText: '#D2BEA0',
    noticeBg: '#1F1812',
    noticeText: '#D2BEA0',
  },
};

export const THEMES = {
  espressoMoss: ESPRESSO_MOSS,
  obsidianEmber: OBSIDIAN_EMBER,
  midnightMint: MIDNIGHT_MINT,
} as const;

let _colorMode: ColorMode = 'light';
let _themeVersion = 0;

function resolveTokens(isDark: boolean): ThemeTokens {
  if (!isDark) return THEMES[ACTIVE_THEME];
  return ACTIVE_THEME === 'espressoMoss' ? ESPRESSO_MOSS_DARK : OBSIDIAN_EMBER_DARK;
}

const initial = resolveTokens(false);
export const ChatPalette: ChatThemeTokens = { ...initial.chat };
export const Palette: ThemeTokens = { ...initial, chat: ChatPalette };

function buildDayTypeColors(p: ThemeTokens, isDark: boolean) {
  return {
    'On Plan': { bg: p.sageBg, fg: p.sage, border: isDark ? 'rgba(52, 199, 133, 0.3)' : '#A3D8C5' },
    Fast: { bg: p.tealSoft, fg: p.tealMid, border: isDark ? 'rgba(183, 189, 201, 0.25)' : '#C4CAD3' },
    Maintenance: { bg: p.skyBg, fg: p.sky, border: isDark ? 'rgba(96, 165, 250, 0.3)' : '#B4CEE6' },
    'Slightly Off': { bg: p.amberBg, fg: p.amber, border: isDark ? 'rgba(240, 164, 66, 0.3)' : '#E4C79C' },
    'Social / Outing': { bg: p.terracottaSoft, fg: p.terracottaDark, border: isDark ? 'rgba(240, 115, 66, 0.3)' : '#EBBFA9' },
    Binge: { bg: p.crimsonBg, fg: p.crimson, border: isDark ? 'rgba(242, 99, 107, 0.3)' : '#EAB5B9' },
  };
}

export const DayTypeColors: Record<string, { bg: string; fg: string; border: string }> =
  buildDayTypeColors(Palette, false);

// Consistent 4/8dp spatial rhythm
export const Space = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
} as const;

// Consistent corner geometry (sharp, machined architectural radii)
export const Radius = {
  sm: 4,
  md: 6,
  lg: 8,
  xl: 10,
  xxl: 12,
  pill: 4,
} as const;

// Optical typography helpers (size-specific tracking + tabular numerals)
export const Type = {
  tabular: {
    fontVariant: ['tabular-nums'] as ('tabular-nums')[],
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800' as const,
    letterSpacing: 1.45,
    textTransform: 'uppercase' as const,
  },
  screenTitle: {
    fontSize: 27,
    fontWeight: '900' as const,
    letterSpacing: -0.9,
    color: Palette.teal,
  },
  sectionTitle: {
    fontSize: 10.5,
    fontWeight: '800' as const,
    letterSpacing: 1.35,
    color: Palette.tealMuted,
  },
};

function buildShadows(isDark: boolean) {
  return {
    card: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: isDark ? 0.16 : 0.025,
      shadowRadius: 2,
      elevation: 0,
    },
    hero: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: isDark ? 0.28 : 0.1,
      shadowRadius: 6,
      elevation: 2,
    },
    dock: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0,
      shadowRadius: 0,
      elevation: 0,
    },
    pill: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0,
      shadowRadius: 0,
      elevation: 0,
    },
  };
}

export const Shadows = buildShadows(false);

export function getColorMode(): ColorMode {
  return _colorMode;
}

export function isDarkModeActive(): boolean {
  return _colorMode === 'dark';
}

export function getThemeVersion(): number {
  return _themeVersion;
}

/**
 * Synchronously updates Palette, ChatPalette, DayTypeColors, Type & Shadows in-place.
 * Idempotent — returns true only when the mode actually changed.
 */
export function applyColorMode(isDark: boolean): boolean {
  const nextMode: ColorMode = isDark ? 'dark' : 'light';
  if (nextMode === _colorMode) return false;
  _colorMode = nextMode;
  const tokens = resolveTokens(isDark);
  Object.assign(ChatPalette, tokens.chat);
  Object.assign(Palette, tokens, { chat: ChatPalette });
  Object.assign(DayTypeColors, buildDayTypeColors(Palette, isDark));
  Object.assign(Shadows, buildShadows(isDark));
  Type.screenTitle.color = Palette.teal;
  Type.sectionTitle.color = Palette.tealMuted;
  _themeVersion += 1;
  return true;
}

/**
 * Lazy, version-cached StyleSheet wrapper so module-level `styles` objects
 * recompute automatically once whenever `applyColorMode()` switches Light ↔ Dark.
 */
export function createDynamicStyles<T extends Record<string, any>>(factory: () => T): T {
  let cachedVersion = -1;
  let cached: T = {} as T;
  const ensure = (): T => {
    if (cachedVersion !== _themeVersion) {
      cached = factory();
      cachedVersion = _themeVersion;
    }
    return cached;
  };
  return new Proxy({} as T, {
    get(_target, prop, receiver) {
      return Reflect.get(ensure(), prop, receiver);
    },
    has(_target, prop) {
      return Reflect.has(ensure(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(ensure());
    },
    getOwnPropertyDescriptor(_target, prop) {
      return Object.getOwnPropertyDescriptor(ensure(), prop);
    },
  });
}
