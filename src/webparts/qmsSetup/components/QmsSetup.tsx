import * as React from 'react';
import { IQmsSetupInfo, QmsService } from '../../../common/QmsService';
import { SetupNotice, setupOutdated } from '../../../common/ui/SetupNotice';
import { IQmsListStatus, QmsCategoryMode, QmsLogLevel, QmsProvisioner } from '../../../common/QmsProvisioner';
import { QMS_TERMGROUP_NAME, QMS_TERMSET_NAME } from '../../../common/qmsSchema';
import {
  cx, errorMessage, formatDate, qmsStyles as qms, QmsButton, QmsCard, QmsChip, QmsEmpty, QmsError, QmsSkeleton, useAsync
} from '../../../common/ui/components';
import { QmsIcon } from '../../../common/ui/QmsIcon';
import styles from './QmsSetup.module.scss';
import { ThemeEditor } from './ThemeEditor';
import { SettingsEditor } from './SettingsEditor';
import { BackendEditor } from './BackendEditor';
import { QmsWorkflow } from '../../../common/QmsWorkflow';
import { defaultCockpitPageUrl, defaultProcessPageUrl } from '../../../common/links';
import { t } from '../../../common/i18n';
import * as strings from 'QmsStrings';

export interface IQmsSetupProps {
  service: QmsService;
  provisioner: QmsProvisioner;
  title?: string;
  categoryMode: QmsCategoryMode;
}

interface ILogEntry { time: string; message: string; level: QmsLogLevel; }

