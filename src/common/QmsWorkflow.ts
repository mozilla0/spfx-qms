import '@pnp/sp/regional-settings/web';
import { IList } from '@pnp/sp/lists';
import { QmsService } from './QmsService';
import { IQmsApproval, IQmsCurrentUser, IQmsDocument, IQmsLandscape, IQmsPerson, IQmsProcess, IQmsRole, QmsApprovalTarget } from './models';
import { docNumberParts, IQmsSettings, nextDocNumber } from './settings';
import { t } from './i18n';

/** Angaben zum Objekt, das freigegeben werden soll. */
export interface IQmsApprovalSubject {
  target: QmsApprovalTarget;
  itemId: number;
  title: string;
  /** Absolute URL zum Öffnen (Prozessseite bzw. Dokument). */
  url: string;
  version?: string;
  /** Server-relative Datei-URL (nur Dokumente). */
  fileUrl?: string;
  roleId?: number;
  reviewInterval?: number;
  checkedOutBy?: IQmsPerson;
  /** Prüfende Person bei zweistufiger Freigabe (Prozesseigner bzw. Dokumentverantwortliche/r). */
  reviewer?: IQmsPerson;
  /** Nur Dokumente: für die Dokumentnummer. */
  processId?: number;
  docType?: string;
  docNumber?: string;
}

export interface IQmsWorkflowResult {
  mailSent: boolean;
}

const DEFAULT_INTERVAL_MONTHS: number = 12;

/**
 * Freigabe-Workflow (Dokumentenlenkung nach ISO 9001 Kap. 7.5 / ISO 27001 Kap. 7.5.3):
 * Einreichen → Genehmigen/Ablehnen bzw. Zurückziehen. Vier-Augen-Prinzip: wer einreicht,
 * darf nicht selbst genehmigen. Jeder Schritt wird in «QMS Freigaben» protokolliert
 * (die Liste ist versioniert), Genehmigende und Antragstellende werden per Mail informiert.
 */
export class QmsWorkflow {
  private readonly _svc: QmsService;
  private _dateFormat: Promise<{ format: number; separator: string }> | undefined;

  public constructor(service: QmsService) {
    this._svc = service;
  }

  /** Genehmigende = Inhaber der verantwortlichen Rolle. */
  public async approversForRole(roleId?: number): Promise<IQmsPerson[]> {
    if (!roleId) {
      return [];
    }
    const roles: IQmsRole[] = await this._svc.getRoles();
    const role: IQmsRole | undefined = roles.filter(r => r.id === roleId)[0];
    return role ? role.owners : [];
  }

  public subjectForProcess(process: IQmsProcess, processPageUrl: string): IQmsApprovalSubject {
    return {
      target: 'Prozess',
      itemId: process.id,
      title: process.title,
      url: `${processPageUrl}${processPageUrl.indexOf('?') >= 0 ? '&' : '?'}pid=${process.id}`,
      version: process.version,
      roleId: process.role ? process.role.id : undefined,
      reviewInterval: process.reviewInterval,
      reviewer: process.owner
    };
  }

  public subjectForDocument(doc: IQmsDocument): IQmsApprovalSubject {
    return {
      target: 'Dokument',
      itemId: doc.id,
      title: doc.title || doc.name,
      url: this._svc.absoluteUrl(doc.serverRelativeUrl),
      version: doc.uiVersion,
      fileUrl: doc.serverRelativeUrl,
      roleId: doc.role ? doc.role.id : undefined,
      reviewInterval: doc.reviewInterval,
      checkedOutBy: doc.checkedOutBy,
      reviewer: doc.owner,
      processId: doc.process ? doc.process.id : undefined,
      docType: doc.docType,
      docNumber: doc.docNumber
    };
  }

  /** Offener Antrag zu einem Objekt (falls vorhanden). */
  public async pendingFor(target: QmsApprovalTarget, itemId: number, force?: boolean): Promise<IQmsApproval | undefined> {
    const all: IQmsApproval[] = await this._svc.getApprovals(force);
    return all.filter(a => a.target === target && a.itemId === itemId && a.status === 'Ausstehend')[0];
  }

