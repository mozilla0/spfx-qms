/**
 * Wiedervorlage per Mail: fasst pro verantwortlicher Person alle überfälligen und bald fälligen
 * Prüfungen, Termine und offenen Freigaben zusammen (täglich per Timer oder auf Knopfdruck).
 */
import { IBackendConfig, QmsLanguage } from './config';
import { escapeHtml, Mailer, text } from './mail';
import { Json, SharePointClient } from './sharepoint';
import { DUE_RULES, kpiNextDue } from '../../src/common/core/dueRules';
import { getListUrl } from '../../src/common/qmsSchema';
import { parseApprovalStatus, parseProcessStatus } from '../../src/common/core/status';

export interface IReminderResult {
  recipients: number;
  items: number;
  failed: number;
  withoutOwner: number;
}

export interface IDueEntry {
  title: string;
  url: string;
  due: Date;
  list: string;
  overdue: boolean;
}

interface IPerson { email: string; title: string }

interface IDigest {
  person: IPerson;
  due: IDueEntry[];
  approvals: string[];
}

function odataDate(date: Date): string {
  return `datetime'${date.toISOString()}'`;
}

function person(value: Json | undefined): IPerson | undefined {
  return value && value.EMail ? { email: String(value.EMail).toLowerCase(), title: value.Title } : undefined;
}

export function formatDay(date: Date, language: QmsLanguage): string {
  const d: string = ('0' + date.getDate()).slice(-2);
  const m: string = ('0' + (date.getMonth() + 1)).slice(-2);
  return language === 'en' ? `${date.getFullYear()}-${m}-${d}` : `${d}.${m}.${date.getFullYear()}`;
}

/** Digest-Mail einer Person (exportiert für Tests). */
export function reminderHtml(digest: IDigest, tasksUrl: string, language: QmsLanguage): string {
  const rows: string = digest.due.map(d =>
    `<tr><td style="padding:4px 8px;color:${d.overdue ? '#b42318' : '#9a5b00'};white-space:nowrap">${escapeHtml(formatDay(d.due, language))}</td>` +
    `<td style="padding:4px 8px"><a href="${escapeHtml(d.url)}">${escapeHtml(d.title)}</a></td>` +
    `<td style="padding:4px 8px;color:#6b7280">${escapeHtml(d.list)}</td></tr>`).join('');
  return `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1f2937">` +
    `<p>${escapeHtml(text(language, 'hello', digest.person.title))}</p><p>${escapeHtml(text(language, 'reminderLead'))}</p>` +
    (digest.due.length ? `<table style="border-collapse:collapse;font-size:13px">${rows}</table>` : '') +
    (digest.approvals.length ? `<p><strong>${escapeHtml(text(language, 'pendingApprovals'))}</strong> ${digest.approvals.map(escapeHtml).join(', ')}</p>` : '') +
    `<p><a href="${escapeHtml(tasksUrl)}">${escapeHtml(text(language, 'tasks'))}</a></p>` +
    `<p style="color:#6b7280;font-size:12px">${escapeHtml(text(language, 'reminderFooter'))}</p></div>`;
}

