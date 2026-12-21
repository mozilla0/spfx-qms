/** Fachliche Modelle des QMS. Alle Daten stammen direkt aus den SharePoint-Listen (REST), nicht aus dem Suchindex. */
import { ApprovalStageCode, ApprovalStatusCode, ApprovalTargetCode, ProcessStatusCode } from './core/status';

export interface IQmsPerson {
  id: number;
  title: string;
  email?: string;
}

export interface IQmsLookup {
  id: number;
  title: string;
}

/** Prozesskategorie (Führung / Kern / Unterstützung) – aus Managed Metadata oder Auswahlspalte. */
export interface IQmsCategory {
  /** TermGuid (Managed Metadata) oder Auswahlwert (Choice-Modus). */
  key: string;
  label: string;
  order: number;
  /** «core» = Wertschöpfungskette (horizontaler Pfeil), sonst normale Bandanzeige. */
  style: 'core' | 'default';
}

export interface IQmsRole {
  id: number;
  title: string;
  description?: string;
  owners: IQmsPerson[];
}

export interface IQmsProcessGroup {
  id: number;
  title: string;
  description?: string;
  order: number;
  categoryKey?: string;
  role?: IQmsLookup;
}

/** Prozessstatus als Code (Anzeige über die Sprachdateien). */
export type QmsStatus = ProcessStatusCode;

export interface IQmsProcess {
  id: number;
  title: string;
  key?: string;
  description?: string;
  group?: IQmsLookup;
  parent?: IQmsLookup;
  role?: IQmsLookup;
  owner?: IQmsPerson;
  order: number;
  status?: QmsStatus;
  version?: string;
  validFrom?: Date;
  nextReview?: Date;
  input?: string;
  output?: string;
  kpi?: string;
  normReference?: string;
  modified?: Date;
  reviewInterval?: number;
  approvedBy?: IQmsPerson;
  approvedOn?: Date;
  resources?: string;
  sipocSuppliers?: string;
  sipocCustomers?: string;
  consultedRoles?: IQmsLookup[];
  informedRoles?: IQmsLookup[];
}

export enum QmsModerationStatus {
  Approved = 0,
  Denied = 1,
  Pending = 2,
  Draft = 3,
  Scheduled = 4
}

export interface IQmsDocument {
  id: number;
  name: string;
  title?: string;
  serverRelativeUrl: string;
  /** Eindeutige ID der Datei (für die SharePoint-Vorschau). */
  uniqueId?: string;
  extension: string;
  docType?: string;
  process?: IQmsLookup;
  role?: IQmsLookup;
  modified?: Date;
  editor?: string;
  moderationStatus?: QmsModerationStatus;
  uiVersion?: string;
  owner?: IQmsPerson;
  nextReview?: Date;
  reviewInterval?: number;
  requiresAck?: boolean;
  checkedOutBy?: IQmsPerson;
  docNumber?: string;
  normReference?: string;
}

export interface IQmsLandscape {
  categories: IQmsCategory[];
  groups: IQmsProcessGroup[];
  processes: IQmsProcess[];
}

export interface IQmsCurrentUser extends IQmsPerson {
  loginName: string;
}

export type QmsApprovalStatus = ApprovalStatusCode;
export type QmsApprovalTarget = ApprovalTargetCode;

export interface IQmsApproval {
  id: number;
  title: string;
  /** undefined = unbekannter Wert in der Liste (wird ignoriert). */
  target?: QmsApprovalTarget;
  itemId: number;
  itemUrl?: string;
  version?: string;
  status?: QmsApprovalStatus;
  requester?: IQmsPerson;
  approvers: IQmsPerson[];
  requestComment?: string;
  decidedBy?: IQmsPerson;
  decidedOn?: Date;
  comment?: string;
  created?: Date;
  /** «review» = Prüfung (Stufe 1 bei zweistufiger Freigabe), «approval» = Freigabe. */
  stage?: ApprovalStageCode;
}

export interface IQmsAck {
  id: number;
  docId: number;
  version: string;
  user?: IQmsPerson;
  date?: Date;
}

/** Fälliges Element für «Meine Aufgaben» und das Cockpit. */
export interface IQmsDueItem {
  kind: 'review' | 'approval' | 'ack' | 'action';
  list: string;
  title: string;
  url: string;
  due?: Date;
  owner?: IQmsPerson;
  meta?: string;
  overdue: boolean;
}
