import * as React from 'react';
import '@pnp/sp/profiles';
import '@pnp/sp/site-users/web';
import { getAllItems, QmsService, RawItem } from '../QmsService';
import { getListDef, IQmsFieldDef, IQmsListDef, QmsListKey } from '../qmsSchema';
import { getRegister, riskLevel, riskScore } from '../registers';
import { cx, errorMessage, qmsStyles as qms, QmsButton, QmsChip, QmsSkeleton } from './components';
import { QmsDialog } from './QmsDialog';
import { QmsIcon } from './QmsIcon';
import styles from './RecordForm.module.scss';
import { t } from '../i18n';
import * as strings from 'QmsStrings';

interface IRef { id: number; title: string; email?: string }
type FormValue = string | number | boolean | IRef | IRef[] | undefined;
type FormValues = Record<string, FormValue>;

export interface IRecordFormProps {
  service: QmsService;
  listKey: QmsListKey;
  /** Element-ID für Bearbeiten; leer = neuer Eintrag. */
  itemId?: number;
  anchor: React.RefObject<HTMLElement>;
  onClose: () => void;
  onSaved: () => void;
}

const SCALE: number[] = [1, 2, 3, 4, 5];
const isScale = (f: IQmsFieldDef): boolean => f.kind === 'Number' && /\(1[–-]5\)/.test(f.displayName);
const isWide = (f: IQmsFieldDef): boolean => f.kind === 'Note' || f.kind === 'UserMulti' || f.kind === 'LookupMulti'
  || (f.kind === 'Choice' && (f.choices || []).length > 4);