export async function sendReminders(
  sp: SharePointClient,
  config: IBackendConfig,
  mailer: Mailer,
  options: { horizonDays?: number; tasksPageUrl?: string },
  log: (message: string) => void
): Promise<IReminderResult> {
  const lang: QmsLanguage = config.language;
  const now: Date = new Date();
  const horizon: Date = new Date(now.getTime() + (options.horizonDays || config.reminderHorizonDays) * 86400000);
  const until: string = odataDate(horizon);
  const digests: Map<string, IDigest> = new Map<string, IDigest>();
  const entry = (p: IPerson): IDigest => {
    if (!digests.has(p.email)) {
      digests.set(p.email, { person: p, due: [], approvals: [] });
    }
    return digests.get(p.email)!;
  };
  let withoutOwner: number = 0;
  const addDue = (owners: IPerson[], item: Omit<IDueEntry, 'overdue'>): void => {
    if (owners.length === 0) {
      withoutOwner++;
      return;
    }
    // Wie in Cockpit und «Meine Aufgaben»: an die erste verantwortliche Person
    entry(owners[0]).due.push({ ...item, overdue: item.due.getTime() < now.getTime() });
  };

  // Rolleninhaber (Fallback, wenn kein Eigner gesetzt ist)
  const roles: Json[] = await sp.query('roles', '$select=Id,QmsRoleOwners/Title,QmsRoleOwners/EMail&$expand=QmsRoleOwners');
  const ownersOfRole = (roleId?: number): IPerson[] => {
    const role: Json | undefined = roles.filter(r => r.Id === roleId)[0];
    return role ? ((role.QmsRoleOwners || []) as Json[]).map(person).filter((p): p is IPerson => !!p) : [];
  };

  // Prozesse
  const processes: Json[] = await sp.query('processes',
    `$select=Id,Title,QmsStatus,QmsNextReview,QmsRoleId,QmsProcessOwner/Title,QmsProcessOwner/EMail&$expand=QmsProcessOwner&$filter=QmsNextReview le ${until}`);
  processes.filter(p => parseProcessStatus(p.QmsStatus) !== 'archived' && p.QmsNextReview).forEach(p => {
    const owner: IPerson | undefined = person(p.QmsProcessOwner);
    addDue(owner ? [owner] : ownersOfRole(p.QmsRoleId), {
      title: p.Title, url: `${sp.siteUrl}/${config.processPage}?pid=${p.Id}`, due: new Date(p.QmsNextReview), list: text(lang, 'process')
    });
  });

  // Dokumente
  const docs: Json[] = await sp.query('documents',
    `$select=Id,Title,FileLeafRef,FileRef,FSObjType,QmsNextReview,QmsDocRoleId,QmsDocOwner/Title,QmsDocOwner/EMail&$expand=QmsDocOwner&$filter=QmsNextReview le ${until}`);
  docs.filter(d => Number(d.FSObjType) !== 1 && d.QmsNextReview).forEach(d => {
    const owner: IPerson | undefined = person(d.QmsDocOwner);
    addDue(owner ? [owner] : ownersOfRole(d.QmsDocRoleId), {
      title: d.Title || d.FileLeafRef, url: sp.absoluteUrl(d.FileRef), due: new Date(d.QmsNextReview), list: text(lang, 'document')
    });
  });

  // Register mit Terminen
  for (const rule of DUE_RULES) {
    try {
      const select: string[] = ['Id', 'Title', rule.dueField];
      const expand: string[] = [];
      if (rule.statusField) { select.push(rule.statusField); }
      if (rule.ownerField) { select.push(`${rule.ownerField}/Title`, `${rule.ownerField}/EMail`); expand.push(rule.ownerField); }
      const items: Json[] = await sp.query(rule.key,
        `$select=${select.join(',')}${expand.length ? `&$expand=${expand.join(',')}` : ''}&$filter=${rule.dueField} le ${until}`);
      const listUrl: string = getListUrl(sp.webServerRelativeUrl, rule.key);
      items.filter(i => i[rule.dueField] && (!rule.openStatuses || !rule.statusField || rule.openStatuses.indexOf(i[rule.statusField]) >= 0))
        .forEach(i => {
          const owner: IPerson | undefined = rule.ownerField ? person(i[rule.ownerField]) : undefined;
          addDue(owner ? [owner] : [], {
            title: i.Title, url: sp.absoluteUrl(`${listUrl}/DispForm.aspx?ID=${i.Id}`), due: new Date(i[rule.dueField]), list: rule.title
          });
        });
    } catch (e) {
      log(`Register ${rule.key} übersprungen: ${(e as Error).message}`);
    }
  }

  // Kennzahlen: nächste Messung gemäss Erhebungsrhythmus (ab v2.4)
  try {
    const kpis: Json[] = await sp.query('kpis',
      '$select=Id,Title,Created,QmsKpiMeasuredOn,QmsKpiFrequency,QmsOwner/Title,QmsOwner/EMail&$expand=QmsOwner');
    const kpiList: string = getListUrl(sp.webServerRelativeUrl, 'kpis');
    kpis.forEach(k => {
      const due: Date = kpiNextDue(k);
      if (due.getTime() <= horizon.getTime()) {
        const owner: IPerson | undefined = person(k.QmsOwner);
        addDue(owner ? [owner] : [], { title: k.Title, url: sp.absoluteUrl(`${kpiList}/DispForm.aspx?ID=${k.Id}`), due, list: text(lang, 'kpi') });
      }
    });
  } catch (e) {
    log(`Kennzahlen übersprungen: ${(e as Error).message}`);
  }

  // Offene Freigaben (neue Codes und Werte älterer Installationen)
  const pending: Json[] = await sp.query('approvals',
    "$select=Id,Title,QmsApprovalVersion,QmsApprovalStatus,QmsApprovalApprovers/Title,QmsApprovalApprovers/EMail" +
    "&$expand=QmsApprovalApprovers&$filter=QmsApprovalStatus eq 'pending' or QmsApprovalStatus eq 'Ausstehend'");
  pending.filter(a => parseApprovalStatus(a.QmsApprovalStatus) === 'pending').forEach(a => {
    ((a.QmsApprovalApprovers || []) as Json[]).map(person).filter((p): p is IPerson => !!p).forEach(p =>
      entry(p).approvals.push(`${a.Title}${a.QmsApprovalVersion ? ` (v${a.QmsApprovalVersion})` : ''}`));
  });

  const tasksUrl: string = options.tasksPageUrl || `${sp.siteUrl}/${config.tasksPage}`;
  let failed: number = 0;
  let items: number = 0;
  for (const digest of Array.from(digests.values())) {
    digest.due.sort((a, b) => a.due.getTime() - b.due.getTime());
    items += digest.due.length + digest.approvals.length;
    const overdue: number = digest.due.filter(d => d.overdue).length;
    const ok: boolean = await mailer.send([digest.person.email],
      text(lang, 'reminderSubject', String(overdue), String(digest.due.length - overdue + digest.approvals.length)),
      reminderHtml(digest, tasksUrl, lang), log);
    if (!ok) {
      failed++;
    }
  }
  log(`Erinnerungen ${sp.siteUrl}: ${digests.size} Personen, ${items} Punkte, ${failed} fehlgeschlagen`);
  return { recipients: digests.size, items, failed, withoutOwner };
}
