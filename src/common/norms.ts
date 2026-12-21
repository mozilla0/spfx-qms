/**
 * Kapitelkataloge für die Normabdeckung (Kapitel 4–10 der harmonisierten Struktur).
 * Titel sind Kurzbezeichnungen; sie werden über i18n übersetzt.
 */
export type QmsStandard = '9001' | '27001';

export interface INormClause {
  id: string;
  title: string;
}

export const ISO_9001: INormClause[] = [
  { id: '4.1', title: 'Verstehen der Organisation und ihres Kontextes' },
  { id: '4.2', title: 'Erfordernisse und Erwartungen interessierter Parteien' },
  { id: '4.3', title: 'Anwendungsbereich des Managementsystems' },
  { id: '4.4', title: 'Managementsystem und seine Prozesse' },
  { id: '5.1', title: 'Führung und Verpflichtung' },
  { id: '5.2', title: 'Politik' },
  { id: '5.3', title: 'Rollen, Verantwortlichkeiten und Befugnisse' },
  { id: '6.1', title: 'Massnahmen zum Umgang mit Risiken und Chancen' },
  { id: '6.2', title: 'Qualitätsziele und Planung zu deren Erreichung' },
  { id: '6.3', title: 'Planung von Änderungen' },
  { id: '7.1', title: 'Ressourcen' },
  { id: '7.2', title: 'Kompetenz' },
  { id: '7.3', title: 'Bewusstsein' },
  { id: '7.4', title: 'Kommunikation' },
  { id: '7.5', title: 'Dokumentierte Information' },
  { id: '8.1', title: 'Betriebliche Planung und Steuerung' },
  { id: '8.2', title: 'Anforderungen an Produkte und Dienstleistungen' },
  { id: '8.3', title: 'Entwicklung von Produkten und Dienstleistungen' },
  { id: '8.4', title: 'Steuerung extern bereitgestellter Prozesse, Produkte und Dienstleistungen' },
  { id: '8.5', title: 'Produktion und Dienstleistungserbringung' },
  { id: '8.6', title: 'Freigabe von Produkten und Dienstleistungen' },
  { id: '8.7', title: 'Steuerung nichtkonformer Ergebnisse' },
  { id: '9.1', title: 'Überwachung, Messung, Analyse und Bewertung' },
  { id: '9.2', title: 'Internes Audit' },
  { id: '9.3', title: 'Managementbewertung' },
  { id: '10.1', title: 'Allgemeines (Verbesserung)' },
  { id: '10.2', title: 'Nichtkonformität und Korrekturmassnahmen' },
  { id: '10.3', title: 'Fortlaufende Verbesserung' }
];

export const ISO_27001: INormClause[] = [
  { id: '4.1', title: 'Verstehen der Organisation und ihres Kontextes' },
  { id: '4.2', title: 'Erfordernisse und Erwartungen interessierter Parteien' },
  { id: '4.3', title: 'Anwendungsbereich des ISMS' },
  { id: '4.4', title: 'Informationssicherheits-Managementsystem' },
  { id: '5.1', title: 'Führung und Verpflichtung' },
  { id: '5.2', title: 'Politik' },
  { id: '5.3', title: 'Rollen, Verantwortlichkeiten und Befugnisse' },
  { id: '6.1', title: 'Massnahmen zum Umgang mit Risiken und Chancen' },
  { id: '6.2', title: 'Informationssicherheitsziele und Planung' },
  { id: '6.3', title: 'Planung von Änderungen' },
  { id: '7.1', title: 'Ressourcen' },
  { id: '7.2', title: 'Kompetenz' },
  { id: '7.3', title: 'Bewusstsein' },
  { id: '7.4', title: 'Kommunikation' },
  { id: '7.5', title: 'Dokumentierte Information' },
  { id: '8.1', title: 'Betriebliche Planung und Steuerung' },
  { id: '8.2', title: 'Informationssicherheitsrisikobeurteilung' },
  { id: '8.3', title: 'Informationssicherheitsrisikobehandlung' },
  { id: '9.1', title: 'Überwachung, Messung, Analyse und Bewertung' },
  { id: '9.2', title: 'Internes Audit' },
  { id: '9.3', title: 'Managementbewertung' },
  { id: '10.1', title: 'Fortlaufende Verbesserung' },
  { id: '10.2', title: 'Nichtkonformität und Korrekturmassnahmen' }
];

/** Register, deren Einträge als Nachweis für bestimmte Kapitel gelten. */
export const REGISTER_EVIDENCE: { key: string; title: string; clauses: Record<QmsStandard, string[]> }[] = [
  { key: 'risks', title: 'Risiken', clauses: { '9001': ['6.1'], '27001': ['6.1', '8.2', '8.3'] } },
  { key: 'kpis', title: 'Kennzahlen', clauses: { '9001': ['6.2', '9.1'], '27001': ['6.2', '9.1'] } },
  { key: 'trainings', title: 'Schulungen', clauses: { '9001': ['7.2', '7.3'], '27001': ['7.2', '7.3'] } },
  { key: 'approvals', title: 'Freigabeprotokoll', clauses: { '9001': ['7.5'], '27001': ['7.5'] } },
  { key: 'suppliers', title: 'Lieferanten', clauses: { '9001': ['8.4'], '27001': ['8.1'] } },
  { key: 'audits', title: 'Audits', clauses: { '9001': ['9.2'], '27001': ['9.2'] } },
  { key: 'reviews', title: 'Management-Reviews', clauses: { '9001': ['9.3'], '27001': ['9.3'] } },
  { key: 'actions', title: 'Massnahmen', clauses: { '9001': ['8.7', '10.1', '10.2', '10.3'], '27001': ['10.1', '10.2'] } },
  { key: 'soa', title: 'Anwendbarkeit (SoA)', clauses: { '9001': [], '27001': ['6.1', '8.3'] } },
  { key: 'legal', title: 'Rechtliche Anforderungen', clauses: { '9001': ['4.2'], '27001': ['4.2'] } },
  { key: 'incidents', title: 'Sicherheitsvorfälle', clauses: { '9001': [], '27001': ['10.2'] } }
];

/** Kapitelverweise aus einem Freitext wie «ISO 9001:2015 Kap. 8.2, 8.5; ISO 27001 Kap. 7.5». */
export function parseNormRefs(text?: string): { standard: QmsStandard; clause: string }[] {
  const out: { standard: QmsStandard; clause: string }[] = [];
  let last: QmsStandard = '9001';
  (text || '').split(/[;|\n]/).forEach(segment => {
    const standard: QmsStandard = /27001/.test(segment) ? '27001' : /9001/.test(segment) ? '9001' : last;
    last = standard;
    const cleaned: string = segment.replace(/ISO(\/IEC)?\s*\d{4,5}(:\d{4})?/gi, ' ').replace(/\bA\.\d+(\.\d+)*/g, ' ');
    const re: RegExp = /(?:^|[^\w.])(\d{1,2}(?:\.\d{1,2}){0,2})(?![\w.]?\d)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(cleaned)) !== null) {
      const n: number = parseInt(m[1], 10);
      if (n >= 4 && n <= 10) {
        out.push({ standard, clause: m[1] });
      }
    }
  });
  return out;
}

/** Deckt ein Verweis ein Katalogkapitel ab? («8.5.1» deckt 8.5, «8» deckt 8.x). */
export function refCovers(ref: string, clause: string): boolean {
  return ref === clause || ref.indexOf(`${clause}.`) === 0 || clause.indexOf(`${ref}.`) === 0;
}