  public async historyFor(target: QmsApprovalTarget, itemId: number): Promise<IQmsApproval[]> {
    const all: IQmsApproval[] = await this._svc.getApprovals();
    return all.filter(a => a.target === target && a.itemId === itemId);
  }

  public async request(subject: IQmsApprovalSubject, comment: string, tasksPageUrl?: string): Promise<IQmsWorkflowResult> {
    const sp = this._svc.sp;
    const me: IQmsCurrentUser = await this._svc.getCurrentUser();
    const settings: IQmsSettings = await this._svc.getSettings();
    if (await this.pendingFor(subject.target, subject.itemId, true)) {
      throw new Error(t('Für dieses Element läuft bereits eine Freigabe.'));
    }
    if (subject.checkedOutBy) {
      throw new Error(t('Das Dokument ist von {0} ausgecheckt. Bitte zuerst einchecken.').replace('{0}', subject.checkedOutBy.title));
    }
    const roleApprovers: IQmsPerson[] = (await this.approversForRole(subject.roleId)).filter(p => p.id !== me.id);
    // Zweistufig: zuerst Prüfung durch Prozesseigner/Dokumentverantwortliche (falls vorhanden und nicht selbst einreichend)
    const twoStage: boolean = settings.approvalStages === 2;
    const reviewer: IQmsPerson | undefined = twoStage && subject.reviewer && subject.reviewer.id !== me.id ? subject.reviewer : undefined;
    const stage: string = twoStage ? 'Prüfung' : 'Freigabe';
    const approvers: IQmsPerson[] = reviewer ? [reviewer] : roleApprovers;
    if (approvers.length === 0) {
      throw new Error(t('Keine Genehmigenden gefunden: Die verantwortliche Rolle braucht mindestens einen Rolleninhaber, der nicht selbst einreicht (Vier-Augen-Prinzip).'));
    }

    if (subject.target === 'Dokument' && subject.fileUrl) {
      if (settings.docNumbers && !subject.docNumber) {
        await this._assignDocNumber(subject, settings);
      }
      // Hauptversion veröffentlichen → Status «Ausstehend» in der Inhaltsgenehmigung
      try {
        await sp.web.getFileByServerRelativePath(subject.fileUrl).publish(comment || t('Zur Freigabe eingereicht'));
      } catch {
        // bereits veröffentlicht bzw. ausstehend – Antrag trotzdem erfassen
      }
    } else {
      await this._list('processes').items.getById(subject.itemId).update({ QmsStatus: 'In Prüfung' });
    }

    await this._addApproval({
      Title: subject.title,
      QmsApprovalTarget: subject.target,
      QmsApprovalItemId: subject.itemId,
      QmsApprovalItemUrl: subject.url,
      QmsApprovalVersion: subject.version || '',
      QmsApprovalStatus: 'Ausstehend',
      QmsApprovalRequesterId: me.id,
      QmsApprovalApproversId: approvers.map(a => a.id),
      QmsApprovalRequestComment: comment || null
    }, stage);
    this._svc.invalidate('approvals', 'landscape', 'docs');

    const mailSent: boolean = await this._svc.sendMail(
      approvers.map(a => a.email || ''),
      `${stage === 'Prüfung' ? t('Prüfung angefordert') : t('Freigabe angefordert')}: ${subject.title}`,
      mailHtml(t('{0} bittet um {1} von «{2}».').replace('{0}', me.title)
        .replace('{1}', stage === 'Prüfung' ? t('Prüfung') : t('Freigabe')).replace('{2}', subject.title) +
        (subject.version ? ` (${t('Version')} ${subject.version})` : ''),
        comment, [[t('Öffnen'), subject.url], ...(tasksPageUrl ? [[t('Meine Aufgaben'), tasksPageUrl] as [string, string]] : [])]));
    return { mailSent };
  }

