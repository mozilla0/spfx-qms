import * as React from 'react';
import { IQmsConfig, QmsService } from '../../../common/QmsService';
import { cx, errorMessage, qmsStyles as qms, QmsButton, QmsChip, useAsync } from '../../../common/ui/components';
import { QmsIcon } from '../../../common/ui/QmsIcon';
import styles from './QmsSetup.module.scss';
import * as strings from 'QmsStrings';

interface IHealth {
  version: string;
  mailSender: boolean;
  user: string;
}

/**
 * Abschnitt «5 · Backend»: Azure Function für serverseitige Freigaben, Lesebestätigungen und Mails.
 * Gespeichert in SiteAssets/qms-config.json – gilt für alle Webparts, die auf diese QMS-Site zeigen.
 */
export const BackendEditor: React.FC<{ service: QmsService }> = ({ service }) => {
  const config = useAsync<IQmsConfig>(() => service.getConfig(true), [service]);
  const [url, setUrl] = React.useState<string>('');
  const [resource, setResource] = React.useState<string>('');
  const [busy, setBusy] = React.useState<boolean>(false);
  const [message, setMessage] = React.useState<{ text: string; ok: boolean } | undefined>(undefined);

  React.useEffect(() => {
    if (config.data && config.data.backend) {
      setUrl(config.data.backend.url);
      setResource(config.data.backend.resource);
    }
  }, [config.data]);

  const active: boolean = !!(config.data && config.data.backend);
  const valid: boolean = /^https:\/\/[^\s]+$/i.test(url.trim()) && resource.trim().length > 0;

  const act = async (action: () => Promise<string>): Promise<void> => {
    setBusy(true);
    setMessage(undefined);
    try {
      setMessage({ text: await action(), ok: true });
    } catch (e) {
      setMessage({ text: errorMessage(e), ok: false });
    } finally {
      setBusy(false);
      config.reload();
    }
  };

  return (
    <>
      <div className={qms.sectionLabel}>{strings.BackendStep}</div>
      <div className={styles.areaBlock}>
        <div className={styles.areaTitle}>
          {strings.BackendMode}
          {active
            ? <QmsChip tone="success" dot>{strings.BackendActive}</QmsChip>
            : <QmsChip tone="warning" dot>{strings.BackendSimpleMode}</QmsChip>}
        </div>
        <p className={styles.note}>{active ? strings.BackendActiveText : strings.BackendSimpleModeText}</p>
        <div className={styles.fields}>
          <label>{strings.BackendUrl}
            <input className={styles.field} value={url} placeholder="https://qms-backend.azurewebsites.net/api" onChange={e => setUrl(e.target.value)} />
          </label>
          <label>{strings.BackendResource}
            <input className={styles.field} value={resource} placeholder="api://00000000-0000-0000-0000-000000000000" onChange={e => setResource(e.target.value)} />
          </label>
        </div>
        <div className={styles.actions}>
          <QmsButton variant="primary" icon="check" disabled={busy || !valid}
            onClick={() => act(async () => {
              await service.saveConfig({ backend: { url: url.trim(), resource: resource.trim() } });
              const health: IHealth = await service.callBackend<IHealth>('health', {});
              return strings.BackendTestOk.replace('{0}', health.version).replace('{1}', health.user)
                + (health.mailSender ? '' : ` ${strings.BackendNoSender}`);
            })}>
            {strings.BackendSaveTest}
          </QmsButton>
          {active && (
            <QmsButton icon="close" disabled={busy}
              onClick={() => act(async () => { await service.saveConfig({}); setUrl(''); setResource(''); return strings.BackendRemoved; })}>
              {strings.BackendRemove}
            </QmsButton>
          )}
        </div>
        {message && (
          <div className={cx(qms.inlineMessage, !message.ok && qms.inlineMessageError)} role="status">
            <QmsIcon name={message.ok ? 'check' : 'warning'} size={14} /> {message.text}
          </div>
        )}
      </div>
    </>
  );
};
