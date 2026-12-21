import * as React from 'react';
import { QmsService, RawItem, toDate, toPerson } from '../../../common/QmsService';
import { getListDef, QmsListKey } from '../../../common/qmsSchema';
import { IQmsApproval, IQmsDocument, IQmsLandscape, IQmsProcess, IQmsRole } from '../../../common/models';
import { cx, formatDate, processStatusLabel, QmsButton, QmsCard, QmsChip, QmsEmpty, QmsError, QmsSkeleton, useAsync } from '../../../common/ui/components';
import { QmsIcon, QmsIconName } from '../../../common/ui/QmsIcon';
import { ISO_27001, ISO_9001, INormClause, parseNormRefs, QmsStandard, refCovers, REGISTER_EVIDENCE } from '../../../common/norms';
import { formatKpiValue, kpiState } from '../../../common/kpis';
import { riskScore } from '../../../common/registers';
import { processUrl } from '../../../common/links';
import { qmsLocale, t } from '../../../common/i18n';
import styles from './Reports.module.scss';

export interface IReportsProps {
  service: QmsService;
  title?: string;
  processPageUrl: string;
  initialTab?: string;
}

type Tab = 'coverage' | 'review' | 'audit' | 'raci';

interface IReportData {
  landscape: IQmsLandscape;
  roles: IQmsRole[];
  documents: IQmsDocument[];
  approvals: IQmsApproval[];
  reg: Partial<Record<QmsListKey, RawItem[]>>;
}

const REPORT_LISTS: QmsListKey[] = ['kpis', 'risks', 'actions', 'audits', 'reviews', 'suppliers', 'incidents', 'soa', 'trainings', 'legal'];

/** Select/Expand für alle Spalten einer QMS-Liste. */
function fullQuery(key: QmsListKey): { select: string[]; expand: string[] } {
  const select: string[] = ['Id', 'Title', 'Created', 'Modified'];
  const expand: string[] = [];
  getListDef(key).fields.forEach(f => {
    if (f.kind === 'User' || f.kind === 'UserMulti') {
      select.push(`${f.name}/Id`, `${f.name}/Title`, `${f.name}/EMail`);
      expand.push(f.name);
    } else if (f.kind === 'Lookup' || f.kind === 'LookupMulti') {
      select.push(`${f.name}/Id`, `${f.name}/Title`);
      expand.push(f.name);
    } else if (f.kind !== 'Category') {
      select.push(f.name);
    }
  });
  return { select, expand };
}

async function loadData(svc: QmsService): Promise<IReportData> {
  const safe = <T,>(p: Promise<T>, f: T): Promise<T> => p.catch(() => f);
  const [landscape, roles, documents, approvals] = await Promise.all([
    svc.getLandscape(), safe(svc.getRoles(), [] as IQmsRole[]), safe(svc.getAllDocuments(), [] as IQmsDocument[]),
    safe(svc.getApprovals(), [] as IQmsApproval[])
  ]);
  const reg: Partial<Record<QmsListKey, RawItem[]>> = {};
  await Promise.all(REPORT_LISTS.map(async key => {
    const q = fullQuery(key);
    reg[key] = await safe(svc.getRegisterItems(key, q.select, q.expand), [] as RawItem[]);
  }));
  return { landscape, roles, documents, approvals, reg };
}

