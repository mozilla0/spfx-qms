/**
 * Serverseitiger Freigabe-Workflow. Gleiche Regeln wie im Browser (src/common/core/workflowRules.ts),
 * aber verbindlich: das Backend schreibt mit App-Berechtigungen, Benutzer haben auf Freigabeprotokoll,
 * Lesebestätigungen und Inhaltsgenehmigung keine Schreibrechte.
 */
import { IBackendConfig } from './config';
import { Mailer, mailHtml, text } from './mail';
import { hasPermission, ISpUser, Json, odataString, PermissionKind, SharePointClient } from './sharepoint';
import {
  addMonths, checkDecision, checkRequest, checkWithdraw, DEFAULT_INTERVAL_MONTHS, forwardApprovers, IRequestResult, majorVersion,
  regionalDateString, workflowError
} from '../../src/common/core/workflowRules';
import {
  ApprovalStageCode, ApprovalTargetCode, parseApprovalStage, parseApprovalStatus, parseApprovalTarget
} from '../../src/common/core/status';
import { docNumberParts, IQmsSettings, nextDocNumber, parseSettings, QMS_SETTINGS_FILE_NAME } from '../../src/common/settings';

export interface IWorkflowContext {
  sp: SharePointClient;
  me: ISpUser;
  config: IBackendConfig;
  mailer: Mailer;
  log: (message: string) => void;
}

interface ISubject {
  target: ApprovalTargetCode;
  itemId: number;
  title: string;
  version: string;
  roleId?: number;
  fileUrl?: string;
  checkedOutBy?: string;
  reviewInterval?: number;
  url: string;
  /** Prozesseigner bzw. Dokumentverantwortliche/r – prüft bei zweistufiger Freigabe. */
  reviewerId?: number;
  /** Nur Dokumente */
  processId?: number;
  docType?: string;
  docNumber?: string;
}

const MAX_COMMENT: number = 2000;

function comment(value: unknown): string {
  return typeof value === 'string' ? value.trim().substring(0, MAX_COMMENT) : '';
}

function intOf(value: unknown): number {
  const n: number = typeof value === 'number' ? value : parseInt(String(value), 10);
  if (!Number.isInteger(n) || n <= 0) {
    throw workflowError('invalidRequest');
  }
  return n;
}

/** Link aus dem Client nur übernehmen, wenn er auf denselben Tenant zeigt. */
export function safeLink(sp: SharePointClient, candidate: unknown, fallback: string): string {
  if (typeof candidate === 'string' && candidate.length < 2000) {
    try {
      if (new URL(candidate).origin === new URL(sp.siteUrl).origin) {
        return candidate;
      }
    } catch {
      // ungültige URL
    }
  }
  return fallback;
}

async function loadSubject(ctx: IWorkflowContext, target: ApprovalTargetCode, itemId: number, clientUrl?: unknown): Promise<ISubject> {
  const { sp, config } = ctx;
  if (target === 'process') {
    const item: Json | null = await sp.getItemOptional('processes', itemId,
      ['Id', 'Title', 'QmsVersion', 'QmsRoleId', 'QmsReviewInterval', 'QmsProcessOwnerId'], []);
    if (!item) {
      throw workflowError('notFound');
    }
    return {
      target, itemId, title: item.Title, version: item.QmsVersion || '', roleId: item.QmsRoleId || undefined,
      reviewInterval: item.QmsReviewInterval || undefined, reviewerId: item.QmsProcessOwnerId || undefined,
      url: safeLink(sp, clientUrl, `${sp.siteUrl}/${config.processPage}?pid=${itemId}`)
    };
  }
  const base: string[] = ['Id', 'Title', 'FileLeafRef', 'FileRef', 'QmsDocRoleId', 'QmsReviewInterval', 'OData__UIVersionString',
    'QmsDocOwnerId', 'QmsDocProcessId', 'QmsDocType', 'CheckoutUser/Title'];
  // Spalte «Dokumentnummer» gibt es erst ab v2.4
  const doc: Json | null = await sp.getItemOptional('documents', itemId, base, ['QmsDocNumber'], ['CheckoutUser']);
  if (!doc) {
    throw workflowError('notFound');
  }
  return {
    target, itemId, title: doc.Title || doc.FileLeafRef, version: doc.OData__UIVersionString || '', roleId: doc.QmsDocRoleId || undefined,
    fileUrl: doc.FileRef, checkedOutBy: doc.CheckoutUser && doc.CheckoutUser.Title ? doc.CheckoutUser.Title : undefined,
    reviewInterval: doc.QmsReviewInterval || undefined,
    reviewerId: doc.QmsDocOwnerId || undefined, processId: doc.QmsDocProcessId || undefined,
    docType: doc.QmsDocType || undefined, docNumber: doc.QmsDocNumber || undefined,
    url: safeLink(sp, clientUrl, sp.absoluteUrl(doc.FileRef))
  };
}

