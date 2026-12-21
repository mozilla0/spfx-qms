/**
 * Audit-Export zum Stichtag: ZIP mit Zusammenfassung (HTML), Freigabeprotokoll, Prozessen, Dokumenten,
 * Lesebestätigungen, Plausibilitätsprüfung und allen ISMS-Registern als CSV, dazu manifest.json mit
 * SHA-256 je Datei (Nachweis, dass die Dateien nach dem Export nicht verändert wurden).
 *
 * Stichtag:
 * - Freigabeprotokoll und Lesebestätigungen werden auf den Stichtag zurückgerechnet
 *   (Einträge danach fehlen, Entscheide nach dem Stichtag gelten als «ausstehend»).
 * - Prozesse, Dokumente und Register zeigen den Stand beim Export – das steht so in der Zusammenfassung.
 *
 * Wird nur auf Knopfdruck nachgeladen (eigener Chunk «qms-audit»).
 */
import { QmsService, RawItem } from '../QmsService';
import { IQmsAck, IQmsApproval, IQmsCurrentUser, IQmsDocument, IQmsLandscape, IQmsPerson, IQmsProcess } from '../models';
import { ackStatistics, isReleased } from '../qmsTasks';
import { normalizeRows, QMS_REGISTERS, registerCsv, registerQuery } from '../registers';
import { ApprovalStatusCode } from '../core/status';
import { endOfDay, statusAsOf } from '../core/auditDates';
import { findIntegrityIssues, IIntegrityIssue } from '../core/integrity';
import { CsvValue, toCsv } from '../core/csv';
import { buildZip, IZipEntry, utf8 } from '../core/zip';
import { approvalStatusLabel, approvalTargetLabel, formatDate, moderationInfo, processStatusLabel } from '../ui/components';
import { integrityLabel } from './integrityLabel';
import * as strings from 'QmsStrings';

export interface IAuditExportOptions {
  asOf: Date;
  processPageUrl: string;
}

export interface IAuditExportResult {
  blob: Blob;
  fileName: string;
  files: number;
  issues: number;
}

type Progress = (message: string) => void;

function cols(list: string): string[] {
  return list.split(';');
}

function person(p?: IQmsPerson): string {
  return p ? (p.email ? `${p.title} <${p.email}>` : p.title) : '';
}

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function safeName(value: string): string {
  return value.replace(/[^\w\-äöüÄÖÜ ]+/g, '').replace(/\s+/g, '-');
}

async function sha256(data: Uint8Array): Promise<string> {
  const buffer: ArrayBuffer = await window.crypto.subtle.digest('SHA-256', data);
  const bytes: Uint8Array = new Uint8Array(buffer);
  let hex: string = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += ('0' + bytes[i].toString(16)).slice(-2);
  }
  return hex;
}