const PRINT_CSS: string = `
@page { size: A4; margin: 16mm 14mm; }
body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 10.5pt; color: #14181d; }
h1 { font-size: 18pt; margin: 0 0 4pt; } h2 { font-size: 12.5pt; margin: 16pt 0 6pt; border-bottom: 1px solid #ccd; padding-bottom: 3pt; }
h3 { font-size: 11pt; margin: 10pt 0 4pt; }
.qrp-meta { color: #555; margin-bottom: 10pt; } .qrp-muted { color: #666; }
table { width: 100%; border-collapse: collapse; margin: 4pt 0 8pt; page-break-inside: auto; }
th, td { border: 1px solid #c8cdd4; padding: 3pt 5pt; text-align: left; vertical-align: top; font-size: 9.5pt; }
th { background: #eef1f5; } tr { page-break-inside: avoid; }
.qrp-placeholder { border: 1px dashed #99a; min-height: 40pt; padding: 6pt; color: #667; margin: 4pt 0 8pt; }
.qrp-chip { display: inline-block; padding: 0 5pt; border-radius: 8pt; border: 1px solid #bbb; font-size: 8.5pt; }
.qrp-ok { background: #e3f4ea; } .qrp-warn { background: #fdf1d6; } .qrp-bad { background: #fbe2e2; }
.qrp-sign { display: flex; gap: 24pt; margin-top: 28pt; } .qrp-sign div { flex: 1; border-top: 1px solid #333; padding-top: 3pt; font-size: 9pt; }
.qrp-stats { display: flex; gap: 8pt; flex-wrap: wrap; margin: 4pt 0 8pt; }
.qrp-stat { border: 1px solid #c8cdd4; border-radius: 6pt; padding: 4pt 8pt; } .qrp-stat b { font-size: 13pt; display: block; }
.qrp-noprint { display: none; }
`;

/** Bericht über einen unsichtbaren Frame drucken (Browser-Dialog «Als PDF speichern»). */
function printReport(title: string, element: HTMLElement | undefined): void {
  if (!element) { return; }
  const frame: HTMLIFrameElement = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  if (!frame.contentDocument || !frame.contentWindow) { return; }
  const doc: Document = frame.contentDocument;
  doc.open();
  doc.write(`<!DOCTYPE html><html lang="${qmsLocale()}"><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title>` +
    `<style>${PRINT_CSS}</style></head><body>${element.innerHTML}</body></html>`);
  doc.close();
  setTimeout(() => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    setTimeout(() => frame.remove(), 1000);
  }, 250);
}


// --- kleine Bausteine -------------------------------------------------------------

const toneClass = (tone: 'ok' | 'warn' | 'bad' | 'none'): string => (tone === 'ok' ? 'qrp-ok' : tone === 'warn' ? 'qrp-warn' : tone === 'bad' ? 'qrp-bad' : '');
const Chip: React.FC<{ tone?: 'ok' | 'warn' | 'bad' | 'none'; children?: React.ReactNode }> = ({ tone = 'none', children }) =>
  <span className={cx('qrp-chip', toneClass(tone))}>{children}</span>;
const Placeholder: React.FC<{ text?: string }> = ({ text }) =>
  <div className="qrp-placeholder">{text || t('Manuell ergänzen.')}</div>;
const Stat: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) =>
  <div className="qrp-stat"><b>{value}</b>{label}</div>;
const person = (v: RawItem | undefined): string => (toPerson(v) ? toPerson(v)!.title : '');
const dateOf = (v: string | undefined): string => formatDate(toDate(v));
const inRange = (v: string | undefined, from: Date, to: Date): boolean => {
  const d: Date | undefined = toDate(v);
  return !!d && d.getTime() >= from.getTime() && d.getTime() <= to.getTime() + 86399999;
};
const stateTone = (s: string): 'ok' | 'warn' | 'bad' | 'none' =>
  s === 'Erreicht' ? 'ok' : s === 'Knapp verfehlt' ? 'warn' : s === 'Verfehlt' ? 'bad' : 'none';

// --- Normabdeckung ----------------------------------------------------------------

