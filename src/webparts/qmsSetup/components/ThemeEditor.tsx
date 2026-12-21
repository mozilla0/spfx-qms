import * as React from 'react';
import { QmsService } from '../../../common/QmsService';
import {
  contrastWarnings, deriveTokens, IQmsThemeColors, IQmsThemeFile, isHexColor, normalizeHex, parseThemeFile,
  QMS_THEME_FIELDS, QMS_THEME_PRESETS, QmsThemeMode, QmsThemeTokens, tokensToStyle
} from '../../../common/theme';
import { cx, errorMessage, qmsStyles as qms, QmsButton, QmsChip, useAsync } from '../../../common/ui/components';
import { QmsIcon } from '../../../common/ui/QmsIcon';
import styles from './QmsSetup.module.scss';
import { t } from '../../../common/i18n';
import * as strings from 'QmsStrings';

type Mode = 'site' | 'custom';

const FIELD_LABELS: Record<keyof IQmsThemeColors, string> = {
  primary: strings.ThemePrimary,
  ink: strings.ThemeInk,
  accent: strings.ThemeAccent,
  primaryStrong: strings.ThemePrimaryStrong,
  primarySoft: strings.ThemePrimarySoft,
  primaryFaint: strings.ThemePrimaryFaint,
  text: strings.ThemeText,
  muted: strings.ThemeMuted,
  surface: strings.ThemeSurface,
  surfaceAlt: strings.ThemeSurfaceAlt,
  border: strings.ThemeBorder,
  onPrimary: strings.ThemeOnPrimary,
  onInk: strings.ThemeOnInk
};

const WARNING_LABELS: Record<string, string> = {
  onPrimary: strings.ThemeWarnOnPrimary,
  onInk: strings.ThemeWarnOnInk,
  accent: strings.ThemeWarnAccent,
  text: strings.ThemeWarnText,
  primary: strings.ThemeWarnPrimary
};

const EMPTY: IQmsThemeFile = { name: '', colors: { primary: '#1f6fb2' } };

/** Live-Vorschau mit den echten Bausteinen der Webparts. */
const ThemePreview: React.FC<{ tokens: QmsThemeTokens; dark?: boolean; label: string }> = ({ tokens, dark, label }) => (
  <div className={cx(qms.root, dark && qms.dark, styles.preview, dark && styles.previewDark)} style={tokensToStyle(tokens) as React.CSSProperties} aria-label={label}>
    <div className={styles.previewTitle}>{label}</div>
    <div className={qms.card}>
      <div className={qms.cardHeader}>
        <span className={qms.cardIcon}><QmsIcon name="map" /></span>
        <div className={qms.cardTitles}>
          <h3 className={qms.cardTitle}>{strings.MapTitle}</h3>
          <p className={qms.cardSubtitle}>15 Prozessgruppen · 36 Prozesse</p>
        </div>
      </div>
      <div className={qms.cardBody}>
        <div className={styles.previewBand}>
          <span className={styles.previewChevron}>Vertrieb</span>
          <span className={cx(styles.previewChevron, styles.previewChevronSelected)}>Auftragsabwicklung</span>
          <span className={styles.previewChevron}>Logistik</span>
        </div>
        <div className={styles.previewRow}>
          <QmsChip tone="success" dot>{t('Freigegeben')}</QmsChip>
          <QmsChip tone="primary">{t('Kernprozesse')}</QmsChip>
          <a href="#" onClick={e => e.preventDefault()}>Link</a>
        </div>
        <div className={styles.previewRow}>
          <QmsButton variant="primary" icon="check">{t('Primär')}</QmsButton>
          <QmsButton icon="edit">{t('Sekundär')}</QmsButton>
        </div>
        <div className={styles.previewFlow}>Input → Prozess → Output</div>
      </div>
    </div>
  </div>
);

