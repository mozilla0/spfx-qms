import '@pnp/sp/regional-settings/web';
import { IList } from '@pnp/sp/lists';
import { QmsService } from './QmsService';
import { IQmsApproval, IQmsCurrentUser, IQmsDocument, IQmsPerson, IQmsProcess, IQmsRole, QmsApprovalTarget } from './models';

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
      reviewInterval: process.reviewInterval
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
      checkedOutBy: doc.checkedOutBy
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
    if (await this.pendingFor(subject.target, subject.itemId, true)) {
      throw new Error('Für dieses Element läuft bereits eine Freigabe.');
    }
    if (subject.checkedOutBy) {
      throw new Error(`Das Dokument ist von ${subject.checkedOutBy.title} ausgecheckt. Bitte zuerst einchecken.`);
    }
    const approvers: IQmsPerson[] = (await this.approversForRole(subject.roleId)).filter(p => p.id !== me.id);
    if (approvers.length === 0) {
      throw new Error('Keine Genehmigenden gefunden: Die verantwortliche Rolle braucht mindestens einen Rolleninhaber, ' +
        'der nicht selbst einreicht (Vier-Augen-Prinzip).');
    }

    if (subject.target === 'Dokument' && subject.fileUrl) {
      // Hauptversion veröffentlichen → Status «Ausstehend» in der Inhaltsgenehmigung
      try {
        await sp.web.getFileByServerRelativePath(subject.fileUrl).publish(comment || 'Zur Freigabe eingereicht');
      } catch {
        // bereits veröffentlicht bzw. ausstehend – Antrag trotzdem erfassen
      }
    } else {
      await this._list('processes').items.getById(subject.itemId).update({ QmsStatus: 'In Prüfung' });
    }

    await this._list('approvals').items.add({
      Title: subject.title,
      QmsApprovalTarget: subject.target,
      QmsApprovalItemId: subject.itemId,
      QmsApprovalItemUrl: subject.url,
      QmsApprovalVersion: subject.version || '',
      QmsApprovalStatus: 'Ausstehend',
      QmsApprovalRequesterId: me.id,
      QmsApprovalApproversId: approvers.map(a => a.id),
      QmsApprovalRequestComment: comment || null
    });
    this._svc.invalidate('approvals', 'landscape', 'docs');

    const mailSent: boolean = await this._svc.sendMail(
      approvers.map(a => a.email || ''),
      `Freigabe angefordert: ${subject.title}`,
      mailHtml(`${me.title} bittet um Freigabe von «${subject.title}»${subject.version ? ` (Version ${subject.version})` : ''}.`,
        comment, [['Öffnen', subject.url], ...(tasksPageUrl ? [['Meine Aufgaben', tasksPageUrl] as [string, string]] : [])]));
    return { mailSent };
  }

  public async decide(approval: IQmsApproval, approve: boolean, comment: string): Promise<IQmsWorkflowResult> {
    const sp = this._svc.sp;
    const me: IQmsCurrentUser = await this._svc.getCurrentUser();
    if (approval.status !== 'Ausstehend') {
      throw new Error('Dieser Antrag ist bereits abgeschlossen.');
    }
    if (approval.requester && approval.requester.id === me.id) {
      throw new Error('Vier-Augen-Prinzip: Eigene Anträge können nicht selbst entschieden werden.');
    }
    if (!approval.approvers.some(a => a.id === me.id)) {
      throw new Error('Du bist für diesen Antrag nicht als Genehmigende/r eingetragen.');
    }
    if (!approve && !comment.trim()) {
      throw new Error('Bitte eine Begründung für die Ablehnung angeben.');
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
          await file.approve(comment || 'Freigegeben');
        } else {
          await file.deny(comment);
        }
      } catch (e) {
        throw new Error('Die Inhaltsgenehmigung konnte nicht gesetzt werden. Genehmigende brauchen in der Bibliothek ' +
          `das Recht «Elemente genehmigen» (z. B. Gruppe «Genehmigende» oder Besitzer). Details: ${(e as Error).message}`);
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
      `${approve ? 'Freigegeben' : 'Abgelehnt'}: ${approval.title}`,
      mailHtml(`${me.title} hat «${approval.title}» ${approve ? 'freigegeben' : 'abgelehnt'}.`, comment,
        approval.itemUrl ? [['Öffnen', approval.itemUrl]] : []));
    return { mailSent };
  }

  public async withdraw(approval: IQmsApproval): Promise<void> {
    const me: IQmsCurrentUser = await this._svc.getCurrentUser();
    if (approval.status !== 'Ausstehend') {
      throw new Error('Dieser Antrag ist bereits abgeschlossen.');
    }
    if (!approval.requester || approval.requester.id !== me.id) {
      throw new Error('Nur die antragstellende Person kann den Antrag zurückziehen.');
    }
    if (approval.target === 'Dokument') {
      try {
        await this._svc.sp.web.getFileByServerRelativePath(await this._fileUrl(approval.itemId)).unpublish('Freigabe zurückgezogen');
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
    `<p style="color:#6b7280;font-size:12px">Automatische Nachricht des QMS.</p></div>`;
}
