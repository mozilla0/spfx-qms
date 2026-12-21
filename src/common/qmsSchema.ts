/**
 * Zentrales Schema des QMS: Listen, Spalten (mit fixen IDs) und Konventionen.
 * Die Provisionierung (QmsProvisioner) und der Datenzugriff (QmsService) lesen beide nur von hier.
 * Interne Spaltennamen sind mit «Qms» präfixiert, damit sie nie mit bestehenden Spalten kollidieren.
 * Bewusst ohne SPFx-Abhängigkeiten: das Backend (Azure Function) nutzt dieselben Definitionen.
 */
import { APPROVAL_STAGE_CODES, APPROVAL_STATUS_CODES, APPROVAL_TARGET_CODES, PROCESS_STATUS_CODES } from './core/status';

export type QmsListKey =
  | 'roles' | 'groups' | 'processes' | 'documents'
  | 'approvals' | 'acks'
  | 'kpis'
  | 'assets' | 'risks' | 'soa' | 'actions' | 'audits' | 'reviews' | 'suppliers' | 'incidents' | 'legal' | 'trainings';

export type QmsFieldKind =
  | 'Text'
  | 'Note'
  | 'Number'
  | 'DateTime'
  | 'Choice'
  | 'User'
  | 'UserMulti'
  | 'Lookup'
  | 'LookupMulti'
  | 'Boolean'
  | 'Category';

export interface IQmsFieldDef {
  id: string;
  name: string;
  displayName: string;
  kind: QmsFieldKind;
  required?: boolean;
  choices?: string[];
  defaultValue?: string;
  /** Für Lookups: Zielliste. */
  lookupList?: QmsListKey;
  description?: string;
  /** In die Standardansicht aufnehmen. */
  inView?: boolean;
  /**
   * Spaltenindex anlegen. Nötig für Spalten, nach denen gefiltert wird – sonst scheitern Abfragen
   * ab 5000 Einträgen am Listenschwellenwert.
   */
  indexed?: boolean;
}

export interface IQmsListDef {
  key: QmsListKey;
  /** URL-Segment (stabil, wird zum Finden der Liste genutzt). */
  url: string;
  /** Anzeigename beim Erstellen. */
  title: string;
  description: string;
  template: 100 | 101;
  fields: IQmsFieldDef[];
  /** Nur Bibliothek: Versionierung und Inhaltsgenehmigung. */
  enableApproval?: boolean;
  /** Bereich in der Einrichtung (Gruppierung der Statusanzeige). */
  area?: 'qms' | 'workflow' | 'isms';
}

/** Gespeichert werden Codes (Anzeige über die Sprachdateien), siehe core/status.ts. */
export const QMS_STATUS_CHOICES: string[] = PROCESS_STATUS_CODES.slice();
export const QMS_DOCTYPE_CHOICES: string[] = ['Diagramm', 'Anleitung', 'Dokumentation', 'Formular', 'Checkliste', 'Vorlage', 'Nachweis'];
export const QMS_DIAGRAM_DOCTYPE: string = 'Diagramm';

/** Standard-Kategorien (Term Set bzw. Auswahlwerte), in Anzeigereihenfolge. */
export const QMS_DEFAULT_CATEGORIES: { label: string; style: 'core' | 'default' }[] = [
  { label: 'Führungsprozesse', style: 'default' },
  { label: 'Kernprozesse', style: 'core' },
  { label: 'Unterstützungsprozesse', style: 'default' }
];

export const QMS_TERMGROUP_NAME: string = 'QMS';
export const QMS_TERMSET_NAME: string = 'Prozesskategorien';
/** Benutzerdefinierte Term-Eigenschaften, die die Landkarte auswertet. */
export const QMS_TERMPROP_ORDER: string = 'QmsOrder';
export const QMS_TERMPROP_STYLE: string = 'QmsStyle';

