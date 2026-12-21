import * as React from 'react';
import { RawItem, toDate } from '../../../common/QmsService';
import { IQmsDocument, IQmsPerson, IQmsProcess, IQmsRole } from '../../../common/models';
import { cx, formatDate, QmsChip } from '../../../common/ui/components';
import { QmsIcon, QmsIconName } from '../../../common/ui/QmsIcon';
import { formatKpiValue, KPI_TONES, kpiState } from '../../../common/kpis';
import { riskLevel, riskScore } from '../../../common/registers';
import { t } from '../../../common/i18n';
import styles from './ProcessInfo.module.scss';

export type ProcessView = 'flow' | 'turtle' | 'sipoc';

export const lines = (text?: string): string[] => (text || '').split(/\r?\n|;/).map(s => s.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);

const METHOD_TYPES: string[] = ['Anleitung', 'Checkliste', 'Formular', 'Vorlage', 'Diagramm', 'Dokumentation'];

export const ViewSwitch: React.FC<{ value: ProcessView; onChange: (v: ProcessView) => void }> = ({ value, onChange }) => (
  <div className={styles.segmented} role="tablist" aria-label={t('Darstellung')}>
    {([['flow', t('Input / Output')], ['turtle', t('Turtle')], ['sipoc', t('SIPOC')]] as [ProcessView, string][]).map(([k, label]) => (
      <button key={k} type="button" role="tab" aria-selected={value === k}
        className={cx(styles.segment, value === k && styles.segmentActive)} onClick={() => onChange(k)}>{label}</button>
    ))}
  </div>
);

const Box: React.FC<{ area: string; icon: QmsIconName; label: string; question: string; children?: React.ReactNode }> =
  ({ area, icon, label, question, children }) => (
    <div className={styles.turtleBox} style={{ gridArea: area }}>
      <div className={styles.flowLabel}><QmsIcon name={icon} size={14} /> {label}<span className={styles.question}>{question}</span></div>
      <div className={styles.turtleBody}>{children}</div>
    </div>
  );

const List: React.FC<{ items: React.ReactNode[] }> = ({ items }) =>
  items.length === 0 ? <span className={styles.empty}>–</span> : <ul className={styles.plainList}>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;

export interface ITurtleProps {
  process: IQmsProcess;
  role?: IQmsRole;
  subProcesses: IQmsProcess[];
  documents: IQmsDocument[];
  kpis: RawItem[];
}

/** Turtle-Diagramm nach ISO 9001 Kap. 4.4: Eingaben, Ergebnisse, Womit, Mit wem, Wie, Wie viel. */
export const Turtle: React.FC<ITurtleProps> = ({ process, role, subProcesses, documents, kpis }) => {
  const people: IQmsPerson[] = [];
  if (process.owner) { people.push(process.owner); }
  (role ? role.owners : []).forEach(p => { if (!people.some(x => x.id === p.id)) { people.push(p); } });
  const methods: IQmsDocument[] = documents.filter(d => METHOD_TYPES.indexOf(d.docType || '') >= 0 && d.extension !== 'svg');
  return (
    <div className={styles.turtle}>
      <Box area="res" icon="layers" label={t('Womit?')} question={t('Ressourcen')}>
        <List items={lines(process.resources)} />
      </Box>
      <Box area="ppl" icon="users" label={t('Mit wem?')} question={t('Personen und Rollen')}>
        <List items={[
          ...(process.role ? [<strong key="r">{process.role.title}</strong>] : []),
          ...people.map(p => p.title),
          ...(process.consultedRoles || []).map(r => `${r.title} (${t('mitwirkend')})`)
        ]} />
      </Box>
      <Box area="in" icon="chevronRight" label={t('Eingaben')} question={t('Input')}>
        <List items={lines(process.input)} />
      </Box>
      <div className={styles.turtleCenter} style={{ gridArea: 'proc' }}>
        <span className={styles.turtleTitle}>{process.title}</span>
        {process.key && <code className={styles.turtleKey}>{process.key}</code>}
        {subProcesses.length > 0 && (
          <ol className={styles.turtleSteps}>{subProcesses.map(s => <li key={s.id}>{s.title}</li>)}</ol>
        )}
      </div>
      <Box area="out" icon="check" label={t('Ergebnisse')} question={t('Output')}>
        <List items={lines(process.output)} />
      </Box>
      <Box area="how" icon="document" label={t('Wie?')} question={t('Methoden und Verfahren')}>
        <List items={methods.map(d => <span key={d.id}>{d.title || d.name}{d.docNumber ? <span className={styles.muted}> · {d.docNumber}</span> : null}</span>)} />
      </Box>
      <Box area="kpi" icon="shield" label={t('Wie viel?')} question={t('Kennzahlen')}>
        {kpis.length > 0
          ? <List items={kpis.map(k => <span key={k.Id}>{k.Title} <QmsChip tone={KPI_TONES[kpiState(k)]}>{formatKpiValue(k.QmsKpiActual, k.QmsKpiUnit)}</QmsChip></span>)} />
          : <List items={lines(process.kpi)} />}
      </Box>
    </div>
  );
};