export const QmsSetup: React.FC<IQmsSetupProps> = props => {
  const { provisioner, service } = props;
  const canManage = useAsync<boolean>(() => provisioner.canManage(), [provisioner]);
  const status = useAsync<IQmsListStatus[]>(() => provisioner.getStatus(), [provisioner]);
  const [mode, setMode] = React.useState<QmsCategoryMode>(props.categoryMode || 'taxonomy');
  const [termSetId, setTermSetId] = React.useState<string>('');
  const [groupName, setGroupName] = React.useState<string>(QMS_TERMGROUP_NAME);
  const [setName, setSetName] = React.useState<string>(QMS_TERMSET_NAME);
  const [busy, setBusy] = React.useState<string | undefined>(undefined);
  const [log, setLog] = React.useState<ILogEntry[]>([]);
  const [mapUrl, setMapUrl] = React.useState<string | undefined>(undefined);
  const [confirmRemove, setConfirmRemove] = React.useState<boolean>(false);
  const demo = useAsync<boolean>(() => provisioner.hasSampleData(), [provisioner]);
  const setupInfo = useAsync<IQmsSetupInfo | undefined>(() => service.getSetupInfo(true), [service]);
  const backend = useAsync<boolean>(() => service.hasBackend(), [service, busy]);

  const write = (message: string, level: QmsLogLevel = 'info'): void => {
    const time: string = new Date().toLocaleTimeString();
    setLog(l => l.concat([{ time, message, level }]));
  };

  const run = async (name: string, action: () => Promise<void>): Promise<void> => {
    setBusy(name);
    try {
      await action();
    } catch (e) {
      write(errorMessage(e), 'error');
    } finally {
      setBusy(undefined);
      setConfirmRemove(false);
      status.reload();
      demo.reload();
      setupInfo.reload();
    }
  };

  if (canManage.loading || (status.loading && !status.data)) {
    return <QmsCard icon="settings" title={props.title || strings.SetupTitle}><QmsSkeleton lines={4} /></QmsCard>;
  }
  if (canManage.data === false) {
    return (
      <QmsCard icon="settings" title={props.title || strings.SetupTitle}>
        <QmsEmpty icon="shield" title={strings.SetupNoPermission} text={strings.SetupNoPermissionText} />
      </QmsCard>
    );
  }

  const lists: IQmsListStatus[] = status.data || [];
  const ready: boolean = lists.length > 0 && lists.every(l => l.exists && l.missingFields.length === 0);
  const existingMode: QmsCategoryMode | undefined = lists.filter(l => l.key === 'groups')[0]?.categoryMode;

  return (
    <QmsCard
      icon="settings"
      title={props.title || strings.SetupTitle}
      subtitle={strings.SetupSubtitle.replace('{0}', service.webAbsoluteUrl)}
      actions={ready ? <QmsChip tone="success" dot>{strings.SetupReady}</QmsChip> : <QmsChip tone="warning" dot>{strings.SetupIncomplete}</QmsChip>}
    >
      {!!status.error && <QmsError error={status.error} onRetry={status.reload} />}

      <div className={qms.versionRow}>
        <QmsChip tone="primary">{t('Paket')} {QmsService.packageVersion || '–'}</QmsChip>
        {setupInfo.data
          ? <QmsChip tone={setupOutdated(setupInfo.data) ? 'warning' : 'success'} dot>
            {t('Einrichtung')} {setupInfo.data.version} · {formatDate(new Date(setupInfo.data.date))}{setupInfo.data.user ? ` · ${setupInfo.data.user}` : ''}
          </QmsChip>
          : !setupInfo.loading && <QmsChip tone="warning" dot>{t('Einrichtung')}: {t('kein Stand gespeichert')}</QmsChip>}
      </div>
      {!setupInfo.loading && setupOutdated(setupInfo.data) && (
        <SetupNotice info={setupInfo.data} action={
          <QmsButton variant="primary" icon={busy === 'provision' ? 'refresh' : 'settings'} disabled={!!busy}
            onClick={() => run('provision', () => provisioner.provision({ categoryMode: existingMode || mode, termSetId, termGroupName: groupName, termSetName: setName }, write))}>
            {t('Einrichtung aktualisieren')}
          </QmsButton>} />
      )}

      <div className={qms.sectionLabel}>{strings.SetupStep1}</div>
      {(['qms', 'workflow', 'isms'] as const).map(area => {
        const items: IQmsListStatus[] = lists.filter(l => l.area === area);
        if (items.length === 0) {
          return null;
        }
        return (
          <div key={area} className={styles.areaBlock}>
            <div className={styles.areaTitle}>
              {area === 'qms' ? strings.SetupAreaQms : area === 'workflow' ? strings.SetupAreaWorkflow : strings.SetupAreaIsms}
              <QmsChip tone={items.every(l => l.exists && l.missingFields.length === 0) ? 'success' : 'warning'}>
                {items.filter(l => l.exists && l.missingFields.length === 0).length} / {items.length}
              </QmsChip>
            </div>
            <div className={styles.statusGrid}>
              {items.map(l => (
                <div key={l.key} className={styles.statusRow} title={l.missingFields.length > 0 ? strings.SetupFieldsMissing.replace('{0}', l.missingFields.join(', ')) : undefined}>
                  <span className={cx(styles.statusIcon, l.exists && l.missingFields.length === 0 ? styles.ok : styles.todo)}>
                    <QmsIcon name={l.exists && l.missingFields.length === 0 ? 'check' : 'warning'} size={14} />
                  </span>
                  <span className={qms.rowMain}>
                    <span className={qms.rowTitle}>{l.exists ? <a href={l.url} target="_blank" rel="noopener noreferrer" data-interception="off">{t(l.title.replace(/^QMS /, ''))}</a> : t(l.title.replace(/^QMS /, ''))}</span>
                    <span className={qms.rowMeta}>
                      {!l.exists ? strings.SetupListMissing
                        : l.missingFields.length > 0 ? strings.SetupFieldsMissingCount.replace('{0}', String(l.missingFields.length))
                          : strings.SetupListOk}
                    </span>
                  </span>
                  {l.categoryMode && <QmsChip tone="primary">{l.categoryMode === 'taxonomy' ? strings.SetupModeTaxonomy : strings.SetupModeChoice}</QmsChip>}
                </div>
              ))}
            </div>
          </div>
        );
      })}

      <div className={qms.sectionLabel}>{strings.SetupStep2}</div>
      {existingMode ? (
        <p className={styles.note}>{strings.SetupModeFixed.replace('{0}', existingMode === 'taxonomy' ? strings.SetupModeTaxonomy : strings.SetupModeChoice)}</p>
      ) : (
        <div className={styles.options}>
          <label className={cx(styles.option, mode === 'taxonomy' && styles.optionActive)}>
            <input type="radio" name="qmsMode" checked={mode === 'taxonomy'} onChange={() => setMode('taxonomy')} />
            <span><strong>{strings.SetupModeTaxonomy}</strong><span>{strings.SetupModeTaxonomyText}</span></span>
          </label>
          <label className={cx(styles.option, mode === 'choice' && styles.optionActive)}>
            <input type="radio" name="qmsMode" checked={mode === 'choice'} onChange={() => setMode('choice')} />
            <span><strong>{strings.SetupModeChoice}</strong><span>{strings.SetupModeChoiceText}</span></span>
          </label>
        </div>
      )}
      {!existingMode && mode === 'taxonomy' && (
        <div className={styles.fields}>
          <label>{strings.SetupTermGroup}<input className={styles.field} value={groupName} onChange={e => setGroupName(e.target.value)} /></label>
          <label>{strings.SetupTermSet}<input className={styles.field} value={setName} onChange={e => setSetName(e.target.value)} /></label>
          <label>{strings.SetupTermSetId}<input className={styles.field} value={termSetId} placeholder="00000000-0000-0000-0000-000000000000"
            onChange={e => setTermSetId(e.target.value)} /></label>
        </div>
      )}

      <div className={qms.sectionLabel}>{strings.SetupStep3}</div>
      <div className={styles.actions}>
        <QmsButton variant="primary" icon={busy === 'provision' ? 'refresh' : 'settings'} disabled={!!busy}
          onClick={() => run('provision', () => provisioner.provision({ categoryMode: existingMode || mode, termSetId, termGroupName: groupName, termSetName: setName }, write))}>
          {ready ? strings.SetupUpdate : strings.SetupProvision}
        </QmsButton>
        {!demo.data && (
          <QmsButton icon="layers" disabled={!!busy || !ready} onClick={() => run('seed', () => provisioner.seedSampleData(write))}>
            {strings.SetupSeed}
          </QmsButton>
        )}
        {demo.data && !confirmRemove && (
          <QmsButton icon="close" disabled={!!busy} onClick={() => setConfirmRemove(true)}>{strings.SetupRemoveDemo}</QmsButton>
        )}
        <QmsButton icon="document" disabled={!!busy || !ready}
          onClick={() => run('pages', async () => { setMapUrl(await provisioner.createPages(write)); })}>
          {strings.SetupPages}
        </QmsButton>
        <QmsButton icon="calendar" disabled={!!busy || !ready || !backend.data} title={backend.data ? undefined : strings.SetupRemindersNeedBackend}
          onClick={() => run('remind', async () => {
            const result = await new QmsWorkflow(service).sendReminders(30,
              defaultProcessPageUrl(service.webAbsoluteUrl), defaultCockpitPageUrl(service.webAbsoluteUrl));
            write(strings.SetupRemindersDone.replace('{0}', String(result.recipients)).replace('{1}', String(result.items))
              .replace('{2}', String(result.withoutOwner)), result.failed > 0 ? 'warning' : 'success');
            if (result.failed > 0) {
              write(strings.SetupRemindersFailed.replace('{0}', String(result.failed)), 'warning');
            }
          })}>
          {strings.SetupReminders}
        </QmsButton>
        {mapUrl && <QmsButton variant="subtle" icon="external" href={mapUrl}>{strings.SetupOpenMap}</QmsButton>}
      </div>
      {confirmRemove && (
        <div className={styles.confirm} role="alertdialog" aria-label={strings.SetupRemoveDemo}>
          <QmsIcon name="warning" />
          <span>{strings.SetupRemoveHint}</span>
          <QmsButton variant="primary" disabled={!!busy} onClick={() => run('remove', () => provisioner.removeSampleData(write))}>
            {strings.SetupRemoveConfirm}
          </QmsButton>
          <QmsButton variant="subtle" disabled={!!busy} onClick={() => setConfirmRemove(false)}>{strings.Cancel}</QmsButton>
        </div>
      )}

      <ThemeEditor service={service} />
      <SettingsEditor service={service} />

      <BackendEditor service={service} />

      {log.length > 0 && (
        <div className={styles.log} role="log" aria-live="polite">
          {log.map((entry, i) => (
            <div key={i} className={cx(styles.logLine, (styles as unknown as Record<string, string>)[`log_${entry.level}`])}>
              <span className={styles.logTime}>{entry.time}</span>
              <span>{entry.message}</span>
            </div>
          ))}
          {busy && <div className={styles.logLine}><span className={styles.logTime}>…</span><span>{strings.SetupRunning}</span></div>}
        </div>
      )}
    </QmsCard>
  );
};
