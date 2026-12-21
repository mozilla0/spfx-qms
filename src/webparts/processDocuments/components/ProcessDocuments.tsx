import * as React from 'react';
import { QmsService } from '../../../common/QmsService';
import { IQmsAck, IQmsCurrentUser, IQmsDocument, QmsModerationStatus } from '../../../common/models';
import { ApprovalPanel } from '../../../common/ui/ApprovalPanel';
import { DocumentLightbox, useDocumentPreview } from '../../../common/ui/DocumentLightbox';
import { majorVersion, QmsWorkflow } from '../../../common/QmsWorkflow';
import { isReleased } from '../../../common/qmsTasks';
import {
  formatDate, moderationInfo, qmsStyles as styles, QmsButton, QmsCard, QmsChip, QmsEmpty, QmsError, QmsFileBadge, QmsSkeleton, useAsync
} from '../../../common/ui/components';
import { QmsIcon } from '../../../common/ui/QmsIcon';
import { QmsNoProcess } from '../../../common/ui/QmsNoProcess';
import { useProcess } from '../../../common/useProcess';
import { fileOpenUrl } from '../../../common/links';
import { QMS_DIAGRAM_DOCTYPE, QMS_DOCTYPE_CHOICES } from '../../../common/qmsSchema';
import { t } from '../../../common/i18n';
import * as strings from 'QmsStrings';

export interface IProcessDocumentsProps {
  service: QmsService;
  pid?: string;
  title?: string;
  hideDiagrams: boolean;
  groupByType: boolean;
  showApproval: boolean;
  tasksPageUrl?: string;
  isEditMode: boolean;
}

const DocumentRow: React.FC<{
  doc: IQmsDocument;
  service: QmsService;
  workflow: QmsWorkflow;
  me?: IQmsCurrentUser;
  acks: IQmsAck[];
  showApproval: boolean;
  tasksPageUrl?: string;
  onChanged: () => void;
  onPreview: (doc: IQmsDocument, e: React.MouseEvent) => void;
}> = ({ doc, service, workflow, me, acks, showApproval, tasksPageUrl, onChanged, onPreview }) => {
  const [open, setOpen] = React.useState<boolean>(false);
  const [busy, setBusy] = React.useState<boolean>(false);
  const approval = moderationInfo(doc.moderationStatus);
  const overdue: boolean = !!doc.nextReview && doc.nextReview.getTime() < Date.now();
  const needsAck: boolean = !!doc.requiresAck && isReleased(doc);
  const acked: boolean = needsAck && !!me && acks.some(a => a.docId === doc.id && a.version === majorVersion(doc.uiVersion) && !!a.user && a.user.id === me.id);
  const meta: string = [
    doc.docNumber,
    doc.modified && strings.DocsModified.replace('{0}', formatDate(doc.modified)),
    doc.editor,
    doc.uiVersion && `v${doc.uiVersion}`,
    doc.nextReview && strings.DocsReview.replace('{0}', formatDate(doc.nextReview))
  ].filter(Boolean).join(' · ');

  const acknowledge = async (): Promise<void> => {
    setBusy(true);
    try {
      await workflow.acknowledge(doc);
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.docItem}>
      <div className={styles.docLine}>
        <a className={styles.docLink} href={fileOpenUrl(doc.serverRelativeUrl, doc.extension)} target="_blank" rel="noopener noreferrer" data-interception="off"
          title={strings.PreviewHint} onClick={e => onPreview(doc, e)}>
          <QmsFileBadge extension={doc.extension} />
          <span className={styles.rowMain}>
            <span className={styles.rowTitle}>{(doc.title || doc.name.replace(/\.[^.]+$/, '')).replace(/[-_]+/g, ' ')}</span>
            <span className={styles.rowMeta}>{meta}</span>
          </span>
        </a>
        <span className={styles.rowEnd}>
          {doc.checkedOutBy && <QmsChip tone="info" title={strings.DocsCheckedOut.replace('{0}', doc.checkedOutBy.title)}><QmsIcon name="edit" size={12} />{doc.checkedOutBy.title}</QmsChip>}
          {approval && approval.tone !== 'success' && <QmsChip tone={approval.tone} dot>{approval.label}</QmsChip>}
          {overdue && <QmsChip tone="danger">{strings.InfoOverdue}</QmsChip>}
          {needsAck && (acked
            ? <QmsChip tone="success"><QmsIcon name="check" size={12} />{strings.AckDone}</QmsChip>
            : <QmsButton variant="primary" icon="check" disabled={busy || !me} onClick={acknowledge}>{strings.AckConfirm}</QmsButton>)}
          {showApproval && <QmsButton variant="subtle" icon="shield" title={strings.ApprovalTitle} onClick={() => setOpen(o => !o)} />}
          <QmsButton variant="subtle" icon="external" title={strings.DocsOpen} href={fileOpenUrl(doc.serverRelativeUrl, doc.extension)} target="_blank" />
        </span>
      </div>
      {open && <ApprovalPanel service={service} subject={workflow.subjectForDocument(doc)} tasksPageUrl={tasksPageUrl} compact onChanged={onChanged} />}
    </div>
  );
};

