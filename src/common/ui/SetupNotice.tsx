import * as React from 'react';
import { IQmsSetupInfo, QmsService } from '../QmsService';
import { formatDate } from './components';
import { QmsIcon } from './QmsIcon';
import { t } from '../i18n';
import styles from './Qms.module.scss';

/** Weicht der Einrichtungsstand der Site von der installierten Paketversion ab? */
export function setupOutdated(info: IQmsSetupInfo | undefined): boolean {
  return !!QmsService.packageVersion && (!info || info.version !== QmsService.packageVersion);
}

/** Hinweis, dass die Einrichtung aktualisiert werden sollte (Paket neuer als Einrichtung). */
export const SetupNotice: React.FC<{ info: IQmsSetupInfo | undefined; action?: React.ReactNode }> = ({ info, action }) => (
  <div className={styles.updateNotice} role="status">
    <QmsIcon name="warning" size={18} />
    <span className={styles.updateNoticeText}>
      <strong>{t('Einrichtung aktualisieren')}</strong>
      {info
        ? t('Installiert ist das QMS-Paket {0}, die Einrichtung dieser Site stammt von Version {1} ({2}). Neue Listen und Spalten fehlen eventuell noch.')
          .replace('{0}', QmsService.packageVersion).replace('{1}', info.version).replace('{2}', formatDate(new Date(info.date)))
        : t('Installiert ist das QMS-Paket {0}, für diese Site ist noch kein Einrichtungsstand gespeichert.').replace('{0}', QmsService.packageVersion)}
      {!action && <span> {t('Im Webpart «QMS Einrichtung» «Einrichtung aktualisieren» ausführen.')}</span>}
    </span>
    {action}
  </div>
);