async function roleOwnerIds(sp: SharePointClient, roleId?: number): Promise<number[]> {
  if (!roleId) {
    return [];
  }
  const role: Json | null = await sp.getItemOptional('roles', roleId, ['Id', 'QmsRoleOwnersId'], []);
  return role && Array.isArray(role.QmsRoleOwnersId) ? role.QmsRoleOwnersId.map(Number) : [];
}

/** Websiteweite Einstellungen (SiteAssets/qms-settings.json); ohne Datei die Standardwerte. */
export async function loadSettings(sp: SharePointClient): Promise<IQmsSettings> {
  try {
    const path: string = `${sp.webServerRelativeUrl.replace(/\/$/, '')}/SiteAssets/${QMS_SETTINGS_FILE_NAME}`;
    return parseSettings(await sp.get(`web/GetFileByServerRelativePath(decodedurl=@f)/$value?@f=${odataString(path)}`));
  } catch {
    return parseSettings({});
  }
}

/** Antrag erfassen – mit Stufe; ältere Installationen ohne Spalte «Stufe» ohne. */
async function addApproval(sp: SharePointClient, values: Json, stage: ApprovalStageCode): Promise<void> {
  try {
    await sp.addItem('approvals', { ...values, QmsApprovalStage: stage });
  } catch {
    await sp.addItem('approvals', values);
  }
}

/** Dokumentnummer nach Muster vergeben (ohne neue Version), wie im Browser (settings.ts). */
async function assignDocNumber(ctx: IWorkflowContext, subject: ISubject, settings: IQmsSettings): Promise<void> {
  const { sp } = ctx;
  try {
    const process: Json | null = subject.processId
      ? await sp.getItem('processes', subject.processId, ['Id', 'QmsProcessKey']) : null;
    const pid: string = process ? (process.QmsProcessKey || `P${process.Id}`) : 'QMS';
    const { prefix, suffix } = docNumberParts(settings.docNumberPattern, pid, subject.docType);
    const numbers: Json[] = await sp.query('documents', '$select=Id,QmsDocNumber');
    const number: string = nextDocNumber(numbers.map(n => n.QmsDocNumber || undefined), prefix, suffix);
    await sp.validateUpdate('documents', subject.itemId, [{ FieldName: 'QmsDocNumber', FieldValue: number }]);
  } catch (e) {
    ctx.log(`Dokumentnummer nicht vergeben: ${(e as Error).message}`); // Spalte fehlt (ältere Einrichtung)
  }
}

async function approvalsFor(sp: SharePointClient, target: ApprovalTargetCode, itemId: number): Promise<Json[]> {
  const items: Json[] = await sp.query('approvals',
    `$select=Id,QmsApprovalTarget,QmsApprovalStatus&$filter=QmsApprovalItemId eq ${itemId}`);
  return items.filter(i => parseApprovalTarget(i.QmsApprovalTarget) === target);
}

async function emails(sp: SharePointClient, ids: number[]): Promise<string[]> {
  const users = await Promise.all(ids.map(id => sp.userById(id)));
  return users.filter(u => !!u && !!u.email).map(u => u!.email!);
}

// --- Einreichen ------------------------------------------------------------------

