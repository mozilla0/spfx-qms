import * as React from 'react';
import { QmsService } from '../../../common/QmsService';
import { QmsWorkflow } from '../../../common/QmsWorkflow';
import { IQmsApproval, IQmsDocument } from '../../../common/models';
import { IQmsTaskData, loadTaskData } from '../../../common/qmsTasks';
import { fileOpenUrl } from '../../../common/links';
import { DocumentLightbox, useDocumentPreview } from '../../../common/ui/DocumentLightbox';
import { cx, errorMessage, formatDate, qmsStyles, QmsButton, QmsCard, QmsChip, QmsError, QmsFileBadge, QmsSkeleton, useAsync } from '../../../common/ui/components';
import { QmsIcon } from '../../../common/ui/QmsIcon';
import styles from '../../../common/ui/Dashboard.module.scss';
import * as strings from 'QmsStrings';

export interface IMyTasksProps {
  service: QmsService;
  title?: string;
  processPageUrl: string;
  horizonDays: number;
}

/** Entscheid über einen Freigabeantrag direkt aus der Aufgabenliste. */
const DecisionCard: React.FC<{ approval: IQmsApproval; workflow: QmsWorkflow; onDone: (msg: string) => void }> = ({ approval, workflow, onDone }) => {
  const [comment, setComment] = React.useState<string>('');
  const [busy, setBusy] = React.useState<boolean>(false);
  const [error, setError] = React.useState<string | undefined>(undefined);
  const decide = async (approve: boolean): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      const result = await workflow.decide(approval, approve, comment);
      onDone((approve ? strings.ApprovalApprovedDone : strings.ApprovalDeniedDone) + (result.mailSent ? '' : ` ${strings.ApprovalMailSkipped}`));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={styles.decision}>
      <div className={styles.decisionHead}>
        <QmsChip tone="warning" dot>{approval.target}</QmsChip>
        <a className={styles.itemTitle} href={approval.itemUrl || '#'} target="_blank" rel="noopener noreferrer" data-interception="off">{approval.title}</a>
        {approval.version && <QmsChip>v{approval.version}</QmsChip>}
      </div>
      <span className={styles.itemMeta}>
        {strings.TasksRequestedBy.replace('{0}', approval.requester ? approval.requester.title : strings.ApprovalRequesterUnknown).replace('{1}', formatDate(approval.created))}
        {approval.requestComment ? ` · «${approval.requestComment}»` : ''}
      </span>
      <textarea className={qmsStyles.textarea} rows={2} value={comment} placeholder={strings.ApprovalDecisionPlaceholder}
        aria-label={strings.ApprovalComment} onChange={e => setComment(e.target.value)} />
      <div className={styles.decisionActions}>
        <QmsButton variant="primary" icon="check" disabled={busy} onClick={() => decide(true)}>{strings.ApprovalApprove}</QmsButton>
        <QmsButton icon="close" disabled={busy} onClick={() => decide(false)}>{strings.ApprovalReject}</QmsButton>
        <QmsButton variant="subtle" icon="external" href={approval.itemUrl} target="_blank">{strings.DocsOpen}</QmsButton>
      </div>
      {error && <div className={cx(qmsStyles.inlineMessage, qmsStyles.inlineMessageError)}>{error}</div>}
    </div>
  );
};