/** SIPOC-Tabelle: Lieferanten, Eingaben, Prozessschritte, Ergebnisse, Kunden. */
export const Sipoc: React.FC<{ process: IQmsProcess; subProcesses: IQmsProcess[] }> = ({ process, subProcesses }) => {
  const cols: { head: string; sub: string; items: string[] }[] = [
    { head: 'S', sub: t('Lieferanten'), items: lines(process.sipocSuppliers) },
    { head: 'I', sub: t('Eingaben'), items: lines(process.input) },
    { head: 'P', sub: t('Prozess'), items: subProcesses.length > 0 ? subProcesses.map(s => s.title) : [process.title] },
    { head: 'O', sub: t('Ergebnisse'), items: lines(process.output) },
    { head: 'C', sub: t('Kunden'), items: lines(process.sipocCustomers) }
  ];
  const rows: number = Math.max(1, ...cols.map(c => c.items.length));
  return (
    <div className={styles.sipocWrap}>
      <table className={styles.sipoc}>
        <thead>
          <tr>{cols.map(c => <th key={c.head}><span className={styles.sipocLetter}>{c.head}</span>{c.sub}</th>)}</tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }).map((_, r) => (
            <tr key={r}>{cols.map((c, i) => <td key={i} className={i === 2 ? styles.sipocProcess : undefined}>{c.items[r] || ''}</td>)}</tr>
          ))}
        </tbody>
      </table>
      {!process.sipocSuppliers && !process.sipocCustomers && <p className={styles.hint}>{t('Lieferanten und Kunden pflegst du im Prozess unter «Lieferanten (SIPOC)» und «Kunden (SIPOC)».')}</p>}
    </div>
  );
};

/** Kennzahlen des Prozesses mit Soll-Ist-Vergleich. */
export const ProcessKpis: React.FC<{ kpis: RawItem[]; registerUrl?: string }> = ({ kpis }) => (
  <div className={styles.kpiGrid}>
    {kpis.map(k => {
      const state = kpiState(k);
      return (
        <div key={k.Id} className={styles.kpiTile}>
          <span className={styles.kpiName}>{k.Title}</span>
          <span className={styles.kpiValue}>{formatKpiValue(k.QmsKpiActual, k.QmsKpiUnit)}</span>
          <span className={styles.kpiTarget}>{t('Ziel')} {k.QmsKpiDirection === 'Tiefer ist besser' ? '≤' : '≥'} {formatKpiValue(k.QmsKpiTarget, k.QmsKpiUnit)}</span>
          <span className={styles.kpiFoot}>
            <QmsChip tone={KPI_TONES[state]} dot>{t(state)}</QmsChip>
            {toDate(k.QmsKpiMeasuredOn) && <span className={styles.muted}>{formatDate(toDate(k.QmsKpiMeasuredOn))}</span>}
          </span>
        </div>
      );
    })}
  </div>
);

/** Chancen und Risiken, die dem Prozess zugeordnet sind (ISO 9001 Kap. 6.1). */
export const ProcessRisks: React.FC<{ risks: RawItem[] }> = ({ risks }) => (
  <div className={styles.riskList}>
    {risks.map(r => {
      const score: number | undefined = riskScore(r.QmsResidualLikelihood, r.QmsResidualImpact) ?? riskScore(r.QmsLikelihood, r.QmsImpact);
      const level = riskLevel(score);
      const chance: boolean = r.QmsRiskType === 'Chance';
      return (
        <div key={r.Id} className={styles.riskRow}>
          <QmsChip tone={chance ? 'success' : 'neutral'}>{t(chance ? 'Chance' : 'Risiko')}</QmsChip>
          <span className={styles.riskTitle}>{r.Title}</span>
          {!chance && level && <QmsChip tone={level.tone} dot>{score} · {level.label}</QmsChip>}
          {!chance && r.QmsTreatment && <span className={styles.muted}>{t(r.QmsTreatment)}</span>}
          {r.QmsRegisterStatus && <span className={styles.muted}>{t(r.QmsRegisterStatus)}</span>}
        </div>
      );
    })}
  </div>
);
