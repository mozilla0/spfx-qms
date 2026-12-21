import { t } from './i18n';
import { QmsListKey } from './qmsSchema';
import { RawItem, toDate } from './mappers';
import { parseApprovalStatus, parseApprovalTarget } from './core/status';
import { toCsv } from './core/csv';
import { formatDate } from './ui/components';
import { formatKpiValue, kpiState } from './kpis';
import * as strings from 'QmsStrings';
import { QmsTone } from './ui/components';
import { QmsIconName } from './ui/QmsIcon';

/** Darstellungsarten einer Registerspalte. */
export type RegisterColumnKind =
  | 'title' | 'text' | 'note' | 'number' | 'date' | 'choice' | 'person' | 'persons' | 'lookup' | 'lookups' | 'risk' | 'residual' | 'kpi' | 'kpistatus';

export interface IRegisterColumn {
  field: string;
  label: string;
  kind: RegisterColumnKind;
  tones?: Record<string, QmsTone>;
  /** Anzeigetexte für gespeicherte Codes (Werte ohne Eintrag werden unverändert angezeigt). */
  labels?: Record<string, string>;
  /** Auf schmalen Flächen ausblenden. */
  secondary?: boolean;
}

export interface IRegisterDef {
  key: QmsListKey;
  title: string;
  icon: QmsIconName;
  description: string;
  columns: IRegisterColumn[];
  statusField?: string;
  /** Status, die als «offen» gelten (Fälligkeit, Zähler). */
  openStatuses?: string[];
  dueField?: string;
  ownerField?: string;
  /** Zusätzliche Felder für Berechnungen. */
  extraSelect?: string[];
  visual?: 'risk' | 'soa' | 'kpi';
  /** Standardsortierung (Feld, aufsteigend). */
  sort?: [string, boolean];
  readOnly?: boolean;
  /** Gespeicherte Werte vereinheitlichen (z. B. alte Statustexte → Codes). */
  normalizeRow?: (row: RawItem) => RawItem;
}

const STATUS_OPEN_DONE: Record<string, QmsTone> = {
  'Offen': 'danger', 'In Arbeit': 'warning', 'In Behandlung': 'warning', 'Umgesetzt': 'info', 'Behandelt': 'success',
  'Wirksam': 'success', 'Unwirksam': 'danger', 'Akzeptiert': 'info'
};
const LEVEL: Record<string, QmsTone> = { 'Niedrig': 'success', 'Mittel': 'warning', 'Hoch': 'danger', 'Kritisch': 'danger' };