/** Hidden-Note-Feld, das SharePoint für Taxonomiefelder benötigt. */
export const QMS_CATEGORY_NOTE_FIELD: { id: string; name: string } = {
  id: 'f9c06146-7b04-4c73-9ff1-a66920cd39ce',
  name: 'QmsCategoryTaxHTField'
};

export const APPROVAL_STATUS: string[] = APPROVAL_STATUS_CODES.slice();
export const APPROVAL_TARGETS: string[] = APPROVAL_TARGET_CODES.slice();
export const APPROVAL_STAGES: string[] = APPROVAL_STAGE_CODES.slice();
export const KPI_FREQUENCIES: string[] = ['Monatlich', 'Quartalsweise', 'Halbjährlich', 'Jährlich'];
export const KPI_DIRECTIONS: string[] = ['Höher ist besser', 'Tiefer ist besser'];
export const LOW_MID_HIGH: string[] = ['Niedrig', 'Mittel', 'Hoch'];
export const SOA_THEMES: string[] = ['Organisatorisch', 'Personenbezogen', 'Physisch', 'Technologisch'];
export const SOA_IMPLEMENTATION: string[] = ['Nicht umgesetzt', 'Teilweise umgesetzt', 'Umgesetzt'];

/**
 * Stabile Spalten-ID aus dem Spaltennamen (128-Bit-Hash, als GUID formatiert).
 * So bleiben IDs über alle Installationen gleich, ohne sie einzeln zu pflegen.
 */
