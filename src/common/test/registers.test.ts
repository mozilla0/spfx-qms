import { DUE_RULES } from '../core/dueRules';
import { normalizeRows, QMS_REGISTERS, registerCsv } from '../registers';

describe('registers', () => {
  it('due rules of the backend match the register definitions', () => {
    const fromRegisters = QMS_REGISTERS.filter(r => !!r.dueField).map(r => ({
      key: r.key, title: r.title, dueField: r.dueField, ownerField: r.ownerField, statusField: r.statusField, openStatuses: r.openStatuses
    }));
    const normalize = (x: { [k: string]: unknown }): string => JSON.stringify(x, Object.keys(x).sort());
    expect(DUE_RULES.map(r => normalize({ ...r }))).toEqual(fromRegisters.map(r => normalize(JSON.parse(JSON.stringify(r)))));
  });

  it('approval log shows legacy and new values with the same label', () => {
    const def = QMS_REGISTERS.filter(r => r.key === 'approvals')[0];
    const rows = normalizeRows(def, [
      { Id: 1, Title: 'A', QmsApprovalStatus: 'Genehmigt', QmsApprovalTarget: 'Prozess' },
      { Id: 2, Title: 'B', QmsApprovalStatus: 'approved', QmsApprovalTarget: 'process' }
    ]);
    const csv: string = registerCsv(def, rows);
    expect(csv.split('\r\n')[1]).toContain('"ApprovalStatusApproved"');
    expect(csv.split('\r\n')[2]).toContain('"ApprovalStatusApproved"');
    expect(csv).toContain('"TargetProcess"');
  });
});
