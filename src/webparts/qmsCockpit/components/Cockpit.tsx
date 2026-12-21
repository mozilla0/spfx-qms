import * as React from 'react';
import { QmsService, RawItem, toDate } from '../../../common/QmsService';
import { ackStatistics, IQmsTaskData, loadTaskData } from '../../../common/qmsTasks';
import { riskScore } from '../../../common/registers';
import { kpiState } from '../../../common/kpis';
import { t } from '../../../common/i18n';
import { withParam } from '../../../common/links';
import {
  APPROVAL_TONES, approvalTargetLabel, cx, formatDate, QmsButton, QmsCard, QmsChip, QmsEmpty, QmsError, QmsSkeleton, QmsTone, useAsync
} from '../../../common/ui/components';
import { QmsIcon, QmsIconName } from '../../../common/ui/QmsIcon';
import { findIntegrityIssues, IIntegrityIssue } from '../../../common/core/integrity';
import { isReleased } from '../../../common/qmsTasks';
import { AuditExportDialog } from './AuditExportDialog';
import { integrityLabel } from '../../../common/audit/integrityLabel';
import styles from '../../../common/ui/Dashboard.module.scss';
import * as strings from 'QmsStrings';

export interface ICockpitProps {
  service: QmsService;
  title?: string;
  processPageUrl: string;
  registerPageUrl: string;
  horizonDays: number;
}

interface ITile {
  label: string;
  value: string;
  sub?: string;
  tone: QmsTone;
  icon: QmsIconName;
  href?: string;
}

const tileClass = (tone: QmsTone): string | undefined => (styles as unknown as Record<string, string>)[`tile_${tone}`];