export function stableGuid(seed: string): string {
  let h1: number = 1779033703;
  let h2: number = 3144134277;
  let h3: number = 1013904242;
  let h4: number = 2773480762;
  const text: string = `qms-spfx:${seed}`;
  for (let i = 0; i < text.length; i++) {
    const k: number = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  const hex: string = [h1 ^ h2 ^ h3 ^ h4, h2 ^ h1, h3 ^ h1, h4 ^ h1]
    .map(n => ('00000000' + (n >>> 0).toString(16)).slice(-8)).join('');
  // Version 4 / Variante RFC 4122 setzen, damit SharePoint die GUID sicher akzeptiert
  return `${hex.substring(0, 8)}-${hex.substring(8, 12)}-4${hex.substring(13, 16)}-` +
    `${((parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16)}${hex.substring(17, 20)}-${hex.substring(20, 32)}`;
}

/** Kurzschreibweise für neue Spalten; die ID wird unten stabil aus Liste und Spaltenname abgeleitet. */
function F(name: string, displayName: string, kind: QmsFieldKind, extra?: Partial<IQmsFieldDef>): IQmsFieldDef {
  return { id: '', name, displayName, kind, ...(extra || {}) };
}

export const QMS_LISTS: IQmsListDef[] = [
  {
    key: 'roles',
    url: 'QmsRollen',
    title: 'QMS Rollen',
    description: 'Rollen und Rolleninhaber des Qualitätsmanagementsystems.',
    template: 100,
    fields: [
      { id: 'c6d7fdee-5350-4bf0-890a-7af59e0eb52e', name: 'QmsRoleOwners', displayName: 'Rolleninhaber', kind: 'UserMulti', inView: true },
      { id: 'c3d4c58c-10ae-4aec-a983-4f009eba01cc', name: 'QmsRoleDescription', displayName: 'Beschreibung', kind: 'Note', inView: true }
    ]
  },
  {
    key: 'groups',
    url: 'QmsProzessgruppen',
    title: 'QMS Prozessgruppen',
    description: 'Prozessgruppen der Prozesslandkarte (z. B. Sales, Finance). Kategorie steuert das Band in der Landkarte.',
    template: 100,
    fields: [
      { id: 'd48426dd-4556-4cef-bb4d-346ccebdbedb', name: 'QmsCategory', displayName: 'Prozesskategorie', kind: 'Category', required: true, inView: true },
      { id: 'a43ee362-e7f3-46c2-a86c-c4d6bff6130d', name: 'QmsGroupOrder', displayName: 'Reihenfolge', kind: 'Number', inView: true },
      { id: '925c1b9b-34a2-456e-bf78-914fb639f08e', name: 'QmsGroupRole', displayName: 'Verantwortliche Rolle', kind: 'Lookup', lookupList: 'roles', inView: true },
      { id: '32414c17-fefe-4650-915b-577a39ad4313', name: 'QmsGroupDescription', displayName: 'Beschreibung', kind: 'Note' }
    ]
  },
  {
    key: 'processes',
    url: 'QmsProzesse',
    title: 'QMS Prozesse',
    description: 'Prozesse und Sub-Prozesse mit Verantwortung, Status und Kennzahlen.',
    template: 100,
    fields: [
      { id: '49f4d292-9e68-4376-80c9-aefffff36b7f', name: 'QmsProcessKey', displayName: 'Prozess-ID', kind: 'Text', inView: true,
        description: 'Kurzschlüssel, z. B. AUFTRAG. Optional; Links funktionieren auch über die Element-ID.' },
      { id: '5b5b7c62-461c-46de-9a94-0420dd5daaca', name: 'QmsDescription', displayName: 'Beschreibung', kind: 'Note', inView: true },
      { id: 'c8fad2d7-0c29-4400-bbf8-84c76171536c', name: 'QmsProcessGroup', displayName: 'Prozessgruppe', kind: 'Lookup', lookupList: 'groups', required: true, inView: true },
      { id: '53020306-659a-4b01-9ee3-727800864584', name: 'QmsParentProcess', displayName: 'Übergeordneter Prozess', kind: 'Lookup', lookupList: 'processes', inView: true },
      { id: '3ca770e8-af6f-472d-8346-5beb67327b87', name: 'QmsRole', displayName: 'Rolle', kind: 'Lookup', lookupList: 'roles', inView: true },
      { id: '04187986-8e9f-4b9f-ba8e-5262896da8c5', name: 'QmsProcessOwner', displayName: 'Prozesseigner', kind: 'User', inView: true },
      { id: '3aaaeed4-90df-4aab-ad51-177d9bd65bd9', name: 'QmsProcessOrder', displayName: 'Reihenfolge', kind: 'Number', inView: true },
      { id: 'd8fc0d27-2451-4cf3-9838-cab66553a1f5', name: 'QmsStatus', displayName: 'Status', kind: 'Choice', choices: QMS_STATUS_CHOICES, defaultValue: 'draft', inView: true, indexed: true },
      { id: '5b113ecf-b76f-41f4-9ce8-ff4499fc4428', name: 'QmsVersion', displayName: 'Version', kind: 'Text' },
      { id: '25837340-136c-4c7e-99a5-e9a16b8674de', name: 'QmsValidFrom', displayName: 'Gültig ab', kind: 'DateTime' },
      { id: '8d3a0e2b-af76-4c5d-b601-9aaf443f0e9c', name: 'QmsNextReview', displayName: 'Nächste Überprüfung', kind: 'DateTime', inView: true, indexed: true },
      { id: '7d4868ef-805f-478f-88e1-89309d22e73b', name: 'QmsInput', displayName: 'Input', kind: 'Note' },
      { id: 'add122dd-d5fb-47e5-b24c-8239aa34d5fa', name: 'QmsOutput', displayName: 'Output', kind: 'Note' },
      { id: 'ce7b4860-776a-4c16-931c-6409cab1588c', name: 'QmsKpi', displayName: 'Kennzahlen', kind: 'Note' },
      { id: 'a65cbf89-18f7-4281-b586-e18f8bd929a2', name: 'QmsNormReference', displayName: 'Normbezug', kind: 'Text',
        description: 'z. B. ISO 9001:2015 Kap. 8.2' },
      F('QmsReviewInterval', 'Prüfintervall (Monate)', 'Number', { defaultValue: '12', description: 'Nach jeder Freigabe wird die nächste Überprüfung um dieses Intervall verschoben.' }),
      F('QmsApprovedBy', 'Freigegeben von', 'User'),
      F('QmsApprovedOn', 'Freigegeben am', 'DateTime'),
      F('QmsResources', 'Ressourcen', 'Note', { description: 'Turtle «Womit?»: Systeme, Werkzeuge, Infrastruktur – eine Angabe pro Zeile.' }),
      F('QmsSipocSuppliers', 'Lieferanten (SIPOC)', 'Note', { description: 'Wer liefert die Inputs? Eine Angabe pro Zeile.' }),
      F('QmsSipocCustomers', 'Kunden (SIPOC)', 'Note', { description: 'Wer erhält die Outputs? Eine Angabe pro Zeile.' }),
      F('QmsConsultedRoles', 'Mitwirkende Rollen', 'LookupMulti', { lookupList: 'roles', description: 'RACI «C» – werden vor Entscheiden konsultiert.' }),
      F('QmsInformedRoles', 'Zu informierende Rollen', 'LookupMulti', { lookupList: 'roles', description: 'RACI «I» – werden über Ergebnisse informiert.' })
    ]
  },
  {
    key: 'documents',
    url: 'QmsProzessdokumente',
    title: 'QMS Prozessdokumente',
    description: 'Prozessdiagramme (BPMN als SVG) und Prozessdokumente mit Freigabe.',
    template: 101,
    enableApproval: true,
    fields: [
      { id: '22edb6b4-996f-40ff-b521-f282c38d8b7e', name: 'QmsDocProcess', displayName: 'Prozess', kind: 'Lookup', lookupList: 'processes', required: true, inView: true, indexed: true },
      { id: '0bb858b2-6788-455b-b663-ff895ee28575', name: 'QmsDocType', displayName: 'Dokumenttyp', kind: 'Choice', choices: QMS_DOCTYPE_CHOICES, defaultValue: 'Dokumentation', required: true, inView: true },
      { id: 'cb82743e-e546-47db-8f50-14314fbf2582', name: 'QmsDocRole', displayName: 'Rolle', kind: 'Lookup', lookupList: 'roles', required: true, inView: true },
      F('QmsDocOwner', 'Dokumentverantwortliche/r', 'User', { inView: true }),
      F('QmsNextReview', 'Nächste Überprüfung', 'DateTime', { inView: true, indexed: true }),
      F('QmsReviewInterval', 'Prüfintervall (Monate)', 'Number', { defaultValue: '12' }),
      F('QmsRequiresAck', 'Lesebestätigung erforderlich', 'Boolean', { inView: true }),
      F('QmsDocNumber', 'Dokumentnummer', 'Text', { inView: true, description: 'Wird beim Einreichen zur Freigabe automatisch vergeben.' }),
      F('QmsDocNorm', 'Normbezug', 'Text', { description: 'z. B. ISO 9001:2015 Kap. 7.5; ISO 27001 A.5.37' })
    ]
  },
  {
    key: 'kpis', url: 'QmsKennzahlen', title: 'QMS Kennzahlen', template: 100,
    description: 'Qualitätsziele und Kennzahlen mit Soll-Ist-Vergleich je Prozess (ISO 9001 Kap. 6.2, 9.1).',
    fields: [
      F('QmsKpiProcess', 'Prozess', 'Lookup', { lookupList: 'processes', inView: true }),
      F('QmsKpiTarget', 'Zielwert', 'Number', { inView: true }),
      F('QmsKpiActual', 'Istwert', 'Number', { inView: true }),
      F('QmsKpiUnit', 'Einheit', 'Text', { inView: true, description: 'z. B. %, Stunden, Anzahl' }),
      F('QmsKpiDirection', 'Zielrichtung', 'Choice', { choices: KPI_DIRECTIONS, defaultValue: 'Höher ist besser' }),
      F('QmsKpiFrequency', 'Erhebung', 'Choice', { choices: KPI_FREQUENCIES, defaultValue: 'Monatlich', inView: true }),
      F('QmsKpiMeasuredOn', 'Gemessen am', 'DateTime', { inView: true }),
      F('QmsOwner', 'Verantwortlich', 'User', { inView: true }),
      F('QmsKpiNote', 'Bemerkung', 'Note')
    ]
  },

  // --- Workflow ---------------------------------------------------------------
  {
    key: 'approvals', url: 'QmsFreigaben', title: 'QMS Freigaben', template: 100, area: 'workflow',
    description: 'Protokoll aller Freigabeanträge und Entscheide (Vier-Augen-Prinzip, Nachweis Dokumentenlenkung).',
    fields: [
      F('QmsApprovalTarget', 'Objekt', 'Choice', { choices: APPROVAL_TARGETS, inView: true }),
      F('QmsApprovalItemId', 'Element-ID', 'Number', { inView: true, indexed: true }),
      F('QmsApprovalItemUrl', 'Link', 'Text'),
      F('QmsApprovalVersion', 'Version', 'Text', { inView: true }),
      F('QmsApprovalStatus', 'Status', 'Choice', { choices: APPROVAL_STATUS, defaultValue: 'pending', inView: true, indexed: true }),
      F('QmsApprovalStage', 'Stufe', 'Choice', { choices: APPROVAL_STAGES, defaultValue: 'approval', inView: true }),
      F('QmsApprovalRequester', 'Beantragt von', 'User', { inView: true }),
      F('QmsApprovalApprovers', 'Genehmigende', 'UserMulti', { inView: true }),
      F('QmsApprovalRequestComment', 'Antrag', 'Note'),
      F('QmsApprovalDecidedBy', 'Entschieden von', 'User', { inView: true }),
      F('QmsApprovalDecidedOn', 'Entschieden am', 'DateTime', { inView: true }),
      F('QmsApprovalComment', 'Begründung', 'Note')
    ]
  },
  {
    key: 'acks', url: 'QmsLesebestaetigungen', title: 'QMS Lesebestätigungen', template: 100, area: 'workflow',
    description: 'Bestätigungen, dass Mitarbeitende ein Dokument in einer bestimmten Version gelesen haben.',
    fields: [
      F('QmsAckDocId', 'Dokument-ID', 'Number', { inView: true, indexed: true }),
      F('QmsAckVersion', 'Version', 'Text', { inView: true }),
      F('QmsAckUser', 'Person', 'User', { inView: true, indexed: true }),
      F('QmsAckDate', 'Bestätigt am', 'DateTime', { inView: true })
    ]
  },

  // --- ISMS-Register -----------------------------------------------------------
  {
    key: 'assets', url: 'QmsInformationswerte', title: 'QMS Informationswerte', template: 100, area: 'isms',
    description: 'Inventar der Informationen und zugehörigen Werte mit Klassifizierung (ISO 27001 A.5.9, A.5.12).',
    fields: [
      F('QmsAssetType', 'Typ', 'Choice', { choices: ['Information', 'Software', 'Hardware', 'Dienst', 'Person', 'Standort'], inView: true }),
      F('QmsAssetDescription', 'Beschreibung', 'Note'),
      F('QmsOwner', 'Verantwortlich', 'User', { inView: true }),
      F('QmsClassification', 'Klassifizierung', 'Choice', { choices: ['Öffentlich', 'Intern', 'Vertraulich', 'Streng vertraulich'], defaultValue: 'Intern', inView: true }),
      F('QmsConfidentiality', 'Vertraulichkeit', 'Choice', { choices: LOW_MID_HIGH, inView: true }),
      F('QmsIntegrity', 'Integrität', 'Choice', { choices: LOW_MID_HIGH, inView: true }),
      F('QmsAvailability', 'Verfügbarkeit', 'Choice', { choices: LOW_MID_HIGH, inView: true }),
      F('QmsLocation', 'Ablageort / System', 'Text')
    ]
  },
  {
    key: 'risks', url: 'QmsRisiken', title: 'QMS Risiken', template: 100, area: 'isms',
    description: 'Risikoregister mit Bewertung, Behandlung und Restrisiko (ISO 27001 Kap. 6.1.2, 6.1.3, 8.2, 8.3).',
    fields: [
      F('QmsRiskType', 'Art', 'Choice', { choices: ['Risiko', 'Chance'], defaultValue: 'Risiko', inView: true }),
      F('QmsRiskDescription', 'Beschreibung', 'Note'),
      F('QmsRiskAsset', 'Informationswert', 'Lookup', { lookupList: 'assets', inView: true }),
      F('QmsRiskProcess', 'Prozess', 'Lookup', { lookupList: 'processes', inView: true }),
      F('QmsRiskThreat', 'Bedrohung / Schwachstelle', 'Note'),
      F('QmsLikelihood', 'Eintrittswahrscheinlichkeit (1–5)', 'Number', { inView: true }),
      F('QmsImpact', 'Auswirkung (1–5)', 'Number', { inView: true }),
      F('QmsTreatment', 'Behandlung', 'Choice', { choices: ['Reduzieren', 'Akzeptieren', 'Vermeiden', 'Übertragen'], inView: true }),
      F('QmsControls', 'Massnahmen (Anhang A)', 'Text', { description: 'z. B. A.5.15, A.8.13' }),
      F('QmsResidualLikelihood', 'Rest-Wahrscheinlichkeit (1–5)', 'Number'),
      F('QmsResidualImpact', 'Rest-Auswirkung (1–5)', 'Number'),
      F('QmsOwner', 'Risikoeigner/in', 'User', { inView: true }),
      F('QmsRegisterStatus', 'Status', 'Choice', { choices: ['Offen', 'In Behandlung', 'Behandelt', 'Akzeptiert'], defaultValue: 'Offen', inView: true }),
      F('QmsNextReview', 'Nächste Überprüfung', 'DateTime', { inView: true })
    ]
  },
  {
    key: 'soa', url: 'QmsAnwendbarkeit', title: 'QMS Anwendbarkeitserklärung', template: 100, area: 'isms',
    description: 'Erklärung zur Anwendbarkeit (SoA) der Massnahmen aus ISO/IEC 27001:2022 Anhang A.',
    fields: [
      F('QmsControlId', 'Massnahme', 'Text', { inView: true }),
      F('QmsControlTheme', 'Thema', 'Choice', { choices: SOA_THEMES, inView: true }),
      F('QmsApplicable', 'Anwendbar', 'Choice', { choices: ['Ja', 'Nein'], defaultValue: 'Ja', inView: true }),
      F('QmsJustification', 'Begründung', 'Note', { inView: true }),
      F('QmsImplementation', 'Umsetzung', 'Choice', { choices: SOA_IMPLEMENTATION, defaultValue: 'Nicht umgesetzt', inView: true }),
      F('QmsOwner', 'Verantwortlich', 'User', { inView: true }),
      F('QmsEvidence', 'Nachweis / Umsetzung', 'Note'),
      F('QmsControlProcess', 'Prozess', 'Lookup', { lookupList: 'processes' })
    ]
  },
  {
    key: 'audits', url: 'QmsAudits', title: 'QMS Audits', template: 100, area: 'isms',
    description: 'Auditprogramm und Audits (ISO 27001 / 9001 Kap. 9.2).',
    fields: [
      F('QmsAuditType', 'Art', 'Choice', { choices: ['Internes Audit', 'Externes Audit', 'Zertifizierungsaudit', 'Lieferantenaudit'], inView: true }),
      F('QmsAuditDate', 'Datum', 'DateTime', { inView: true }),
      F('QmsOwner', 'Auditleitung', 'User', { inView: true }),
      F('QmsAuditProcesses', 'Auditierte Prozesse', 'LookupMulti', { lookupList: 'processes', inView: true }),
      F('QmsAuditScope', 'Umfang / Kriterien', 'Note'),
      F('QmsRegisterStatus', 'Status', 'Choice', { choices: ['Geplant', 'Durchgeführt', 'Bericht erstellt', 'Abgeschlossen'], defaultValue: 'Geplant', inView: true }),
      F('QmsAuditResult', 'Ergebnis', 'Note')
    ]
  },
  {
    key: 'actions', url: 'QmsMassnahmen', title: 'QMS Massnahmen', template: 100, area: 'isms',
    description: 'Abweichungen, Korrektur- und Verbesserungsmassnahmen mit Wirksamkeitsprüfung (Kap. 10.1, 10.2).',
    fields: [
      F('QmsActionSource', 'Quelle', 'Choice', { choices: ['Audit', 'Sicherheitsvorfall', 'Reklamation', 'Risiko', 'Management-Review', 'Verbesserungsvorschlag', 'Sonstiges'], inView: true }),
      F('QmsActionType', 'Art', 'Choice', { choices: ['Korrektur', 'Korrekturmassnahme', 'Verbesserung'], inView: true }),
      F('QmsActionDescription', 'Beschreibung', 'Note'),
      F('QmsActionCause', 'Ursache', 'Note'),
      F('QmsOwner', 'Verantwortlich', 'User', { inView: true }),
      F('QmsDueDate', 'Termin', 'DateTime', { inView: true }),
      F('QmsRegisterStatus', 'Status', 'Choice', { choices: ['Offen', 'In Arbeit', 'Umgesetzt', 'Wirksam', 'Unwirksam'], defaultValue: 'Offen', inView: true }),
      F('QmsEffectiveness', 'Wirksamkeitsprüfung', 'Note'),
      F('QmsActionProcess', 'Prozess', 'Lookup', { lookupList: 'processes' }),
      F('QmsActionRisk', 'Risiko', 'Lookup', { lookupList: 'risks' }),
      F('QmsActionAudit', 'Audit', 'Lookup', { lookupList: 'audits' })
    ]
  },
  {
    key: 'reviews', url: 'QmsManagementReviews', title: 'QMS Management-Reviews', template: 100, area: 'isms',
    description: 'Managementbewertungen mit Eingaben, Ergebnissen und Beschlüssen (Kap. 9.3).',
    fields: [
      F('QmsReviewDate', 'Datum', 'DateTime', { inView: true }),
      F('QmsParticipants', 'Teilnehmende', 'UserMulti', { inView: true }),
      F('QmsReviewInputs', 'Eingaben', 'Note'),
      F('QmsReviewDecisions', 'Ergebnisse und Beschlüsse', 'Note', { inView: true }),
      F('QmsRegisterStatus', 'Status', 'Choice', { choices: ['Geplant', 'Durchgeführt', 'Protokoll freigegeben'], defaultValue: 'Geplant', inView: true })
    ]
  },
  {
    key: 'suppliers', url: 'QmsLieferanten', title: 'QMS Lieferanten', template: 100, area: 'isms',
    description: 'Lieferanten und Dienstleister mit Kritikalität und Bewertung (A.5.19–A.5.22, 9001 Kap. 8.4).',
    fields: [
      F('QmsSupplierService', 'Leistung', 'Text', { inView: true }),
      F('QmsCriticality', 'Kritikalität', 'Choice', { choices: LOW_MID_HIGH, inView: true }),
      F('QmsDataAccess', 'Zugriff auf Daten', 'Choice', { choices: ['Ja', 'Nein'], inView: true }),
      F('QmsCertifications', 'Zertifikate', 'Text', { inView: true }),
      F('QmsSupplierRating', 'Bewertung', 'Choice', { choices: ['A', 'B', 'C'], inView: true }),
      F('QmsOwner', 'Verantwortlich', 'User'),
      F('QmsNextReview', 'Nächste Überprüfung', 'DateTime', { inView: true })
    ]
  },
  {
    key: 'incidents', url: 'QmsSicherheitsvorfaelle', title: 'QMS Sicherheitsvorfälle', template: 100, area: 'isms',
    description: 'Informationssicherheitsereignisse und -vorfälle mit Behandlung und Erkenntnissen (A.5.24–A.5.28).',
    fields: [
      F('QmsIncidentDate', 'Festgestellt am', 'DateTime', { inView: true }),
      F('QmsSeverity', 'Schweregrad', 'Choice', { choices: ['Niedrig', 'Mittel', 'Hoch', 'Kritisch'], inView: true }),
      F('QmsIncidentCategory', 'Kategorie', 'Choice', { choices: ['Malware', 'Phishing', 'Unberechtigter Zugriff', 'Datenverlust', 'Verfügbarkeit', 'Fehlversand', 'Sonstiges'], inView: true }),
      F('QmsDataBreach', 'Personendaten betroffen', 'Choice', { choices: ['Ja', 'Nein', 'Unklar'], inView: true }),
      F('QmsIncidentDescription', 'Beschreibung', 'Note'),
      F('QmsIncidentMeasures', 'Massnahmen', 'Note'),
      F('QmsLessonsLearned', 'Erkenntnisse', 'Note'),
      F('QmsOwner', 'Bearbeitung', 'User', { inView: true }),
      F('QmsRegisterStatus', 'Status', 'Choice', { choices: ['Gemeldet', 'In Analyse', 'Behoben', 'Abgeschlossen'], defaultValue: 'Gemeldet', inView: true })
    ]
  },
  {
    key: 'legal', url: 'QmsRechtlicheAnforderungen', title: 'QMS Rechtliche Anforderungen', template: 100, area: 'isms',
    description: 'Gesetzliche, behördliche und vertragliche Anforderungen (A.5.31, A.5.34).',
    fields: [
      F('QmsLegalSource', 'Quelle', 'Text', { inView: true }),
      F('QmsLegalType', 'Art', 'Choice', { choices: ['Gesetz', 'Verordnung', 'Vertrag', 'Norm', 'Interne Vorgabe'], inView: true }),
      F('QmsLegalRequirement', 'Anforderung', 'Note'),
      F('QmsOwner', 'Verantwortlich', 'User', { inView: true }),
      F('QmsRegisterStatus', 'Erfüllung', 'Choice', { choices: ['Erfüllt', 'Teilweise erfüllt', 'Offen'], defaultValue: 'Offen', inView: true }),
      F('QmsNextReview', 'Nächste Überprüfung', 'DateTime', { inView: true })
    ]
  },
  {
    key: 'trainings', url: 'QmsSchulungen', title: 'QMS Schulungen', template: 100, area: 'isms',
    description: 'Schulungen und Sensibilisierung mit Teilnahmenachweis (Kap. 7.2, 7.3, A.6.3).',
    fields: [
      F('QmsTrainingTopic', 'Thema', 'Choice', { choices: ['Informationssicherheit', 'Datenschutz', 'Fachschulung', 'Einführung', 'Notfallübung'], inView: true }),
      F('QmsTrainingDate', 'Datum', 'DateTime', { inView: true }),
      F('QmsParticipants', 'Teilnehmende', 'UserMulti', { inView: true }),
      F('QmsOwner', 'Durchgeführt von', 'User'),
      F('QmsEvidence', 'Nachweis / Inhalte', 'Note'),
      F('QmsNextReview', 'Nächste Durchführung', 'DateTime', { inView: true })
    ]
  }
];

QMS_LISTS.forEach(list => list.fields.forEach(field => {
  if (!field.id) {
    field.id = stableGuid(`${list.key}:${field.name}`);
  }
}));

export function getListDef(key: QmsListKey): IQmsListDef {
  const def: IQmsListDef | undefined = QMS_LISTS.filter(l => l.key === key)[0];
  if (!def) {
    throw new Error(`Unbekannte QMS-Liste: ${key}`);
  }
  return def;
}

/** Server-relative URL einer QMS-Liste innerhalb des Webs. */
export function getListUrl(webServerRelativeUrl: string, key: QmsListKey): string {
  const def: IQmsListDef = getListDef(key);
  const base: string = webServerRelativeUrl.replace(/\/$/, '');
  return def.template === 101 ? `${base}/${def.url}` : `${base}/Lists/${def.url}`;
}
