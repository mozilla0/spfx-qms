import { ApprovalStatusCode } from './status';

/** Ende des Stichtags (lokal 23:59:59.999). */
export function endOfDay(date: Date): Date {
  const d: Date = new Date(date.getTime());
  d.setHours(23, 59, 59, 999);
  return d;
}

/** Status eines Antrags am Stichtag: Entscheide nach dem Stichtag zählen noch als ausstehend. */
export function statusAsOf(approval: { status?: ApprovalStatusCode; decidedOn?: Date }, asOf: Date): ApprovalStatusCode | undefined {
  if (approval.status && approval.status !== 'pending' && approval.decidedOn && approval.decidedOn.getTime() > asOf.getTime()) {
    return 'pending';
  }
  return approval.status;
}