/** Editor für das Farbschema der Site (SiteAssets/qms-theme.json). */
export const ThemeEditor: React.FC<{ service: QmsService }> = ({ service }) => {
  const stored = useAsync<IQmsThemeFile | undefined>(() => service.getThemeFile(true), [service]);
  const [mode, setMode] = React.useState<Mode>('site');
  const [draft, setDraft] = React.useState<IQmsThemeFile>(EMPTY);
  const [dirty, setDirty] = React.useState<boolean>(false);
  const [showAll, setShowAll] = React.useState<boolean>(false);
  const [json, setJson] = React.useState<string | undefined>(undefined);
  const [busy, setBusy] = React.useState<boolean>(false);
  const [message, setMessage] = React.useState<{ text: string; tone: 'success' | 'danger' } | undefined>(undefined);

  // Gespeicherten Stand übernehmen
  React.useEffect(() => {
    if (stored.loading) {
      return;
    }
    if (stored.data) {
      setMode('custom');
      setDraft(stored.data);
    } else {
      setMode('site');
      setDraft(EMPTY);
    }
    setDirty(false);
  }, [stored.data, stored.loading]);

  const tokens: QmsThemeTokens = deriveTokens(draft);
  const darkTokens: QmsThemeTokens = deriveTokens(draft, true);
  const appearance: QmsThemeMode = draft.mode || 'auto';
  const warnings = [
    ...(appearance !== 'dark' ? contrastWarnings(tokens).map(w => ({ ...w, dark: false })) : []),
    ...(appearance !== 'light' ? contrastWarnings(darkTokens).map(w => ({ ...w, dark: true })) : [])
  ];

  const update = (next: IQmsThemeFile): void => {
    setDraft(next);
    setDirty(true);
    setMessage(undefined);
  };
  const setDarkPrimary = (value: string): void => {
    const darkColors: Partial<IQmsThemeColors> = { ...(draft.darkColors || {}) };
    if (value) {
      darkColors.primary = value;
    } else {
      delete darkColors.primary;
    }
    update({ ...draft, darkColors: Object.keys(darkColors).length ? darkColors : undefined });
  };
  const setColor = (key: keyof IQmsThemeColors, value: string): void => {
    const colors: IQmsThemeColors = { ...draft.colors };
    if (!value && key !== 'primary') {
      delete colors[key];
    } else {
      colors[key] = value;
    }
    update({ ...draft, colors });
  };

  const save = async (): Promise<void> => {
    setBusy(true);
    try {
      if (mode === 'site') {
        await service.deleteThemeFile();
        setMessage({ text: strings.ThemeResetDone, tone: 'success' });
      } else {
        const parsed = parseThemeFile(draft);
        if (!parsed.theme) {
          throw new Error(parsed.error);
        }
        await service.saveThemeFile(parsed.theme);
        setMessage({ text: strings.ThemeSaved, tone: 'success' });
      }
      setDirty(false);
      stored.reload();
    } catch (e) {
      setMessage({ text: errorMessage(e), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const applyJson = (): void => {
    try {
      const parsed = parseThemeFile(JSON.parse(json || ''));
      if (!parsed.theme) {
        setMessage({ text: parsed.error || strings.ThemeJsonInvalid, tone: 'danger' });
        return;
      }
      setMode('custom');
      update(parsed.theme);
      setJson(undefined);
    } catch {
      setMessage({ text: strings.ThemeJsonInvalid, tone: 'danger' });
    }
  };

  const fields = QMS_THEME_FIELDS.filter((f, i) => showAll || i < 3);

  return (
    <div className={styles.themeSection}>
      <div className={qms.sectionLabel}>
        {strings.ThemeStep}
        {stored.data && !dirty && <QmsChip tone="primary">{stored.data.name || strings.ThemeCustom}</QmsChip>}
        {dirty && <QmsChip tone="warning" dot>{strings.ThemeUnsaved}</QmsChip>}
      </div>

      <div className={styles.options}>
        <label className={cx(styles.option, mode === 'site' && styles.optionActive)}>
          <input type="radio" name="qmsThemeMode" checked={mode === 'site'} onChange={() => { setMode('site'); setDirty(!!stored.data); }} />
          <span><strong>{strings.ThemeModeSite}</strong><span>{strings.ThemeModeSiteText}</span></span>
        </label>
        <label className={cx(styles.option, mode === 'custom' && styles.optionActive)}>
          <input type="radio" name="qmsThemeMode" checked={mode === 'custom'} onChange={() => { setMode('custom'); setDirty(!stored.data); }} />
          <span><strong>{strings.ThemeModeCustom}</strong><span>{strings.ThemeModeCustomText}</span></span>
        </label>
      </div>

      {mode === 'custom' && (
        <div className={styles.themeLayout}>
          <div className={styles.themeForm}>
            <div className={styles.presets} role="group" aria-label={strings.ThemePresets}>
              <span className={styles.presetLabel}>{strings.ThemePresets}</span>
              {QMS_THEME_PRESETS.map(p => {
                const t: QmsThemeTokens = deriveTokens(p);
                return (
                  <button key={p.name} type="button" className={styles.preset} onClick={() => update({ ...p, colors: { ...p.colors } })}>
                    <span className={styles.presetSwatch} style={{ background: `linear-gradient(135deg, ${t.primary} 0 50%, ${t.ink} 50% 100%)` }} />
                    {p.name}
                  </button>
                );
              })}
            </div>

            <div className={styles.appearance} role="radiogroup" aria-label={strings.ThemeAppearance}>
              <span className={styles.presetLabel}>{strings.ThemeAppearance}</span>
              {(['auto', 'light', 'dark'] as QmsThemeMode[]).map(m => (
                <button key={m} type="button" role="radio" aria-checked={appearance === m}
                  className={cx(styles.preset, appearance === m && styles.presetActive)}
                  onClick={() => update({ ...draft, mode: m === 'auto' ? undefined : m })}>
                  {m === 'auto' ? strings.ThemeAppearanceAuto : m === 'light' ? strings.ThemeAppearanceLight : strings.ThemeAppearanceDark}
                </button>
              ))}
            </div>

            <div className={styles.fields}>
              <label>{strings.ThemeName}
                <input className={styles.field} value={draft.name || ''} maxLength={80} onChange={e => update({ ...draft, name: e.target.value })} />
              </label>
            </div>

            <div className={styles.colorGrid}>
              {fields.map(f => {
                const value: string | undefined = draft.colors[f.key];
                const effective: string = tokens[f.token];
                return (
                  <div key={f.key} className={styles.colorRow}>
                    <input type="color" aria-label={FIELD_LABELS[f.key]} value={effective}
                      onChange={e => setColor(f.key, e.target.value)} className={styles.colorPicker} />
                    <label className={styles.colorText}>
                      <span>{FIELD_LABELS[f.key]}{!f.required && !value && <em> · {strings.ThemeAuto}</em>}</span>
                      <input className={cx(styles.field, value && !isHexColor(value) && styles.fieldError)} value={value || ''}
                        placeholder={effective} spellCheck={false}
                        onChange={e => setColor(f.key, e.target.value.trim())}
                        onBlur={e => { if (isHexColor(e.target.value)) { setColor(f.key, normalizeHex(e.target.value)); } }} />
                    </label>
                  </div>
                );
              })}
            </div>
            {appearance !== 'light' && (
              <div className={styles.colorGrid}>
                <div className={styles.colorRow}>
                  <input type="color" aria-label={strings.ThemeDarkPrimary} value={darkTokens.primary}
                    onChange={e => setDarkPrimary(e.target.value)} className={styles.colorPicker} />
                  <label className={styles.colorText}>
                    <span>{strings.ThemeDarkPrimary}{!draft.darkColors?.primary && <em> · {strings.ThemeAuto}</em>}</span>
                    <input className={cx(styles.field, draft.darkColors?.primary && !isHexColor(draft.darkColors.primary) && styles.fieldError)}
                      value={draft.darkColors?.primary || ''} placeholder={darkTokens.primary} spellCheck={false}
                      onChange={e => setDarkPrimary(e.target.value.trim())}
                      onBlur={e => { if (isHexColor(e.target.value)) { setDarkPrimary(normalizeHex(e.target.value)); } }} />
                  </label>
                </div>
              </div>
            )}
            <button type="button" className={styles.linkButton} onClick={() => setShowAll(s => !s)}>
              <QmsIcon name={showAll ? 'arrowUp' : 'chevronDown'} size={14} />
              {showAll ? strings.ThemeFewerColors : strings.ThemeMoreColors}
            </button>

            <div className={styles.fields}>
              <label>{strings.ThemeFont}
                <input className={styles.field} value={draft.fontFamily || ''} placeholder="'Segoe UI', Arial, sans-serif"
                  onChange={e => update({ ...draft, fontFamily: e.target.value || undefined })} />
              </label>
              <label>{strings.ThemeFontCss}
                <input className={styles.field} value={draft.fontCssUrl || ''} placeholder="/sites/qms/SiteAssets/fonts/font.css"
                  onChange={e => update({ ...draft, fontCssUrl: e.target.value || undefined })} />
              </label>
            </div>

            {warnings.length > 0 && (
              <div className={styles.warnings}>
                {warnings.map(w => (
                  <div key={`${w.dark ? 'd' : 'l'}-${w.key}`}>
                    <QmsIcon name="warning" size={14} /> {w.dark ? `${strings.ThemeAppearanceDark}: ` : ''}{WARNING_LABELS[w.key]} ({w.ratio.toFixed(1)} : 1, min. {w.min} : 1)
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className={styles.previews}>
            {appearance !== 'dark' && <ThemePreview tokens={tokens} label={`${strings.ThemePreview} · ${strings.ThemeAppearanceLight}`} />}
            {appearance !== 'light' && <ThemePreview tokens={darkTokens} dark label={`${strings.ThemePreview} · ${strings.ThemeAppearanceDark}`} />}
          </div>
        </div>
      )}

      <div className={styles.actions} style={{ marginTop: 14 }}>
        <QmsButton variant="primary" icon="check" disabled={busy || !dirty} onClick={save}>
          {mode === 'site' ? strings.ThemeSaveSite : strings.ThemeSave}
        </QmsButton>
        {dirty && <QmsButton variant="subtle" disabled={busy} onClick={() => stored.reload()}>{strings.ThemeDiscard}</QmsButton>}
        <QmsButton variant="subtle" icon="document" disabled={busy}
          onClick={() => setJson(json === undefined ? JSON.stringify(mode === 'custom' ? draft : EMPTY, undefined, 2) : undefined)}>
          {strings.ThemeJson}
        </QmsButton>
      </div>

      {json !== undefined && (
        <div className={styles.jsonBox}>
          <label className={styles.presetLabel} htmlFor="qms-theme-json">{strings.ThemeJsonHint}</label>
          <textarea id="qms-theme-json" className={styles.jsonArea} value={json} spellCheck={false} onChange={e => setJson(e.target.value)} />
          <div className={styles.actions}>
            <QmsButton icon="check" onClick={applyJson}>{strings.ThemeJsonApply}</QmsButton>
            <QmsButton variant="subtle" onClick={() => setJson(undefined)}>{strings.Cancel}</QmsButton>
          </div>
        </div>
      )}

      {message && (
        <div className={cx(styles.themeMessage, message.tone === 'danger' && styles.themeMessageError)} role="status">
          <QmsIcon name={message.tone === 'danger' ? 'warning' : 'check'} size={16} /> {message.text}
        </div>
      )}
    </div>
  );
};