  public async decide(approval: IQmsApproval, approve: boolean, comment: string): Promise<IQmsWorkflowResult> {
    const sp = this._svc.sp;
    const me: IQmsCurrentUser = await this._svc.getCurrentUser();
    if (approval.status !== 'Ausstehend') {
      throw new Error(t('Dieser Antrag ist bereits abgeschlossen.'));
    }
    if (approval.requester && approval.requester.id === me.id) {
      throw new Error(t('Vier-Augen-Prinzip: Eigene Anträge können nicht selbst entschieden werden.'));
    }
    if (!approval.approvers.some(a => a.id === me.id)) {
      throw new Error(t('Du bist für diesen Antrag nicht als Genehmigende/r eingetragen.'));
    }
    if (!approve && !comment.trim()) {
      throw new Error(t('Bitte eine Begründung für die Ablehnung angeben.'));
    }
    if (approve && approval.stage === 'Prüfung') {
      return this._forwardToApproval(approval, me, comment);
    }

    const now: Date = new Date();
    if (approval.target === 'Dokument') {
      const fileUrl: string = await this._fileUrl(approval.itemId);
      const file = sp.web.getFileByServerRelativePath(fileUrl);
      try {
        if (approve) {
          const item = await file.getItem<{ QmsReviewInterval?: number }>('QmsReviewInterval');
          const next: Date = addMonths(now, item.QmsReviewInterval || DEFAULT_INTERVAL_MONTHS);
          // Prüfdatum ohne neue Version setzen, sonst würde die Freigabe zurückgesetzt
          await item.validateUpdateListItem([{ FieldName: 'QmsNextReview', FieldValue: await this._formDate(next) }], true);
          await file.approve(comment || t('Freigegeben'));
        } else {
          await file.deny(comment);
        }
      } catch (e) {
        throw new Error(`${t('Die Inhaltsgenehmigung konnte nicht gesetzt werden. Genehmigende brauchen in der Bibliothek das Recht «Elemente genehmigen» (z. B. Gruppe «Genehmigende» oder Besitzer).')} ${(e as Error).message}`);
      }
    } else {
      const processes = this._list('processes');
      if (approve) {
        const current: { QmsReviewInterval?: number; QmsValidFrom?: string } =
          await processes.items.getById(approval.itemId).select('QmsReviewInterval', 'QmsValidFrom')();
        await processes.items.getById(approval.itemId).update({
          QmsStatus: 'Freigegeben',
          QmsApprovedById: me.id,
          QmsApprovedOn: now.toISOString(),
          QmsValidFrom: current.QmsValidFrom || now.toISOString(),
          QmsNextReview: addMonths(now, current.QmsReviewInterval || DEFAULT_INTERVAL_MONTHS).toISOString()
        });
      } else {
        await processes.items.getById(approval.itemId).update({ QmsStatus: 'Entwurf' });
      }
    }

    await this._list('approvals').items.getById(approval.id).update({
      QmsApprovalStatus: approve ? 'Genehmigt' : 'Abgelehnt',
      QmsApprovalDecidedById: me.id,
      QmsApprovalDecidedOn: now.toISOString(),
      QmsApprovalComment: comment || null
    });
    this._svc.invalidate('approvals', 'landscape', 'docs');

    const mailSent: boolean = await this._svc.sendMail(
      [approval.requester && approval.requester.email || ''],
      `${approve ? t('Freigegeben') : t('Abgelehnt')}: ${approval.title}`,
      mailHtml((approve ? t('{0} hat «{1}» freigegeben.') : t('{0} hat «{1}» abgelehnt.')).replace('{0}', me.title).replace('{1}', approval.title), comment,
        approval.itemUrl ? [[t('Öffnen'), approval.itemUrl]] : []));
    return { mailSent };
  }

