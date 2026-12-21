import * as React from 'react';
import { QmsService } from '../../../common/QmsService';
import { DEFAULT_SETTINGS, docNumberParts, formatDocNumber, IQmsSettings } from '../../../common/settings';
import { cx, errorMessage, qmsStyles as qms, QmsButton, QmsChip, useAsync } from '../../../common/ui/components';
import { t } from '../../../common/i18n';
import styles from './QmsSetup.module.scss';

/** Websiteweite Einstellungen: Freigabestufen, Dokumentnummern, Wasserzeichen. */
export const SettingsEditor: React.FC<{ service: QmsService }> = ({ service }) => {
  const stored = useAsync<IQmsSettings>(() => service.getSettings(true), [service]);
  const [draft, setDraft] = React.useState<IQmsSettings | undefined>(undefined);
  const [message, setMessage] = React.useState<{ text: string; error?: boolean } | undefined>(undefined);
  const [busy, setBusy] = React.useState<boolean>(false);
  const value: IQmsSettings = draft || stored.data || DEFAULT_SETTINGS;
  const dirty: boolean = !!draft && JSON.stringify(draft) !== JSON.stringify(stored.data);
  const set = (patch: Partial<IQmsSettings>): void => { setDraft({ ...value, ...patch }); setMessage(undefined); };
  const parts = docNumberParts(value.docNumberPattern, 'AUFTRAG', 'Anleitung');
  const patternValid: boolean = value.docNumberPattern.indexOf('{NR}') >= 0;

  const save = async (): Promise<void> => {
    setBusy(true);
    try {
      await service.saveSettings(value);
      setDraft(undefined);
      stored.reload();
      setMessage({ text: t('Einstellungen gespeichert.') });
    } catch (e) {
      setMessage({ text: errorMessage(e), error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.themeSection}>
      <div className={qms.sectionLabel}>
        {t('5 · Freigabe und Dokumentenlenkung')}
        {dirty && <QmsChip tone="warning" dot>{t('Nicht gespeichert')}</QmsChip>}
      </div>
      <div className={styles.options}>
        <label className={cx(styles.option, value.approvalStages === 1 && styles.optionActive)}>
          <input type="radio" name="qmsStages" checked={value.approvalStages === 1} onChange={() => set({ approvalStages: 1 })} />
          <span><strong>{t('Einstufige Freigabe')}</strong><span>{t('Die Inhaber der verantwortlichen Rolle geben frei (Vier-Augen-Prinzip).')}</span></span>
        </label>
        <label className={cx(styles.option, value.approvalStages === 2 && styles.optionActive)}>
          <input type="radio" name="qmsStages" checked={value.approvalStages === 2} onChange={() => set({ approvalStages: 2 })} />
          <span><strong>{t('Zweistufig: Prüfung und Freigabe')}</strong>
            <span>{t('Zuerst prüft der Prozesseigner bzw. die dokumentverantwortliche Person, danach geben die Rolleninhaber frei. Ablehnungen brauchen immer eine Begründung.')}</span></span>
        </label>
      </div>
      <div className={styles.fields}>
        <label>
          <span><input type="checkbox" checked={value.docNumbers} onChange={e => set({ docNumbers: e.target.checked })} /> {t('Dokumentnummern automatisch vergeben')}</span>
          <input className={cx(styles.field, !patternValid && styles.fieldError)} value={value.docNumberPattern} disabled={!value.docNumbers}
            spellCheck={false} onChange={e => set({ docNumberPattern: e.target.value })} />
          <span className={styles.note}>{t('Platzhalter: {PID} Prozess-ID, {TYP} Kürzel des Dokumenttyps, {NR} laufende Nummer. Beispiel:')} <code>{formatDocNumber(parts.prefix, parts.suffix, 7)}</code></span>
        </label>
        <label>
          <span><input type="checkbox" checked={value.watermark} onChange={e => set({ watermark: e.target.checked })} /> {t('Wasserzeichen in der Vorschau')}</span>
          <span className={styles.note}>{t('Nicht freigegebene Fassungen werden in der Vorschau mit «Entwurf», «In Prüfung» oder «Abgelehnt» überlagert.')}</span>
        </label>
      </div>
      <div className={styles.actions} style={{ marginTop: 12 }}>
        <QmsButton variant="primary" icon="check" disabled={!dirty || busy || !patternValid} onClick={save}>{t('Einstellungen speichern')}</QmsButton>
        {message && <span className={cx(styles.themeMessage, message.error && styles.themeMessageError)}>{message.text}</span>}
      </div>
    </div>
  );
};
