import { DICTIONARIES } from './i18n/dictionaries';

/**
 * Übersetzung von Datenbeschriftungen (Spalten, Auswahlwerte, Register, Meldungen).
 * Quelle ist der deutsche Text; die Wörterbücher (en, fr, it) werden aus i18n/*.json erzeugt.
 * Oberflächentexte der Webparts kommen weiterhin aus den SPFx-Sprachdateien (QmsStrings).
 */
let current: string = 'de';

const LOCALES: Record<string, string> = { de: 'de-CH', en: 'en-GB', fr: 'fr-CH', it: 'it-CH' };

export function setQmsLanguage(culture?: string): void {
  const lang: string = (culture || 'de').substring(0, 2).toLowerCase();
  current = lang === 'de' || DICTIONARIES[lang] ? lang : 'en';
}

export function qmsLanguage(): string {
  return current;
}

/** Locale für Datums- und Zahlenformate. */
export function qmsLocale(): string {
  return LOCALES[current] || 'de-CH';
}

/** Deutschen Text in die aktuelle Sprache übersetzen (fehlt die Übersetzung, bleibt der deutsche Text). */
export function t(de: string): string {
  if (current === 'de' || !de) {
    return de;
  }
  const dict: Record<string, string> | undefined = DICTIONARIES[current];
  return (dict && dict[de]) || de;
}
