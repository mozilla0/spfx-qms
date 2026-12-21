/**
 * Plausibilitätsprüfung «Freigabestatus ↔ Freigabeprotokoll».
 *
 * SharePoint kennt keine Berechtigungen pro Spalte: Wer Prozesse bearbeiten darf, kann den
 * Status technisch auch direkt auf «Freigegeben» setzen. Im Backend-Modus ist das Protokoll
 * für Benutzer schreibgeschützt – damit lässt sich jeder freigegebene Stand gegen einen
 * Protokolleintrag prüfen. Abweichungen zeigt das Cockpit und der Audit-Export.
 */
import { ApprovalStageCode, ApprovalStatusCode, ApprovalTargetCode, ProcessStatusCode } from './status';

export interface IIntegrityApproval {
  id: number;
  target?: ApprovalTargetCode;
  itemId: number;
  status?: ApprovalStatusCode;
  version?: string;
  /** Prüfungen (Stufe 1) sind keine Freigaben und zählen hier nicht. */
  stage?: ApprovalStageCode;
}

export interface IIntegrityProcess {
  id: number;
  title: string;
  status?: ProcessStatusCode;
  version?: string;
}

export interface IIntegrityDocument {
  id: number;
  title: string;
  /** Hauptversion durch Inhaltsgenehmigung freigegeben. */
  released: boolean;
}

export type IntegrityIssueKind = 'noApproval' | 'latestNotApproved' | 'versionChanged';

export interface IIntegrityIssue {
  target: ApprovalTargetCode;
  itemId: number;
  title: string;
  kind: IntegrityIssueKind;
  /** Version laut Protokoll bzw. aktuell (bei versionChanged). */
  approvedVersion?: string;
  currentVersion?: string;
}

/** Letzter Protokolleintrag je Objekt (höchste ID = jüngster Antrag). */
function latestByItem(approvals: IIntegrityApproval[], target: ApprovalTargetCode): Map<number, IIntegrityApproval> {
  const map: Map<number, IIntegrityApproval> = new Map<number, IIntegrityApproval>();
  approvals.filter(a => a.target === target).forEach(a => {
    const current: IIntegrityApproval | undefined = map.get(a.itemId);
    if (!current || a.id > current.id) {
      map.set(a.itemId, a);
    }
  });
  return map;
}

/**
 * Letzter abgeschlossener Entscheid der Stufe «Freigabe». Offene und zurückgezogene Anträge ändern den freigegebenen
 * Stand nicht; eine abgelehnte Prüfung (Stufe 1) setzt den Stand dagegen wie eine abgelehnte Freigabe zurück.
 */
function latestDecided(approvals: IIntegrityApproval[], target: ApprovalTargetCode): Map<number, IIntegrityApproval> {
  return latestByItem(approvals.filter(a =>
    (a.status === 'approved' && a.stage !== 'review') || a.status === 'rejected'), target);
}

export function findIntegrityIssues(
  processes: IIntegrityProcess[],
  documents: IIntegrityDocument[],
  approvals: IIntegrityApproval[]
): IIntegrityIssue[] {
  const issues: IIntegrityIssue[] = [];
  const all: Map<number, IIntegrityApproval> = latestByItem(approvals, 'process');
  const decidedProcesses: Map<number, IIntegrityApproval> = latestDecided(approvals, 'process');
  processes.filter(p => p.status === 'approved').forEach(p => {
    const decided: IIntegrityApproval | undefined = decidedProcesses.get(p.id);
    if (!decided) {
      issues.push({ target: 'process', itemId: p.id, title: p.title, kind: all.has(p.id) ? 'latestNotApproved' : 'noApproval' });
    } else if (decided.status !== 'approved') {
      issues.push({ target: 'process', itemId: p.id, title: p.title, kind: 'latestNotApproved' });
    } else if (decided.version && p.version && decided.version.trim() !== p.version.trim()) {
      issues.push({ target: 'process', itemId: p.id, title: p.title, kind: 'versionChanged',
        approvedVersion: decided.version, currentVersion: p.version });
    }
  });

  const decidedDocs: Map<number, IIntegrityApproval> = latestDecided(approvals, 'document');
  documents.filter(d => d.released).forEach(d => {
    const decided: IIntegrityApproval | undefined = decidedDocs.get(d.id);
    if (!decided) {
      issues.push({ target: 'document', itemId: d.id, title: d.title, kind: 'noApproval' });
    } else if (decided.status !== 'approved') {
      issues.push({ target: 'document', itemId: d.id, title: d.title, kind: 'latestNotApproved' });
    }
  });
  return issues;
}