export const QMS_REGISTERS: IRegisterDef[] = [
  {
    key: 'risks', title: 'Risiken', icon: 'warning', visual: 'risk',
    description: 'Risikoregister mit Bewertung vor und nach der Behandlung (ISO 27001 Kap. 6.1.2, 6.1.3).',
    statusField: 'QmsRegisterStatus', openStatuses: ['Offen', 'In Behandlung'], dueField: 'QmsNextReview', ownerField: 'QmsOwner',
    extraSelect: ['QmsLikelihood', 'QmsImpact', 'QmsResidualLikelihood', 'QmsResidualImpact', 'QmsControls'],
    sort: ['risk', false],
    columns: [
      { field: 'Title', label: 'Risiko', kind: 'title' },
      { field: 'QmsRiskType', label: 'Art', kind: 'choice', tones: { 'Risiko': 'neutral', 'Chance': 'success' }, secondary: true },
      { field: 'QmsRiskProcess', label: 'Prozess', kind: 'lookup', secondary: true },
      { field: 'QmsRiskAsset', label: 'Informationswert', kind: 'lookup', secondary: true },
      { field: 'risk', label: 'Risiko', kind: 'risk' },
      { field: 'QmsTreatment', label: 'Behandlung', kind: 'choice' },
      { field: 'residual', label: 'Restrisiko', kind: 'residual' },
      { field: 'QmsOwner', label: 'Risikoeigner/in', kind: 'person', secondary: true },
      { field: 'QmsRegisterStatus', label: 'Status', kind: 'choice', tones: STATUS_OPEN_DONE },
      { field: 'QmsNextReview', label: 'Überprüfung', kind: 'date' }
    ]
  },
  {
    key: 'kpis', title: 'Kennzahlen', icon: 'layers', visual: 'kpi',
    description: 'Qualitätsziele und Kennzahlen mit Soll-Ist-Vergleich je Prozess (ISO 9001 Kap. 6.2, 9.1).',
    ownerField: 'QmsOwner', sort: ['Title', true],
    extraSelect: ['QmsKpiTarget', 'QmsKpiActual', 'QmsKpiUnit', 'QmsKpiDirection', 'QmsKpiMeasuredOn', 'QmsKpiFrequency'],
    columns: [
      { field: 'Title', label: 'Kennzahl', kind: 'title' },
      { field: 'QmsKpiProcess', label: 'Prozess', kind: 'lookup' },
      { field: 'value', label: 'Ist / Soll', kind: 'kpi' },
      { field: 'state', label: 'Zielerreichung', kind: 'kpistatus' },
      { field: 'QmsKpiFrequency', label: 'Erhebung', kind: 'choice', secondary: true },
      { field: 'QmsKpiMeasuredOn', label: 'Gemessen am', kind: 'date', secondary: true },
      { field: 'QmsOwner', label: 'Verantwortlich', kind: 'person', secondary: true }
    ]
  },
  {
    key: 'soa', title: 'Anwendbarkeit (SoA)', icon: 'shield', visual: 'soa',
    description: 'Erklärung zur Anwendbarkeit der 93 Massnahmen aus ISO/IEC 27001:2022 Anhang A.',
    statusField: 'QmsImplementation', ownerField: 'QmsOwner', sort: ['QmsControlId', true],
    columns: [
      { field: 'QmsControlId', label: 'Nr.', kind: 'text' },
      { field: 'Title', label: 'Massnahme', kind: 'title' },
      { field: 'QmsControlTheme', label: 'Thema', kind: 'choice', secondary: true },
      { field: 'QmsApplicable', label: 'Anwendbar', kind: 'choice', tones: { 'Ja': 'primary', 'Nein': 'neutral' } },
      { field: 'QmsImplementation', label: 'Umsetzung', kind: 'choice',
        tones: { 'Umgesetzt': 'success', 'Teilweise umgesetzt': 'warning', 'Nicht umgesetzt': 'danger' } },
      { field: 'QmsOwner', label: 'Verantwortlich', kind: 'person', secondary: true },
      { field: 'QmsJustification', label: 'Begründung', kind: 'note', secondary: true }
    ]
  },
  {
    key: 'actions', title: 'Massnahmen', icon: 'check',
    description: 'Abweichungen, Korrektur- und Verbesserungsmassnahmen mit Wirksamkeitsprüfung (Kap. 10).',
    statusField: 'QmsRegisterStatus', openStatuses: ['Offen', 'In Arbeit', 'Umgesetzt'], dueField: 'QmsDueDate', ownerField: 'QmsOwner',
    sort: ['QmsDueDate', true],
    columns: [
      { field: 'Title', label: 'Massnahme', kind: 'title' },
      { field: 'QmsActionSource', label: 'Quelle', kind: 'choice' },
      { field: 'QmsActionType', label: 'Art', kind: 'choice', secondary: true },
      { field: 'QmsOwner', label: 'Verantwortlich', kind: 'person' },
      { field: 'QmsDueDate', label: 'Termin', kind: 'date' },
      { field: 'QmsRegisterStatus', label: 'Status', kind: 'choice', tones: STATUS_OPEN_DONE }
    ]
  },
  {
    key: 'audits', title: 'Audits', icon: 'search',
    description: 'Auditprogramm mit internen und externen Audits (Kap. 9.2).',
    statusField: 'QmsRegisterStatus', openStatuses: ['Geplant', 'Durchgeführt', 'Bericht erstellt'], dueField: 'QmsAuditDate', ownerField: 'QmsOwner',
    sort: ['QmsAuditDate', false],
    columns: [
      { field: 'Title', label: 'Audit', kind: 'title' },
      { field: 'QmsAuditType', label: 'Art', kind: 'choice' },
      { field: 'QmsAuditDate', label: 'Datum', kind: 'date' },
      { field: 'QmsOwner', label: 'Auditleitung', kind: 'person', secondary: true },
      { field: 'QmsAuditProcesses', label: 'Prozesse', kind: 'lookups', secondary: true },
      { field: 'QmsRegisterStatus', label: 'Status', kind: 'choice',
        tones: { 'Geplant': 'info', 'Durchgeführt': 'warning', 'Bericht erstellt': 'primary', 'Abgeschlossen': 'success' } }
    ]
  },
  {
    key: 'reviews', title: 'Management-Reviews', icon: 'users',
    description: 'Managementbewertungen mit Beschlüssen (Kap. 9.3).',
    statusField: 'QmsRegisterStatus', openStatuses: ['Geplant', 'Durchgeführt'], dueField: 'QmsReviewDate', sort: ['QmsReviewDate', false],
    columns: [
      { field: 'Title', label: 'Review', kind: 'title' },
      { field: 'QmsReviewDate', label: 'Datum', kind: 'date' },
      { field: 'QmsParticipants', label: 'Teilnehmende', kind: 'persons', secondary: true },
      { field: 'QmsReviewDecisions', label: 'Beschlüsse', kind: 'note', secondary: true },
      { field: 'QmsRegisterStatus', label: 'Status', kind: 'choice',
        tones: { 'Geplant': 'info', 'Durchgeführt': 'warning', 'Protokoll freigegeben': 'success' } }
    ]
  },
  {
    key: 'assets', title: 'Informationswerte', icon: 'layers',
    description: 'Inventar der Informationen und Werte mit Klassifizierung (A.5.9, A.5.12).',
    ownerField: 'QmsOwner', sort: ['Title', true],
    columns: [
      { field: 'Title', label: 'Wert', kind: 'title' },
      { field: 'QmsAssetType', label: 'Typ', kind: 'choice' },
      { field: 'QmsClassification', label: 'Klassifizierung', kind: 'choice',
        tones: { 'Öffentlich': 'neutral', 'Intern': 'info', 'Vertraulich': 'warning', 'Streng vertraulich': 'danger' } },
      { field: 'QmsConfidentiality', label: 'Vertr.', kind: 'choice', tones: LEVEL, secondary: true },
      { field: 'QmsIntegrity', label: 'Integr.', kind: 'choice', tones: LEVEL, secondary: true },
      { field: 'QmsAvailability', label: 'Verf.', kind: 'choice', tones: LEVEL, secondary: true },
      { field: 'QmsOwner', label: 'Verantwortlich', kind: 'person' }
    ]
  },
  {
    key: 'suppliers', title: 'Lieferanten', icon: 'external',
    description: 'Lieferanten und Dienstleister mit Kritikalität und Bewertung (A.5.19–A.5.22).',
    dueField: 'QmsNextReview', ownerField: 'QmsOwner', sort: ['Title', true],
    columns: [
      { field: 'Title', label: 'Lieferant', kind: 'title' },
      { field: 'QmsSupplierService', label: 'Leistung', kind: 'text', secondary: true },
      { field: 'QmsCriticality', label: 'Kritikalität', kind: 'choice', tones: LEVEL },
      { field: 'QmsDataAccess', label: 'Datenzugriff', kind: 'choice', tones: { 'Ja': 'warning', 'Nein': 'neutral' } },
      { field: 'QmsCertifications', label: 'Zertifikate', kind: 'text', secondary: true },
      { field: 'QmsSupplierRating', label: 'Bewertung', kind: 'choice', tones: { 'A': 'success', 'B': 'warning', 'C': 'danger' } },
      { field: 'QmsNextReview', label: 'Überprüfung', kind: 'date' }
    ]
  },
  {
    key: 'incidents', title: 'Sicherheitsvorfälle', icon: 'warning',
    description: 'Informationssicherheitsvorfälle mit Behandlung und Erkenntnissen (A.5.24–A.5.28).',
    statusField: 'QmsRegisterStatus', openStatuses: ['Gemeldet', 'In Analyse', 'Behoben'], ownerField: 'QmsOwner', sort: ['QmsIncidentDate', false],
    columns: [
      { field: 'Title', label: 'Vorfall', kind: 'title' },
      { field: 'QmsIncidentDate', label: 'Festgestellt', kind: 'date' },
      { field: 'QmsSeverity', label: 'Schweregrad', kind: 'choice', tones: LEVEL },
      { field: 'QmsIncidentCategory', label: 'Kategorie', kind: 'choice', secondary: true },
      { field: 'QmsDataBreach', label: 'Personendaten', kind: 'choice', tones: { 'Ja': 'danger', 'Nein': 'neutral', 'Unklar': 'warning' } },
      { field: 'QmsOwner', label: 'Bearbeitung', kind: 'person', secondary: true },
      { field: 'QmsRegisterStatus', label: 'Status', kind: 'choice',
        tones: { 'Gemeldet': 'danger', 'In Analyse': 'warning', 'Behoben': 'info', 'Abgeschlossen': 'success' } }
    ]
  },
  {
    key: 'legal', title: 'Rechtliche Anforderungen', icon: 'document',
    description: 'Gesetzliche, behördliche und vertragliche Anforderungen (A.5.31).',
    statusField: 'QmsRegisterStatus', openStatuses: ['Offen', 'Teilweise erfüllt'], dueField: 'QmsNextReview', ownerField: 'QmsOwner',
    sort: ['Title', true],
    columns: [
      { field: 'Title', label: 'Anforderung', kind: 'title' },
      { field: 'QmsLegalSource', label: 'Quelle', kind: 'text' },
      { field: 'QmsLegalType', label: 'Art', kind: 'choice', secondary: true },
      { field: 'QmsOwner', label: 'Verantwortlich', kind: 'person', secondary: true },
      { field: 'QmsRegisterStatus', label: 'Erfüllung', kind: 'choice',
        tones: { 'Erfüllt': 'success', 'Teilweise erfüllt': 'warning', 'Offen': 'danger' } },
      { field: 'QmsNextReview', label: 'Überprüfung', kind: 'date' }
    ]
  },
  {
    key: 'trainings', title: 'Schulungen', icon: 'users',
    description: 'Schulungen und Sensibilisierung mit Teilnahmenachweis (Kap. 7.2, 7.3).',
    dueField: 'QmsNextReview', ownerField: 'QmsOwner', sort: ['QmsTrainingDate', false],
    columns: [
      { field: 'Title', label: 'Schulung', kind: 'title' },
      { field: 'QmsTrainingTopic', label: 'Thema', kind: 'choice' },
      { field: 'QmsTrainingDate', label: 'Datum', kind: 'date' },
      { field: 'QmsParticipants', label: 'Teilnehmende', kind: 'persons' },
      { field: 'QmsNextReview', label: 'Nächste Durchführung', kind: 'date' }
    ]
  },
  {
    key: 'approvals', title: 'Freigabeprotokoll', icon: 'check', readOnly: true,
    description: 'Alle Freigabeanträge und Entscheide als Nachweis der Dokumentenlenkung (Kap. 7.5.3).',
    statusField: 'QmsApprovalStatus', openStatuses: ['pending'], sort: ['Id', false],
    normalizeRow: row => ({
      ...row,
      QmsApprovalStatus: parseApprovalStatus(row.QmsApprovalStatus) || row.QmsApprovalStatus,
      QmsApprovalTarget: parseApprovalTarget(row.QmsApprovalTarget) || row.QmsApprovalTarget
    }),
    columns: [
      { field: 'Title', label: 'Objekt', kind: 'title' },
      { field: 'QmsApprovalTarget', label: 'Art', kind: 'choice',
        labels: { process: strings.TargetProcess, document: strings.TargetDocument } },
      { field: 'QmsApprovalVersion', label: 'Version', kind: 'text' },
      { field: 'QmsApprovalRequester', label: 'Beantragt von', kind: 'person', secondary: true },
      { field: 'QmsApprovalDecidedBy', label: 'Entschieden von', kind: 'person' },
      { field: 'QmsApprovalDecidedOn', label: 'Am', kind: 'date' },
      { field: 'QmsApprovalStatus', label: 'Status', kind: 'choice',
        tones: { pending: 'warning', approved: 'success', rejected: 'danger', withdrawn: 'neutral' },
        labels: {
          pending: strings.ApprovalStatusPending, approved: strings.ApprovalStatusApproved,
          rejected: strings.ApprovalStatusRejected, withdrawn: strings.ApprovalStatusWithdrawn
        } }
    ]
  }
];