export const Cockpit: React.FC<ICockpitProps> = props => {
  const { service } = props;
  const [force, setForce] = React.useState<number>(0);
  const data = useAsync<IQmsTaskData>(() => loadTaskData(service,
    { mineOnly: false, horizonDays: props.horizonDays, processPageUrl: props.processPageUrl }, force > 0), [service, force]);
  const [showAll, setShowAll] = React.useState<boolean>(false);
  const [showExport, setShowExport] = React.useState<boolean>(false);
  const backend = useAsync<boolean>(() => service.hasBackend(), [service]);
  const landscape = useAsync(() => service.getLandscape(force > 0), [service, force]);

  if (data.loading && !data.data) {
    return <QmsCard icon="layers" title={props.title || strings.CockpitTitle}><QmsSkeleton blocks={2} lines={2} /></QmsCard>;
  }
  if (data.error) {
    return <QmsCard icon="layers" title={props.title || strings.CockpitTitle}><QmsError error={data.error} onRetry={data.reload} /></QmsCard>;
  }
  const d: IQmsTaskData = data.data!;
  const reg = (key: string): RawItem[] => d.registers[key] || [];
  const link = (register: string, filter?: string): string =>
    filter ? withParam(withParam(props.registerPageUrl, 'register', register), 'filter', filter) : withParam(props.registerPageUrl, 'register', register);
  const now: number = Date.now();

  const overdue = d.due.filter(x => x.overdue);
  const pending = d.approvals.filter(a => a.status === 'pending');
  const issues: IIntegrityIssue[] = landscape.data ? findIntegrityIssues(
    landscape.data.processes.map(p => ({ id: p.id, title: p.title, status: p.status, version: p.version })),
    d.documents.map(doc => ({ id: doc.id, title: doc.title || doc.name, released: doc.moderationStatus !== undefined && isReleased(doc) })),
    d.approvals.map(a => ({ id: a.id, target: a.target, itemId: a.itemId, status: a.status, version: a.version, stage: a.stage }))) : [];
  const openActions = reg('actions').filter(r => ['Offen', 'In Arbeit', 'Umgesetzt'].indexOf(r.QmsRegisterStatus) >= 0);
  const lateActions = openActions.filter(r => { const t = toDate(r.QmsDueDate); return !!t && t.getTime() < now; });
  const soa = reg('soa').filter(r => r.QmsApplicable !== 'Nein');
  const soaDone = soa.filter(r => r.QmsImplementation === 'Umgesetzt').length;
  const highRisks = reg('risks').filter(r => r.QmsRegisterStatus !== 'Akzeptiert' &&
    (riskScore(r.QmsResidualLikelihood, r.QmsResidualImpact) ?? riskScore(r.QmsLikelihood, r.QmsImpact) ?? 0) >= 10);
  const openIncidents = reg('incidents').filter(r => r.QmsRegisterStatus !== 'Abgeschlossen');
  const ack = ackStatistics(d);
  const nextAudit = reg('audits').filter(r => { const t = toDate(r.QmsAuditDate); return !!t && t.getTime() >= now - 86400000; })
    .sort((a, b) => (toDate(a.QmsAuditDate)!.getTime() - toDate(b.QmsAuditDate)!.getTime()))[0];
  const pct = (n: number, total: number): number => (total > 0 ? Math.round((n / total) * 100) : 0);
  const kpis = reg('kpis').filter(r => kpiState(r) !== 'Kein Messwert');
  const kpisMet: number = kpis.filter(r => kpiState(r) === 'Erreicht').length;

  const tiles: ITile[] = [
    { label: strings.CockpitOverdue, value: String(overdue.length), sub: strings.CockpitSoon.replace('{0}', String(d.due.length - overdue.length)),
      tone: overdue.length > 0 ? 'danger' : 'success', icon: 'calendar' },
    { label: strings.CockpitApprovals, value: String(pending.length), sub: strings.CockpitApprovalsSub,
      tone: pending.length > 0 ? 'warning' : 'success', icon: 'shield', href: link('approvals', 'open') },
    { label: strings.CockpitActions, value: String(openActions.length), sub: strings.CockpitLate.replace('{0}', String(lateActions.length)),
      tone: lateActions.length > 0 ? 'danger' : openActions.length > 0 ? 'warning' : 'success', icon: 'check', href: link('actions', 'open') },
    { label: t('Kennzahlen'), value: kpis.length ? `${kpisMet} / ${kpis.length}` : '–', sub: t('Ziele erreicht'),
      tone: kpis.length === 0 ? 'primary' : kpisMet === kpis.length ? 'success' : kpis.some(r => kpiState(r) === 'Verfehlt') ? 'danger' : 'warning',
      icon: 'chart', href: link('kpis') },
    { label: strings.CockpitSoa, value: `${pct(soaDone, soa.length)} %`, sub: strings.CockpitSoaSub.replace('{0}', String(soaDone)).replace('{1}', String(soa.length)),
      tone: pct(soaDone, soa.length) >= 80 ? 'success' : 'primary', icon: 'shield', href: link('soa') },
    { label: strings.CockpitRisks, value: String(highRisks.length), sub: strings.CockpitRisksSub,
      tone: highRisks.length > 0 ? 'danger' : 'success', icon: 'warning', href: link('risks') },
    { label: strings.CockpitIncidents, value: String(openIncidents.length), sub: strings.CockpitIncidentsSub,
      tone: openIncidents.length > 0 ? 'warning' : 'success', icon: 'warning', href: link('incidents', 'open') },
    { label: strings.CockpitAcks, value: ack.rate === undefined ? '–' : `${ack.rate} %`, sub: strings.CockpitAcksSub.replace('{0}', String(ack.rows.length)),
      tone: ack.rate === undefined || ack.rate >= 90 ? 'success' : 'warning', icon: 'document', href: link('acks') },
    { label: strings.CockpitAudit, value: nextAudit ? formatDate(toDate(nextAudit.QmsAuditDate)) : '–',
      sub: nextAudit ? nextAudit.Title : strings.CockpitAuditNone, tone: 'primary', icon: 'search', href: link('audits') },
    { label: strings.CockpitIntegrity, value: landscape.data ? String(issues.length) : '–', sub: strings.CockpitIntegritySub,
      tone: issues.length > 0 ? 'danger' : 'success', icon: 'shield' }
  ];
  const dueList = showAll ? d.due : d.due.slice(0, 8);

  return (
    <QmsCard icon="layers" title={props.title || strings.CockpitTitle} subtitle={strings.CockpitSubtitle}
      actions={<>
        {backend.data !== undefined && (backend.data
          ? <QmsChip tone="success" dot title={strings.BackendActiveText}>{strings.BackendActive}</QmsChip>
          : <QmsChip tone="warning" dot title={strings.BackendSimpleModeText}>{strings.BackendSimpleMode}</QmsChip>)}
        <QmsButton variant="subtle" icon="download" title={strings.AuditExport} onClick={() => setShowExport(true)} />
        <QmsButton variant="subtle" icon="refresh" title={strings.Refresh} onClick={() => { service.invalidate('approvals', 'acks', 'docs', 'register', 'landscape'); setForce(f => f + 1); }} />
      </>}>
      {showExport && <AuditExportDialog service={service} processPageUrl={props.processPageUrl} onClose={() => setShowExport(false)} />}
      <div className={styles.tiles}>
        {tiles.map(t => {
          const content: React.ReactNode = <>
            <span className={styles.tileTop}><span className={styles.tileLabel}>{t.label}</span><QmsIcon name={t.icon} size={16} /></span>
            <span className={styles.tileValue}>{t.value}</span>
            {t.sub && <span className={styles.tileSub}>{t.sub}</span>}
          </>;
          return t.href
            ? <a key={t.label} className={cx(styles.tile, tileClass(t.tone))} href={t.href}>{content}</a>
            : <div key={t.label} className={cx(styles.tile, tileClass(t.tone))}>{content}</div>;
        })}
      </div>

      <div className={styles.columns}>
        <section>
          <h3 className={styles.panelTitle}><QmsIcon name="calendar" size={14} /> {strings.CockpitDueTitle.replace('{0}', String(props.horizonDays))}</h3>
          {d.due.length === 0
            ? <QmsEmpty icon="check" title={strings.CockpitDueEmpty} />
            : (
              <div className={styles.list}>
                {dueList.map((x, i) => (
                  <a key={i} className={styles.item} href={x.url}>
                    <span className={styles.itemMain}>
                      <span className={styles.itemTitle}>{x.title}</span>
                      <span className={styles.itemMeta}>{[x.list, x.owner && x.owner.title, x.meta].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className={styles.itemEnd}><QmsChip tone={x.overdue ? 'danger' : 'warning'} dot>{formatDate(x.due)}</QmsChip></span>
                  </a>
                ))}
                {d.due.length > 8 && (
                  <QmsButton variant="subtle" icon={showAll ? 'arrowUp' : 'chevronDown'} onClick={() => setShowAll(s => !s)}>
                    {showAll ? strings.ShowLess : strings.ShowAll.replace('{0}', String(d.due.length))}
                  </QmsButton>
                )}
              </div>
            )}
        </section>
        <section>
          <h3 className={styles.panelTitle}><QmsIcon name="shield" size={14} /> {strings.CockpitPendingTitle}</h3>
          {pending.length === 0
            ? <QmsEmpty icon="check" title={strings.CockpitPendingEmpty} />
            : (
              <div className={styles.list}>
                {pending.slice(0, 8).map(a => (
                  <a key={a.id} className={styles.item} href={a.itemUrl || '#'}>
                    <span className={styles.itemMain}>
                      <span className={styles.itemTitle}>{a.title}</span>
                      <span className={styles.itemMeta}>
                        {[approvalTargetLabel(a.target), a.stage === 'review' ? t('Prüfung') : undefined, a.version && `v${a.version}`, a.requester && a.requester.title, `→ ${a.approvers.map(p => p.title).join(', ')}`].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span className={styles.itemEnd}><QmsChip tone={APPROVAL_TONES.pending}>{formatDate(a.created)}</QmsChip></span>
                  </a>
                ))}
              </div>
            )}
        </section>
      </div>

      {issues.length > 0 && (
        <section>
          <h3 className={styles.panelTitle}><QmsIcon name="warning" size={14} /> {strings.CockpitIntegrityTitle}</h3>
          <p className={styles.itemMeta}>{strings.CockpitIntegrityText}</p>
          <div className={styles.list}>
            {issues.slice(0, showAll ? issues.length : 8).map(issue => (
              <div key={`${issue.target}-${issue.itemId}`} className={styles.item}>
                <span className={styles.itemMain}>
                  <span className={styles.itemTitle}>{issue.title}</span>
                  <span className={styles.itemMeta}>
                    {[approvalTargetLabel(issue.target), integrityLabel(issue)].join(' · ')}
                  </span>
                </span>
                <span className={styles.itemEnd}><QmsChip tone="danger" dot>#{issue.itemId}</QmsChip></span>
              </div>
            ))}
          </div>
        </section>
      )}
    </QmsCard>
  );
};