export async function submit(ctx: IWorkflowContext, body: Json): Promise<{ mailSent: boolean }> {
  const { sp, me, config, mailer } = ctx;
  const target: ApprovalTargetCode | undefined = parseApprovalTarget(body.target);
  if (!target) {
    throw workflowError('invalidRequest');
  }
  const subject: ISubject = await loadSubject(ctx, target, intOf(body.itemId), body.itemUrl);
  const permissions = await sp.itemPermissions(target === 'process' ? 'processes' : 'documents', subject.itemId, me.loginName);
  const existing: Json[] = await approvalsFor(sp, target, subject.itemId);
  const settings: IQmsSettings = await loadSettings(sp);
  const plan: IRequestResult = checkRequest({
    canEdit: hasPermission(permissions, PermissionKind.EditListItems),
    hasPending: existing.some(a => parseApprovalStatus(a.QmsApprovalStatus) === 'pending'),
    checkedOutBy: subject.checkedOutBy,
    requesterId: me.id,
    roleOwnerIds: await roleOwnerIds(sp, subject.roleId),
    twoStage: settings.approvalStages === 2,
    reviewerId: subject.reviewerId
  });
  const note: string = comment(body.comment);

  if (subject.target === 'document' && subject.fileUrl) {
    if (settings.docNumbers && !subject.docNumber) {
      await assignDocNumber(ctx, subject, settings);
    }
    try {
      // Hauptversion veröffentlichen → Inhaltsgenehmigung «Ausstehend»
      await sp.fileAction(subject.fileUrl, 'publish', note || 'Submitted for approval');
    } catch (e) {
      ctx.log(`publish übersprungen: ${(e as Error).message}`); // bereits veröffentlicht/ausstehend
    }
  } else {
    await sp.updateItem('processes', subject.itemId, { QmsStatus: 'review' });
  }

  await addApproval(sp, {
    Title: subject.title,
    QmsApprovalTarget: subject.target,
    QmsApprovalItemId: subject.itemId,
    QmsApprovalItemUrl: subject.url,
    QmsApprovalVersion: subject.version,
    QmsApprovalStatus: 'pending',
    QmsApprovalRequesterId: me.id,
    QmsApprovalApproversId: plan.approverIds,
    QmsApprovalRequestComment: note || null
  }, plan.stage);
  ctx.log(`Antrag (${plan.stage}): ${subject.target} ${subject.itemId} von ${me.loginName}`);

  const lang = config.language;
  const review: boolean = plan.stage === 'review';
  const tasksUrl: string = safeLink(sp, body.tasksPageUrl, `${sp.siteUrl}/${config.tasksPage}`);
  const mailSent: boolean = await mailer.send(await emails(sp, plan.approverIds),
    text(lang, review ? 'reviewSubject' : 'requestSubject', subject.title),
    mailHtml(text(lang, review ? 'reviewLead' : 'requestLead', me.title, subject.title,
      subject.version ? text(lang, 'version', subject.version) : ''), note,
      [[text(lang, 'open'), subject.url], [text(lang, 'tasks'), tasksUrl]], text(lang, 'footer')), ctx.log);
  return { mailSent };
}

// --- Entscheiden -----------------------------------------------------------------

async function loadApproval(sp: SharePointClient, id: number): Promise<Json> {
  const fields: string[] = ['Id', 'Title', 'QmsApprovalTarget', 'QmsApprovalItemId',
    'QmsApprovalItemUrl', 'QmsApprovalVersion', 'QmsApprovalStatus', 'QmsApprovalRequesterId', 'QmsApprovalApproversId'];
  // Spalte «Stufe» gibt es erst ab v2.4
  const approval: Json | null = await sp.getItemOptional('approvals', id, fields, ['QmsApprovalStage'], undefined, true);
  if (!approval) {
    throw workflowError('notFound');
  }
  return approval;
}

