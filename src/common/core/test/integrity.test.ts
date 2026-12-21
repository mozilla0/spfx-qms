import { findIntegrityIssues } from '../integrity';

describe('findIntegrityIssues', () => {
  it('accepts released items backed by an approval', () => {
    const issues = findIntegrityIssues(
      [{ id: 1, title: 'P1', status: 'approved', version: '1.0' }],
      [{ id: 5, title: 'D5', released: true }],
      [
        { id: 10, target: 'process', itemId: 1, status: 'approved', version: '1.0' },
        { id: 11, target: 'document', itemId: 5, status: 'approved' }
      ]);
    expect(issues).toEqual([]);
  });

  it('flags status set without any approval (e.g. edited directly in the list)', () => {
    const issues = findIntegrityIssues([{ id: 1, title: 'P1', status: 'approved' }], [], []);
    expect(issues.map(i => i.kind)).toEqual(['noApproval']);
  });

  it('flags when the latest decision was a rejection', () => {
    const issues = findIntegrityIssues([{ id: 1, title: 'P1', status: 'approved' }], [], [
      { id: 10, target: 'process', itemId: 1, status: 'approved' },
      { id: 12, target: 'process', itemId: 1, status: 'rejected' }
    ]);
    expect(issues.map(i => i.kind)).toEqual(['latestNotApproved']);
  });

  it('ignores withdrawn and pending requests after an approval', () => {
    const issues = findIntegrityIssues([{ id: 1, title: 'P1', status: 'approved' }], [], [
      { id: 10, target: 'process', itemId: 1, status: 'approved' },
      { id: 12, target: 'process', itemId: 1, status: 'withdrawn' },
      { id: 13, target: 'process', itemId: 1, status: 'pending' }
    ]);
    expect(issues).toEqual([]);
  });

  it('flags a version change after the approval', () => {
    const issues = findIntegrityIssues([{ id: 1, title: 'P1', status: 'approved', version: '2.0' }], [], [
      { id: 10, target: 'process', itemId: 1, status: 'approved', version: '1.0' }
    ]);
    expect(issues[0].kind).toBe('versionChanged');
    expect(issues[0].approvedVersion).toBe('1.0');
  });

  it('ignores drafts and unreleased documents', () => {
    expect(findIntegrityIssues([{ id: 1, title: 'P1', status: 'draft' }], [{ id: 2, title: 'D', released: false }], [])).toEqual([]);
  });
});

describe('findIntegrityIssues – two-stage approval', () => {
  it('an approved review alone is not a release', () => {
    const issues = findIntegrityIssues([{ id: 1, title: 'P1', status: 'approved' }], [], [
      { id: 10, target: 'process', itemId: 1, status: 'approved', stage: 'review' },
      { id: 11, target: 'process', itemId: 1, status: 'pending', stage: 'approval' }
    ]);
    expect(issues.map(i => i.kind)).toEqual(['latestNotApproved']);
  });

  it('review followed by approval is backed', () => {
    const issues = findIntegrityIssues([{ id: 1, title: 'P1', status: 'approved' }], [], [
      { id: 10, target: 'process', itemId: 1, status: 'approved', stage: 'review' },
      { id: 11, target: 'process', itemId: 1, status: 'approved', stage: 'approval' }
    ]);
    expect(issues).toEqual([]);
  });
});
