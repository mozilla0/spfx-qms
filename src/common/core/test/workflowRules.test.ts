import {
  addMonths, checkDecision, checkRequest, checkWithdraw, forwardApprovers, isWorkflowError, majorVersion, regionalDateString
} from '../workflowRules';

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
    return undefined;
  } catch (e) {
    return isWorkflowError(e) ? e.code : 'other';
  }
}

describe('checkRequest', () => {
  const base = { hasPending: false, canEdit: true, requesterId: 1, roleOwnerIds: [1, 2, 3] };

  it('returns role owners without the requester (four-eyes principle)', () => {
    expect(checkRequest(base)).toEqual({ stage: 'approval', approverIds: [2, 3] });
  });

  it('removes duplicates', () => {
    expect(checkRequest({ ...base, roleOwnerIds: [2, 2, 3] }).approverIds).toEqual([2, 3]);
  });

  it('rejects when the requester is the only role owner', () => {
    expect(codeOf(() => checkRequest({ ...base, roleOwnerIds: [1] }))).toBe('noApprovers');
  });

  it('rejects without edit permission, with a pending request or when checked out', () => {
    expect(codeOf(() => checkRequest({ ...base, canEdit: false }))).toBe('noEditPermission');
    expect(codeOf(() => checkRequest({ ...base, hasPending: true }))).toBe('alreadyPending');
    expect(codeOf(() => checkRequest({ ...base, checkedOutBy: 'Anna' }))).toBe('checkedOut');
  });
});

describe('two-stage approval', () => {
  const base = { hasPending: false, canEdit: true, requesterId: 1, roleOwnerIds: [1, 2, 3], twoStage: true };

  it('starts with a review by the process owner', () => {
    expect(checkRequest({ ...base, reviewerId: 5 })).toEqual({ stage: 'review', approverIds: [5] });
  });

  it('skips the review if the owner submits or none is set', () => {
    expect(checkRequest({ ...base, reviewerId: 1 }).stage).toBe('approval');
    expect(checkRequest({ ...base }).stage).toBe('approval');
  });

  it('final approvers exclude requester and reviewer', () => {
    expect(forwardApprovers([1, 2, 3, 5], 1, 5)).toEqual([2, 3]);
    expect(codeOf(() => forwardApprovers([1, 5], 1, 5))).toBe('noFinalApprovers');
  });
});

describe('checkDecision', () => {
  const base = { status: 'pending' as const, requesterId: 1, approverIds: [2, 3], meId: 2, approve: true, comment: '' };

  it('accepts a listed approver', () => {
    expect(codeOf(() => checkDecision(base))).toBeUndefined();
  });

  it('never lets the requester decide, even if listed as approver', () => {
    expect(codeOf(() => checkDecision({ ...base, approverIds: [1, 2], meId: 1 }))).toBe('ownRequest');
  });

  it('rejects people who are not approvers', () => {
    expect(codeOf(() => checkDecision({ ...base, meId: 9 }))).toBe('notApprover');
  });

  it('rejects approvers who no longer own the role', () => {
    expect(codeOf(() => checkDecision({ ...base, currentRoleOwnerIds: [3] }))).toBe('notApprover');
  });

  it('requires a comment when rejecting', () => {
    expect(codeOf(() => checkDecision({ ...base, approve: false, comment: '  ' }))).toBe('commentRequired');
    expect(codeOf(() => checkDecision({ ...base, approve: false, comment: 'Kapitel 3 fehlt' }))).toBeUndefined();
  });

  it('rejects closed requests', () => {
    expect(codeOf(() => checkDecision({ ...base, status: 'approved' }))).toBe('notPending');
  });
});

describe('checkWithdraw', () => {
  it('only the requester can withdraw a pending request', () => {
    expect(codeOf(() => checkWithdraw({ status: 'pending', requesterId: 1, meId: 1 }))).toBeUndefined();
    expect(codeOf(() => checkWithdraw({ status: 'pending', requesterId: 1, meId: 2 }))).toBe('notRequester');
    expect(codeOf(() => checkWithdraw({ status: 'rejected', requesterId: 1, meId: 1 }))).toBe('notPending');
  });
});

describe('helpers', () => {
  it('majorVersion', () => {
    expect(majorVersion('2.3')).toBe('2.0');
    expect(majorVersion('0.1')).toBe('1.0');
    expect(majorVersion(undefined)).toBe('1.0');
  });

  it('addMonths', () => {
    expect(addMonths(new Date(2026, 0, 15), 12).getFullYear()).toBe(2027);
  });

  it('regionalDateString', () => {
    const d: Date = new Date(2026, 11, 21);
    expect(regionalDateString(d, 1, '.')).toBe('21.12.2026');
    expect(regionalDateString(d, 0, '/')).toBe('12/21/2026');
    expect(regionalDateString(d, 2, '-')).toBe('2026-12-21');
  });
});