export const ProcessDocuments: React.FC<IProcessDocumentsProps> = props => {
  const { service, pid } = props;
  const { process, error, loading, reload } = useProcess(service, pid);
  const docs = useAsync<IQmsDocument[]>(() => (process ? service.getDocuments(process.id) : Promise.resolve([])), [service, process && process.id]);
  const [approvedOnly, setApprovedOnly] = React.useState<boolean>(false);
  const [ackTick, setAckTick] = React.useState<number>(0);
  const context = useAsync<{ me: IQmsCurrentUser; acks: IQmsAck[] }>(async () => {
    const me: IQmsCurrentUser = await service.getCurrentUser();
    let acks: IQmsAck[] = [];
    try { acks = await service.getAcks(ackTick > 0); } catch { /* Liste fehlt */ }
    return { me, acks };
  }, [service, ackTick]);
  const workflow: QmsWorkflow = React.useMemo(() => new QmsWorkflow(service), [service]);
  const { previewDoc, openPreview, closePreview, anchorRef } = useDocumentPreview();
  const [ackBusy, setAckBusy] = React.useState<boolean>(false);
  const refresh = (): void => { service.invalidate('docs'); docs.reload(); setAckTick(t => t + 1); };

  const all: IQmsDocument[] = (docs.data || []).filter(d => !(props.hideDiagrams && d.docType === QMS_DIAGRAM_DOCTYPE && d.extension === 'svg'));
  const hasUnapproved: boolean = all.some(d => d.moderationStatus !== undefined && d.moderationStatus !== QmsModerationStatus.Approved);
  const visible: IQmsDocument[] = approvedOnly ? all.filter(d => d.moderationStatus === undefined || d.moderationStatus === QmsModerationStatus.Approved) : all;

  const groups: { label: string; items: IQmsDocument[] }[] = [];
  if (props.groupByType) {
    const order: string[] = QMS_DOCTYPE_CHOICES.concat([strings.DocsOther]);
    order.forEach(type => {
      const items: IQmsDocument[] = visible.filter(d => (d.docType || strings.DocsOther) === type);
      if (items.length > 0) {
        groups.push({ label: t(type), items });
      }
    });
  } else {
    groups.push({ label: '', items: visible });
  }

  const me: IQmsCurrentUser | undefined = context.data && context.data.me;
  const previewNeedsAck: boolean = !!previewDoc && !!previewDoc.requiresAck && isReleased(previewDoc);
  const previewAcked: boolean = !!previewDoc && previewNeedsAck && !!me && !!context.data &&
    context.data.acks.some(a => a.docId === previewDoc.id && a.version === majorVersion(previewDoc.uiVersion) && !!a.user && a.user.id === me.id);
  const acknowledgePreview = async (): Promise<void> => {
    if (!previewDoc) {
      return;
    }
    setAckBusy(true);
    try {
      await workflow.acknowledge(previewDoc);
      refresh();
    } finally {
      setAckBusy(false);
    }
  };

  return (
    <div ref={anchorRef}>
    {previewDoc && (
      <DocumentLightbox service={service} doc={previewDoc} anchor={anchorRef} onClose={closePreview}
        footer={previewNeedsAck ? (previewAcked
          ? <QmsChip tone="success"><QmsIcon name="check" size={12} />{strings.AckDone}</QmsChip>
          : <QmsButton variant="primary" icon="check" disabled={ackBusy || !me} onClick={acknowledgePreview}>{strings.AckConfirm}</QmsButton>) : undefined} />
    )}
    <QmsCard
      icon="document"
      title={props.title || strings.DocsTitle}
      subtitle={process && docs.data ? strings.DocsSubtitle.replace('{0}', String(visible.length)) : undefined}
      actions={process ? <>
        {hasUnapproved && (
          <label className={styles.toggle}>
            <input type="checkbox" checked={approvedOnly} onChange={e => setApprovedOnly(e.target.checked)} />
            {strings.DocsApprovedOnly}
          </label>
        )}
        <QmsButton variant="subtle" icon="external" title={strings.DocsOpenLibrary} href={service.listUrl('documents')} target="_blank" />
      </> : undefined}
    >
      {(loading || (process && docs.loading && !docs.data)) && <QmsSkeleton blocks={2} lines={0} />}
      {!!(error || docs.error) && <QmsError error={error || docs.error} onRetry={() => { reload(); docs.reload(); }} />}
      {!loading && !error && !process && <QmsNoProcess pid={pid} isEditMode={props.isEditMode} />}
      {process && docs.data && visible.length === 0 && <QmsEmpty icon="document" title={strings.DocsEmpty} text={strings.DocsEmptyText} />}
      {process && visible.length > 0 && groups.map(group => (
        <div key={group.label || 'all'} className={styles.group}>
          {group.label && <div className={styles.sectionLabel}>{group.label} <QmsChip>{group.items.length}</QmsChip></div>}
          <div className={styles.rows}>
            {group.items.map(doc => (
              <DocumentRow key={doc.id} doc={doc} service={service} workflow={workflow}
                me={context.data && context.data.me} acks={context.data ? context.data.acks : []}
                showApproval={props.showApproval} tasksPageUrl={props.tasksPageUrl}
                onChanged={refresh} onPreview={openPreview} />
            ))}
          </div>
        </div>
      ))}
    </QmsCard>
    </div>
  );
};