const Coverage: React.FC<{ data: IReportData; processPageUrl: string; standard: QmsStandard }> = ({ data, processPageUrl, standard }) => {
  const catalog: INormClause[] = standard === '9001' ? ISO_9001 : ISO_27001;
  const procs: IQmsProcess[] = data.landscape.processes.filter(p => p.status !== 'archived');
  const rows = catalog.map(c => {
    const p: IQmsProcess[] = procs.filter(x => parseNormRefs(x.normReference).some(r => r.standard === standard && refCovers(r.clause, c.id)));
    const d: IQmsDocument[] = data.documents.filter(x => parseNormRefs(x.normReference).some(r => r.standard === standard && refCovers(r.clause, c.id)));
    const r = REGISTER_EVIDENCE.filter(e => e.clauses[standard].indexOf(c.id) >= 0 &&
      (e.key === 'approvals' ? data.approvals.length > 0 : (data.reg[e.key as QmsListKey] || []).length > 0));
    return { clause: c, processes: p, documents: d, registers: r, covered: p.length + d.length + r.length > 0 };
  });
  const covered: number = rows.filter(r => r.covered).length;
  const soa: RawItem[] = (data.reg.soa || []).filter(r => r.QmsApplicable !== 'Nein');
  const soaDone: number = soa.filter(r => r.QmsImplementation === 'Umgesetzt').length;
  return (
    <>
      <h1>{t('Normabdeckung')} ISO {standard === '9001' ? '9001:2015' : '27001:2022'}</h1>
      <div className="qrp-meta">{t('Stand')} {formatDate(new Date())}</div>
      <div className="qrp-stats">
        <Stat label={t('Kapitel abgedeckt')} value={`${covered} / ${rows.length}`} />
        <Stat label={t('Abdeckung')} value={`${Math.round((covered / rows.length) * 100)} %`} />
        {standard === '27001' && <Stat label={t('Anhang A umgesetzt')} value={soa.length ? `${soaDone} / ${soa.length}` : '–'} />}
      </div>
      <table>
        <thead><tr><th style={{ width: '9%' }}>{t('Kapitel')}</th><th style={{ width: '31%' }}>{t('Anforderung')}</th><th>{t('Nachweise')}</th><th style={{ width: '12%' }}>{t('Status')}</th></tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.clause.id}>
              <td><b>{r.clause.id}</b></td>
              <td>{t(r.clause.title)}</td>
              <td>
                {r.processes.map(p => <div key={`p${p.id}`}><a href={processUrl(processPageUrl, p.id)}>{p.title}</a> <span className="qrp-muted">({t('Prozess')})</span></div>)}
                {r.documents.map(d => <div key={`d${d.id}`}>{d.title || d.name}{d.docNumber ? ` · ${d.docNumber}` : ''} <span className="qrp-muted">({t('Dokument')})</span></div>)}
                {r.registers.map(e => <div key={e.key}>{t(e.title)} <span className="qrp-muted">({t('Register')})</span></div>)}
              </td>
              <td>{r.covered ? <Chip tone="ok">{t('Abgedeckt')}</Chip> : <Chip tone="bad">{t('Lücke')}</Chip>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="qrp-muted">{t('Nachweise stammen aus dem Feld «Normbezug» der Prozesse und Dokumente (z. B. «ISO 9001:2015 Kap. 8.2, 8.5») sowie aus befüllten Registern.')}</p>
    </>
  );
};

// --- Management-Review -------------------------------------------------------------

