/**
 * Farbschema der QMS-Webparts.
 *
 * Standard: Farben aus dem SharePoint-Site-Theme.
 * Optional: eigenes Farbschema als JSON-Datei auf der QMS-Site (SiteAssets/qms-theme.json).
 * Alle Webparts lesen dieselbe Datei – das Erscheinungsbild bleibt einheitlich, und
 * kundenspezifische Farben liegen nur auf der Site, nie im Code.
 */

export const QMS_THEME_FILE_NAME: string = 'qms-theme.json';

export interface IQmsThemeColors {
  /** Hauptfarbe für Buttons, Links, Kernprozesse (muss auf Weiss gut lesbar sein). */
  primary: string;
  /** Dunklere Variante (Hover). Wird sonst abgeleitet. */
  primaryStrong?: string;
  /** Helle Flächen in Hauptfarbe. Werden sonst abgeleitet. */
  primarySoft?: string;
  primaryFaint?: string;
  /** Dunkle Grundfarbe für Titel und ausgewählte Elemente. */
  ink?: string;
  /** Akzent, nur auf dunklem Grund (ink) verwendet, z. B. Markierung der Auswahl. */
  accent?: string;
  text?: string;
  muted?: string;
  surface?: string;
  surfaceAlt?: string;
  border?: string;
  /** Textfarbe auf Hauptfarbe bzw. auf ink. */
  onPrimary?: string;
  onInk?: string;
}

/** Hell, dunkel oder automatisch nach dem Theme der Site. */
export type QmsThemeMode = 'auto' | 'light' | 'dark';

export interface IQmsThemeFile {
  /** Anzeigename, frei wählbar. */
  name?: string;
  /** Darstellung; Standard «auto» (dunkel, wenn die Site ein dunkles Theme hat). */
  mode?: QmsThemeMode;
  colors: IQmsThemeColors;
  /** Optionale Abweichungen für den Dunkelmodus, z. B. eine hellere Hauptfarbe. */
  darkColors?: Partial<IQmsThemeColors>;
  /** CSS font-family, z. B. "Inter, 'Segoe UI', sans-serif". */
  fontFamily?: string;
  /** Optionales Stylesheet für die Schrift (z. B. Webfont-CSS). */
  fontCssUrl?: string;
}

/** Abgeleitete, vollständige Tokens (CSS-Variablen --qms-theme-*). */
export type QmsThemeTokens = Record<string, string>;

const HEX: RegExp = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHexColor(value: string | undefined): value is string {
  return !!value && HEX.test(value.trim());
}

export function normalizeHex(value: string): string {
  let v: string = value.trim().replace('#', '').toLowerCase();
  if (v.length === 3) {
    v = v.split('').map(c => c + c).join('');
  }
  return `#${v}`;
}

function toRgb(hex: string): [number, number, number] {
  const v: string = normalizeHex(hex).substring(1);
  return [parseInt(v.substring(0, 2), 16), parseInt(v.substring(2, 4), 16), parseInt(v.substring(4, 6), 16)];
}

function toHex(rgb: [number, number, number]): string {
  return '#' + rgb.map(c => ('0' + Math.max(0, Math.min(255, Math.round(c))).toString(16)).slice(-2)).join('');
}

/** Mischt zwei Farben (weight = Anteil von b). */
export function mix(a: string, b: string, weight: number): string {
  const x: [number, number, number] = toRgb(a);
  const y: [number, number, number] = toRgb(b);
  return toHex([x[0] + (y[0] - x[0]) * weight, x[1] + (y[1] - x[1]) * weight, x[2] + (y[2] - x[2]) * weight]);
}

