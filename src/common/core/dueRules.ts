/**
 * Register mit Terminen für Wiedervorlage und Erinnerungen. Gemeinsame Quelle für die
 * Erinnerungs-Mails des Backends; ein Test stellt sicher, dass sie mit registers.ts übereinstimmt.
 */
import { QmsListKey } from '../qmsSchema';

export interface IDueRule {
  key: QmsListKey;
  /** Anzeigename in Erinnerungs-Mails (wie in registers.ts). */
  title: string;
  dueField: string;
  ownerField?: string;
  statusField?: string;
  /** Nur Einträge mit diesen Status sind offen (leer = alle). */
  openStatuses?: string[];
}

export const DUE_RULES: IDueRule[] = [
  { key: 'risks', title: 'Risiken', dueField: 'QmsNextReview', ownerField: 'QmsOwner', statusField: 'QmsRegisterStatus', openStatuses: ['Offen', 'In Behandlung'] },
  { key: 'actions', title: 'Massnahmen', dueField: 'QmsDueDate', ownerField: 'QmsOwner', statusField: 'QmsRegisterStatus', openStatuses: ['Offen', 'In Arbeit', 'Umgesetzt'] },
  { key: 'audits', title: 'Audits', dueField: 'QmsAuditDate', ownerField: 'QmsOwner', statusField: 'QmsRegisterStatus', openStatuses: ['Geplant', 'Durchgeführt', 'Bericht erstellt'] },
  { key: 'reviews', title: 'Management-Reviews', dueField: 'QmsReviewDate', statusField: 'QmsRegisterStatus', openStatuses: ['Geplant', 'Durchgeführt'] },
  { key: 'suppliers', title: 'Lieferanten', dueField: 'QmsNextReview', ownerField: 'QmsOwner' },
  { key: 'legal', title: 'Rechtliche Anforderungen', dueField: 'QmsNextReview', ownerField: 'QmsOwner', statusField: 'QmsRegisterStatus', openStatuses: ['Offen', 'Teilweise erfüllt'] },
  { key: 'trainings', title: 'Schulungen', dueField: 'QmsNextReview', ownerField: 'QmsOwner' }
];

/** Monate je Erhebungsrhythmus der Kennzahlen. */
export const KPI_FREQUENCY_MONTHS: Record<string, number> = { 'Monatlich': 1, 'Quartalsweise': 3, 'Halbjährlich': 6, 'Jährlich': 12 };

/** Nächste fällige Messung einer Kennzahl (letzte Messung + Rhythmus); ohne Messung sofort fällig. */
export function kpiNextDue(row: { QmsKpiMeasuredOn?: string; QmsKpiFrequency?: string; Created?: string }): Date {
  if (!row.QmsKpiMeasuredOn) {
    return row.Created ? new Date(row.Created) : new Date();
  }
  const d: Date = new Date(row.QmsKpiMeasuredOn);
  d.setMonth(d.getMonth() + (KPI_FREQUENCY_MONTHS[row.QmsKpiFrequency || ''] || 1));
  return d;
}