const ManagementReview: React.FC<{ data: IReportData; from: Date; to: Date }> = ({ data, from, to }) => {
  const reg = (k: QmsListKey): RawItem[] => data.reg[k] || [];
  const actions: RawItem[] = reg('actions');
  const fromReviews: RawItem[] = actions.filter(a => a.QmsActionSource === 'Management-Review');
  const actionsInPeriod: RawItem[] = actions.filter(a => inRange(a.Created, from, to));
  const openActions: RawItem[] = actions.filter(a => ['Offen', 'In Arbeit', 'Umgesetzt'].indexOf(a.QmsRegisterStatus) >= 0);
  const improvements: RawItem[] = actions.filter(a => a.QmsActionType === 'Verbesserung' && a.QmsRegisterStatus !== 'Wirksam');
  const kpis: RawItem[] = reg('kpis');
  const audits: RawItem[] = reg('audits').filter(a => inRange(a.QmsAuditDate, from, to));
  const procs: IQmsProcess[] = data.landscape.processes.filter(p => p.status !== 'archived');
  const overdueProcs: IQmsProcess[] = procs.filter(p => p.nextReview && p.nextReview.getTime() < Date.now());
  const suppliers: RawItem[] = reg('suppliers');
  const incidents: RawItem[] = reg('incidents').filter(i => inRange(i.QmsIncidentDate, from, to));
  const soa: RawItem[] = reg('soa').filter(r => r.QmsApplicable !== 'Nein');
  const trainings: RawItem[] = reg('trainings').filter(i => inRange(i.QmsTrainingDate, from, to));
  const risks: RawItem[] = reg('risks');
  const score = (r: RawItem): number => riskScore(r.QmsResidualLikelihood, r.QmsResidualImpact) ?? riskScore(r.QmsLikelihood, r.QmsImpact) ?? 0;
  const count = (rows: RawItem[], field: string, value: string): number => rows.filter(r => r[field] === value).length;
  const actionTable = (rows: RawItem[]): React.ReactNode => rows.length === 0 ? <p className="qrp-muted">{t('Keine Einträge.')}</p> : (
    <table>
      <thead><tr><th>{t('Massnahme')}</th><th>{t('Art')}</th><th>{t('Verantwortlich')}</th><th>{t('Termin')}</th><th>{t('Status')}</th></tr></thead>
      <tbody>{rows.map(a => <tr key={a.Id}><td>{a.Title}</td><td>{t(a.QmsActionType || '')}</td><td>{person(a.QmsOwner)}</td><td>{dateOf(a.QmsDueDate)}</td><td>{t(a.QmsRegisterStatus || '')}</td></tr>)}</tbody>
    </table>
  );
  return (
    <>
      <h1>{t('Managementbewertung')}</h1>
      <div className="qrp-meta">{t('Berichtszeitraum')} {formatDate(from)} – {formatDate(to)} · {t('erstellt am')} {formatDate(new Date())} · ISO 9001 / ISO 27001 {t('Kap.')} 9.3</div>

      <h2>1 {t('Status der Massnahmen aus vorherigen Managementbewertungen')}</h2>
      {actionTable(fromReviews)}

      <h2>2 {t('Veränderungen bei externen und internen Themen')}</h2>
      <Placeholder />

      <h2>3 {t('Leistung und Wirksamkeit des Managementsystems')}</h2>
      <h3>3.1 {t('Qualitäts- und Sicherheitsziele (Kennzahlen)')}</h3>
      {kpis.length === 0 ? <p className="qrp-muted">{t('Keine Kennzahlen erfasst.')}</p> : (
        <table>
          <thead><tr><th>{t('Kennzahl')}</th><th>{t('Prozess')}</th><th>{t('Ist')}</th><th>{t('Ziel')}</th><th>{t('Zielerreichung')}</th></tr></thead>
          <tbody>{kpis.map(k => {
            const s: string = kpiState(k);
            return <tr key={k.Id}><td>{k.Title}</td><td>{k.QmsKpiProcess ? k.QmsKpiProcess.Title : ''}</td>
              <td>{formatKpiValue(k.QmsKpiActual, k.QmsKpiUnit)}</td><td>{formatKpiValue(k.QmsKpiTarget, k.QmsKpiUnit)}</td>
              <td><Chip tone={stateTone(s)}>{t(s)}</Chip></td></tr>;
          })}</tbody>
        </table>
      )}
      <h3>3.2 {t('Prozesse und dokumentierte Information')}</h3>
      <div className="qrp-stats">
        <Stat label={t('Prozesse freigegeben')} value={procs.filter(p => p.status === 'approved').length} />
        <Stat label={t('in Prüfung / Entwurf')} value={procs.filter(p => p.status !== 'approved').length} />
        <Stat label={t('Überprüfung überfällig')} value={overdueProcs.length} />
        <Stat label={t('Freigaben im Zeitraum')} value={data.approvals.filter(a => a.status === 'approved' && a.stage !== 'review' && a.decidedOn && a.decidedOn >= from && a.decidedOn <= to).length} />
      </div>
      {overdueProcs.length > 0 && <p>{t('Überfällig')}: {overdueProcs.map(p => p.title).join(', ')}</p>}
      <h3>3.3 {t('Kundenzufriedenheit und Rückmeldungen interessierter Parteien')}</h3>
      <Placeholder />
      <h3>3.4 {t('Nichtkonformitäten und Korrekturmassnahmen')}</h3>
      <div className="qrp-stats">
        <Stat label={t('neu im Zeitraum')} value={actionsInPeriod.length} />
        <Stat label={t('offen')} value={openActions.length} />
        <Stat label={t('wirksam')} value={count(actions, 'QmsRegisterStatus', 'Wirksam')} />
        <Stat label={t('unwirksam')} value={count(actions, 'QmsRegisterStatus', 'Unwirksam')} />
      </div>
      <h3>3.5 {t('Ergebnisse von Audits')}</h3>
      {audits.length === 0 ? <p className="qrp-muted">{t('Keine Audits im Zeitraum.')}</p> : (
        <table>
          <thead><tr><th>{t('Audit')}</th><th>{t('Art')}</th><th>{t('Datum')}</th><th>{t('Status')}</th><th>{t('Ergebnis')}</th></tr></thead>
          <tbody>{audits.map(a => <tr key={a.Id}><td>{a.Title}</td><td>{t(a.QmsAuditType || '')}</td><td>{dateOf(a.QmsAuditDate)}</td><td>{t(a.QmsRegisterStatus || '')}</td><td>{a.QmsAuditResult || ''}</td></tr>)}</tbody>
        </table>
      )}
      <h3>3.6 {t('Leistung externer Anbieter')}</h3>
      <div className="qrp-stats">
        <Stat label={t('Bewertung A')} value={count(suppliers, 'QmsSupplierRating', 'A')} />
        <Stat label={t('Bewertung B')} value={count(suppliers, 'QmsSupplierRating', 'B')} />
        <Stat label={t('Bewertung C')} value={count(suppliers, 'QmsSupplierRating', 'C')} />
        <Stat label={t('kritisch')} value={count(suppliers, 'QmsCriticality', 'Hoch')} />
      </div>
      <h3>3.7 {t('Informationssicherheit')}</h3>
      <div className="qrp-stats">
        <Stat label={t('Sicherheitsvorfälle im Zeitraum')} value={incidents.length} />
        <Stat label={t('davon hoch/kritisch')} value={incidents.filter(i => i.QmsSeverity === 'Hoch' || i.QmsSeverity === 'Kritisch').length} />
        <Stat label={t('Anhang A umgesetzt')} value={soa.length ? `${Math.round((soa.filter(r => r.QmsImplementation === 'Umgesetzt').length / soa.length) * 100)} %` : '–'} />
        <Stat label={t('Schulungen im Zeitraum')} value={trainings.length} />
      </div>

      <h2>4 {t('Angemessenheit der Ressourcen')}</h2>
      <Placeholder />

      <h2>5 {t('Wirksamkeit der Massnahmen zu Risiken und Chancen')}</h2>
      <div className="qrp-stats">
        <Stat label={t('Risiken offen')} value={risks.filter(r => r.QmsRiskType !== 'Chance' && ['Offen', 'In Behandlung'].indexOf(r.QmsRegisterStatus) >= 0).length} />
        <Stat label={t('behandelt / akzeptiert')} value={risks.filter(r => ['Behandelt', 'Akzeptiert'].indexOf(r.QmsRegisterStatus) >= 0).length} />
        <Stat label={t('Chancen')} value={risks.filter(r => r.QmsRiskType === 'Chance').length} />
      </div>
      <table>
        <thead><tr><th>{t('Grösste Restrisiken')}</th><th>{t('Wert')}</th><th>{t('Behandlung')}</th><th>{t('Status')}</th></tr></thead>
        <tbody>{risks.filter(r => r.QmsRiskType !== 'Chance').sort((a, b) => score(b) - score(a)).slice(0, 8)
          .map(r => <tr key={r.Id}><td>{r.Title}</td><td>{score(r)}</td><td>{t(r.QmsTreatment || '')}</td><td>{t(r.QmsRegisterStatus || '')}</td></tr>)}</tbody>
      </table>

      <h2>6 {t('Möglichkeiten zur Verbesserung')}</h2>
      {actionTable(improvements)}

      <h2>7 {t('Ergebnisse der Managementbewertung')}</h2>
      <h3>7.1 {t('Entscheidungen zu Verbesserungsmöglichkeiten')}</h3>
      <Placeholder />
      <h3>7.2 {t('Erfordernisse für Änderungen am Managementsystem')}</h3>
      <Placeholder />
      <h3>7.3 {t('Bedarf an Ressourcen')}</h3>
      <Placeholder />
      <div className="qrp-sign"><div>{t('Ort, Datum')}</div><div>{t('Geschäftsleitung')}</div><div>{t('Managementsystem-Verantwortliche/r')}</div></div>
    </>
  );
};