export function getRegister(key: string): IRegisterDef | undefined {
  return QMS_REGISTERS.filter(r => r.key === key)[0];
}

/** Select- und Expand-Listen für eine Registerabfrage. */
export function registerQuery(def: IRegisterDef): { select: string[]; expand: string[] } {
  const select: string[] = ['Id', 'Title', 'Created', 'Modified'];
  const expand: string[] = [];
  const addField = (field: string, kind: RegisterColumnKind): void => {
    if (kind === 'risk' || kind === 'residual' || kind === 'kpi' || kind === 'kpistatus' || select.indexOf(field) >= 0 || expand.indexOf(field) >= 0) {
      return;
    }
    if (kind === 'person' || kind === 'persons') {
      select.push(`${field}/Id`, `${field}/Title`, `${field}/EMail`);
      expand.push(field);
    } else if (kind === 'lookup' || kind === 'lookups') {
      select.push(`${field}/Id`, `${field}/Title`);
      expand.push(field);
    } else {
      select.push(field);
    }
  };
  def.columns.forEach(c => addField(c.field, c.kind));
  if (def.ownerField) { addField(def.ownerField, 'person'); }
  if (def.statusField) { addField(def.statusField, 'choice'); }
  if (def.dueField) { addField(def.dueField, 'date'); }
  (def.extraSelect || []).forEach(f => addField(f, 'number'));
  return { select, expand };
}