const toRef = (v: RawItem | undefined): IRef | undefined => (v && v.Id ? { id: v.Id, title: v.Title, email: v.EMail } : undefined);
const toDateInput = (v?: string): string => {
  if (!v) { return ''; }
  const d: Date = new Date(v);
  if (isNaN(d.getTime())) { return ''; }
  const pad = (n: number): string => ('0' + n).slice(-2);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const fromDateInput = (v: string): string | undefined => (v ? new Date(`${v}T12:00:00`).toISOString() : undefined);

/** Personenauswahl mit Suche (SharePoint People Picker). */
const PeoplePicker: React.FC<{ service: QmsService; value: IRef[]; multi: boolean; onChange: (v: IRef[]) => void; label: string }> =
  ({ service, value, multi, onChange, label }) => {
    const [query, setQuery] = React.useState<string>('');
    const [results, setResults] = React.useState<{ key: string; title: string; email?: string }[]>([]);
    const [busy, setBusy] = React.useState<boolean>(false);
    React.useEffect(() => {
      const q: string = query.trim();
      if (q.length < 2) { setResults([]); return undefined; }
      let alive: boolean = true;
      const t: number = window.setTimeout(() => {
        setBusy(true);
        service.sp.profiles.clientPeoplePickerSearchUser({
          QueryString: q, MaximumEntitySuggestions: 8, PrincipalSource: 15, PrincipalType: 1, AllowEmailAddresses: false
        }).then(entities => {
          if (alive) {
            setResults(entities.map(e => ({ key: e.Key, title: e.DisplayText, email: e.EntityData ? e.EntityData.Email : undefined })));
          }
        }).catch(() => { if (alive) { setResults([]); } })
          .then(() => { if (alive) { setBusy(false); } }, () => undefined);
      }, 250);
      return () => { alive = false; window.clearTimeout(t); };
    }, [query, service]);

    const pick = async (r: { key: string; title: string; email?: string }): Promise<void> => {
      /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
      const ensured: any = await service.sp.web.ensureUser(r.key);
      const id: number = ensured.Id ?? (ensured.data && ensured.data.Id);
      const person: IRef = { id, title: r.title, email: r.email };
      onChange(multi ? value.filter(v => v.id !== id).concat([person]) : [person]);
      setQuery('');
      setResults([]);
    };

    return (
      <div className={styles.people}>
        {value.length > 0 && (
          <div className={styles.peopleChips}>
            {value.map(p => (
              <span key={p.id} className={styles.personChip}>
                <span className={styles.avatar}>{p.title.split(/\s+/).map(s => s[0]).slice(0, 2).join('').toUpperCase()}</span>
                {p.title}
                <button type="button" aria-label={`${p.title} ${strings.FormRemove}`} onClick={() => onChange(value.filter(v => v.id !== p.id))}>×</button>
              </span>
            ))}
          </div>
        )}
        {(multi || value.length === 0) && (
          <div className={styles.searchWrap}>
            <QmsIcon name="user" size={14} />
            <input className={styles.input} value={query} placeholder={strings.FormPeopleSearch} aria-label={label}
              onChange={e => setQuery(e.target.value)} />
            {results.length > 0 && (
              <div className={styles.suggestions} role="listbox" ref={el => { if (el) { el.scrollIntoView({ block: 'nearest' }); } }}>
                {results.map(r => (
                  <button key={r.key} type="button" role="option" aria-selected={false} className={styles.suggestion} onClick={() => { pick(r).catch(() => undefined); }}>
                    <span className={styles.avatar}>{r.title.split(/\s+/).map(s => s[0]).slice(0, 2).join('').toUpperCase()}</span>
                    <span><strong>{r.title}</strong>{r.email && <small>{r.email}</small>}</span>
                  </button>
                ))}
              </div>
            )}
            {!busy && query.trim().length >= 2 && results.length === 0 && <div className={styles.suggestions}><div className={styles.noResults}>{strings.FormNoResults}</div></div>}
          </div>
        )}
      </div>
    );
  };

/** Formular für einen Eintrag einer QMS-Liste (neu oder bearbeiten) im QMS-Design. */
export const RecordForm: React.FC<IRecordFormProps> = ({ service, listKey, itemId, anchor, onClose, onSaved }) => {
  const def: IQmsListDef = getListDef(listKey);
  const register = getRegister(listKey);
  const titleLabel: string = t((register && register.columns.filter(c => c.kind === 'title')[0]?.label) || '') || strings.FormTitle;
  const fields: IQmsFieldDef[] = def.fields.filter(f => f.kind !== 'Category');
  const [values, setValues] = React.useState<FormValues | undefined>(itemId ? undefined : {});
  const [lookups, setLookups] = React.useState<Record<string, IRef[]>>({});
  const [error, setError] = React.useState<string | undefined>(undefined);
  const [busy, setBusy] = React.useState<boolean>(false);
  const [touched, setTouched] = React.useState<boolean>(false);
  const list = service.sp.web.getList(service.listUrl(listKey));

  // Lookup-Optionen und bestehenden Eintrag laden
  React.useEffect(() => {
    let alive: boolean = true;
    const lookupFields: IQmsFieldDef[] = fields.filter(f => (f.kind === 'Lookup' || f.kind === 'LookupMulti') && f.lookupList);
    Promise.all(lookupFields.map(f => getAllItems(service.sp.web.getList(service.listUrl(f.lookupList!)).items.select('Id', 'Title'))
      .then((items: RawItem[]) => [f.name, items.map(i => ({ id: i.Id, title: i.Title || `#${i.Id}` }))
        .sort((a, b) => a.title.localeCompare(b.title, 'de'))] as [string, IRef[]])
      .catch(() => [f.name, []] as [string, IRef[]])))
      .then(pairs => { if (alive) { const o: Record<string, IRef[]> = {}; pairs.forEach(([k, v]) => { o[k] = v; }); setLookups(o); } })
      .catch(() => undefined);
    if (itemId) {
      const select: string[] = ['Id', 'Title'];
      const expand: string[] = [];
      fields.forEach(f => {
        if (f.kind === 'User' || f.kind === 'UserMulti') { select.push(`${f.name}/Id`, `${f.name}/Title`, `${f.name}/EMail`); expand.push(f.name); }
        else if (f.kind === 'Lookup' || f.kind === 'LookupMulti') { select.push(`${f.name}/Id`, `${f.name}/Title`); expand.push(f.name); }
        else { select.push(f.name); }
      });
      list.items.getById(itemId).select(...select).expand(...expand)()
        .then((item: RawItem) => {
          if (!alive) { return; }
          const v: FormValues = { Title: item.Title || '' };
          fields.forEach(f => {
            const raw = item[f.name];
            switch (f.kind) {
              case 'User': case 'Lookup': v[f.name] = toRef(raw); break;
              case 'UserMulti': case 'LookupMulti': v[f.name] = (Array.isArray(raw) ? raw : (raw && raw.results) || []).map(toRef).filter(Boolean) as IRef[]; break;
              case 'DateTime': v[f.name] = toDateInput(raw); break;
              default: v[f.name] = raw === null ? undefined : raw;
            }
          });
          setValues(v);
        })
        .catch(e => { if (alive) { setError(errorMessage(e)); setValues({}); } });
    } else {
      const v: FormValues = {};
      fields.forEach(f => { if (f.defaultValue !== undefined) { v[f.name] = f.kind === 'Boolean' ? f.defaultValue === '1' : f.defaultValue; } });
      setValues(v);
    }
    return () => { alive = false; };
  }, [listKey, itemId]);

  const set = (name: string, value: FormValue): void => setValues(v => ({ ...(v || {}), [name]: value }));
  const missing = (name: string, required?: boolean): boolean => {
    if (!required || !values) { return false; }
    const v = values[name];
    return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
  };
  const invalid: string[] = values ? [missing('Title', true) ? 'Title' : '', ...fields.filter(f => missing(f.name, f.required)).map(f => f.name)].filter(Boolean) : [];

  const save = async (): Promise<void> => {
    setTouched(true);
    if (!values || invalid.length) {
      setError(strings.FormRequiredMissing);
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const payload: Record<string, unknown> = { Title: values.Title || '' };
      fields.forEach(f => {
        const v = values[f.name];
        switch (f.kind) {
          case 'User': case 'Lookup': payload[`${f.name}Id`] = v ? (v as IRef).id : null; break;
          case 'UserMulti': case 'LookupMulti': payload[`${f.name}Id`] = ((v as IRef[]) || []).map(r => r.id); break;
          case 'DateTime': payload[f.name] = fromDateInput((v as string) || '') ?? null; break;
          case 'Number': payload[f.name] = v === '' || v === undefined || v === null ? null : Number(v); break;
          case 'Boolean': payload[f.name] = !!v; break;
          default: payload[f.name] = v === undefined || v === '' ? null : v;
        }
      });
      if (itemId) {
        await list.items.getById(itemId).update(payload);
      } else {
        await list.items.add(payload);
      }
      service.invalidate(`register:${listKey}`);
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const fieldId = (name: string): string => `qms-${listKey}-${name}`;
  const renderControl = (f: IQmsFieldDef): React.ReactNode => {
    const v = values ? values[f.name] : undefined;
    const bad: boolean = touched && invalid.indexOf(f.name) >= 0;
    switch (f.kind) {
      case 'Note':
        return <textarea id={fieldId(f.name)} className={cx(styles.input, styles.textarea, bad && styles.invalid)} rows={3}
          value={(v as string) || ''} onChange={e => set(f.name, e.target.value)} />;
      case 'Number':
        if (isScale(f)) {
          return (
            <div className={styles.segments} role="radiogroup" aria-labelledby={`${fieldId(f.name)}-label`}>
              {SCALE.map(n => (
                <button key={n} type="button" role="radio" aria-checked={Number(v) === n}
                  className={cx(styles.segment, Number(v) === n && styles.segmentActive)} onClick={() => set(f.name, Number(v) === n ? undefined : n)}>{n}</button>
              ))}
            </div>
          );
        }
        return <input id={fieldId(f.name)} type="number" className={cx(styles.input, bad && styles.invalid)} value={v === undefined || v === null ? '' : String(v)}
          onChange={e => set(f.name, e.target.value === '' ? undefined : Number(e.target.value))} />;
      case 'DateTime':
        return <input id={fieldId(f.name)} type="date" className={cx(styles.input, bad && styles.invalid)} value={(v as string) || ''}
          onChange={e => set(f.name, e.target.value)} />;
      case 'Boolean':
        return (
          <label className={styles.toggle}>
            <input id={fieldId(f.name)} type="checkbox" checked={!!v} onChange={e => set(f.name, e.target.checked)} />
            <span className={styles.toggleTrack}><span /></span>
            {v ? strings.FormYes : strings.FormNo}
          </label>
        );
      case 'Choice': {
        const choices: string[] = f.choices || [];
        if (choices.length <= 5) {
          return (
            <div className={styles.chips} role="radiogroup" aria-labelledby={`${fieldId(f.name)}-label`}>
              {choices.map(c => (
                <button key={c} type="button" role="radio" aria-checked={v === c} className={cx(styles.chip, v === c && styles.chipActive)}
                  onClick={() => set(f.name, v === c && !f.required ? undefined : c)}>{t(c)}</button>
              ))}
            </div>
          );
        }
        return (
          <select id={fieldId(f.name)} className={cx(styles.input, bad && styles.invalid)} value={(v as string) || ''} onChange={e => set(f.name, e.target.value || undefined)}>
            <option value="">{strings.FormSelect}</option>
            {choices.map(c => <option key={c} value={c}>{t(c)}</option>)}
          </select>
        );
      }
      case 'User':
      case 'UserMulti':
        return <PeoplePicker service={service} multi={f.kind === 'UserMulti'} label={t(f.displayName)}
          value={f.kind === 'User' ? (v ? [v as IRef] : []) : ((v as IRef[]) || [])}
          onChange={list2 => set(f.name, f.kind === 'User' ? list2[0] : list2)} />;
      case 'Lookup': {
        const options: IRef[] = lookups[f.name] || [];
        const current: IRef | undefined = v as IRef | undefined;
        return (
          <select id={fieldId(f.name)} className={cx(styles.input, bad && styles.invalid)} value={current ? String(current.id) : ''}
            onChange={e => { const o = options.filter(x => String(x.id) === e.target.value)[0]; set(f.name, o); }}>
            <option value="">{strings.FormSelect}</option>
            {current && !options.some(o => o.id === current.id) && <option value={current.id}>{current.title}</option>}
            {options.map(o => <option key={o.id} value={o.id}>{o.title}</option>)}
          </select>
        );
      }
      case 'LookupMulti': {
        const options: IRef[] = lookups[f.name] || [];
        const selected: IRef[] = (v as IRef[]) || [];
        return (
          <div className={styles.chips}>
            {options.map(o => {
              const on: boolean = selected.some(s => s.id === o.id);
              return (
                <button key={o.id} type="button" aria-pressed={on} className={cx(styles.chip, on && styles.chipActive)}
                  onClick={() => set(f.name, on ? selected.filter(s => s.id !== o.id) : selected.concat([o]))}>{o.title}</button>
              );
            })}
          </div>
        );
      }
      default:
        return <input id={fieldId(f.name)} className={cx(styles.input, bad && styles.invalid)} value={(v as string) || ''}
          onChange={e => set(f.name, e.target.value)} />;
    }
  };

  // Live-Risikowert (Brutto und Netto), wenn die Liste die Felder hat
  const score = values ? riskScore(values.QmsLikelihood as number, values.QmsImpact as number) : undefined;
  const residual = values ? riskScore(values.QmsResidualLikelihood as number, values.QmsResidualImpact as number) : undefined;
  const scoreChip = (label: string, s?: number): React.ReactNode => {
    const level = riskLevel(s);
    return level ? <QmsChip tone={level.tone} dot>{label}: {s} · {level.label}</QmsChip> : undefined;
  };

  return (
    <QmsDialog anchor={anchor} onClose={onClose}
      icon={<span className={qms.cardIcon}><QmsIcon name={itemId ? 'edit' : 'plus'} /></span>}
      title={itemId ? strings.FormEdit.replace('{0}', t(register ? register.title : def.title)) : strings.FormNew.replace('{0}', t(register ? register.title : def.title))}
      subtitle={t(def.description)}
      footer={<>
        <span className={styles.footerLeft}>
          {(score !== undefined || residual !== undefined) && <>{scoreChip(strings.FormScoreInherent, score)}{scoreChip(strings.FormScoreResidual, residual)}</>}
          {error && <span className={cx(qms.inlineMessage, qms.inlineMessageError)} role="alert">{error}</span>}
        </span>
        <span className={styles.footerRight}>
          <QmsButton variant="subtle" icon="external" title={strings.FormClassic}
            href={itemId ? service.editFormUrl(listKey, itemId) : service.newFormUrl(listKey)} target="_blank" />
          <QmsButton disabled={busy} onClick={onClose}>{strings.FormCancel}</QmsButton>
          <QmsButton variant="primary" icon="check" disabled={busy || !values} onClick={() => { save().catch(() => undefined); }}>{strings.FormSave}</QmsButton>
        </span>
      </>}>
      {!values ? <QmsSkeleton lines={8} /> : (
        <form className={styles.grid} onSubmit={e => { e.preventDefault(); save().catch(() => undefined); }} noValidate>
          <div className={cx(styles.field, styles.wide)}>
            <label htmlFor={fieldId('Title')} id={`${fieldId('Title')}-label`} className={styles.label}>{titleLabel}<span className={styles.req}>*</span></label>
            <input id={fieldId('Title')} className={cx(styles.input, styles.inputLarge, touched && invalid.indexOf('Title') >= 0 && styles.invalid)}
              value={(values.Title as string) || ''} onChange={e => set('Title', e.target.value)} />
          </div>
          {fields.map(f => (
            <div key={f.name} className={cx(styles.field, isWide(f) && styles.wide)}>
              <label htmlFor={fieldId(f.name)} id={`${fieldId(f.name)}-label`} className={styles.label}>
                {t(f.displayName).replace(/\s*\(1[–-]5\)/, '')}{f.required && <span className={styles.req}>*</span>}
                {isScale(f) && <span className={styles.hint}>1 = {strings.FormScaleLow} · 5 = {strings.FormScaleHigh}</span>}
              </label>
              {renderControl(f)}
              {f.description && <span className={styles.help}>{t(f.description)}</span>}
            </div>
          ))}
          <button type="submit" hidden />
        </form>
      )}
    </QmsDialog>
  );
};