export async function buildAuditExport(svc: QmsService, options: IAuditExportOptions, progress: Progress): Promise<IAuditExportResult> {
  const asOf: Date = endOfDay(options.asOf);
  const exportedAt: Date = new Date();
  const files: { name: string; text: string }[] = [];

  progress(strings.AuditProgressLoad);
  const [me, landscape, documents, approvals, acks, audience, backend] = await Promise.all([
    svc.getCurrentUser(),
    svc.getLandscape(true),
    svc.getAllDocuments(true),
    svc.getApprovals(true),
    svc.getAcks(true).catch(() => [] as IQmsAck[]),
    svc.getAudience().catch(() => [] as IQmsPerson[]),
    svc.hasBackend()
  ]) as [IQmsCurrentUser, IQmsLandscape, IQmsDocument[], IQmsApproval[], IQmsAck[], IQmsPerson[], boolean];

  // 1. Freigabeprotokoll (Stand Stichtag)
  const approvalsAsOf: IQmsApproval[] = approvals.filter(a => !a.created || a.created.getTime() <= asOf.getTime());
  files.push({
    name: strings.AuditFileApprovals,
    text: toCsv(cols(strings.AuditColsApprovals), approvalsAsOf.slice().sort((a, b) => a.id - b.id).map(a => {
      const status: ApprovalStatusCode | undefined = statusAsOf(a, asOf);
      const decided: boolean = status !== 'pending';
      return [a.id, a.title, approvalTargetLabel(a.target), a.itemId, a.version, approvalStatusLabel(status), person(a.requester),
        a.created, a.approvers.map(person).join(', '), decided ? person(a.decidedBy) : '', decided ? a.decidedOn : undefined,
        a.requestComment, decided ? a.comment : ''] as CsvValue[];
    }))
  });

  // 2. Prozesse (Stand Export)
  const groupTitle = (p: IQmsProcess): string => (p.group ? p.group.title : '');
  files.push({
    name: strings.AuditFileProcesses,
    text: toCsv(cols(strings.AuditColsProcesses), landscape.processes.map(p => [
      p.id, p.key, p.title, groupTitle(p), p.parent ? p.parent.title : '', processStatusLabel(p.status), p.version,
      person(p.owner), p.role ? p.role.title : '', person(p.approvedBy), p.approvedOn, p.validFrom, p.nextReview,
      p.nextReview && p.nextReview.getTime() < asOf.getTime() ? strings.AuditYes : '', p.normReference
    ] as CsvValue[]))
  });

  // 3. Dokumente (Stand Export)
  files.push({
    name: strings.AuditFileDocuments,
    text: toCsv(cols(strings.AuditColsDocuments), documents.map(d => {
      const moderation = moderationInfo(d.moderationStatus);
      return [d.id, d.name, d.title, d.process ? d.process.title : '', d.docType, d.uiVersion, moderation ? moderation.label : '',
        person(d.owner), d.nextReview, d.requiresAck ? strings.AuditYes : '', d.modified, d.serverRelativeUrl] as CsvValue[];
    }))
  });

  // 4. Lesebestätigungen (Stand Stichtag) – je Pflichtdokument und Person
  const acksAsOf: IQmsAck[] = acks.filter(a => !a.date || a.date.getTime() <= asOf.getTime());
  const stats = ackStatistics({ documents, acks: acksAsOf, audience });
  const ackRows: CsvValue[][] = [];
  stats.rows.forEach(row => {
    row.confirmed.forEach(p => {
      const ack: IQmsAck | undefined = acksAsOf.filter(a => a.docId === row.doc.id && a.version === row.version && a.user && a.user.id === p.id)[0];
      ackRows.push([row.doc.id, row.doc.title || row.doc.name, row.version, person(p), strings.AuditAckConfirmed, ack ? ack.date : undefined]);
    });
    row.missing.forEach(p => ackRows.push([row.doc.id, row.doc.title || row.doc.name, row.version, person(p), strings.AuditAckMissing, undefined]));
  });
  files.push({ name: strings.AuditFileAcks, text: toCsv(cols(strings.AuditColsAcks), ackRows) });

  // 5. Plausibilitätsprüfung Status ↔ Protokoll
  const issues: IIntegrityIssue[] = findIntegrityIssues(
    landscape.processes.map(p => ({ id: p.id, title: p.title, status: p.status, version: p.version })),
    documents.map(d => ({ id: d.id, title: d.title || d.name, released: d.moderationStatus !== undefined && isReleased(d) })),
    approvals.map(a => ({ id: a.id, target: a.target, itemId: a.itemId, status: a.status, version: a.version, stage: a.stage })));
  files.push({
    name: strings.AuditFileIntegrity,
    text: toCsv(cols(strings.AuditColsIntegrity), issues.map(i => [approvalTargetLabel(i.target), i.itemId, i.title, integrityLabel(i)]))
  });

  // 6. ISMS-Register (Stand Export)
  let registerIndex: number = 10;
  for (const def of QMS_REGISTERS.filter(r => r.key !== 'approvals')) {
    progress(strings.AuditProgressRegister.replace('{0}', def.title));
    const q = registerQuery(def);
    try {
      const rows: RawItem[] = normalizeRows(def, await svc.getRegisterItems(def.key, q.select, q.expand, true));
      files.push({ name: `${registerIndex}_${safeName(def.title)}.csv`, text: registerCsv(def, rows) });
    } catch {
      files.push({ name: `${registerIndex}_${safeName(def.title)}.txt`, text: strings.AuditRegisterMissing });
    }
    registerIndex++;
  }

  // Zusammenfassung, Prüfsummen, ZIP
  progress(strings.AuditProgressZip);
  const encoded: { name: string; data: Uint8Array; hash: string }[] = [];
  for (const f of files) {
    const data: Uint8Array = utf8(f.text);
    encoded.push({ name: f.name, data, hash: await sha256(data) });
  }
  const pendingAsOf: number = approvalsAsOf.filter(a => statusAsOf(a, asOf) === 'pending').length;
  const summary: string = summaryHtml({
    site: svc.webAbsoluteUrl, asOf, exportedAt, exportedBy: person(me), backend,
    counts: [
      [strings.AuditCountApprovals, approvalsAsOf.length], [strings.AuditCountPending, pendingAsOf],
      [strings.AuditCountProcesses, landscape.processes.length], [strings.AuditCountDocuments, documents.length],
      [strings.AuditCountAckRate, stats.rate === undefined ? '–' : `${stats.rate} %`], [strings.AuditCountIssues, issues.length]
    ],
    issues, files: encoded.map(e => ({ name: e.name, hash: e.hash, size: e.data.length }))
  });
  const summaryData: Uint8Array = utf8(summary);
  const manifest: string = JSON.stringify({
    generator: 'qms-spfx', site: svc.webAbsoluteUrl, asOf: asOf.toISOString(), exportedAt: exportedAt.toISOString(),
    exportedBy: me.email || me.title, mode: backend ? 'backend' : 'simple',
    files: encoded.map(e => ({ name: e.name, sha256: e.hash, bytes: e.data.length }))
      .concat([{ name: strings.AuditFileSummary, sha256: await sha256(summaryData), bytes: summaryData.length }])
  }, undefined, 2);

  const entries: IZipEntry[] = [{ name: strings.AuditFileSummary, data: summaryData, date: exportedAt }]
    .concat(encoded.map(e => ({ name: e.name, data: e.data, date: exportedAt })))
    .concat([{ name: 'manifest.json', data: utf8(manifest), date: exportedAt }]);
  const zip: Uint8Array = buildZip(entries);
  const stamp: string = `${asOf.getFullYear()}-${('0' + (asOf.getMonth() + 1)).slice(-2)}-${('0' + asOf.getDate()).slice(-2)}`;
  return {
    blob: new Blob([zip], { type: 'application/zip' }),
    fileName: `${strings.AuditZipPrefix}-${stamp}.zip`,
    files: entries.length,
    issues: issues.length
  };
}

