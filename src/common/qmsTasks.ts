import { QmsService, RawItem, toDate, toPerson } from './QmsService';
import { IQmsAck, IQmsApproval, IQmsCurrentUser, IQmsDocument, IQmsDueItem, IQmsLandscape, IQmsPerson, IQmsRole, QmsModerationStatus } from './models';
import { getRegister, IRegisterDef, registerQuery } from './registers';
import { majorVersion } from './core/workflowRules';
import * as strings from 'QmsStrings';
import { processUrl } from './links';
import { kpiNextDue } from './kpis';
import { t } from './i18n';

/** Gesammelte Aufgaben und Fälligkeiten (für «Meine Aufgaben» und das Cockpit). */
export interface IQmsTaskData {
  me: IQmsCurrentUser;
  approvals: IQmsApproval[];
  toDecide: IQmsApproval[];
  myRequests: IQmsApproval[];
  due: IQmsDueItem[];
  acksOpen: IQmsDocument[];
  documents: IQmsDocument[];
  acks: IQmsAck[];
  audience: IQmsPerson[];
  registers: Partial<Record<string, RawItem[]>>;
}

export interface IQmsTaskOptions {
  /** Nur Elemente der aktuellen Person. */
  mineOnly: boolean;
  /** Vorlauf in Tagen für «bald fällig». */
  horizonDays: number;
  processPageUrl: string;
}

/** Register, deren Termine in Aufgaben und Cockpit einfliessen. */
const DUE_REGISTERS: string[] = ['kpis', 'risks', 'actions', 'audits', 'reviews', 'suppliers', 'legal', 'trainings', 'incidents', 'soa', 'assets'];

async function safe<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise;
  } catch {
    return fallback; // Liste fehlt (ältere Einrichtung) oder keine Rechte
  }
}

