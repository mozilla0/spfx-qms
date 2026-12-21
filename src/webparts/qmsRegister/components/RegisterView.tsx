import * as React from 'react';
import { QmsService, RawItem, toDate, toPerson } from '../../../common/QmsService';
import { IQmsPerson } from '../../../common/models';
import {
  compareControlIds, getRegister, IRegisterColumn, IRegisterDef, QMS_REGISTERS, registerQuery, riskLevel, riskScore
} from '../../../common/registers';
import { ackStatistics } from '../../../common/qmsTasks';
import { fileOpenUrl } from '../../../common/links';
import {
  cx, errorMessage, formatDate, initials, qmsStyles, QmsButton, QmsCard, QmsChip, QmsEmpty, QmsError, QmsSearchBox, QmsSkeleton, QmsTone, useAsync
} from '../../../common/ui/components';
import { QmsIcon } from '../../../common/ui/QmsIcon';
import styles from './RegisterView.module.scss';
import { RecordForm } from '../../../common/ui/RecordForm';
import { t } from '../../../common/i18n';
import { formatKpiValue, KPI_TONES, kpiState } from '../../../common/kpis';
import * as strings from 'QmsStrings';

export const ACK_REGISTER: string = 'acks';

export interface IRegisterViewProps {
  service: QmsService;
  title?: string;
  /** Feste Auswahl oder «all» für Tabs über alle Register. */
  register: string;
  initialRegister?: string;
  initialFilter?: string;
  isEditMode: boolean;
}

type SortState = { field: string; asc: boolean };

// --- Hilfsfunktionen -------------------------------------------------------------

const NOT_APPLICABLE: string = 'Nicht anwendbar';

/** Statuswert einer Zeile; nicht anwendbare SoA-Massnahmen erhalten einen eigenen Status. */
function statusOf(def: IRegisterDef, row: RawItem): string | undefined {
  if (!def.statusField) { return undefined; }
  if (def.visual === 'soa' && row.QmsApplicable === 'Nein') { return NOT_APPLICABLE; }
  return row[def.statusField] || undefined;
}

function scoreOf(row: RawItem, residual: boolean): number | undefined {
  return residual
    ? riskScore(row.QmsResidualLikelihood, row.QmsResidualImpact)
    : riskScore(row.QmsLikelihood, row.QmsImpact);
}

function isOpen(def: IRegisterDef, row: RawItem): boolean {
  if (!def.statusField || !def.openStatuses) {
    return true;
  }
  return def.openStatuses.indexOf(row[def.statusField]) >= 0;
}

function isOverdue(def: IRegisterDef, row: RawItem): boolean {
  if (!def.dueField || !isOpen(def, row)) {
    return false;
  }
  const due: Date | undefined = toDate(row[def.dueField]);
  return !!due && due.getTime() < Date.now();
}

function plainValue(column: IRegisterColumn, row: RawItem): string {
  const v: unknown = row[column.field];
  switch (column.kind) {
    case 'risk': return String(scoreOf(row, false) ?? '');
    case 'residual': return String(scoreOf(row, true) ?? '');
    case 'kpi': return `${formatKpiValue(row.QmsKpiActual, row.QmsKpiUnit)} / ${formatKpiValue(row.QmsKpiTarget, row.QmsKpiUnit)}`;
    case 'kpistatus': return t(kpiState(row));
    case 'choice': return v ? t(String(v)) : '';
    case 'date': return formatDate(toDate(v as string));
    case 'person': return v && (v as RawItem).Title ? (v as RawItem).Title : '';
    case 'persons':
    case 'lookups': return ((v as RawItem[]) || []).map(x => x.Title).join(', ');
    case 'lookup': return v && (v as RawItem).Title ? (v as RawItem).Title : '';
    default: return v === null || v === undefined ? '' : String(v);
  }
}

