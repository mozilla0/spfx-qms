import { QmsService } from './QmsService';
import { IQmsDueItem, IQmsPerson } from './models';
import { IQmsTaskData, loadTaskData } from './qmsTasks';
import { formatDate } from './ui/components';

export interface IQmsReminderResult {
  recipients: number;
  items: number;
  failed: number;
  withoutOwner: number;
}

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function absolute(svc: QmsService, url: string): string {
  return /^https?:\/\//i.test(url) ? url : svc.absoluteUrl(url);
}

/**
 * Wiedervorlage per Mail: fasst pro verantwortlicher Person alle überfälligen und bald fälligen
 * Prüfungen, Termine und offenen Freigaben zusammen. Versand über Microsoft Graph im Namen
 * der ausführenden Person. Für den automatischen täglichen Versand siehe scripts/Send-QmsReminders.ps1.
 */
export async function sendReminders(svc: QmsService, horizonDays: number, processPageUrl: string, tasksPageUrl: string): Promise<IQmsReminderResult> {
  const data: IQmsTaskData = await loadTaskData(svc, { mineOnly: false, horizonDays, processPageUrl }, true);
  const byPerson: Map<string, { person: IQmsPerson; due: IQmsDueItem[]; approvals: string[] }> = new Map();
  const entry = (p: IQmsPerson): { person: IQmsPerson; due: IQmsDueItem[]; approvals: string[] } => {
    const key: string = (p.email || '').toLowerCase();
    if (!byPerson.has(key)) {
      byPerson.set(key, { person: p, due: [], approvals: [] });
    }
    return byPerson.get(key)!;
  };

  let withoutOwner: number = 0;
  data.due.forEach(item => {
    if (item.owner && item.owner.email) {
      entry(item.owner).due.push(item);
    } else {
      withoutOwner++;
    }
  });
  data.approvals.filter(a => a.status === 'Ausstehend').forEach(a => {
    a.approvers.filter(p => !!p.email).forEach(p => entry(p).approvals.push(`${a.title}${a.version ? ` (v${a.version})` : ''}`));
  });

  let failed: number = 0;
  let items: number = 0;
  for (const { person, due, approvals } of Array.from(byPerson.values())) {
    items += due.length + approvals.length;
    const rows: string = due.map(d =>
      `<tr><td style="padding:4px 8px;color:${d.overdue ? '#b42318' : '#9a5b00'};white-space:nowrap">${esc(formatDate(d.due))}</td>` +
      `<td style="padding:4px 8px"><a href="${esc(absolute(svc, d.url))}">${esc(d.title)}</a></td>` +
      `<td style="padding:4px 8px;color:#6b7280">${esc(d.list)}</td></tr>`).join('');
    const html: string = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1f2937">` +
      `<p>Hallo ${esc(person.title)}</p><p>Im QMS sind folgende Punkte fällig:</p>` +
      (due.length ? `<table style="border-collapse:collapse;font-size:13px">${rows}</table>` : '') +
      (approvals.length ? `<p><strong>Offene Freigaben:</strong> ${approvals.map(esc).join(', ')}</p>` : '') +
      `<p><a href="${esc(tasksPageUrl)}">Meine Aufgaben öffnen</a></p>` +
      `<p style="color:#6b7280;font-size:12px">Automatische Erinnerung des QMS.</p></div>`;
    const ok: boolean = await svc.sendMail([person.email || ''],
      `QMS: ${due.filter(d => d.overdue).length} überfällig, ${due.filter(d => !d.overdue).length + approvals.length} offen`, html);
    if (!ok) {
      failed++;
    }
  }
  return { recipients: byPerson.size, items, failed, withoutOwner };
}
