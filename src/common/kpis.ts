import { RawItem } from './mappers';
import { QmsTone } from './ui/components';
import { qmsLocale } from './i18n';
import { kpiNextDue } from './core/dueRules';


export type KpiState = 'Erreicht' | 'Knapp verfehlt' | 'Verfehlt' | 'Kein Messwert';

export const KPI_TONES: Record<KpiState, QmsTone> = {
  'Erreicht': 'success', 'Knapp verfehlt': 'warning', 'Verfehlt': 'danger', 'Kein Messwert': 'neutral'
};

/** Soll-Ist-Status: «knapp» = höchstens 10 % neben dem Zielwert. */
export function kpiState(row: RawItem): KpiState {
  const target: number | undefined = typeof row.QmsKpiTarget === 'number' ? row.QmsKpiTarget : undefined;
  const actual: number | undefined = typeof row.QmsKpiActual === 'number' ? row.QmsKpiActual : undefined;
  if (target === undefined || actual === undefined) {
    return 'Kein Messwert';
  }
  const lowerIsBetter: boolean = row.QmsKpiDirection === 'Tiefer ist besser';
  const ok: boolean = lowerIsBetter ? actual <= target : actual >= target;
  if (ok) {
    return 'Erreicht';
  }
  const gap: number = Math.abs(actual - target) / (Math.abs(target) || 1);
  return gap <= 0.1 ? 'Knapp verfehlt' : 'Verfehlt';
}

/** Nächste fällige Messung – Regel liegt in core/dueRules.ts (auch vom Backend genutzt). */
export { kpiNextDue };

export function formatKpiValue(value: unknown, unit?: string): string {
  if (typeof value !== 'number') {
    return '–';
  }
  const v: string = value.toLocaleString(qmsLocale(), { maximumFractionDigits: 1 });
  return unit ? (unit === '%' ? `${v} %` : `${v} ${unit}`) : v;
}

export const KPI_SELECT: string[] = ['Id', 'Title', 'Created', 'QmsKpiTarget', 'QmsKpiActual', 'QmsKpiUnit', 'QmsKpiDirection',
  'QmsKpiFrequency', 'QmsKpiMeasuredOn', 'QmsKpiNote', 'QmsKpiProcess/Id', 'QmsKpiProcess/Title',
  'QmsOwner/Id', 'QmsOwner/Title', 'QmsOwner/EMail'];
export const KPI_EXPAND: string[] = ['QmsKpiProcess', 'QmsOwner'];