/** Relative Leuchtdichte nach WCAG. */
export function luminance(hex: string): number {
  const c: number[] = toRgb(hex).map(v => {
    const s: number = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function contrast(a: string, b: string): number {
  const l1: number = luminance(a);
  const l2: number = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** Lesbare Textfarbe (weiss oder fast schwarz) auf einer Hintergrundfarbe. */
export function readableOn(bg: string): string {
  return contrast(bg, '#ffffff') >= 4.5 ? '#ffffff' : '#111827';
}

/** Hellt eine Farbe auf, bis sie auf dem Hintergrund mindestens das Kontrastverhältnis erreicht. */
export function liftForContrast(color: string, bg: string, ratio: number): string {
  let c: string = color;
  for (let i = 0; i < 20 && contrast(c, bg) < ratio; i++) {
    c = mix(c, '#ffffff', 0.12);
  }
  return c;
}

/** Ist eine Hintergrundfarbe dunkel (für die automatische Erkennung)? */
export function isDarkColor(hex: string | undefined): boolean {
  return isHexColor(hex) && luminance(normalizeHex(hex)) < 0.2;
}

/** Ergänzt fehlende Werte und liefert alle Tokens. Ungültige Werte werden ignoriert. */
export function deriveTokens(file: IQmsThemeFile, dark: boolean = false): QmsThemeTokens {
  const tokens: QmsThemeTokens = dark ? deriveDark(file) : deriveLight(file.colors);
  if (file.fontFamily && /^[\w\s,'"-]+$/.test(file.fontFamily)) {
    tokens.font = file.fontFamily;
  }
  return tokens;
}

function pick(v: string | undefined, fallback: string): string {
  return isHexColor(v) ? normalizeHex(v) : fallback;
}

function deriveLight(c: IQmsThemeColors): QmsThemeTokens {
  const primary: string = pick(c.primary, '#1f6fb2');
  const surface: string = pick(c.surface, '#ffffff');
  const ink: string = pick(c.ink, mix(primary, '#000000', 0.65));
  const text: string = pick(c.text, mix(ink, surface, 0.08));
  const accent: string = pick(c.accent, primary);
  return {
    primary,
    'primary-strong': pick(c.primaryStrong, mix(primary, '#000000', 0.25)),
    'primary-soft': pick(c.primarySoft, mix(primary, surface, 0.82)),
    'primary-faint': pick(c.primaryFaint, mix(primary, surface, 0.94)),
    ink,
    heading: ink,
    text,
    muted: pick(c.muted, mix(text, surface, 0.4)),
    surface,
    'surface-alt': pick(c.surfaceAlt, mix(ink, surface, 0.965)),
    border: pick(c.border, mix(ink, surface, 0.88)),
    accent,
    'on-primary': pick(c.onPrimary, readableOn(primary)),
    'on-ink': pick(c.onInk, readableOn(ink)),
    selected: ink,
    'on-selected': pick(c.onInk, readableOn(ink)),
    'selected-line': accent,
    'canvas-primary': primary,
    'canvas-faint': mix(primary, '#ffffff', 0.92),
    'canvas-soft': mix(primary, '#ffffff', 0.8)
  };
}

/**
 * Dunkelmodus: Flächen aus der dunklen Grundfarbe, helle Schrift, Hauptfarbe so weit aufgehellt,
 * dass sie auf der Fläche lesbar ist (WCAG AA). Der Akzent kennzeichnet die Auswahl.
 */
function deriveDark(file: IQmsThemeFile): QmsThemeTokens {
  const c: IQmsThemeColors = file.colors;
  const d: Partial<IQmsThemeColors> = file.darkColors || {};
  const base: string = pick(c.ink, mix(pick(c.primary, '#1f6fb2'), '#000000', 0.7));
  const surface: string = pick(d.surface, mix(base, '#ffffff', 0.045));
  const surfaceAlt: string = pick(d.surfaceAlt, mix(base, '#ffffff', 0.085));
  const border: string = pick(d.border, mix(base, '#ffffff', 0.16));
  const text: string = pick(d.text, mix('#ffffff', base, 0.1));
  const primary: string = pick(d.primary, liftForContrast(pick(c.primary, '#1f6fb2'), surface, 4.5));
  const accent: string = pick(d.accent, pick(c.accent, primary));
  const ink: string = pick(d.ink, mix(base, '#000000', 0.25));
  return {
    primary,
    'primary-strong': pick(d.primaryStrong, mix(primary, '#ffffff', 0.22)),
    'primary-soft': pick(d.primarySoft, mix(primary, surface, 0.72)),
    'primary-faint': pick(d.primaryFaint, mix(primary, surface, 0.88)),
    ink,
    heading: pick(d.text, '#ffffff'),
    text,
    muted: pick(d.muted, mix(text, surface, 0.38)),
    surface,
    'surface-alt': surfaceAlt,
    border,
    accent,
    'on-primary': pick(d.onPrimary, readableOn(primary)),
    'on-ink': pick(d.onInk, readableOn(ink)),
    selected: accent,
    'on-selected': readableOn(accent),
    'selected-line': mix(accent, '#000000', 0.3),
    // Hervorhebungen im Diagramm (immer auf weisser Fläche): helle Variante der Hauptfarbe
    'canvas-primary': pick(c.primary, '#1f6fb2'),
    'canvas-faint': mix(pick(c.primary, '#1f6fb2'), '#ffffff', 0.92),
    'canvas-soft': mix(pick(c.primary, '#1f6fb2'), '#ffffff', 0.8)
  };
}

/** Prüft eine eingelesene Datei und liefert eine bereinigte Fassung oder einen Fehlertext. */
export function parseThemeFile(json: unknown): { theme?: IQmsThemeFile; error?: string } {
  if (!json || typeof json !== 'object') {
    return { error: 'Die Datei enthält kein JSON-Objekt.' };
  }
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const raw: any = json;
  if (!raw.colors || !isHexColor(raw.colors.primary)) {
    return { error: 'Es fehlt «colors.primary» als Hex-Farbe (z. B. #1f6fb2).' };
  }
  const keys: (keyof IQmsThemeColors)[] = ['primary', 'primaryStrong', 'primarySoft', 'primaryFaint', 'ink', 'accent', 'text', 'muted',
    'surface', 'surfaceAlt', 'border', 'onPrimary', 'onInk'];
  const colors: IQmsThemeColors = { primary: normalizeHex(raw.colors.primary) };
  keys.forEach(key => {
    if (isHexColor(raw.colors[key])) {
      colors[key] = normalizeHex(raw.colors[key]);
    }
  });
  let darkColors: Partial<IQmsThemeColors> | undefined;
  if (raw.darkColors && typeof raw.darkColors === 'object') {
    darkColors = {};
    keys.forEach(key => {
      if (isHexColor(raw.darkColors[key])) {
        darkColors![key] = normalizeHex(raw.darkColors[key]);
      }
    });
  }
  const mode: QmsThemeMode | undefined = raw.mode === 'light' || raw.mode === 'dark' || raw.mode === 'auto' ? raw.mode : undefined;
  // Nur https oder site-relative Pfade (z. B. selbst gehostete Schrift in SiteAssets), keine Anführungszeichen/Leerzeichen.
  const fontCssUrl: string | undefined = typeof raw.fontCssUrl === 'string' && /^(https:\/\/|\/)[^\s"'<>]+$/i.test(raw.fontCssUrl.trim())
    ? raw.fontCssUrl.trim() : undefined;
  return {
    theme: {
      name: typeof raw.name === 'string' ? raw.name.substring(0, 80) : undefined,
      mode,
      colors,
      darkColors,
      fontFamily: typeof raw.fontFamily === 'string' && /^[\w\s,'"-]+$/.test(raw.fontFamily) ? raw.fontFamily.substring(0, 200) : undefined,
      fontCssUrl
    }
  };
}

const loadedFonts: string[] = [];

/** Lädt das Schrift-Stylesheet einmal pro Seite. */
export function ensureFontStylesheet(url: string | undefined): void {
  if (!url || loadedFonts.indexOf(url) >= 0) {
    return;
  }
  loadedFonts.push(url);
  const link: HTMLLinkElement = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = url;
  document.head.appendChild(link);
}

/** Setzt die Tokens als CSS-Variablen auf ein Element. */
export function applyTokens(element: HTMLElement, tokens: QmsThemeTokens): void {
  Object.keys(tokens).forEach(key => element.style.setProperty(`--qms-theme-${key}`, tokens[key]));
}

/** Entfernt alle Variablen eines Farbschemas (zurück zum Site-Theme). */
export function clearTokens(element: HTMLElement): void {
  ['primary', 'primary-strong', 'primary-soft', 'primary-faint', 'ink', 'heading', 'text', 'muted', 'surface', 'surface-alt',
    'border', 'accent', 'on-primary', 'on-ink', 'selected', 'on-selected', 'selected-line', 'canvas-primary', 'canvas-faint',
    'canvas-soft', 'font'].forEach(key => element.style.removeProperty(`--qms-theme-${key}`));
}

/** Neutrale Vorlagen als Ausgangspunkt für ein eigenes Farbschema. */
export const QMS_THEME_PRESETS: IQmsThemeFile[] = [
  { name: 'Ozean', colors: { primary: '#1f6fb2', ink: '#142338' } },
  { name: 'Petrol', colors: { primary: '#0f766e', ink: '#0b2e2c', accent: '#5eead4' } },
  { name: 'Graphit', colors: { primary: '#3f5468', ink: '#111827', accent: '#f5b83d' } },
  { name: 'Waldgrün', colors: { primary: '#2f6b3a', ink: '#14261a', accent: '#a3d977' } },
  { name: 'Aubergine', colors: { primary: '#6b3fa0', ink: '#24143a', accent: '#f0abfc' } },
  { name: 'Ziegel', colors: { primary: '#b4472f', ink: '#2b1610', accent: '#fbbf77' } }
];

/** Bearbeitbare Farbfelder in der Reihenfolge des Editors. */
export const QMS_THEME_FIELDS: { key: keyof IQmsThemeColors; token: string; required?: boolean }[] = [
  { key: 'primary', token: 'primary', required: true },
  { key: 'ink', token: 'ink' },
  { key: 'accent', token: 'accent' },
  { key: 'primaryStrong', token: 'primary-strong' },
  { key: 'primarySoft', token: 'primary-soft' },
  { key: 'primaryFaint', token: 'primary-faint' },
  { key: 'text', token: 'text' },
  { key: 'muted', token: 'muted' },
  { key: 'surface', token: 'surface' },
  { key: 'surfaceAlt', token: 'surface-alt' },
  { key: 'border', token: 'border' },
  { key: 'onPrimary', token: 'on-primary' },
  { key: 'onInk', token: 'on-ink' }
];

/** Kontrollen nach WCAG: Text auf Hauptfarbe, Akzent auf dunklem Grund, Text auf Fläche. */
export function contrastWarnings(tokens: QmsThemeTokens): { key: string; ratio: number; min: number }[] {
  const checks: { key: string; a: string; b: string; min: number }[] = [
    { key: 'onPrimary', a: tokens['on-primary'], b: tokens.primary, min: 4.5 },
    { key: 'onInk', a: tokens['on-ink'], b: tokens.ink, min: 4.5 },
    { key: 'accent', a: tokens.accent, b: tokens.ink, min: 3 },
    { key: 'text', a: tokens.text, b: tokens.surface, min: 4.5 },
    { key: 'primary', a: tokens.primary, b: tokens.surface, min: 4.5 }
  ];
  return checks
    .map(c => ({ key: c.key, min: c.min, ratio: contrast(c.a, c.b) }))
    .filter(c => c.ratio < c.min);
}

/** Tokens als Inline-Style (für die Vorschau). */
export function tokensToStyle(tokens: QmsThemeTokens): Record<string, string> {
  const style: Record<string, string> = {};
  Object.keys(tokens).forEach(k => { style[`--qms-theme-${k}`] = tokens[k]; });
  return style;
}
