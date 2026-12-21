import * as React from 'react';
import { QmsService } from '../QmsService';
import { IQmsApprovalSubject, QmsWorkflow } from '../QmsWorkflow';
import { IQmsApproval, IQmsCurrentUser } from '../models';
import { cx, errorMessage, formatDate, qmsStyles as styles, QmsButton, QmsChip, QmsTone, useAsync } from './components';
import { QmsIcon } from './QmsIcon';
import { t } from '../i18n';
import * as strings from 'QmsStrings';

export const APPROVAL_TONES: Record<string, QmsTone> = {
  'Ausstehend': 'warning', 'Genehmigt': 'success', 'Abgelehnt': 'danger', 'Zurückgezogen': 'neutral'
};

export interface IApprovalPanelProps {
  service: QmsService;
  subject: IQmsApprovalSubject;
  tasksPageUrl?: string;
  /** Kompakt (in Dokumentzeilen): ohne Verlauf. */
  compact?: boolean;
  onChanged?: () => void;
}

/** Freigabe eines Prozesses oder Dokuments: Status, Aktionen und Verlauf. */
export const ApprovalPanel: React.FC<IApprovalPanelProps> = ({ service, subject, tasksPageUrl, compact, onChanged }) => {
  const workflow: QmsWorkflow = React.useMemo(() => new QmsWorkflow(service), [service]);
  const [tick, setTick] = React.useState<number>(0);
  const data = useAsync<{ me: IQmsCurrentUser; history: IQmsApproval[] }>(async () => {
    const [me, all] = await Promise.all([service.getCurrentUser(), service.getApprovals(tick > 0)]);
    return { me, history: all.filter(a => a.target === subject.target && a.itemId === subject.itemId) };
  }, [service, subject.target, subject.itemId, tick]);
  const [mode, setMode] = React.useState<'idle' | 'request'>('idle');
  const [comment, setComment] = React.useState<string>('');
  const [busy, setBusy] = React.useState<boolean>(false);
  const [message, setMessage] = React.useState<{ text: string; tone: QmsTone } | undefined>(undefined);

  if (!data.data) {
    return data.error ? <div className={styles.inlineNote}>{strings.ApprovalListMissing}</div> : null;
  }
  const { me, history } = data.data;
  const pending: IQmsApproval | undefined = history.filter(a => a.status === 'Ausstehend')[0];
  const canDecide: boolean = !!pending && pending.approvers.some(a => a.id === me.id) && (!pending.requester || pending.requester.id !== me.id);
  const isRequester: boolean = !!pending && !!pending.requester && pending.requester.id === me.id;

  const run = async (action: () => Promise<{ mailSent: boolean } | void>, done: string): Promise<void> => {
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await action();
      const mailNote: string = result && result.mailSent === false ? ` ${strings.ApprovalMailSkipped}` : '';
      setMessage({ text: done + mailNote, tone: 'success' });
      setComment('');
      setMode('idle');
      setTick(t => t + 1);
      if (onChanged) {
        onChanged();
      }
    } catch (e) {
      setMessage({ text: errorMessage(e), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cx(styles.approval, compact && styles.approvalCompact)}>
      <div className={styles.approvalHead}>
        <QmsIcon name="shield" size={16} />
        <strong>{strings.ApprovalTitle}</strong>
        {pending
          ? <QmsChip tone="warning" dot>{pending.stage === 'Prüfung' ? `${t('Prüfung')} · ` : ''}{strings.ApprovalPendingWith.replace('{0}', pending.approvers.map(a => a.title).join(', '))}</QmsChip>
          : history[0] && <QmsChip tone={APPROVAL_TONES[history[0].status]} dot>
            {t(history[0].status)}{history[0].decidedOn ? ` · ${formatDate(history[0].decidedOn)}` : ''}
          </QmsChip>}
        <span className={styles.spacer} />
        {!pending && mode === 'idle' && (
          <QmsButton icon="shield" onClick={() => setMode('request')} disabled={busy}>{strings.ApprovalRequest}</QmsButton>
        )}
      </div>

      {pending && pending.requestComment && <p className={styles.approvalComment}>«{pending.requestComment}» – {pending.requester && pending.requester.title}</p>}

      {(mode === 'request' || canDecide) && (
        <div className={styles.approvalForm}>
          <textarea className={styles.textarea} value={comment} rows={2} placeholder={canDecide ? strings.ApprovalDecisionPlaceholder : strings.ApprovalRequestPlaceholder}
            onChange={e => setComment(e.target.value)} aria-label={strings.ApprovalComment} />
          <div className={styles.approvalActions}>
            {mode === 'request' && !pending && <>
              <QmsButton variant="primary" icon="check" disabled={busy}
                onClick={() => run(() => workflow.request(subject, comment, tasksPageUrl), strings.ApprovalRequested)}>{strings.ApprovalSubmit}</QmsButton>
              <QmsButton variant="subtle" disabled={busy} onClick={() => setMode('idle')}>{strings.Cancel}</QmsButton>
            </>}
            {canDecide && pending && <>
              <QmsButton variant="primary" icon="check" disabled={busy}
                onClick={() => run(() => workflow.decide(pending, true, comment), strings.ApprovalApprovedDone)}>{strings.ApprovalApprove}</QmsButton>
              <QmsButton icon="close" disabled={busy}
                onClick={() => run(() => workflow.decide(pending, false, comment), strings.ApprovalDeniedDone)}>{strings.ApprovalReject}</QmsButton>
            </>}
          </div>
        </div>
      )}

      {isRequester && pending && (
        <div className={styles.approvalActions}>
          <span className={styles.inlineNote}>{strings.ApprovalWaiting}</span>
          <QmsButton variant="subtle" icon="close" disabled={busy}
            onClick={() => run(() => workflow.withdraw(pending), strings.ApprovalWithdrawn)}>{strings.ApprovalWithdraw}</QmsButton>
        </div>
      )}

      {message && <div className={cx(styles.inlineMessage, message.tone === 'danger' && styles.inlineMessageError)} role="status">{message.text}</div>}

      {!compact && history.length > 0 && (
        <details className={styles.history}>
          <summary>{strings.ApprovalHistory.replace('{0}', String(history.length))}</summary>
          <ol>
            {history.slice(0, 10).map(a => (
              <li key={a.id}>
                <QmsChip tone={APPROVAL_TONES[a.status]}>{t(a.status)}{a.stage === 'Prüfung' ? ` · ${t('Prüfung')}` : ''}</QmsChip>
                <span>{a.version ? `v${a.version} · ` : ''}{a.requester ? a.requester.title : ''} → {a.decidedBy ? a.decidedBy.title : a.approvers.map(p => p.title).join(', ')}</span>
                <span className={styles.rowMeta}>{formatDate(a.decidedOn || a.created)}{a.comment ? ` · «${a.comment}»` : ''}</span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
};
