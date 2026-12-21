import { RawItem, toDate } from './QmsService';
import { QmsTone } from './ui/components';
import { qmsLocale } from './i18n';

/** Monate je Erhebungsrhythmus. */
const FREQUENCY_MONTHS: Record<string, number> = { 'Monatlich': 1, 'Quartalsweise': 3, 'Halbjährlich': 6, 'Jährlich': 12 };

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

/** Nächste fällige Messung (letzte Messung + Rhythmus); ohne Messung sofort fällig. */
export function kpiNextDue(row: RawItem): Date {
  const last: Date | undefined = toDate(row.QmsKpiMeasuredOn);
  if (!last) {
    return toDate(row.Created) || new Date();
  }
  const d: Date = new Date(last.getTime());
  d.setMonth(d.getMonth() + (FREQUENCY_MONTHS[row.QmsKpiFrequency] || 1));
  return d;
}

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