// --- Auditbericht ------------------------------------------------------------------

const AuditReport: React.FC<{ data: IReportData; audit?: RawItem; processPageUrl: string }> = ({ data, audit, processPageUrl }) => {
  if (!audit) {
    return <QmsEmpty icon="search" title={t('Keine Audits erfasst.')} />;
  }
  const ids: number[] = ((audit.QmsAuditProcesses || []) as RawItem[]).map(p => p.Id);
  const procs: IQmsProcess[] = data.landscape.processes.filter(p => ids.indexOf(p.id) >= 0);
  const findings: RawItem[] = (data.reg.actions || []).filter(a => a.QmsActionAudit && a.QmsActionAudit.Id === audit.Id);
  return (
    <>
      <h1>{t('Auditbericht')}: {audit.Title}</h1>
      <div className="qrp-meta">{t(audit.QmsAuditType || '')} · {dateOf(audit.QmsAuditDate)} · {t('Auditleitung')}: {person(audit.QmsOwner) || '–'} · {t('Status')}: {t(audit.QmsRegisterStatus || '')}</div>
      <h2>1 {t('Umfang und Auditkriterien')}</h2>
      {audit.QmsAuditScope ? <p style={{ whiteSpace: 'pre-line' }}>{audit.QmsAuditScope}</p> : <Placeholder />}
      <h2>2 {t('Auditierte Prozesse')}</h2>
      {procs.length === 0 ? <p className="qrp-muted">{t('Keine Prozesse zugeordnet.')}</p> : (
        <table>
          <thead><tr><th>{t('Prozess')}</th><th>{t('Prozesseigner')}</th><th>{t('Status')}</th><th>{t('Version')}</th><th>{t('Nächste Überprüfung')}</th><th>{t('Dokumente')}</th></tr></thead>
          <tbody>{procs.map(p => <tr key={p.id}><td><a href={processUrl(processPageUrl, p.id)}>{p.title}</a></td><td>{p.owner ? p.owner.title : ''}</td>
            <td>{processStatusLabel(p.status)}</td><td>{p.version || ''}</td><td>{formatDate(p.nextReview)}</td>
            <td>{data.documents.filter(d => d.process && d.process.id === p.id).length}</td></tr>)}</tbody>
        </table>
      )}
      <h2>3 {t('Ergebnis und Feststellungen')}</h2>
      {audit.QmsAuditResult ? <p style={{ whiteSpace: 'pre-line' }}>{audit.QmsAuditResult}</p> : <Placeholder />}
      <h2>4 {t('Abweichungen und Massnahmen')}</h2>
      {findings.length === 0 ? <p className="qrp-muted">{t('Keine Massnahmen mit diesem Audit verknüpft.')}</p> : (
        <table>
          <thead><tr><th>{t('Massnahme')}</th><th>{t('Art')}</th><th>{t('Ursache')}</th><th>{t('Verantwortlich')}</th><th>{t('Termin')}</th><th>{t('Status')}</th></tr></thead>
          <tbody>{findings.map(a => <tr key={a.Id}><td>{a.Title}</td><td>{t(a.QmsActionType || '')}</td><td>{a.QmsActionCause || ''}</td>
            <td>{person(a.QmsOwner)}</td><td>{dateOf(a.QmsDueDate)}</td><td>{t(a.QmsRegisterStatus || '')}</td></tr>)}</tbody>
        </table>
      )}
      <h2>5 {t('Empfehlungen')}</h2>
      <Placeholder />
      <div className="qrp-sign"><div>{t('Ort, Datum')}</div><div>{t('Auditleitung')}</div><div>{t('Auditierte Stelle')}</div></div>
    </>
  );
};