  public async withdraw(approval: IQmsApproval): Promise<void> {
    const me: IQmsCurrentUser = await this._svc.getCurrentUser();
    if (approval.status !== 'Ausstehend') {
      throw new Error(t('Dieser Antrag ist bereits abgeschlossen.'));
    }
    if (!approval.requester || approval.requester.id !== me.id) {
      throw new Error(t('Nur die antragstellende Person kann den Antrag zurückziehen.'));
    }
    if (approval.target === 'Dokument') {
      try {
        await this._svc.sp.web.getFileByServerRelativePath(await this._fileUrl(approval.itemId)).unpublish(t('Freigabe zurückgezogen'));
      } catch {
        // Datei bereits unveröffentlicht
      }
    } else {
      await this._list('processes').items.getById(approval.itemId).update({ QmsStatus: 'Entwurf' });
    }
    await this._list('approvals').items.getById(approval.id).update({
      QmsApprovalStatus: 'Zurückgezogen',
      QmsApprovalDecidedById: me.id,
      QmsApprovalDecidedOn: new Date().toISOString()
    });
    this._svc.invalidate('approvals', 'landscape', 'docs');
  }

  /** Lesebestätigung für die aktuelle Hauptversion eines Dokuments. */
  public async acknowledge(doc: IQmsDocument): Promise<void> {
    const me: IQmsCurrentUser = await this._svc.getCurrentUser();
    const version: string = majorVersion(doc.uiVersion);
    const acks = await this._svc.getAcks(true);
    if (acks.some(a => a.docId === doc.id && a.version === version && a.user && a.user.id === me.id)) {
      return;
    }
    await this._list('acks').items.add({
      Title: `${doc.title || doc.name} – ${me.title}`,
      QmsAckDocId: doc.id,
      QmsAckVersion: version,
      QmsAckUserId: me.id,
      QmsAckDate: new Date().toISOString()
    });
    this._svc.invalidate('acks');
  }

  // ---------------------------------------------------------------------------

  /** Stufe 1 bestanden: Prüfung protokollieren und Freigabe bei den Rolleninhabern anfordern. */
  private async _forwardToApproval(approval: IQmsApproval, me: IQmsCurrentUser, comment: string): Promise<IQmsWorkflowResult> {
    const roleId: number | undefined = await this._roleIdOf(approval);
    const excluded: number[] = [me.id, approval.requester ? approval.requester.id : -1];
    const approvers: IQmsPerson[] = (await this.approversForRole(roleId)).filter(p => excluded.indexOf(p.id) < 0);
    if (approvers.length === 0) {
      throw new Error(t('Keine Genehmigenden für die Freigabe gefunden: Die verantwortliche Rolle braucht einen Rolleninhaber, der weder eingereicht noch geprüft hat.'));
    }
    const now: Date = new Date();
    await this._list('approvals').items.getById(approval.id).update({
      QmsApprovalStatus: 'Genehmigt',
      QmsApprovalDecidedById: me.id,
      QmsApprovalDecidedOn: now.toISOString(),
      QmsApprovalComment: comment || null
    });
    await this._addApproval({
      Title: approval.title,
      QmsApprovalTarget: approval.target,
      QmsApprovalItemId: approval.itemId,
      QmsApprovalItemUrl: approval.itemUrl || '',
      QmsApprovalVersion: approval.version || '',
      QmsApprovalStatus: 'Ausstehend',
      QmsApprovalRequesterId: approval.requester ? approval.requester.id : me.id,
      QmsApprovalApproversId: approvers.map(a => a.id),
      QmsApprovalRequestComment: `${t('Geprüft von {0}').replace('{0}', me.title)}${comment ? `: ${comment}` : ''}`
    }, 'Freigabe');
    this._svc.invalidate('approvals');
    const mailSent: boolean = await this._svc.sendMail(
      approvers.map(a => a.email || ''),
      `${t('Freigabe angefordert')}: ${approval.title}`,
      mailHtml(t('{0} hat «{1}» geprüft und bittet um Freigabe.').replace('{0}', me.title).replace('{1}', approval.title), comment,
        approval.itemUrl ? [[t('Öffnen'), approval.itemUrl]] : []));
    return { mailSent };
  }