/** Risikowert (Wahrscheinlichkeit × Auswirkung). */
export function riskScore(likelihood?: number, impact?: number): number | undefined {
  return typeof likelihood === 'number' && typeof impact === 'number' ? likelihood * impact : undefined;
}

export function riskLevel(score?: number): { label: string; tone: QmsTone } | undefined {
  if (score === undefined) {
    return undefined;
  }
  if (score >= 15) { return { label: t('Kritisch'), tone: 'danger' }; }
  if (score >= 10) { return { label: t('Hoch'), tone: 'danger' }; }
  if (score >= 5) { return { label: t('Mittel'), tone: 'warning' }; }
  return { label: t('Niedrig'), tone: 'success' };
}

/** Natürliche Sortierung von Massnahmen-Nummern (A.5.2 vor A.5.10). */
export function compareControlIds(a: string, b: string): number {
  const pa: number[] = (a || '').replace(/^A\./, '').split('.').map(Number);
  const pb: number[] = (b || '').replace(/^A\./, '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d: number = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) {
      return d;
    }
  }
  return 0;
}

// --- Werte für Anzeige und Export -------------------------------------------------

export function scoreOf(row: RawItem, residual: boolean): number | undefined {
  return residual
    ? riskScore(row.QmsResidualLikelihood, row.QmsResidualImpact)
    : riskScore(row.QmsLikelihood, row.QmsImpact);
}