export async function decide(ctx: IWorkflowContext, body: Json): Promise<{ mailSent: boolean }> {
  const { sp, me, config, mailer } = ctx;
  const approval: Json = await loadApproval(sp, intOf(body.approvalId));
  const approve: boolean = body.approve === true;
  const note: string = comment(body.comment);
  const target: ApprovalTargetCode | undefined = parseApprovalTarget(approval.QmsApprovalTarget);
  if (!target) {
    throw workflowError('invalidRequest');
  }
  const subject: ISubject = await loadSubject(ctx, target, Number(approval.QmsApprovalItemId));
  const stage: ApprovalStageCode = parseApprovalStage(approval.QmsApprovalStage);
  const owners: number[] = await roleOwnerIds(sp, subject.roleId);
  checkDecision({
    status: parseApprovalStatus(approval.QmsApprovalStatus),
    requesterId: approval.QmsApprovalRequesterId || undefined,
    approverIds: (approval.QmsApprovalApproversId || []).map(Number),
    // Prüfung: nur, wer heute noch Prozesseigner/dokumentverantwortlich ist; Freigabe: aktuelle Rolleninhaber
    currentRoleOwnerIds: stage === 'review' ? (subject.reviewerId ? [subject.reviewerId] : []) : owners,
    meId: me.id,
    approve,
    comment: note
  });
  if (approve && stage === 'review') {
    return forwardToApproval(ctx, approval, subject, owners, note);
  }

  // 1. Antrag mit ETag «beanspruchen» – verhindert Doppelentscheide bei gleichzeitigen Klicks
  const now: Date = new Date();
  const etag: string | undefined = approval['odata.etag'];
  await sp.updateItem('approvals', approval.Id, {
    QmsApprovalStatus: approve ? 'approved' : 'rejected',
    QmsApprovalDecidedById: me.id,
    QmsApprovalDecidedOn: now.toISOString(),
    QmsApprovalComment: note || null
  }, etag);

  // 2. Objekt freigeben bzw. zurücksetzen; bei Fehler den Antrag wieder öffnen
  try {
    if (target === 'document' && subject.fileUrl) {
      if (approve) {
        const regional = await sp.regionalSettings();
        const next: Date = addMonths(now, subject.reviewInterval || DEFAULT_INTERVAL_MONTHS);
        // Prüfdatum ohne neue Version setzen, sonst würde die Genehmigung zurückgesetzt
        await sp.validateUpdate('documents', subject.itemId,
          [{ FieldName: 'QmsNextReview', FieldValue: regionalDateString(next, regional.format, regional.separator) }]);
        await sp.fileAction(subject.fileUrl, 'approve', note || `Approved by ${me.title}`);
      } else {
        await sp.fileAction(subject.fileUrl, 'deny', `${note} (${me.title})`);
      }
    } else if (approve) {
      const current: Json | null = await sp.getItem('processes', subject.itemId, ['Id', 'QmsReviewInterval', 'QmsValidFrom']);
      await sp.updateItem('processes', subject.itemId, {
        QmsStatus: 'approved',
        QmsApprovedById: me.id,
        QmsApprovedOn: now.toISOString(),
        QmsValidFrom: (current && current.QmsValidFrom) || now.toISOString(),
        QmsNextReview: addMonths(now, (current && current.QmsReviewInterval) || DEFAULT_INTERVAL_MONTHS).toISOString()
      });
    } else {
      await sp.updateItem('processes', subject.itemId, { QmsStatus: 'draft' });
    }
  } catch (e) {
    await sp.updateItem('approvals', approval.Id, {
      QmsApprovalStatus: 'pending', QmsApprovalDecidedById: null, QmsApprovalDecidedOn: null, QmsApprovalComment: null
    }).catch(() => undefined);
    throw workflowError('moderationFailed', { detail: (e as Error).message.substring(0, 300) });
  }
  ctx.log(`Entscheid: Antrag ${approval.Id} ${approve ? 'genehmigt' : 'abgelehnt'} von ${me.loginName}`);

  const lang = config.language;
  const requester: number[] = approval.QmsApprovalRequesterId ? [Number(approval.QmsApprovalRequesterId)] : [];
  const url: string = approval.QmsApprovalItemUrl || subject.url;
  const mailSent: boolean = await mailer.send(await emails(sp, requester),
    text(lang, approve ? 'approvedSubject' : 'rejectedSubject', approval.Title),
    mailHtml(text(lang, approve ? 'approvedLead' : 'rejectedLead', me.title, approval.Title), note,
      [[text(lang, 'open'), url]], text(lang, 'footer')), ctx.log);
  return { mailSent };
}