  private async _roleIdOf(approval: IQmsApproval): Promise<number | undefined> {
    if (approval.target === 'Dokument') {
      const item: { QmsDocRoleId?: number } = await this._list('documents').items.getById(approval.itemId).select('QmsDocRoleId')();
      return item.QmsDocRoleId || undefined;
    }
    const item: { QmsRoleId?: number } = await this._list('processes').items.getById(approval.itemId).select('QmsRoleId')();
    return item.QmsRoleId || undefined;
  }

  /** Antrag erfassen – mit Stufe, bei älteren Installationen ohne Spalte «Stufe». */
  private async _addApproval(values: Record<string, unknown>, stage: string): Promise<void> {
    try {
      await this._list('approvals').items.add({ ...values, QmsApprovalStage: stage });
    } catch {
      await this._list('approvals').items.add(values);
    }
  }

  /** Eindeutige Dokumentnummer nach Muster vergeben (ohne neue Version). */
  private async _assignDocNumber(subject: IQmsApprovalSubject, settings: IQmsSettings): Promise<string | undefined> {
    try {
      const landscape: IQmsLandscape = await this._svc.getLandscape();
      const process: IQmsProcess | undefined = landscape.processes.filter(p => p.id === subject.processId)[0];
      const pid: string = process ? (process.key || `P${process.id}`) : 'QMS';
      const { prefix, suffix } = docNumberParts(settings.docNumberPattern, pid, subject.docType);
      const docs: IQmsDocument[] = await this._svc.getAllDocuments(true);
      const number: string = nextDocNumber(docs.map(d => d.docNumber), prefix, suffix);
      const item = await this._svc.sp.web.getFileByServerRelativePath(subject.fileUrl!).getItem();
      await item.validateUpdateListItem([{ FieldName: 'QmsDocNumber', FieldValue: number }], true);
      return number;
    } catch {
      return undefined; // Spalte fehlt (ältere Einrichtung) – ohne Nummer weiter
    }
  }

  private _list(key: Parameters<QmsService['listUrl']>[0]): IList {
    return this._svc.sp.web.getList(this._svc.listUrl(key));
  }

  private async _fileUrl(itemId: number): Promise<string> {
    const item: { FileRef: string } = await this._list('documents').items.getById(itemId).select('FileRef')();
    return item.FileRef;
  }

  /** Datum im Regionalformat der Site (für ValidateUpdateListItem). */
  private async _formDate(date: Date): Promise<string> {
    if (!this._dateFormat) {
      this._dateFormat = this._svc.sp.web.regionalSettings.select('DateFormat', 'DateSeparator')()
        .then(r => ({ format: r.DateFormat, separator: r.DateSeparator || '.' }))
        .catch(() => ({ format: 1, separator: '.' }));
    }
    const { format, separator } = await this._dateFormat;
    const d: string = String(date.getDate());
    const m: string = String(date.getMonth() + 1);
    const y: string = String(date.getFullYear());
    // 0 = MDY, 1 = DMY, 2 = YMD
    const parts: string[] = format === 0 ? [m, d, y] : format === 2 ? [y, m, d] : [d, m, y];
    return parts.join(separator);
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

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function mailHtml(lead: string, comment: string | undefined, links: [string, string][]): string {
  return `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1f2937">` +
    `<p>${escapeHtml(lead)}</p>` +
    (comment ? `<blockquote style="margin:12px 0;padding:8px 12px;border-left:3px solid #c7d2fe;color:#374151">${escapeHtml(comment)}</blockquote>` : '') +
    links.map(([label, url]) => `<p><a href="${escapeHtml(url)}">${escapeHtml(label)}</a></p>`).join('') +
    `<p style="color:#6b7280;font-size:12px">${t('Automatische Nachricht des QMS.')}</p></div>`;
}
