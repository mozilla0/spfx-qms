import { IIntegrityIssue } from '../core/integrity';
import * as strings from 'QmsStrings';

/** Anzeigetext einer Abweichung «Freigabestatus ↔ Freigabeprotokoll». */
export function integrityLabel(issue: IIntegrityIssue): string {
  switch (issue.kind) {
    case 'noApproval': return strings.IntegrityNoApproval;
    case 'latestNotApproved': return strings.IntegrityLatestNotApproved;
    case 'versionChanged': return strings.IntegrityVersionChanged
      .replace('{0}', issue.approvedVersion || '').replace('{1}', issue.currentVersion || '');
    default: return '';
  }
}