export async function loadTaskData(svc: QmsService, options: IQmsTaskOptions, force?: boolean): Promise<IQmsTaskData> {
  const [me, landscape, roles, documents, approvals, acks, audience] = await Promise.all([
    svc.getCurrentUser(),
    svc.getLandscape(force),
    safe(svc.getRoles(), [] as IQmsRole[]),
    safe(svc.getAllDocuments(force), [] as IQmsDocument[]),
    safe(svc.getApprovals(force), [] as IQmsApproval[]),
    safe(svc.getAcks(force), [] as IQmsAck[]),
    safe(svc.getAudience(), [] as IQmsPerson[])
  ]);

  const registers: Partial<Record<string, RawItem[]>> = {};
  await Promise.all(DUE_REGISTERS.map(async key => {
    const def: IRegisterDef | undefined = getRegister(key);
    if (def) {
      const q = registerQuery(def);
      registers[key] = await safe(svc.getRegisterItems(def.key, q.select, q.expand, force), [] as RawItem[]);
    }
  }));

  const now: number = Date.now();
  const horizon: number = now + options.horizonDays * 86400000;
  const roleOwners = (roleId?: number): IQmsPerson[] => {
    const role: IQmsRole | undefined = roles.filter(r => r.id === roleId)[0];
    return role ? role.owners : [];
  };
  const isMine = (people: (IQmsPerson | undefined)[]): boolean => people.some(p => !!p && p.id === me.id);
  const due: IQmsDueItem[] = [];
  const pushDue = (item: Omit<IQmsDueItem, 'overdue'>, people: (IQmsPerson | undefined)[]): void => {
    if (!item.due || item.due.getTime() > horizon) {
      return;
    }
    if (options.mineOnly && !isMine(people)) {
      return;
    }
    due.push({ ...item, overdue: item.due.getTime() < now });
  };

  // Prozesse: Prozesseigner bzw. Inhaber der Rolle
  (landscape as IQmsLandscape).processes.filter(p => p.status !== 'archived').forEach(p => {
    const owners: IQmsPerson[] = p.owner ? [p.owner] : roleOwners(p.role && p.role.id);
    pushDue({ kind: 'review', list: strings.TargetProcess, title: p.title, url: processUrl(options.processPageUrl, p.id), due: p.nextReview,
      owner: owners[0], meta: p.group ? p.group.title : undefined }, owners);
  });

  // Dokumente: Dokumentverantwortliche bzw. Rolleninhaber
  documents.forEach(d => {
    const owners: IQmsPerson[] = d.owner ? [d.owner] : roleOwners(d.role && d.role.id);
    pushDue({ kind: 'review', list: strings.TargetDocument, title: d.title || d.name, url: d.serverRelativeUrl, due: d.nextReview,
      owner: owners[0], meta: d.process ? d.process.title : undefined }, owners);
  });

  // Register mit Terminen
  DUE_REGISTERS.forEach(key => {
    const def: IRegisterDef | undefined = getRegister(key);
    if (!def || !def.dueField) {
      return;
    }
    (registers[key] || []).forEach(row => {
      const status: string | undefined = def.statusField ? row[def.statusField] : undefined;
      if (def.openStatuses && status && def.openStatuses.indexOf(status) < 0) {
        return;
      }
      const owner: IQmsPerson | undefined = def.ownerField ? toPerson(row[def.ownerField]) : undefined;
      pushDue({
        kind: key === 'actions' ? 'action' : 'review',
        list: t(def.title),
        title: row.Title,
        url: svc.displayFormUrl(def.key, row.Id),
        due: toDate(row[def.dueField!]),
        owner,
        meta: status
      }, [owner]);
    });
  });
  // Kennzahlen: nächste Messung gemäss Erhebungsrhythmus
  (registers.kpis || []).forEach(row => {
    const owner: IQmsPerson | undefined = toPerson(row.QmsOwner);
    pushDue({ kind: 'review', list: t('Kennzahl'), title: row.Title, url: svc.displayFormUrl('kpis', row.Id), due: kpiNextDue(row),
      owner, meta: t('Messung fällig') }, [owner]);
  });
  due.sort((a, b) => (a.due ? a.due.getTime() : 0) - (b.due ? b.due.getTime() : 0));

  // Freigaben
  const pending: IQmsApproval[] = approvals.filter(a => a.status === 'pending');
  const toDecide: IQmsApproval[] = pending.filter(a => a.approvers.some(p => p.id === me.id) && (!a.requester || a.requester.id !== me.id));
  const myRequests: IQmsApproval[] = pending.filter(a => a.requester && a.requester.id === me.id);

  // Lesebestätigungen: freigegebene Pflichtdokumente ohne Bestätigung der aktuellen Hauptversion
  const acksOpen: IQmsDocument[] = documents.filter(d => d.requiresAck && isReleased(d) &&
    !acks.some(a => a.docId === d.id && a.version === majorVersion(d.uiVersion) && a.user && a.user.id === me.id));

  return { me, approvals, toDecide: options.mineOnly ? toDecide : pending, myRequests, due, acksOpen, documents, acks, audience, registers };
}

export function isReleased(doc: IQmsDocument): boolean {
  return doc.moderationStatus === undefined || doc.moderationStatus === QmsModerationStatus.Approved;
}

/** Quote der Lesebestätigungen über alle Pflichtdokumente (0–100) und Details je Dokument. */
export function ackStatistics(data: Pick<IQmsTaskData, 'documents' | 'acks' | 'audience'>): {
  rate?: number;
  rows: { doc: IQmsDocument; version: string; confirmed: IQmsPerson[]; missing: IQmsPerson[] }[];
} {
  const rows = data.documents.filter(d => d.requiresAck && isReleased(d)).map(doc => {
    const version: string = majorVersion(doc.uiVersion);
    const confirmedIds: number[] = data.acks.filter(a => a.docId === doc.id && a.version === version && a.user).map(a => a.user!.id);
    return {
      doc,
      version,
      confirmed: data.audience.filter(p => confirmedIds.indexOf(p.id) >= 0),
      missing: data.audience.filter(p => confirmedIds.indexOf(p.id) < 0)
    };
  });
  const total: number = rows.reduce((n, r) => n + r.confirmed.length + r.missing.length, 0);
  const done: number = rows.reduce((n, r) => n + r.confirmed.length, 0);
  return { rate: total > 0 ? Math.round((done / total) * 100) : undefined, rows };
}