export const MyTasks: React.FC<IMyTasksProps> = props => {
  const { service } = props;
  const workflow: QmsWorkflow = React.useMemo(() => new QmsWorkflow(service), [service]);
  const [force, setForce] = React.useState<number>(0);
  const [message, setMessage] = React.useState<string | undefined>(undefined);
  const { previewDoc, openPreview, closePreview, anchorRef } = useDocumentPreview();
  const data = useAsync<IQmsTaskData>(() => loadTaskData(service,
    { mineOnly: true, horizonDays: props.horizonDays, processPageUrl: props.processPageUrl }, force > 0), [service, force]);
  const refresh = (msg?: string): void => {
    setMessage(msg);
    setForce(f => f + 1);
  };

  const header = (count?: number): React.ReactNode => (count === undefined ? undefined
    : count === 0 ? strings.TasksNone : strings.TasksCount.replace('{0}', String(count)));

  if (data.loading && !data.data) {
    return <QmsCard icon="check" title={props.title || strings.TasksTitle}><QmsSkeleton blocks={2} lines={1} /></QmsCard>;
  }
  if (data.error) {
    return <QmsCard icon="check" title={props.title || strings.TasksTitle}><QmsError error={data.error} onRetry={data.reload} /></QmsCard>;
  }
  const d: IQmsTaskData = data.data!;
  const total: number = d.toDecide.length + d.acksOpen.length + d.due.length;

  const acknowledge = async (doc: IQmsDocument): Promise<void> => {
    try {
      await workflow.acknowledge(doc);
      closePreview();
      refresh(strings.AckThanks);
    } catch (e) {
      setMessage(errorMessage(e));
    }
  };

  return (
    <div ref={anchorRef}>
    {previewDoc && (
      <DocumentLightbox service={service} doc={previewDoc} anchor={anchorRef.current} onClose={closePreview}
        footer={d.acksOpen.some(x => x.id === previewDoc.id)
          ? <QmsButton variant="primary" icon="check" onClick={() => acknowledge(previewDoc)}>{strings.AckConfirm}</QmsButton> : undefined} />
    )}
    <QmsCard icon="check" title={props.title || strings.TasksTitle} subtitle={header(total)}
      actions={<QmsButton variant="subtle" icon="refresh" title={strings.Refresh} onClick={() => refresh()} />}>
      {message && <div className={qmsStyles.inlineMessage} role="status" style={{ marginBottom: 12 }}>{message}</div>}

      {total === 0 && d.myRequests.length === 0 && (
        <div className={styles.done}><QmsIcon name="check" size={22} /> {strings.TasksAllDone}</div>
      )}

      {d.toDecide.length > 0 && (
        <section className={styles.section}>
          <h3 className={styles.panelTitle}><QmsIcon name="shield" size={14} /> {strings.TasksDecide} · {d.toDecide.length}</h3>
          <div className={styles.list}>
            {d.toDecide.map(a => <DecisionCard key={a.id} approval={a} workflow={workflow} onDone={refresh} />)}
          </div>
        </section>
      )}

      {d.acksOpen.length > 0 && (
        <section className={styles.section}>
          <h3 className={styles.panelTitle}><QmsIcon name="document" size={14} /> {strings.TasksRead} · {d.acksOpen.length}</h3>
          <div className={styles.list}>
            {d.acksOpen.map(doc => (
              <div key={doc.id} className={styles.item}>
                <QmsFileBadge extension={doc.extension} />
                <a className={styles.itemMain} href={fileOpenUrl(doc.serverRelativeUrl, doc.extension)} target="_blank" rel="noopener noreferrer" data-interception="off"
                  title={strings.PreviewHint} onClick={e => openPreview(doc, e)}>
                  <span className={styles.itemTitle}>{doc.title || doc.name}</span>
                  <span className={styles.itemMeta}>{[doc.process && doc.process.title, doc.uiVersion && `v${doc.uiVersion}`].filter(Boolean).join(' · ')}</span>
                </a>
                <span className={styles.itemEnd}>
                  <QmsButton variant="primary" icon="check" onClick={() => acknowledge(doc)}>{strings.AckConfirm}</QmsButton>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {d.due.length > 0 && (
        <section className={styles.section}>
          <h3 className={styles.panelTitle}><QmsIcon name="calendar" size={14} /> {strings.TasksDue} · {d.due.length}</h3>
          <div className={styles.list}>
            {d.due.map((x, i) => (
              <a key={i} className={styles.item} href={x.url}>
                <span className={styles.itemMain}>
                  <span className={styles.itemTitle}>{x.title}</span>
                  <span className={styles.itemMeta}>{[x.list, x.meta].filter(Boolean).join(' · ')}</span>
                </span>
                <span className={styles.itemEnd}>
                  <QmsChip tone={x.overdue ? 'danger' : 'warning'} dot>{x.overdue ? strings.TasksOverdueSince : strings.TasksDueOn} {formatDate(x.due)}</QmsChip>
                </span>
              </a>
            ))}
          </div>
        </section>
      )}

      {d.myRequests.length > 0 && (
        <section className={styles.section}>
          <h3 className={styles.panelTitle}><QmsIcon name="refresh" size={14} /> {strings.TasksMyRequests} · {d.myRequests.length}</h3>
          <div className={styles.list}>
            {d.myRequests.map(a => (
              <div key={a.id} className={styles.item}>
                <a className={styles.itemMain} href={a.itemUrl || '#'} target="_blank" rel="noopener noreferrer" data-interception="off">
                  <span className={styles.itemTitle}>{a.title}</span>
                  <span className={styles.itemMeta}>{strings.TasksWaitingFor.replace('{0}', a.approvers.map(p => p.title).join(', '))}</span>
                </a>
                <span className={styles.itemEnd}>
                  <QmsButton variant="subtle" icon="close" onClick={async () => {
                    try { await workflow.withdraw(a); refresh(strings.ApprovalWithdrawn); } catch (e) { setMessage(errorMessage(e)); }
                  }}>{strings.ApprovalWithdraw}</QmsButton>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </QmsCard>
    </div>
  );
};