// --- RACI --------------------------------------------------------------------------

const Raci: React.FC<{ data: IReportData; processPageUrl: string }> = ({ data, processPageUrl }) => {
  const procs: IQmsProcess[] = data.landscape.processes.filter(p => p.status !== 'archived');
  const groupRole = (p: IQmsProcess): number | undefined => {
    const g = data.landscape.groups.filter(x => p.group && x.id === p.group.id)[0];
    return g && g.role ? g.role.id : undefined;
  };
  const cell = (p: IQmsProcess, roleId: number): string => {
    const out: string[] = [];
    if (p.role && p.role.id === roleId) { out.push('R'); }
    if (groupRole(p) === roleId) { out.push('A'); }
    if ((p.consultedRoles || []).some(r => r.id === roleId)) { out.push('C'); }
    if ((p.informedRoles || []).some(r => r.id === roleId)) { out.push('I'); }
    return out.join(' ');
  };
  const roles: IQmsRole[] = data.roles.filter(r => procs.some(p => cell(p, r.id) !== ''));
  return (
    <>
      <h1>{t('RACI-Matrix')}</h1>
      <div className="qrp-meta">R = {t('verantwortlich (Rolle des Prozesses)')} · A = {t('rechenschaftspflichtig (Rolle der Prozessgruppe)')} · C = {t('mitwirkend')} · I = {t('zu informieren')}</div>
      {roles.length === 0 ? <p className="qrp-muted">{t('Den Prozessen sind noch keine Rollen zugeordnet.')}</p> : (
        <table className="qrp-raci">
          <thead><tr><th>{t('Prozess')}</th>{roles.map(r => <th key={r.id}>{r.title}</th>)}</tr></thead>
          <tbody>{procs.map(p => (
            <tr key={p.id}><td><a href={processUrl(processPageUrl, p.id)}>{p.title}</a>{p.group ? <span className="qrp-muted"> · {p.group.title}</span> : null}</td>
              {roles.map(r => <td key={r.id} style={{ textAlign: 'center', fontWeight: 700 }}>{cell(p, r.id)}</td>)}</tr>
          ))}</tbody>
        </table>
      )}
    </>
  );
};

