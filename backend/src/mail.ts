/**
 * Mails über Microsoft Graph (Application-Berechtigung Mail.Send) von einem festen Absenderpostfach.
 * Die Berechtigung sollte per Exchange «RBAC for Applications» bzw. Application Access Policy
 * auf genau dieses Postfach beschränkt werden.
 */
import { TokenCredential } from '@azure/identity';
import { QmsLanguage } from './config';

const TEXTS: Record<QmsLanguage, Record<string, string>> = {
  de: {
    requestSubject: 'Freigabe angefordert: {0}',
    requestLead: '{0} bittet um Freigabe von «{1}»{2}.',
    version: ' (Version {0})',
    approvedSubject: 'Freigegeben: {0}',
    rejectedSubject: 'Abgelehnt: {0}',
    approvedLead: '{0} hat «{1}» freigegeben.',
    rejectedLead: '{0} hat «{1}» abgelehnt.',
    open: 'Öffnen',
    tasks: 'Meine Aufgaben',
    footer: 'Automatische Nachricht des QMS.',
    reminderSubject: 'QMS: {0} überfällig, {1} offen',
    hello: 'Hallo {0}',
    reminderLead: 'Im QMS sind folgende Punkte fällig:',
    pendingApprovals: 'Offene Freigaben:',
    reminderFooter: 'Automatische Erinnerung des QMS.',
    process: 'Prozess',
    document: 'Dokument',
    kpi: 'Kennzahl',
    reviewSubject: 'Prüfung angefordert: {0}',
    reviewLead: '{0} bittet um Prüfung von «{1}»{2}.',
    reviewedLead: '{0} hat «{1}» geprüft und bittet um Freigabe.'
  },
  en: {
    requestSubject: 'Approval requested: {0}',
    requestLead: '{0} requests approval of «{1}»{2}.',
    version: ' (version {0})',
    approvedSubject: 'Approved: {0}',
    rejectedSubject: 'Rejected: {0}',
    approvedLead: '{0} approved «{1}».',
    rejectedLead: '{0} rejected «{1}».',
    open: 'Open',
    tasks: 'My tasks',
    footer: 'Automatic message from the QMS.',
    reminderSubject: 'QMS: {0} overdue, {1} open',
    hello: 'Hello {0}',
    reminderLead: 'The following items are due in the QMS:',
    pendingApprovals: 'Open approvals:',
    reminderFooter: 'Automatic reminder from the QMS.',
    process: 'Process',
    document: 'Document',
    kpi: 'KPI',
    reviewSubject: 'Review requested: {0}',
    reviewLead: '{0} requests a review of «{1}»{2}.',
    reviewedLead: '{0} reviewed «{1}» and requests approval.'
  },
  fr: {
    requestSubject: 'Approbation demandée : {0}',
    requestLead: '{0} demande l\'approbation de «{1}»{2}.',
    version: ' (version {0})',
    approvedSubject: 'Approuvé : {0}',
    rejectedSubject: 'Refusé : {0}',
    approvedLead: '{0} a approuvé «{1}».',
    rejectedLead: '{0} a refusé «{1}».',
    open: 'Ouvrir',
    tasks: 'Mes tâches',
    footer: 'Message automatique du QMS.',
    reminderSubject: 'QMS : {0} en retard, {1} ouverts',
    hello: 'Bonjour {0}',
    reminderLead: 'Les points suivants sont échus dans le QMS :',
    pendingApprovals: 'Approbations ouvertes :',
    reminderFooter: 'Rappel automatique du QMS.',
    process: 'Processus',
    document: 'Document',
    kpi: 'Indicateur',
    reviewSubject: 'Vérification demandée : {0}',
    reviewLead: '{0} demande la vérification de «{1}»{2}.',
    reviewedLead: '{0} a vérifié «{1}» et demande l\'approbation.'
  },
  it: {
    requestSubject: 'Approvazione richiesta: {0}',
    requestLead: '{0} chiede l\'approvazione di «{1}»{2}.',
    version: ' (versione {0})',
    approvedSubject: 'Approvato: {0}',
    rejectedSubject: 'Respinto: {0}',
    approvedLead: '{0} ha approvato «{1}».',
    rejectedLead: '{0} ha respinto «{1}».',
    open: 'Apri',
    tasks: 'Le mie attività',
    footer: 'Messaggio automatico del QMS.',
    reminderSubject: 'QMS: {0} scaduti, {1} aperti',
    hello: 'Ciao {0}',
    reminderLead: 'Nel QMS sono in scadenza i seguenti punti:',
    pendingApprovals: 'Approvazioni aperte:',
    reminderFooter: 'Promemoria automatico del QMS.',
    process: 'Processo',
    document: 'Documento',
    kpi: 'Indicatore',
    reviewSubject: 'Verifica richiesta: {0}',
    reviewLead: '{0} chiede la verifica di «{1}»{2}.',
    reviewedLead: '{0} ha verificato «{1}» e chiede l\'approvazione.'
  }
};

export function text(language: QmsLanguage, key: string, ...args: string[]): string {
  return args.reduce((t, a, i) => t.split(`{${i}}`).join(a), TEXTS[language][key] || key);
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function mailHtml(lead: string, comment: string | undefined, links: [string, string][], footer: string): string {
  return `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1f2937">` +
    `<p>${escapeHtml(lead)}</p>` +
    (comment ? `<blockquote style="margin:12px 0;padding:8px 12px;border-left:3px solid #c7d2fe;color:#374151">${escapeHtml(comment)}</blockquote>` : '') +
    links.map(([label, url]) => `<p><a href="${escapeHtml(url)}">${escapeHtml(label)}</a></p>`).join('') +
    `<p style="color:#6b7280;font-size:12px">${escapeHtml(footer)}</p></div>`;
}

export class Mailer {
  public constructor(private readonly _credential: TokenCredential, private readonly _sender: string | undefined) {}

  public get enabled(): boolean {
    return !!this._sender;
  }

  /** Liefert false, wenn kein Absender konfiguriert ist oder der Versand fehlschlägt (der Workflow läuft trotzdem). */
  public async send(to: (string | undefined)[], subject: string, html: string, log?: (msg: string) => void): Promise<boolean> {
    const recipients: string[] = to.filter((v, i, a): v is string => !!v && a.indexOf(v) === i);
    if (recipients.length === 0) {
      return true;
    }
    if (!this._sender) {
      return false;
    }
    try {
      const token = await this._credential.getToken('https://graph.microsoft.com/.default');
      const response: Response = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(this._sender)}/sendMail`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token ? token.token : ''}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            subject,
            body: { contentType: 'HTML', content: html },
            toRecipients: recipients.map(address => ({ emailAddress: { address } }))
          },
          saveToSentItems: true
        })
      });
      if (!response.ok) {
        if (log) { log(`Mail an ${recipients.length} Empfänger fehlgeschlagen: ${response.status} ${(await response.text()).substring(0, 200)}`); }
        return false;
      }
      return true;
    } catch (e) {
      if (log) { log(`Mail fehlgeschlagen: ${(e as Error).message}`); }
      return false;
    }
  }
}