function sortValue(column: IRegisterColumn | undefined, field: string, row: RawItem): string | number {
  if (field === 'QmsControlId') {
    return row.QmsControlId || '';
  }
  if (!column) {
    return row[field] ?? '';
  }
  if (column.kind === 'risk' || column.kind === 'residual') {
    return scoreOf(row, column.kind === 'residual') ?? -1;
  }
  if (column.kind === 'date') {
    const d: Date | undefined = toDate(row[field]);
    return d ? d.getTime() : Number.MAX_SAFE_INTEGER;
  }
  if (column.kind === 'number') {
    return typeof row[field] === 'number' ? row[field] : -1;
  }
  return plainValue(column, row).toLowerCase();
}

function exportCsv(def: IRegisterDef, rows: RawItem[]): void {
  const esc = (v: string): string => `"${v.replace(/"/g, '""')}"`;
  const header: string = def.columns.map(c => esc(t(c.label))).join(';');
  const lines: string[] = rows.map(r => def.columns.map(c => esc(plainValue(c, r))).join(';'));
  const blob: Blob = new Blob(['\ufeff' + [header].concat(lines).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a: HTMLAnchorElement = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${def.title.replace(/[^\wäöüÄÖÜ-]+/g, '-')}-${new Date().toISOString().substring(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// --- Zellen ------------------------------------------------------------------------

/** Öffnet einen Eintrag im QMS-Formular (Strg/Cmd+Klick: SharePoint-Formular in neuem Tab). */
const OpenRecordContext = React.createContext<((id: number, e: React.MouseEvent) => void) | undefined>(undefined);

const RecordLink: React.FC<{ def: IRegisterDef; id: number; service: QmsService; className?: string; children?: React.ReactNode }> =
  ({ def, id, service, className, children }) => {
    const open = React.useContext(OpenRecordContext);
    return (
      <a className={className} href={service.displayFormUrl(def.key, id)} data-interception="off"
        onClick={e => { if (open && !def.readOnly) { open(id, e); } }}>{children}</a>
    );
  };

const PeopleCell: React.FC<{ people: IQmsPerson[] }> = ({ people }) => (
  <span className={styles.avatars} title={people.map(p => p.title).join(', ')}>
    {people.slice(0, 4).map(p => <span key={p.id} className={styles.miniAvatar}>{initials(p.title)}</span>)}
    {people.length > 4 && <span className={styles.more}>+{people.length - 4}</span>}
    {people.length === 1 && <span className={styles.more}>{people[0].title}</span>}
  </span>
);

const Cell: React.FC<{ def: IRegisterDef; column: IRegisterColumn; row: RawItem; service: QmsService }> = ({ def, column, row, service }) => {
  const value: RawItem | string | number | undefined = row[column.field];
  switch (column.kind) {
    case 'title':
      return <RecordLink def={def} id={row.Id} service={service} className={styles.titleCell}>{row.Title || `#${row.Id}`}</RecordLink>;
    case 'note':
      return value ? <span className={styles.note} title={String(value)}>{String(value)}</span> : null;
    case 'date': {
      const d: Date | undefined = toDate(value as string);
      if (!d) { return null; }
      if (def.dueField === column.field && isOverdue(def, row)) {
        return <QmsChip tone="danger" dot>{formatDate(d)}</QmsChip>;
      }
      return <span className={styles.nowrap}>{formatDate(d)}</span>;
    }
    case 'choice': {
      if (column.field === 'QmsImplementation' && row.QmsApplicable === 'Nein') {
        return <QmsChip tone="neutral">{t(NOT_APPLICABLE)}</QmsChip>;
      }
      if (!value) { return null; }
      const tone: QmsTone = (column.tones && column.tones[String(value)]) || 'neutral';
      return <QmsChip tone={tone} dot={tone !== 'neutral'}>{t(String(value))}</QmsChip>;
    }
    case 'kpi':
      return (
        <span className={styles.nowrap}>
          <strong>{formatKpiValue(row.QmsKpiActual, row.QmsKpiUnit)}</strong>
          <span className={styles.note}> / {formatKpiValue(row.QmsKpiTarget, row.QmsKpiUnit)}</span>
        </span>
      );
    case 'kpistatus': {
      const st = kpiState(row);
      return <QmsChip tone={KPI_TONES[st]} dot={st !== 'Kein Messwert'}>{t(st)}</QmsChip>;
    }
    case 'person': {
      const p: IQmsPerson | undefined = toPerson(value as RawItem);
      return p ? <PeopleCell people={[p]} /> : null;
    }
    case 'persons': {
      const people: IQmsPerson[] = ((value as unknown as RawItem[]) || []).map(toPerson).filter(Boolean) as IQmsPerson[];
      return people.length > 0 ? <PeopleCell people={people} /> : null;
    }
    case 'lookup':
      return value && (value as RawItem).Title ? <span>{(value as RawItem).Title}</span> : null;
    case 'lookups':
      return <span className={styles.note}>{((value as unknown as RawItem[]) || []).map(x => x.Title).join(', ')}</span>;
    case 'risk':
    case 'residual': {
      const score: number | undefined = scoreOf(row, column.kind === 'residual');
      const level = riskLevel(score);
      return level ? <QmsChip tone={level.tone} dot>{score} · {level.label}</QmsChip> : null;
    }
    default:
      return value === null || value === undefined ? null : <span>{String(value)}</span>;
  }
};

// --- Risikomatrix ------------------------------------------------------------------

function levelClass(score: number): string {
  if (score >= 15) { return styles.lvlCrit; }
  if (score >= 10) { return styles.lvlHigh; }
  if (score >= 5) { return styles.lvlMid; }
  return styles.lvlLow;
}

const RiskMatrix: React.FC<{
  rows: RawItem[];
  residual: boolean;
  onResidual: (r: boolean) => void;
  selected?: [number, number];
  onSelect: (cell?: [number, number]) => void;
}> = ({ rows, residual, onResidual, selected, onSelect }) => {
  const count = (l: number, i: number): number => rows.filter(r => residual
    ? r.QmsResidualLikelihood === l && r.QmsResidualImpact === i
    : r.QmsLikelihood === l && r.QmsImpact === i).length;
  return (
    <div className={styles.matrixBox}>
      <div className={styles.matrixHead}>
        <span className={styles.matrixTitle}>{strings.RiskMatrix}</span>
        <span className={styles.segmented} role="group">
          <button type="button" className={cx(styles.segment, !residual && styles.segmentActive)} onClick={() => onResidual(false)}>{strings.RiskInherent}</button>
          <button type="button" className={cx(styles.segment, residual && styles.segmentActive)} onClick={() => onResidual(true)}>{strings.RiskResidual}</button>
        </span>
      </div>
      <div className={styles.matrix} role="grid" aria-label={strings.RiskMatrix}>
        {[5, 4, 3, 2, 1].map(impact => (
          <React.Fragment key={impact}>
            <span className={styles.axisY}>{impact}</span>
            {[1, 2, 3, 4, 5].map(likelihood => {
              const n: number = count(likelihood, impact);
              const isSel: boolean = !!selected && selected[0] === likelihood && selected[1] === impact;
              return (
                <button key={likelihood} type="button" disabled={n === 0}
                  className={cx(styles.cell, levelClass(likelihood * impact), n === 0 && styles.cellEmpty, isSel && styles.cellSelected)}
                  title={strings.RiskCellTitle.replace('{0}', String(likelihood)).replace('{1}', String(impact)).replace('{2}', String(n))}
                  onClick={() => onSelect(isSel ? undefined : [likelihood, impact])}>
                  {n || '·'}
                </button>
              );
            })}
          </React.Fragment>
        ))}
        <span />
        {[1, 2, 3, 4, 5].map(l => <span key={l} className={styles.axisX}>{l}</span>)}
        <span className={styles.axisCaption}>{strings.RiskAxisLikelihood} → · ↑ {strings.RiskAxisImpact}</span>
      </div>
      <div className={styles.legend}>
        <span><i className={cx(styles.legendDot, styles.lvlLow)} />{strings.RiskLow}</span>
        <span><i className={cx(styles.legendDot, styles.lvlMid)} />{strings.RiskMid}</span>
        <span><i className={cx(styles.legendDot, styles.lvlHigh)} />{strings.RiskHigh}</span>
        <span><i className={cx(styles.legendDot, styles.lvlCrit)} />{strings.RiskCritical}</span>
      </div>
    </div>
  );
};

// --- SoA-Übersicht -----------------------------------------------------------------

const SoaSummary: React.FC<{ rows: RawItem[] }> = ({ rows }) => {
  const applicable: RawItem[] = rows.filter(r => r.QmsApplicable !== 'Nein');
  const stat = (list: RawItem[]): { done: number; part: number; open: number; total: number } => ({
    done: list.filter(r => r.QmsImplementation === 'Umgesetzt').length,
    part: list.filter(r => r.QmsImplementation === 'Teilweise umgesetzt').length,
    open: list.filter(r => !r.QmsImplementation || r.QmsImplementation === 'Nicht umgesetzt').length,
    total: list.length
  });
  const total = stat(applicable);
  const pct = (n: number, t: number): number => (t > 0 ? Math.round((n / t) * 100) : 0);
  const themes: string[] = ['Organisatorisch', 'Personenbezogen', 'Physisch', 'Technologisch'];
  const bar = (s: { done: number; part: number; open: number; total: number }): React.ReactElement => (
    <div className={styles.bar} aria-hidden="true">
      <span className={styles.barDone} style={{ width: `${pct(s.done, s.total)}%` }} />
      <span className={styles.barPart} style={{ width: `${pct(s.part, s.total)}%` }} />
      <span className={styles.barOpen} style={{ width: `${pct(s.open, s.total)}%` }} />
    </div>
  );
  return (
    <div className={styles.soaGrid}>
      <div className={cx(styles.soaCard, styles.soaCardTotal)}>
        <div className={styles.soaLabel}>{strings.SoaTotal}</div>
        <div className={styles.soaValue}>{pct(total.done, total.total)} %</div>
        {bar(total)}
        <div className={styles.soaMeta}>
          {strings.SoaMeta.replace('{0}', String(total.done)).replace('{1}', String(total.part)).replace('{2}', String(total.total))
            .replace('{3}', String(rows.length - applicable.length))}
        </div>
      </div>
      {themes.map(theme => {
        const s = stat(applicable.filter(r => r.QmsControlTheme === theme));
        return (
          <div key={theme} className={styles.soaCard}>
            <div className={styles.soaLabel}>{theme}</div>
            <div className={styles.soaValue}>{pct(s.done, s.total)} %</div>
            {bar(s)}
            <div className={styles.soaMeta}>{strings.SoaThemeMeta.replace('{0}', String(s.done)).replace('{1}', String(s.total))}</div>
          </div>
        );
      })}
    </div>
  );
};

// --- Register (Tabelle) ----------------------------------------------------------

const RegisterTable: React.FC<{ def: IRegisterDef; service: QmsService; initialFilter?: string; isEditMode: boolean }> = ({ def, service, initialFilter }) => {
  const [force, setForce] = React.useState<number>(0);
  const q = React.useMemo(() => registerQuery(def), [def]);
  const data = useAsync<RawItem[]>(() => service.getRegisterItems(def.key, q.select, q.expand, force > 0), [def.key, force]);
  const [search, setSearch] = React.useState<string>('');
  const [status, setStatus] = React.useState<string | undefined>(initialFilter === 'open' ? '__open' : undefined);
  const [overdueOnly, setOverdueOnly] = React.useState<boolean>(initialFilter === 'overdue');
  const [sort, setSort] = React.useState<SortState | undefined>(def.sort ? { field: def.sort[0], asc: def.sort[1] } : undefined);
  const [residual, setResidual] = React.useState<boolean>(false);
  const [cell, setCell] = React.useState<[number, number] | undefined>(undefined);
  const [form, setForm] = React.useState<{ itemId?: number } | undefined>(undefined);
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const openRecord = React.useCallback((id: number, e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) {
      return;
    }
    e.preventDefault();
    setForm({ itemId: id });
  }, []);

  const rows: RawItem[] = data.data || [];
  const statuses: string[] = def.statusField
    ? rows.map(r => statusOf(def, r)).filter((v, i, a) => !!v && a.indexOf(v) === i) as string[]
    : [];
  const q2: string = search.trim().toLowerCase();
  let visible: RawItem[] = rows.filter(r => {
    if (q2 && !def.columns.some(c => plainValue(c, r).toLowerCase().indexOf(q2) >= 0)) { return false; }
    if (status === '__open' && !isOpen(def, r)) { return false; }
    if (status && status !== '__open' && def.statusField && statusOf(def, r) !== status) { return false; }
    if (overdueOnly && !isOverdue(def, r)) { return false; }
    if (cell) {
      const [l, i] = cell;
      if (residual ? (r.QmsResidualLikelihood !== l || r.QmsResidualImpact !== i) : (r.QmsLikelihood !== l || r.QmsImpact !== i)) { return false; }
    }
    return true;
  });
  if (sort) {
    const column: IRegisterColumn | undefined = def.columns.filter(c => c.field === sort.field)[0];
    visible = visible.slice().sort((a, b) => {
      const va = sortValue(column, sort.field, a);
      const vb = sortValue(column, sort.field, b);
      const cmp: number = sort.field === 'QmsControlId'
        ? compareControlIds(String(va), String(vb))
        : (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'de'));
      return sort.asc ? cmp : -cmp;
    });
  }
  const overdueCount: number = rows.filter(r => isOverdue(def, r)).length;
  // Top-Risiken folgen der Auswahl Brutto/Netto (ohne Restbewertung zählt die Bruttobewertung)
  const shownScore = (r: RawItem): number | undefined => (residual ? scoreOf(r, true) ?? scoreOf(r, false) : scoreOf(r, false));

  return (
    <OpenRecordContext.Provider value={openRecord}>
    <div ref={anchorRef}>
      {form && (
        <RecordForm service={service} listKey={def.key} itemId={form.itemId} anchor={anchorRef}
          onClose={() => setForm(undefined)} onSaved={() => { setForm(undefined); setForce(f => f + 1); }} />
      )}
      <p className={styles.lead}>{t(def.description)}</p>
      {data.data && service.missingFields(def.key).length > 0 && (
        <div className={cx(qmsStyles.inlineMessage, qmsStyles.inlineMessageError)} style={{ marginBottom: 12 }} role="status">
          {t('Einige Spalten fehlen noch ({0}) und werden ausgeblendet. Bitte in «QMS Einrichtung» «Einrichtung aktualisieren» ausführen.')
            .replace('{0}', service.missingFields(def.key).join(', '))}
        </div>
      )}

      {data.loading && !data.data && <QmsSkeleton blocks={2} lines={3} />}
      {!!data.error && <QmsError error={new Error(`${errorMessage(data.error)} ${strings.RegisterMissingHint}`)} onRetry={data.reload} />}

      {data.data && def.visual === 'risk' && (
        <div className={styles.visualRow}>
          <RiskMatrix rows={rows} residual={residual} onResidual={r => { setResidual(r); setCell(undefined); }} selected={cell} onSelect={setCell} />
          <div className={styles.matrixBox}>
            <span className={styles.matrixTitle}>{strings.RiskTop}</span>
            {rows.slice().sort((a, b) => (shownScore(b) ?? 0) - (shownScore(a) ?? 0))
              .slice(0, 5).map(r => {
                const level = riskLevel(shownScore(r));
                return (
                  <div key={r.Id} className={styles.toolbar} style={{ margin: '10px 0 0' }}>
                    {level && <QmsChip tone={level.tone} dot>{shownScore(r)}</QmsChip>}
                    <RecordLink def={def} id={r.Id} service={service} className={styles.titleCell}>{r.Title}</RecordLink>
                  </div>
                );
              })}
          </div>
        </div>
      )}
      {data.data && def.visual === 'soa' && <SoaSummary rows={rows} />}

      {data.data && (
        <>
          <div className={styles.toolbar}>
            <QmsSearchBox value={search} onChange={setSearch} placeholder={strings.RegisterSearch} />
            <div className={styles.filters} role="group" aria-label={strings.RegisterFilter}>
              <button type="button" className={cx(styles.filter, !status && !overdueOnly && styles.filterActive)}
                onClick={() => { setStatus(undefined); setOverdueOnly(false); }}>{strings.RegisterAll} <span>{rows.length}</span></button>
              {def.openStatuses && (
                <button type="button" className={cx(styles.filter, status === '__open' && styles.filterActive)}
                  onClick={() => setStatus(status === '__open' ? undefined : '__open')}>
                  {strings.RegisterOpen} <span>{rows.filter(r => isOpen(def, r)).length}</span>
                </button>
              )}
              {def.dueField && overdueCount > 0 && (
                <button type="button" className={cx(styles.filter, overdueOnly && styles.filterActive)} onClick={() => setOverdueOnly(o => !o)}>
                  {strings.RegisterOverdue} <span>{overdueCount}</span>
                </button>
              )}
              {statuses.map(s => (
                <button key={s} type="button" className={cx(styles.filter, status === s && styles.filterActive)}
                  onClick={() => setStatus(status === s ? undefined : s)}>
                  {t(s)} <span>{rows.filter(r => statusOf(def, r) === s).length}</span>
                </button>
              ))}
            </div>
            <span className={styles.spacer} />
            {!def.readOnly && <QmsButton variant="primary" icon="plus" onClick={() => setForm({})}>{strings.RegisterNew}</QmsButton>}
            <QmsButton variant="subtle" icon="download" title={strings.RegisterExport} onClick={() => exportCsv(def, visible)} />
            <QmsButton variant="subtle" icon="external" title={strings.RegisterOpenList} href={service.listUrl(def.key)} target="_blank" />
            <QmsButton variant="subtle" icon="refresh" title={strings.Refresh} onClick={() => setForce(f => f + 1)} />
          </div>

          {visible.length === 0
            ? <QmsEmpty icon={def.icon} title={rows.length === 0 ? strings.RegisterEmpty : strings.RegisterNoMatch}
              action={rows.length === 0 && !def.readOnly ? <QmsButton icon="plus" onClick={() => setForm({})}>{strings.RegisterNew}</QmsButton> : undefined} />
            : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      {def.columns.map(c => (
                        <th key={c.field + c.label} className={c.secondary ? styles.secondary : undefined}
                          aria-sort={sort && sort.field === c.field ? (sort.asc ? 'ascending' : 'descending') : undefined}
                          onClick={() => setSort(s => ({ field: c.field, asc: s && s.field === c.field ? !s.asc : true }))}>
                          {t(c.label)}
                          {sort && sort.field === c.field && <span className={styles.sortMark}>{sort.asc ? '▲' : '▼'}</span>}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map(row => (
                      <tr key={row.Id}>
                        {def.columns.map(c => (
                          <td key={c.field + c.label} className={c.secondary ? styles.secondary : undefined}>
                            <Cell def={def} column={c} row={row} service={service} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          <div className={styles.footer}>{strings.RegisterCount.replace('{0}', String(visible.length)).replace('{1}', String(rows.length))}</div>
        </>
      )}
    </div>
    </OpenRecordContext.Provider>
  );
};

// --- Lesebestätigungen ------------------------------------------------------------

const AckReport: React.FC<{ service: QmsService }> = ({ service }) => {
  const data = useAsync(async () => {
    const [documents, acks, audience] = await Promise.all([service.getAllDocuments(true), service.getAcks(true), service.getAudience()]);
    return ackStatistics({ documents, acks, audience });
  }, [service]);
  if (data.loading && !data.data) {
    return <QmsSkeleton blocks={2} lines={0} />;
  }
  if (data.error) {
    return <QmsError error={new Error(`${errorMessage(data.error)} ${strings.RegisterMissingHint}`)} onRetry={data.reload} />;
  }
  const stats = data.data!;
  if (stats.rows.length === 0) {
    return <QmsEmpty icon="check" title={strings.AckReportEmpty} text={strings.AckReportEmptyText} />;
  }
  return (
    <div>
      <p className={styles.lead}>{strings.AckReportLead.replace('{0}', String(stats.rate ?? 0))}</p>
      <div className={styles.filters} style={{ flexDirection: 'column', gap: 8 }}>
        {stats.rows.map(r => {
          const total: number = r.confirmed.length + r.missing.length;
          const pct: number = total > 0 ? Math.round((r.confirmed.length / total) * 100) : 0;
          return (
            <div key={r.doc.id} className={styles.ackRow}>
              <div className={styles.ackHead}>
                <QmsIcon name="document" size={16} />
                <a className={cx(styles.titleCell, styles.ackTitle)} href={fileOpenUrl(r.doc.serverRelativeUrl, r.doc.extension)} target="_blank" rel="noopener noreferrer" data-interception="off">
                  {r.doc.title || r.doc.name}
                </a>
                <QmsChip>v{r.version}</QmsChip>
                <QmsChip tone={pct === 100 ? 'success' : pct >= 50 ? 'warning' : 'danger'} dot>{r.confirmed.length} / {total} · {pct} %</QmsChip>
              </div>
              <div className={styles.bar}><span className={styles.barDone} style={{ width: `${pct}%` }} /></div>
              {r.missing.length > 0 && (
                <div className={styles.ackMissing}>{strings.AckMissing}: {r.missing.map(p => p.title).join(', ')}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// --- Hauptkomponente ---------------------------------------------------------------

export const RegisterView: React.FC<IRegisterViewProps> = props => {
  const tabs: { key: string; title: string; icon: string }[] = QMS_REGISTERS.map(r => ({ key: r.key as string, title: t(r.title), icon: r.icon as string }))
    .concat([{ key: ACK_REGISTER, title: strings.AckReportTitle, icon: 'check' }]);
  const fixed: boolean = props.register !== 'all';
  const startKey: string = fixed ? props.register
    : (props.initialRegister && tabs.some(t => t.key === props.initialRegister) ? props.initialRegister : tabs[0].key);
  const [active, setActive] = React.useState<string>(startKey);
  const def: IRegisterDef | undefined = getRegister(active);
  const current = tabs.filter(t => t.key === active)[0];

  const select = (key: string): void => {
    setActive(key);
    try {
      const url: URL = new URL(window.location.href);
      url.searchParams.set('register', key);
      url.searchParams.delete('filter');
      window.history.replaceState(window.history.state, '', url.toString());
    } catch { /* ignorieren */ }
  };

  return (
    <QmsCard icon={def ? def.icon : 'check'} title={props.title || (fixed && current ? current.title : strings.RegisterTitle)}
      subtitle={fixed ? undefined : strings.RegisterSubtitle}>
      {!fixed && (
        <div className={styles.tabs} role="tablist">
          {tabs.map(t => (
            <button key={t.key} type="button" role="tab" aria-selected={t.key === active}
              className={cx(styles.tab, t.key === active && styles.tabActive)} onClick={() => select(t.key)}>
              {t.title}
            </button>
          ))}
        </div>
      )}
      {active === ACK_REGISTER
        ? <AckReport service={props.service} />
        : def && <RegisterTable key={def.key} def={def} service={props.service}
          initialFilter={active === startKey ? props.initialFilter : undefined} isEditMode={props.isEditMode} />}
    </QmsCard>
  );
};
