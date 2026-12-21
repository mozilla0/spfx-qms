import * as React from 'react';
import { QmsService } from '../../../common/QmsService';
import { IQmsCategory, IQmsLandscape, IQmsRole } from '../../../common/models';
import {
  formatDate, QmsButton, QmsCard, QmsChip, QmsError, QmsMeta, QmsPerson, QmsSkeleton, processStatusLabel, statusTone, useAsync
} from '../../../common/ui/components';
import { QmsIcon } from '../../../common/ui/QmsIcon';
import { QmsNoProcess } from '../../../common/ui/QmsNoProcess';
import { useProcess } from '../../../common/useProcess';
import { processUrl, withParam } from '../../../common/links';
import { ApprovalPanel } from '../../../common/ui/ApprovalPanel';
import { QmsWorkflow } from '../../../common/QmsWorkflow';
import { RecordForm } from '../../../common/ui/RecordForm';
import { RawItem } from '../../../common/QmsService';
import { IQmsDocument, IQmsProcess } from '../../../common/models';
import { KPI_EXPAND, KPI_SELECT } from '../../../common/kpis';
import { t } from '../../../common/i18n';
import { ProcessKpis, ProcessRisks, ProcessView, Sipoc, Turtle, ViewSwitch } from './ProcessViews';
import styles from './ProcessInfo.module.scss';
import * as strings from 'QmsStrings';

export interface IProcessInfoProps {
  service: QmsService;
  pid?: string;
  mapPageUrl: string;
  processPageUrl: string;
  showRoleOwners: boolean;
  showApproval: boolean;
  tasksPageUrl?: string;
  isEditMode: boolean;
}

