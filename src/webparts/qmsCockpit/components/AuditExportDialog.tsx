import * as React from 'react';
import { QmsService } from '../../../common/QmsService';
import { errorMessage, qmsStyles as qms, QmsButton } from '../../../common/ui/components';
import { QmsDialog } from '../../../common/ui/QmsDialog';
import { QmsIcon } from '../../../common/ui/QmsIcon';
import * as strings from 'QmsStrings';

export interface IAuditExportDialogProps {
  service: QmsService;
  processPageUrl: string;
  onClose: () => void;
}

function isoDate(date: Date): string {
  return `${date.getFullYear()}-${('0' + (date.getMonth() + 1)).slice(-2)}-${('0' + date.getDate()).slice(-2)}`;
}

/** Audit-Export zum Stichtag (ZIP mit CSV, Zusammenfassung und Prüfsummen). */
export const AuditExportDialog: React.FC<IAuditExportDialogProps> = ({ service, processPageUrl, onClose }) => {
  const anchor = React.useRef<HTMLDivElement>(null);
  const [asOf, setAsOf] = React.useState<string>(isoDate(new Date()));
  const [busy, setBusy] = React.useState<boolean>(false);
  const [progress, setProgress] = React.useState<string>('');
  const [result, setResult] = React.useState<{ text: string; ok: boolean } | undefined>(undefined);

  const run = async (): Promise<void> => {
    setBusy(true);
    setResult(undefined);
    try {
      const parts: number[] = asOf.split('-').map(Number);
      const date: Date = new Date(parts[0], parts[1] - 1, parts[2]);
      if (isNaN(date.getTime())) {
        throw new Error(strings.AuditInvalidDate);
      }
      // Eigener Chunk: Leser laden den Export-Code nie
      const { buildAuditExport } = await import(/* webpackChunkName: 'qms-audit' */ '../../../common/audit/auditExport');
      const exported = await buildAuditExport(service, { asOf: date, processPageUrl }, setProgress);
      const a: HTMLAnchorElement = document.createElement('a');
      a.href = URL.createObjectURL(exported.blob);
      a.download = exported.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      setResult({ text: strings.AuditDone.replace('{0}', String(exported.files)).replace('{1}', String(exported.issues)), ok: exported.issues === 0 });
    } catch (e) {
      setResult({ text: errorMessage(e), ok: false });
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  return (
    <div ref={anchor}>
      <QmsDialog anchor={anchor} onClose={onClose} title={strings.AuditExport} subtitle={strings.AuditExportText}
        icon={<span className={qms.cardIcon}><QmsIcon name="download" /></span>}
        footer={<>
          <QmsButton variant="primary" icon={busy ? 'refresh' : 'download'} disabled={busy || !asOf} onClick={run}>{strings.AuditCreate}</QmsButton>
          <QmsButton variant="subtle" onClick={onClose}>{strings.Close}</QmsButton>
        </>}>
        <label className={qms.rowMain}>
          <span className={qms.rowTitle}>{strings.AuditAsOf}</span>
          <input type="date" className={qms.textarea} value={asOf} max={isoDate(new Date())} onChange={e => setAsOf(e.target.value)} />
        </label>
        <p className={qms.rowMeta}>{strings.AuditScopeText}</p>
        {busy && progress && <div className={qms.inlineMessage} role="status">{progress}</div>}
        {result && <div className={result.ok ? qms.inlineMessage : `${qms.inlineMessage} ${qms.inlineMessageError}`} role="status">{result.text}</div>}
      </QmsDialog>
    </div>
  );
};
