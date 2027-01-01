export type SeasonalThemeKey =
  | 'newyear'
  | 'valentines'
  | 'easter'
  | 'summer'
  | 'halloween'
  | 'christmas'
  | 'default';

export interface SeasonalTheme {
  key: SeasonalThemeKey;
  label: string;
  emoji: string;
  pill: string;
  bannerTitle: string;
  bannerText: string;
  navCta: string;
  eyebrow: string;
  heroLine1: string;
  heroLine2: string;
  heroAccent: string;
  heroLead: string;
  sectionLead: string;
  finalLine: string;
  finalAccent: string;
  finalText: string;
}

const THEMES: Record<SeasonalThemeKey, SeasonalTheme> = {
  newyear: {
    key: 'newyear',
    label: 'New Year',
    emoji: '✦',
    pill: 'NEW YEAR',
    bannerTitle: 'NEW YEAR SALE',
    bannerText: 'Up to 40% off all license keys · Keys from $1.99 · New Year prices are live',
    navCta: 'New Year sale',
    eyebrow: 'PRIVATE RELEASE · NEW YEAR SALE',
    heroLine1: 'A new year,',
    heroLine2: 'a sharper',
    heroAccent: 'edge.',
    heroLead:
      'Extended is a private, in-house tool for Fortnite, Rust, Minecraft and Roblox. Pick a 1-day key or go lifetime. Roblox is one cheap one-time purchase. New Year prices are live now.',
    sectionLead:
      'Fortnite, Rust and Minecraft come with 1-day, 3-day, 1-week, 2-week, monthly and lifetime keys. Roblox is a one-time purchase. Every key includes the full feature list, updates and Discord support.',
    finalLine: 'Ready when',
    finalAccent: 'you are.',
    finalText: 'Pick your game and term. Get your key. Link Discord. It is that simple.',
  },
  valentines: {
    key: 'valentines',
    label: 'Valentine',
    emoji: '💗',
    pill: 'VALENTINE',
    bannerTitle: 'VALENTINE SALE',
    bannerText: 'Sweet prices on every key · Keys from $1.99 · Limited time',
    navCta: 'Valentine sale',
    eyebrow: 'PRIVATE RELEASE · VALENTINE SALE',
    heroLine1: 'Play with',
    heroLine2: 'a little',
    heroAccent: 'heart.',
    heroLead:
      'Extended is a private, in-house tool for Fortnite, Rust, Minecraft and Roblox. Pick a 1-day key or go lifetime. Roblox is one cheap one-time purchase. Valentine prices are live now.',
    sectionLead:
      'Fortnite, Rust and Minecraft come with 1-day, 3-day, 1-week, 2-week, monthly and lifetime keys. Roblox is a one-time purchase. Every key includes the full feature list, updates and Discord support.',
    finalLine: 'Share the',
    finalAccent: 'win.',
    finalText: 'Pick your game and term. Get your key. Link Discord. It is that simple.',
  },
  easter: {
    key: 'easter',
    label: 'Spring',
    emoji: '🐣',
    pill: 'SPRING',
    bannerTitle: 'SPRING SALE',
    bannerText: 'Fresh prices on every key · Keys from $1.99 · Limited time',
    navCta: 'Spring sale',
    eyebrow: 'PRIVATE RELEASE · SPRING SALE',
    heroLine1: 'Fresh season.',
    heroLine2: 'Sharper',
    heroAccent: 'plays.',
    heroLead:
      'Extended is a private, in-house tool for Fortnite, Rust, Minecraft and Roblox. Pick a 1-day key or go lifetime. Roblox is one cheap one-time purchase. Spring prices are live now.',
    sectionLead:
      'Fortnite, Rust and Minecraft come with 1-day, 3-day, 1-week, 2-week, monthly and lifetime keys. Roblox is a one-time purchase. Every key includes the full feature list, updates and Discord support.',
    finalLine: 'Start the',
    finalAccent: 'season.',
    finalText: 'Pick your game and term. Get your key. Link Discord. It is that simple.',
  },
  summer: {
    key: 'summer',
    label: 'Summer',
    emoji: '☀️',
    pill: 'SUMMER',
    bannerTitle: 'SUMMER SALE',
    bannerText: 'Hot prices on every key · Keys from $1.99 · Limited time',
    navCta: 'Summer sale',
    eyebrow: 'PRIVATE RELEASE · SUMMER SALE',
    heroLine1: 'Long nights,',
    heroLine2: 'sharper',
    heroAccent: 'plays.',
    heroLead:
      'Extended is a private, in-house tool for Fortnite, Rust, Minecraft and Roblox. Pick a 1-day key or go lifetime. Roblox is one cheap one-time purchase. Summer prices are live now.',
    sectionLead:
      'Fortnite, Rust and Minecraft come with 1-day, 3-day, 1-week, 2-week, monthly and lifetime keys. Roblox is a one-time purchase. Every key includes the full feature list, updates and Discord support.',
    finalLine: 'Own the',
    finalAccent: 'night.',
    finalText: 'Pick your game and term. Get your key. Link Discord. It is that simple.',
  },
  halloween: {
    key: 'halloween',
    label: 'Halloween',
    emoji: '🎃',
    pill: 'HALLOWEEN',
    bannerTitle: 'HALLOWEEN SALE',
    bannerText: 'Scary good prices on every key · Keys from $1.99 · Limited time',
    navCta: 'Halloween sale',
    eyebrow: 'PRIVATE RELEASE · HALLOWEEN SALE',
    heroLine1: 'Spooky season,',
    heroLine2: 'serious',
    heroAccent: 'edge.',
    heroLead:
      'Extended is a private, in-house tool for Fortnite, Rust, Minecraft and Roblox. Pick a 1-day key or go lifetime. Roblox is one cheap one-time purchase. Halloween prices are live now.',
    sectionLead:
      'Fortnite, Rust and Minecraft come with 1-day, 3-day, 1-week, 2-week, monthly and lifetime keys. Roblox is a one-time purchase. Every key includes the full feature list, updates and Discord support.',
    finalLine: 'Do not',
    finalAccent: 'blink.',
    finalText: 'Pick your game and term. Get your key. Link Discord. It is that simple.',
  },
  christmas: {
    key: 'christmas',
    label: 'Christmas',
    emoji: '🎄',
    pill: 'CHRISTMAS',
    bannerTitle: 'CHRISTMAS SALE',
    bannerText: 'Merry prices on every key · Keys from $1.99 · Limited time',
    navCta: 'Christmas sale',
    eyebrow: 'PRIVATE RELEASE · CHRISTMAS SALE',
    heroLine1: 'Cold nights,',
    heroLine2: 'warm',
    heroAccent: 'wins.',
    heroLead:
      'Extended is a private, in-house tool for Fortnite, Rust, Minecraft and Roblox. Pick a 1-day key or go lifetime. Roblox is one cheap one-time purchase. Christmas prices are live now.',
    sectionLead:
      'Fortnite, Rust and Minecraft come with 1-day, 3-day, 1-week, 2-week, monthly and lifetime keys. Roblox is a one-time purchase. Every key includes the full feature list, updates and Discord support.',
    finalLine: 'Unwrap your',
    finalAccent: 'edge.',
    finalText: 'Pick your game and term. Get your key. Link Discord. It is that simple.',
  },
  default: {
    key: 'default',
    label: 'Extended',
    emoji: '✦',
    pill: 'SALE',
    bannerTitle: 'LICENSE SALE',
    bannerText: 'Up to 40% off all license keys · Keys from $1.99 · Instant delivery',
    navCta: 'Get a key',
    eyebrow: 'PRIVATE RELEASE · LICENSE KEYS LIVE',
    heroLine1: 'A private edge,',
    heroLine2: 'built for your',
    heroAccent: 'game.',
    heroLead:
      'Extended is a private, in-house tool for Fortnite, Rust, Minecraft and Roblox. Pick a 1-day key or go lifetime. Roblox is one cheap one-time purchase.',
    sectionLead:
      'Fortnite, Rust and Minecraft come with 1-day, 3-day, 1-week, 2-week, monthly and lifetime keys. Roblox is a one-time purchase. Every key includes the full feature list, updates and Discord support.',
    finalLine: 'Ready when',
    finalAccent: 'you are.',
    finalText: 'Pick your game and term. Get your key. Link Discord. It is that simple.',
  },
};

const THEME_KEYS = Object.keys(THEMES) as SeasonalThemeKey[];

function dayNumber(date: Date): number {
  return (date.getMonth() + 1) * 100 + date.getDate();
}

export function themeForDate(date: Date = new Date()): SeasonalThemeKey {
  const day = dayNumber(date);
  if (day >= 1226 || day <= 105) return 'newyear';
  if (day >= 1201 && day <= 1225) return 'christmas';
  if (day >= 1001 && day <= 1102) return 'halloween';
  if (day >= 615 && day <= 825) return 'summer';
  if (day >= 207 && day <= 218) return 'valentines';
  if (day >= 320 && day <= 412) return 'easter';
  return 'default';
}

function browserOverride(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('theme');
}

export function getSeasonalTheme(date: Date = new Date(), override?: string | null): SeasonalTheme {
  const raw = override === undefined ? browserOverride() : override;
  const key = raw && (THEME_KEYS as string[]).includes(raw) ? (raw as SeasonalThemeKey) : themeForDate(date);
  return THEMES[key];
}