/** Stufe 1 bestanden: Prüfung protokollieren und Freigabe bei den Rolleninhabern anfordern. */
async function forwardToApproval(ctx: IWorkflowContext, approval: Json, subject: ISubject, owners: number[], note: string):
  Promise<{ mailSent: boolean }> {
  const { sp, me, config, mailer } = ctx;
  const requesterId: number | undefined = approval.QmsApprovalRequesterId || undefined;
  const approverIds: number[] = forwardApprovers(owners, requesterId, me.id);
  await sp.updateItem('approvals', approval.Id, {
    QmsApprovalStatus: 'approved',
    QmsApprovalDecidedById: me.id,
    QmsApprovalDecidedOn: new Date().toISOString(),
    QmsApprovalComment: note || null
  }, approval['odata.etag']);
  const lang = config.language;
  const reviewedBy: Record<string, string> = { de: 'Geprüft von', en: 'Reviewed by', fr: 'Vérifié par', it: 'Verificato da' };
  await addApproval(sp, {
    Title: approval.Title,
    QmsApprovalTarget: subject.target,
    QmsApprovalItemId: subject.itemId,
    QmsApprovalItemUrl: approval.QmsApprovalItemUrl || subject.url,
    QmsApprovalVersion: approval.QmsApprovalVersion || '',
    QmsApprovalStatus: 'pending',
    QmsApprovalRequesterId: requesterId || me.id,
    QmsApprovalApproversId: approverIds,
    QmsApprovalRequestComment: `${reviewedBy[lang]} ${me.title}${note ? `: ${note}` : ''}`
  }, 'approval');
  ctx.log(`Geprüft: Antrag ${approval.Id} von ${me.loginName}, weiter zur Freigabe`);
  const url: string = approval.QmsApprovalItemUrl || subject.url;
  const mailSent: boolean = await mailer.send(await emails(sp, approverIds),
    text(lang, 'requestSubject', approval.Title),
    mailHtml(text(lang, 'reviewedLead', me.title, approval.Title), note, [[text(lang, 'open'), url]], text(lang, 'footer')), ctx.log);
  return { mailSent };
}

// --- Zurückziehen ------------------------------------------------------------------

export async function withdraw(ctx: IWorkflowContext, body: Json): Promise<{ ok: boolean }> {
  const { sp, me } = ctx;
  const approval: Json = await loadApproval(sp, intOf(body.approvalId));
  checkWithdraw({
    status: parseApprovalStatus(approval.QmsApprovalStatus),
    requesterId: approval.QmsApprovalRequesterId || undefined,
    meId: me.id
  });
  await sp.updateItem('approvals', approval.Id, {
    QmsApprovalStatus: 'withdrawn', QmsApprovalDecidedById: me.id, QmsApprovalDecidedOn: new Date().toISOString()
  }, approval['odata.etag']);
  const target: ApprovalTargetCode | undefined = parseApprovalTarget(approval.QmsApprovalTarget);
  const itemId: number = Number(approval.QmsApprovalItemId);
  if (target === 'document') {
    const subject: ISubject = await loadSubject(ctx, target, itemId);
    if (subject.fileUrl) {
      await sp.fileAction(subject.fileUrl, 'unpublish', 'Withdrawn').catch(() => undefined);
    }
  } else if (target === 'process') {
    await sp.updateItem('processes', itemId, { QmsStatus: 'draft' });
  }
  ctx.log(`Zurückgezogen: Antrag ${approval.Id} von ${me.loginName}`);
  return { ok: true };
}

// --- Lesebestätigung -----------------------------------------------------------------

export async function confirmRead(ctx: IWorkflowContext, body: Json): Promise<{ ok: boolean; version: string }> {
  const { sp, me } = ctx;
  const docId: number = intOf(body.docId);
  const doc: Json | null = await sp.getItemOptional('documents', docId,
    ['Id', 'Title', 'FileLeafRef', 'QmsRequiresAck', 'OData__ModerationStatus', 'OData__UIVersionString'], []);
  if (!doc) {
    throw workflowError('notFound');
  }
  // Nur wer das Dokument lesen darf, kann es bestätigen
  if (!hasPermission(await sp.itemPermissions('documents', docId, me.loginName), PermissionKind.ViewListItems)) {
    throw workflowError('notFound');
  }
  if (doc.QmsRequiresAck !== true) {
    throw workflowError('ackNotRequired');
  }
  if (doc.OData__ModerationStatus !== undefined && doc.OData__ModerationStatus !== null && Number(doc.OData__ModerationStatus) !== 0) {
    throw workflowError('notReleased');
  }
  const version: string = majorVersion(doc.OData__UIVersionString);
  const existing: Json[] = await sp.query('acks', `$select=Id,QmsAckVersion&$filter=QmsAckDocId eq ${docId} and QmsAckUserId eq ${me.id}`);
  if (!existing.some(a => a.QmsAckVersion === version)) {
    await sp.addItem('acks', {
      Title: `${doc.Title || doc.FileLeafRef} – ${me.title}`,
      QmsAckDocId: docId,
      QmsAckVersion: version,
      QmsAckUserId: me.id,
      QmsAckDate: new Date().toISOString()
    });
  }
  return { ok: true, version };
}
