/**
 * Statuswerte des Workflows als feste, sprachneutrale Codes.
 *
 * Gespeichert werden ab v3 nur noch die Codes. Ältere Installationen enthalten noch deutsche
 * Anzeigetexte («Freigegeben», «Ausstehend» …) – die werden beim Lesen toleriert und von
 * «QMS einrichten» auf Codes umgestellt. Anzeigen erfolgt ausschliesslich über die Sprachdateien.
 *
 * Dieses Modul ist bewusst frei von SPFx-Abhängigkeiten: Das Backend (Azure Function) nutzt es mit.
 */

export type ProcessStatusCode = 'draft' | 'review' | 'approved' | 'archived';
export type ApprovalStatusCode = 'pending' | 'approved' | 'rejected' | 'withdrawn';
export type ApprovalTargetCode = 'process' | 'document';
/** Stufe eines Antrags: «review» = Prüfung (Stufe 1 bei zweistufiger Freigabe), «approval» = Freigabe. */
export type ApprovalStageCode = 'review' | 'approval';

export const PROCESS_STATUS_CODES: ProcessStatusCode[] = ['draft', 'review', 'approved', 'archived'];
export const APPROVAL_STATUS_CODES: ApprovalStatusCode[] = ['pending', 'approved', 'rejected', 'withdrawn'];
export const APPROVAL_TARGET_CODES: ApprovalTargetCode[] = ['process', 'document'];
export const APPROVAL_STAGE_CODES: ApprovalStageCode[] = ['approval', 'review'];

/** Werte älterer Installationen (bis v2.x) → Code. */
export const LEGACY_PROCESS_STATUS: Record<string, ProcessStatusCode> = {
  'Entwurf': 'draft', 'In Prüfung': 'review', 'Freigegeben': 'approved', 'Archiviert': 'archived'
};
export const LEGACY_APPROVAL_STATUS: Record<string, ApprovalStatusCode> = {
  'Ausstehend': 'pending', 'Genehmigt': 'approved', 'Abgelehnt': 'rejected', 'Zurückgezogen': 'withdrawn'
};
export const LEGACY_APPROVAL_TARGET: Record<string, ApprovalTargetCode> = {
  'Prozess': 'process', 'Dokument': 'document'
};
export const LEGACY_APPROVAL_STAGE: Record<string, ApprovalStageCode> = {
  'Freigabe': 'approval', 'Prüfung': 'review'
};

function parse<T extends string>(value: unknown, codes: T[], legacy: Record<string, T>): T | undefined {
  if (typeof value !== 'string' || !value) {
    return undefined;
  }
  const trimmed: string = value.trim();
  const lower: string = trimmed.toLowerCase();
  for (const code of codes) {
    if (code === lower) {
      return code;
    }
  }
  return Object.prototype.hasOwnProperty.call(legacy, trimmed) ? legacy[trimmed] : undefined;
}

export function parseProcessStatus(value: unknown): ProcessStatusCode | undefined {
  return parse(value, PROCESS_STATUS_CODES, LEGACY_PROCESS_STATUS);
}

export function parseApprovalStatus(value: unknown): ApprovalStatusCode | undefined {
  return parse(value, APPROVAL_STATUS_CODES, LEGACY_APPROVAL_STATUS);
}

export function parseApprovalTarget(value: unknown): ApprovalTargetCode | undefined {
  return parse(value, APPROVAL_TARGET_CODES, LEGACY_APPROVAL_TARGET);
}

/** Stufe; ohne Wert (Anträge vor v2.4 oder ohne Spalte) gilt «approval». */
export function parseApprovalStage(value: unknown): ApprovalStageCode {
  return parse(value, APPROVAL_STAGE_CODES, LEGACY_APPROVAL_STAGE) || 'approval';
}

/** Wahr, wenn ein gespeicherter Wert noch im alten Format vorliegt (für die Migration). */
export function isLegacyValue(value: unknown): boolean {
  return typeof value === 'string' && (
    Object.prototype.hasOwnProperty.call(LEGACY_PROCESS_STATUS, value) ||
    Object.prototype.hasOwnProperty.call(LEGACY_APPROVAL_STATUS, value) ||
    Object.prototype.hasOwnProperty.call(LEGACY_APPROVAL_TARGET, value) ||
    Object.prototype.hasOwnProperty.call(LEGACY_APPROVAL_STAGE, value));
}
