/** Websiteweite QMS-Einstellungen (SiteAssets/qms-settings.json), gepflegt im Webpart «QMS Einrichtung». */

export const QMS_SETTINGS_FILE_NAME: string = 'qms-settings.json';

export interface IQmsSettings {
  /** 1 = Freigabe durch Rolleninhaber; 2 = zuerst Prüfung durch Prozesseigner/Dokumentverantwortliche, dann Freigabe. */
  approvalStages: 1 | 2;
  /** Dokumentnummern beim Einreichen automatisch vergeben. */
  docNumbers: boolean;
  /** Muster mit {PID} (Prozess-ID), {TYP} (Kürzel Dokumenttyp), {NR} (laufende Nummer). */
  docNumberPattern: string;
  /** Wasserzeichen «Entwurf»/«Ungültig» in der Vorschau nicht freigegebener Dokumente. */
  watermark: boolean;
}

export const DEFAULT_SETTINGS: IQmsSettings = {
  approvalStages: 1,
  docNumbers: true,
  docNumberPattern: '{PID}-{TYP}-{NR}',
  watermark: true
};

/** Kürzel je Dokumenttyp für die Dokumentnummer. */
export const DOCTYPE_SHORT: Record<string, string> = {
  'Diagramm': 'DIA', 'Anleitung': 'AA', 'Dokumentation': 'DOK', 'Formular': 'FO',
  'Checkliste': 'CL', 'Vorlage': 'VO', 'Nachweis': 'NW'
};

export function parseSettings(json: unknown): IQmsSettings {
  const o: Partial<IQmsSettings> = (json && typeof json === 'object' ? json : {}) as Partial<IQmsSettings>;
  return {
    approvalStages: o.approvalStages === 2 ? 2 : 1,
    docNumbers: o.docNumbers !== false,
    docNumberPattern: typeof o.docNumberPattern === 'string' && o.docNumberPattern.indexOf('{NR}') >= 0
      ? o.docNumberPattern : DEFAULT_SETTINGS.docNumberPattern,
    watermark: o.watermark !== false
  };
}

/** Präfix der Dokumentnummer (alles vor {NR}) und Formatierung. */
export function docNumberParts(pattern: string, pid: string, docType?: string): { prefix: string; suffix: string } {
  const filled: string = pattern
    .replace('{PID}', (pid || 'QMS').toUpperCase().replace(/[^A-Z0-9]+/g, '-'))
    .replace('{TYP}', DOCTYPE_SHORT[docType || ''] || 'DOK');
  const i: number = filled.indexOf('{NR}');
  return { prefix: filled.substring(0, i), suffix: filled.substring(i + 4) };
}

export function formatDocNumber(prefix: string, suffix: string, n: number): string {
  return `${prefix}${('000' + n).slice(-3)}${suffix}`;
}

/** Nächste freie Nummer für ein Präfix aus vorhandenen Nummern. */
export function nextDocNumber(existing: (string | undefined)[], prefix: string, suffix: string): string {
  let max: number = 0;
  existing.forEach(v => {
    if (v && v.indexOf(prefix) === 0 && (!suffix || v.substring(v.length - suffix.length) === suffix)) {
      const n: number = parseInt(v.substring(prefix.length, suffix ? v.length - suffix.length : undefined), 10);
      if (!isNaN(n) && n > max) { max = n; }
    }
  });
  return formatDocNumber(prefix, suffix, max + 1);
}