interface ISummary {
  site: string;
  asOf: Date;
  exportedAt: Date;
  exportedBy: string;
  backend: boolean;
  counts: [string, string | number][];
  issues: IIntegrityIssue[];
  files: { name: string; hash: string; size: number }[];
}

function summaryHtml(s: ISummary): string {
  const row = (cells: (string | number)[], tag: string = 'td'): string =>
    `<tr>${cells.map(c => `<${tag}>${esc(String(c))}</${tag}>`).join('')}</tr>`;
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(strings.AuditSummaryTitle) + '</title>' +
    '<style>body{font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1f2937;max-width:960px;margin:32px auto;padding:0 16px}' +
    'table{border-collapse:collapse;width:100%;margin:8px 0 24px}td,th{border:1px solid #d1d5db;padding:6px 8px;text-align:left;vertical-align:top}' +
    'th{background:#f3f4f6}code{font-size:12px;word-break:break-all}.warn{color:#b42318}.ok{color:#067647}</style></head><body>' +
    `<h1>${esc(strings.AuditSummaryTitle)}</h1>` +
    '<table>' +
    row([strings.AuditSite, s.site]) +
    row([strings.AuditAsOf, formatDate(s.asOf)]) +
    row([strings.AuditExportedAt, s.exportedAt.toLocaleString()]) +
    row([strings.AuditExportedBy, s.exportedBy]) +
    row([strings.AuditMode, s.backend ? strings.BackendActive : strings.BackendSimpleMode]) +
    '</table>' +
    (s.backend ? '' : `<p class="warn">${esc(strings.AuditSimpleModeNote)}</p>`) +
    `<h2>${esc(strings.AuditKeyFigures)}</h2><table>${s.counts.map(c => row(c)).join('')}</table>` +
    `<h2>${esc(strings.CockpitIntegrityTitle)}</h2>` +
    (s.issues.length === 0
      ? `<p class="ok">${esc(strings.AuditNoIssues)}</p>`
      : `<p>${esc(strings.CockpitIntegrityText)}</p><table>${row(cols(strings.AuditColsIntegrity), 'th')}` +
        s.issues.map(i => row([approvalTargetLabel(i.target), i.itemId, i.title, integrityLabel(i)])).join('') + '</table>') +
    `<h2>${esc(strings.AuditScope)}</h2><p>${esc(strings.AuditScopeText)}</p>` +
    `<h2>${esc(strings.AuditFiles)}</h2><table>${row(cols(strings.AuditColsFiles), 'th')}` +
    s.files.map(f => `<tr><td>${esc(f.name)}</td><td>${f.size}</td><td><code>${f.hash}</code></td></tr>`).join('') + '</table>' +
    `<p>${esc(strings.AuditHashNote)}</p></body></html>`;
}
