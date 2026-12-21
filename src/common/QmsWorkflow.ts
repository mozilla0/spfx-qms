import '@pnp/sp/regional-settings/web';
import { IList } from '@pnp/sp/lists';
import { QmsService } from './QmsService';
import {
  IQmsAck, IQmsApproval, IQmsCurrentUser, IQmsDocument, IQmsLandscape, IQmsPerson, IQmsProcess, IQmsRole, QmsApprovalTarget
} from './models';
import {
  addMonths,
  checkDecision,
  checkRequest,
  checkWithdraw,
  DEFAULT_INTERVAL_MONTHS,
  forwardApprovers,
  IRequestResult,
  majorVersion,
  regionalDateString,
  workflowError
} from './core/workflowRules';
import { ApprovalStageCode } from './core/status';
import { docNumberParts, IQmsSettings, nextDocNumber } from './settings';
import { t } from './i18n';

export { addMonths, majorVersion };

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
  /** false = keine Mail versendet (einfacher Modus oder Versand fehlgeschlagen). */
  mailSent: boolean;
}

export interface IQmsReminderResult {
  recipients: number;
  items: number;
  failed: number;
  withoutOwner: number;
}

/**
 * Freigabe-Workflow (Dokumentenlenkung nach ISO 9001 Kap. 7.5 / ISO 27001 Kap. 7.5.3):
 * Einreichen → (Prüfen →) Genehmigen/Ablehnen bzw. Zurückziehen. Vier-Augen-Prinzip: wer einreicht,
 * darf nicht selbst genehmigen; bei zweistufiger Freigabe gibt zudem nicht frei, wer geprüft hat.
 * Jeder Schritt wird in «QMS Freigaben» protokolliert. Die Regeln stehen in core/workflowRules.ts.
 *
 * Zwei Betriebsarten:
 * - **Backend** (empfohlen, ab v3): Ist in `SiteAssets/qms-config.json` ein Backend eingetragen, führt die
 *   Azure Function jeden Schritt mit App-Berechtigungen aus und prüft die Regeln serverseitig. Benutzer haben
 *   auf Freigabeprotokoll und Lesebestätigungen nur Leserechte, die Inhaltsgenehmigung darf nur die App.
 *   Mails versendet das Backend von einem festen Postfach.
 * - **Einfacher Modus** (ohne Backend): wie bis v2 im Browser. Die Regeln gelten nur in der Oberfläche
 *   und lassen sich mit Schreibrechten umgehen; es werden keine Mails versendet.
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
      target: 'process',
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
      target: 'document',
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
    return all.filter(a => a.target === target && a.itemId === itemId && a.status === 'pending')[0];
  }

  public async historyFor(target: QmsApprovalTarget, itemId: number): Promise<IQmsApproval[]> {
    const all: IQmsApproval[] = await this._svc.getApprovals();
    return all.filter(a => a.target === target && a.itemId === itemId);
  }

  public async request(subject: IQmsApprovalSubject, comment: string, tasksPageUrl?: string): Promise<IQmsWorkflowResult> {
    if (await this._svc.hasBackend()) {
      const result: IQmsWorkflowResult = await this._svc.callBackend<IQmsWorkflowResult>('approvals/submit', {
        target: subject.target, itemId: subject.itemId, comment, itemUrl: subject.url, tasksPageUrl
      });
      this._svc.invalidate('approvals', 'landscape', 'docs');
      return result;
    }

    const sp = this._svc.sp;
    const me: IQmsCurrentUser = await this._svc.getCurrentUser();
    const settings: IQmsSettings = await this._svc.getSettings();
    const roleOwners: IQmsPerson[] = await this.approversForRole(subject.roleId);
    const plan: IRequestResult = checkRequest({
      hasPending: !!(await this.pendingFor(subject.target, subject.itemId, true)),
      checkedOutBy: subject.checkedOutBy ? subject.checkedOutBy.title : undefined,
      canEdit: true, // Im einfachen Modus prüft SharePoint die Schreibrechte beim Speichern
      requesterId: me.id,
      roleOwnerIds: roleOwners.map(p => p.id),
      twoStage: settings.approvalStages === 2,
      reviewerId: subject.reviewer ? subject.reviewer.id : undefined
    });

    if (subject.target === 'document' && subject.fileUrl) {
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
      await this._list('processes').items.getById(subject.itemId).update({ QmsStatus: 'review' });
    }

    await this._addApproval({
      Title: subject.title,
      QmsApprovalTarget: subject.target,
      QmsApprovalItemId: subject.itemId,
      QmsApprovalItemUrl: subject.url,
      QmsApprovalVersion: subject.version || '',
      QmsApprovalStatus: 'pending',
      QmsApprovalRequesterId: me.id,
      QmsApprovalApproversId: plan.approverIds,
      QmsApprovalRequestComment: comment || null
    }, plan.stage);
    this._svc.invalidate('approvals', 'landscape', 'docs');
    return { mailSent: false };
  }

  public async decide(approval: IQmsApproval, approve: boolean, comment: string): Promise<IQmsWorkflowResult> {
    if (await this._svc.hasBackend()) {
      const result: IQmsWorkflowResult = await this._svc.callBackend<IQmsWorkflowResult>('approvals/decide', {
        approvalId: approval.id, approve, comment
      });
      this._svc.invalidate('approvals', 'landscape', 'docs');
      return result;
    }

    const sp = this._svc.sp;
    const me: IQmsCurrentUser = await this._svc.getCurrentUser();
    checkDecision({
      status: approval.status,
      requesterId: approval.requester ? approval.requester.id : undefined,
      approverIds: approval.approvers.map(a => a.id),
      meId: me.id,
      approve,
      comment
    });
    if (approve && approval.stage === 'review') {
      await this._forwardToApproval(approval, me, comment);
      return { mailSent: false };
    }

    const now: Date = new Date();
    if (approval.target === 'document') {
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
        throw workflowError('moderationFailed', { detail: (e as Error).message });
      }
    } else {
      const processes = this._list('processes');
      if (approve) {
        const current: { QmsReviewInterval?: number; QmsValidFrom?: string } =
          await processes.items.getById(approval.itemId).select('QmsReviewInterval', 'QmsValidFrom')();
        await processes.items.getById(approval.itemId).update({
          QmsStatus: 'approved',
          QmsApprovedById: me.id,
          QmsApprovedOn: now.toISOString(),
          QmsValidFrom: current.QmsValidFrom || now.toISOString(),
          QmsNextReview: addMonths(now, current.QmsReviewInterval || DEFAULT_INTERVAL_MONTHS).toISOString()
        });
      } else {
        await processes.items.getById(approval.itemId).update({ QmsStatus: 'draft' });
      }
    }

    await this._list('approvals').items.getById(approval.id).update({
      QmsApprovalStatus: approve ? 'approved' : 'rejected',
      QmsApprovalDecidedById: me.id,
      QmsApprovalDecidedOn: now.toISOString(),
      QmsApprovalComment: comment || null
    });
    this._svc.invalidate('approvals', 'landscape', 'docs');
    return { mailSent: false };
  }

  public async withdraw(approval: IQmsApproval): Promise<void> {
    if (await this._svc.hasBackend()) {
      await this._svc.callBackend<{ ok: boolean }>('approvals/withdraw', { approvalId: approval.id });
      this._svc.invalidate('approvals', 'landscape', 'docs');
      return;
    }

    const me: IQmsCurrentUser = await this._svc.getCurrentUser();
    checkWithdraw({ status: approval.status, requesterId: approval.requester ? approval.requester.id : undefined, meId: me.id });
    if (approval.target === 'document') {
      try {
        await this._svc.sp.web.getFileByServerRelativePath(await this._fileUrl(approval.itemId)).unpublish(t('Freigabe zurückgezogen'));
      } catch {
        // Datei bereits unveröffentlicht
      }
    } else {
      await this._list('processes').items.getById(approval.itemId).update({ QmsStatus: 'draft' });
    }
    await this._list('approvals').items.getById(approval.id).update({
      QmsApprovalStatus: 'withdrawn',
      QmsApprovalDecidedById: me.id,
      QmsApprovalDecidedOn: new Date().toISOString()
    });
    this._svc.invalidate('approvals', 'landscape', 'docs');
  }

  /** Lesebestätigung für die aktuelle Hauptversion eines Dokuments. */
  public async acknowledge(doc: IQmsDocument): Promise<void> {
    if (await this._svc.hasBackend()) {
      await this._svc.callBackend<{ ok: boolean }>('acks/confirm', { docId: doc.id });
      this._svc.invalidate('acks');
      return;
    }

    const me: IQmsCurrentUser = await this._svc.getCurrentUser();
    const version: string = majorVersion(doc.uiVersion);
    const acks: IQmsAck[] = await this._svc.getAcks(true);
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

  /** Erinnerungen sofort versenden (nur mit Backend; sonst täglich per Timer bzw. Script). */
  public async sendReminders(horizonDays: number, processPageUrl: string, tasksPageUrl: string): Promise<IQmsReminderResult> {
    if (!(await this._svc.hasBackend())) {
      throw workflowError('backendUnavailable', { detail: 'not configured' });
    }
    return this._svc.callBackend<IQmsReminderResult>('reminders/run', { horizonDays, processPageUrl, tasksPageUrl });
  }

  // ---------------------------------------------------------------------------

  /** Stufe 1 bestanden: Prüfung protokollieren und Freigabe bei den Rolleninhabern anfordern. */
  private async _forwardToApproval(approval: IQmsApproval, me: IQmsCurrentUser, comment: string): Promise<void> {
    const roleId: number | undefined = await this._roleIdOf(approval);
    const approverIds: number[] = forwardApprovers(
      (await this.approversForRole(roleId)).map(p => p.id), approval.requester ? approval.requester.id : undefined, me.id);
    await this._list('approvals').items.getById(approval.id).update({
      QmsApprovalStatus: 'approved',
      QmsApprovalDecidedById: me.id,
      QmsApprovalDecidedOn: new Date().toISOString(),
      QmsApprovalComment: comment || null
    });
    await this._addApproval({
      Title: approval.title,
      QmsApprovalTarget: approval.target,
      QmsApprovalItemId: approval.itemId,
      QmsApprovalItemUrl: approval.itemUrl || '',
      QmsApprovalVersion: approval.version || '',
      QmsApprovalStatus: 'pending',
      QmsApprovalRequesterId: approval.requester ? approval.requester.id : me.id,
      QmsApprovalApproversId: approverIds,
      QmsApprovalRequestComment: `${t('Geprüft von {0}').replace('{0}', me.title)}${comment ? `: ${comment}` : ''}`
    }, 'approval');
    this._svc.invalidate('approvals');
  }

  private async _roleIdOf(approval: IQmsApproval): Promise<number | undefined> {
    if (approval.target === 'document') {
      const item: { QmsDocRoleId?: number } = await this._list('documents').items.getById(approval.itemId).select('QmsDocRoleId')();
      return item.QmsDocRoleId || undefined;
    }
    const item: { QmsRoleId?: number } = await this._list('processes').items.getById(approval.itemId).select('QmsRoleId')();
    return item.QmsRoleId || undefined;
  }

  /** Antrag erfassen – mit Stufe, bei älteren Installationen ohne Spalte «Stufe». */
  private async _addApproval(values: Record<string, unknown>, stage: ApprovalStageCode): Promise<void> {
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
    return regionalDateString(date, format, separator);
  }
}
