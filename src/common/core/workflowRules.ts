/**
 * Regeln des Freigabe-Workflows (Vier-Augen-Prinzip, Dokumentenlenkung ISO 9001 / ISO 27001 Kap. 7.5).
 *
 * Die Regeln gelten identisch im Browser (einfacher Modus) und im Backend (Azure Function).
 * Verbindlich sind sie nur im Backend: Dort laufen sie mit App-Berechtigungen, und die
 * Benutzer haben auf Protokoll und Status keine Schreibrechte.
 *
 * Fehler werden als Codes geliefert; die Texte stehen in den Sprachdateien (SPFx) bzw.
 * werden vom Backend als Code an den Client zurückgegeben.
 */
import { ApprovalStageCode, ApprovalStatusCode } from './status';

export type QmsWorkflowErrorCode =
  | 'alreadyPending'
  | 'checkedOut'
  | 'noApprovers'
  | 'noFinalApprovers'
  | 'notPending'
  | 'ownRequest'
  | 'notApprover'
  | 'commentRequired'
  | 'notRequester'
  | 'noEditPermission'
  | 'notFound'
  | 'notReleased'
  | 'ackNotRequired'
  | 'moderationFailed'
  | 'conflict'
  | 'unauthorized'
  | 'forbidden'
  | 'invalidRequest'
  | 'backendUnavailable'
  | 'internal';

export interface IQmsWorkflowError extends Error {
  code: QmsWorkflowErrorCode;
  params: Record<string, string>;
}

/** Fehler mit Code (kein Klassen-Erben von Error: das SPFx-Build zielt auf ES5). */
export function workflowError(code: QmsWorkflowErrorCode, params?: Record<string, string>, message?: string): IQmsWorkflowError {
  const error: IQmsWorkflowError = new Error(message || code) as IQmsWorkflowError;
  error.name = 'QmsWorkflowError';
  error.code = code;
  error.params = params || {};
  return error;
}

export function isWorkflowError(value: unknown): value is IQmsWorkflowError {
  return !!value && typeof value === 'object' && (value as IQmsWorkflowError).name === 'QmsWorkflowError' &&
    typeof (value as IQmsWorkflowError).code === 'string';
}

export const DEFAULT_INTERVAL_MONTHS: number = 12;

export interface IRequestCheck {
  /** Zweistufige Freigabe (Einstellung «approvalStages» = 2). */
  twoStage?: boolean;
  /** Prüfende Person für Stufe 1: Prozesseigner bzw. Dokumentverantwortliche/r. */
  reviewerId?: number;
  /** Für das Objekt läuft bereits ein Antrag. */
  hasPending: boolean;
  /** Anzeigename, falls das Dokument ausgecheckt ist. */
  checkedOutBy?: string;
  /** Darf die antragstellende Person das Objekt bearbeiten? (Backend prüft das serverseitig.) */
  canEdit: boolean;
  requesterId: number;
  /** Inhaber der verantwortlichen Rolle. */
  roleOwnerIds: number[];
}

export interface IRequestResult {
  stage: ApprovalStageCode;
  /** Personen, die diese Stufe entscheiden. */
  approverIds: number[];
}

/**
 * Prüft einen Antrag und bestimmt Stufe und Entscheidende:
 * - einstufig: Rolleninhaber ohne die antragstellende Person
 * - zweistufig: zuerst Prüfung durch Prozesseigner/Dokumentverantwortliche (falls gesetzt und nicht selbst einreichend),
 *   sonst direkt Freigabe durch die Rolleninhaber
 */
export function checkRequest(check: IRequestCheck): IRequestResult {
  if (!check.canEdit) {
    throw workflowError('noEditPermission');
  }
  if (check.hasPending) {
    throw workflowError('alreadyPending');
  }
  if (check.checkedOutBy) {
    throw workflowError('checkedOut', { name: check.checkedOutBy });
  }
  const approvers: number[] = unique(check.roleOwnerIds.filter(id => id !== check.requesterId));
  if (check.twoStage && check.reviewerId && check.reviewerId !== check.requesterId) {
    return { stage: 'review', approverIds: [check.reviewerId] };
  }
  if (approvers.length === 0) {
    throw workflowError('noApprovers');
  }
  return { stage: 'approval', approverIds: approvers };
}

/**
 * Stufe 1 bestanden: Genehmigende für die Freigabe – Rolleninhaber, die weder eingereicht noch geprüft haben
 * (sonst wäre es kein Vier-Augen-Prinzip mehr).
 */
export function forwardApprovers(roleOwnerIds: number[], requesterId: number | undefined, reviewerId: number): number[] {
  const approvers: number[] = unique(roleOwnerIds.filter(id => id !== requesterId && id !== reviewerId));
  if (approvers.length === 0) {
    throw workflowError('noFinalApprovers');
  }
  return approvers;
}

export interface IDecisionCheck {
  status?: ApprovalStatusCode;
  requesterId?: number;
  /** Beim Antrag festgehaltene Genehmigende. */
  approverIds: number[];
  /**
   * Personen, die diese Stufe heute entscheiden dürften: Rolleninhaber (Freigabe) bzw. aktueller
   * Prozesseigner/Dokumentverantwortliche (Prüfung). Wer die Rolle abgegeben hat, darf nicht mehr entscheiden.
   */
  currentRoleOwnerIds?: number[];
  meId: number;
  approve: boolean;
  comment: string;
}

export function checkDecision(check: IDecisionCheck): void {
  if (check.status !== 'pending') {
    throw workflowError('notPending');
  }
  if (check.requesterId !== undefined && check.requesterId === check.meId) {
    throw workflowError('ownRequest');
  }
  if (check.approverIds.indexOf(check.meId) < 0) {
    throw workflowError('notApprover');
  }
  if (check.currentRoleOwnerIds && check.currentRoleOwnerIds.indexOf(check.meId) < 0) {
    throw workflowError('notApprover');
  }
  if (!check.approve && !(check.comment || '').trim()) {
    throw workflowError('commentRequired');
  }
}

export function checkWithdraw(check: { status?: ApprovalStatusCode; requesterId?: number; meId: number }): void {
  if (check.status !== 'pending') {
    throw workflowError('notPending');
  }
  if (check.requesterId === undefined || check.requesterId !== check.meId) {
    throw workflowError('notRequester');
  }
}

/** Hauptversion für Lesebestätigungen («2.3» → «2.0»). */
export function majorVersion(version?: string): string {
  const major: number = parseInt(version || '1', 10);
  return `${isNaN(major) || major < 1 ? 1 : major}.0`;
}

export function addMonths(date: Date, months: number): Date {
  const d: Date = new Date(date.getTime());
  d.setMonth(d.getMonth() + months);
  return d;
}

/**
 * Datum im Regionalformat der Site (für ValidateUpdateListItem).
 * format: 0 = MDY, 1 = DMY, 2 = YMD (SP.RegionalSettings.DateFormat).
 */
export function regionalDateString(date: Date, format: number, separator: string): string {
  const d: string = String(date.getDate());
  const m: string = String(date.getMonth() + 1);
  const y: string = String(date.getFullYear());
  const parts: string[] = format === 0 ? [m, d, y] : format === 2 ? [y, m, d] : [d, m, y];
  return parts.join(separator || '.');
}

function unique(values: number[]): number[] {
  return values.filter((v, i, a) => a.indexOf(v) === i);
}