// --- Webpart ------------------------------------------------------------------------

const toInput = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const Reports: React.FC<IReportsProps> = props => {
  const { service } = props;
  const valid: Tab[] = ['coverage', 'review', 'audit', 'raci'];
  const [tab, setTab] = React.useState<Tab>(valid.indexOf(props.initialTab as Tab) >= 0 ? props.initialTab as Tab : 'coverage');
  const [standard, setStandard] = React.useState<QmsStandard>('9001');
  const [to, setTo] = React.useState<string>(toInput(new Date()));
  const [from, setFrom] = React.useState<string>(() => { const d: Date = new Date(); d.setFullYear(d.getFullYear() - 1); return toInput(d); });
  const [auditId, setAuditId] = React.useState<number | undefined>(undefined);
  const data = useAsync<IReportData>(() => loadData(service), [service]);
  const reportRef = React.useRef<HTMLDivElement>(null);

  const tabs: { key: Tab; label: string; icon: QmsIconName }[] = [
    { key: 'coverage', label: t('Normabdeckung'), icon: 'shield' },
    { key: 'review', label: t('Management-Review'), icon: 'users' },
    { key: 'audit', label: t('Auditbericht'), icon: 'search' },
    { key: 'raci', label: t('RACI-Matrix'), icon: 'grid' }
  ];
  const audits: RawItem[] = data.data ? (data.data.reg.audits || []).slice()
    .sort((a, b) => ((toDate(b.QmsAuditDate) || new Date(0)).getTime() - (toDate(a.QmsAuditDate) || new Date(0)).getTime())) : [];
  const audit: RawItem | undefined = audits.filter(a => a.Id === auditId)[0] || audits[0];
  const current = tabs.filter(x => x.key === tab)[0];

  return (
    <QmsCard icon="chart" title={props.title || t('QMS Berichte')} subtitle={t('Für Audit und Managementbewertung – drucken oder als PDF speichern.')}
      actions={<QmsButton variant="subtle" icon="refresh" title={t('Aktualisieren')} onClick={() => { QmsService.clearCache(); data.reload(); }} />}>
      <div className={styles.tabs} role="tablist">
        {tabs.map(x => (
          <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} className={cx(styles.tab, tab === x.key && styles.tabActive)}
            onClick={() => setTab(x.key)}><QmsIcon name={x.icon} size={15} /> {x.label}</button>
        ))}
      </div>
      <div className={styles.toolbar}>
        {tab === 'coverage' && (
          <div className={styles.segmented}>
            {(['9001', '27001'] as QmsStandard[]).map(s => (
              <button key={s} type="button" className={cx(styles.segment, standard === s && styles.segmentActive)} onClick={() => setStandard(s)}>ISO {s}</button>
            ))}
          </div>
        )}
        {tab === 'review' && (
          <>
            <label className={styles.field}>{t('Von')}<input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
            <label className={styles.field}>{t('Bis')}<input type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
          </>
        )}
        {tab === 'audit' && audits.length > 0 && (
          <label className={styles.field}>{t('Audit')}
            <select value={audit ? audit.Id : ''} onChange={e => setAuditId(Number(e.target.value))}>
              {audits.map(a => <option key={a.Id} value={a.Id}>{a.Title} · {dateOf(a.QmsAuditDate)}</option>)}
            </select>
          </label>
        )}
        <span className={styles.spacer} />
        <QmsButton variant="primary" icon="print" disabled={!data.data} onClick={() => printReport(current.label, reportRef.current || undefined)}>{t('Drucken / PDF')}</QmsButton>
      </div>

      {data.loading && !data.data && <QmsSkeleton blocks={2} lines={4} />}
      {!!data.error && <QmsError error={data.error} onRetry={data.reload} />}
      {data.data && (
        <div ref={reportRef} className={styles.report}>
          {tab === 'coverage' && <Coverage data={data.data} processPageUrl={props.processPageUrl} standard={standard} />}
          {tab === 'review' && <ManagementReview data={data.data} from={new Date(`${from}T00:00:00`)} to={new Date(`${to}T00:00:00`)} />}
          {tab === 'audit' && <AuditReport data={data.data} audit={audit} processPageUrl={props.processPageUrl} />}
          {tab === 'raci' && <Raci data={data.data} processPageUrl={props.processPageUrl} />}
        </div>
      )}
      {data.data && tab === 'coverage' && <p className={styles.note}><QmsChip tone="info">{t('Tipp')}</QmsChip> {t('Lücken schliessen: im Prozess oder Dokument das Feld «Normbezug» ergänzen.')}</p>}
    </QmsCard>
  );
};