export function plainValue(column: IRegisterColumn, row: RawItem): string {
  const v: unknown = row[column.field];
  switch (column.kind) {
    case 'risk': return String(scoreOf(row, false) ?? '');
    case 'residual': return String(scoreOf(row, true) ?? '');
    case 'kpi': return `${formatKpiValue(row.QmsKpiActual, row.QmsKpiUnit)} / ${formatKpiValue(row.QmsKpiTarget, row.QmsKpiUnit)}`;
    case 'kpistatus': return t(kpiState(row));
    case 'date': return formatDate(toDate(v as string));
    case 'person': return v && (v as RawItem).Title ? (v as RawItem).Title : '';
    case 'persons':
    case 'lookups': return ((v as RawItem[]) || []).map(x => x.Title).join(', ');
    case 'lookup': return v && (v as RawItem).Title ? (v as RawItem).Title : '';
    case 'choice': return v === null || v === undefined ? '' : choiceLabel(column, String(v));
    default: return v === null || v === undefined ? '' : String(v);
  }
}

export function choiceLabel(column: IRegisterColumn | undefined, value: string): string {
  return column && column.labels && column.labels[value] ? column.labels[value] : t(value);
}

/** Zeilen eines Registers für Anzeige und Export vereinheitlichen. */
export function normalizeRows(def: IRegisterDef, rows: RawItem[]): RawItem[] {
  return def.normalizeRow ? rows.map(def.normalizeRow) : rows;
}

/** Register als CSV (gleiche Spalten wie die Ansicht). */
export function registerCsv(def: IRegisterDef, rows: RawItem[]): string {
  return toCsv(def.columns.map(c => t(c.label)), rows.map(r => def.columns.map(c => plainValue(c, r))));
}