export const ProcessInfo: React.FC<IProcessInfoProps> = props => {
  const { service, pid } = props;
  const { process, error, loading, reload } = useProcess(service, pid);
  const workflow: QmsWorkflow = React.useMemo(() => new QmsWorkflow(service), [service]);
  const landscape = useAsync<IQmsLandscape>(() => service.getLandscape(), [service]);
  const roles = useAsync<IQmsRole[]>(() => (props.showRoleOwners ? service.getRoles() : Promise.resolve([])), [service, props.showRoleOwners]);
  const [editing, setEditing] = React.useState<boolean>(false);
  const [view, setView] = React.useState<ProcessView>('flow');
  const processId: number | undefined = process ? process.id : undefined;
  const extra = useAsync<{ docs: IQmsDocument[]; kpis: RawItem[]; risks: RawItem[] }>(async () => {
    if (!processId) {
      return { docs: [], kpis: [], risks: [] };
    }
    const safe = <T,>(p: Promise<T>, f: T): Promise<T> => p.catch(() => f);
    const [docs, kpis, risks] = await Promise.all([
      safe(service.getDocuments(processId), [] as IQmsDocument[]),
      safe(service.getRegisterItems('kpis', KPI_SELECT, KPI_EXPAND), [] as RawItem[]),
      safe(service.getRegisterItems('risks', ['Id', 'Title', 'QmsRiskType', 'QmsLikelihood', 'QmsImpact', 'QmsResidualLikelihood',
        'QmsResidualImpact', 'QmsTreatment', 'QmsRegisterStatus', 'QmsRiskProcess/Id'], ['QmsRiskProcess']), [] as RawItem[])
    ]);
    return {
      docs,
      kpis: kpis.filter(k => k.QmsKpiProcess && k.QmsKpiProcess.Id === processId),
      risks: risks.filter(r => r.QmsRiskProcess && r.QmsRiskProcess.Id === processId)
    };
  }, [service, processId]);
  const anchorRef = React.useRef<HTMLDivElement>(null);

  if (loading && !process) {
    return <QmsCard icon="process"><QmsSkeleton lines={4} /></QmsCard>;
  }
  if (error) {
    return <QmsCard icon="process" title={strings.InfoTitle}><QmsError error={error} onRetry={reload} /></QmsCard>;
  }
  if (!process) {
    return <QmsCard icon="process" title={strings.InfoTitle}><QmsNoProcess pid={pid} isEditMode={props.isEditMode} /></QmsCard>;
  }

  const data: IQmsLandscape | undefined = landscape.data;
  const group = data && process.group ? data.groups.filter(g => g.id === process.group!.id)[0] : undefined;
  const category: IQmsCategory | undefined = data && group ? data.categories.filter(c => c.key === group.categoryKey)[0] : undefined;
  const role: IQmsRole | undefined = roles.data && process.role ? roles.data.filter(r => r.id === process.role!.id)[0] : undefined;
  const overdue: boolean = !!process.nextReview && process.nextReview.getTime() < Date.now();
  const subProcesses: IQmsProcess[] = data ? data.processes.filter(p => p.parent && p.parent.id === process.id && p.status !== 'archived') : [];

  const breadcrumb: React.ReactNode = (
    <span className={styles.breadcrumb}>
      <a href={props.mapPageUrl}>{strings.InfoMap}</a>
      {category && <><QmsIcon name="chevronRight" size={12} /><span>{category.label}</span></>}
      {process.group && <><QmsIcon name="chevronRight" size={12} /><a href={withParam(props.mapPageUrl, 'group', process.group.id)}>{process.group.title}</a></>}
      {process.parent && <><QmsIcon name="chevronRight" size={12} /><a href={processUrl(props.processPageUrl, process.parent.id)}>{process.parent.title}</a></>}
    </span>
  );

  return (
    <div ref={anchorRef}>
    <QmsCard
      icon="process"
      title={process.title}
      subtitle={breadcrumb}
      actions={<>
        {process.status && <QmsChip tone={statusTone(process.status)} dot>{processStatusLabel(process.status)}</QmsChip>}
        {process.version && <QmsChip>{strings.InfoVersionShort} {process.version}</QmsChip>}
        <QmsButton variant="subtle" icon="edit" onClick={() => setEditing(true)}>{strings.Edit}</QmsButton>
      </>}
    >
      {process.description && <p className={styles.lead}>{process.description}</p>}

      <div className={styles.metaGrid}>
        <QmsMeta label={strings.FieldProcessKey}>{process.key && <code className={styles.key}>{process.key}</code>}</QmsMeta>
        <QmsMeta label={strings.FieldOwner}>
          {process.owner && <QmsPerson person={process.owner} photoUrl={service.userPhotoUrl(process.owner.email)} />}
        </QmsMeta>
        <QmsMeta label={strings.FieldRole}>
          {process.role && (
            <span className={styles.roleValue}>
              <span>{process.role.title}</span>
              {role && role.owners.length > 0 && (
                <span className={styles.owners}>
                  {role.owners.map(o => <QmsPerson key={o.id} person={o} photoUrl={service.userPhotoUrl(o.email)} />)}
                </span>
              )}
            </span>
          )}
        </QmsMeta>
        <QmsMeta label={strings.FieldGroup}>{process.group && process.group.title}</QmsMeta>
        <QmsMeta label={strings.FieldValidFrom}>{formatDate(process.validFrom)}</QmsMeta>
        <QmsMeta label={strings.FieldNextReview}>
          {process.nextReview && (
            <span className={styles.inline}>
              {formatDate(process.nextReview)}
              {overdue && <QmsChip tone="danger">{strings.InfoOverdue}</QmsChip>}
            </span>
          )}
        </QmsMeta>
        {process.normReference && <QmsMeta label={strings.FieldNorm}>{process.normReference}</QmsMeta>}
        <QmsMeta label={strings.FieldModified}>{formatDate(process.modified)}</QmsMeta>
        {process.approvedBy && (
          <QmsMeta label={strings.FieldApproved}>{process.approvedBy.title}{process.approvedOn ? ` · ${formatDate(process.approvedOn)}` : ''}</QmsMeta>
        )}
      </div>

      <div className={styles.viewHead}>
        <h3 className={styles.sectionTitle}><QmsIcon name="process" size={14} /> {t('Prozessmodell')}</h3>
        <ViewSwitch value={view} onChange={setView} />
      </div>
      {view === 'flow' && (
        <div className={styles.flow} aria-label={strings.InfoFlow}>
          <div className={styles.flowBox}>
            <div className={styles.flowLabel}>{strings.FieldInput}</div>
            <div className={styles.flowText}>{process.input || '–'}</div>
          </div>
          <div className={styles.flowCenter}>
            <QmsIcon name="chevronRight" size={20} />
            <span>{process.title}</span>
            <QmsIcon name="chevronRight" size={20} />
          </div>
          <div className={styles.flowBox}>
            <div className={styles.flowLabel}>{strings.FieldOutput}</div>
            <div className={styles.flowText}>{process.output || '–'}</div>
          </div>
        </div>
      )}
      {view === 'turtle' && (
        <Turtle process={process} role={role} subProcesses={subProcesses} documents={extra.data ? extra.data.docs : []}
          kpis={extra.data ? extra.data.kpis : []} />
      )}
      {view === 'sipoc' && <Sipoc process={process} subProcesses={subProcesses} />}

      {extra.data && extra.data.kpis.length > 0 ? (
        <div className={styles.section}>
          <h3 className={styles.sectionTitle}><QmsIcon name="chart" size={14} /> {strings.FieldKpi}</h3>
          <ProcessKpis kpis={extra.data.kpis} />
        </div>
      ) : process.kpi && (
        <div className={styles.kpi}>
          <div className={styles.flowLabel}><QmsIcon name="shield" size={14} /> {strings.FieldKpi}</div>
          <div className={styles.flowText}>{process.kpi}</div>
        </div>
      )}

      {extra.data && extra.data.risks.length > 0 && (
        <div className={styles.section}>
          <h3 className={styles.sectionTitle}><QmsIcon name="warning" size={14} /> {t('Chancen und Risiken')}</h3>
          <ProcessRisks risks={extra.data.risks} />
        </div>
      )}

      {props.showApproval && (
        <ApprovalPanel service={service} subject={workflow.subjectForProcess(process, props.processPageUrl)}
          tasksPageUrl={props.tasksPageUrl} onChanged={() => { service.invalidate('landscape'); reload(); }} />
      )}
    </QmsCard>
      {editing && (
        <RecordForm service={service} listKey="processes" itemId={process.id} anchor={anchorRef}
          onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); QmsService.clearCache(); reload(); landscape.reload(); }} />
      )}
    </div>
  );
};

