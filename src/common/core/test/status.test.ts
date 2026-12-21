import { isLegacyValue, parseApprovalStatus, parseApprovalTarget, parseProcessStatus } from '../status';

describe('status codes', () => {
  it('reads codes', () => {
    expect(parseProcessStatus('approved')).toBe('approved');
    expect(parseApprovalStatus('PENDING')).toBe('pending');
    expect(parseApprovalTarget('document')).toBe('document');
  });

  it('reads legacy German values of v2 installations', () => {
    expect(parseProcessStatus('Freigegeben')).toBe('approved');
    expect(parseProcessStatus('In Prüfung')).toBe('review');
    expect(parseApprovalStatus('Zurückgezogen')).toBe('withdrawn');
    expect(parseApprovalTarget('Prozess')).toBe('process');
  });

  it('ignores unknown values', () => {
    expect(parseProcessStatus('Irgendwas')).toBeUndefined();
    expect(parseApprovalStatus(undefined)).toBeUndefined();
    expect(parseApprovalStatus(42)).toBeUndefined();
  });

  it('detects legacy values for the migration', () => {
    expect(isLegacyValue('Genehmigt')).toBe(true);
    expect(isLegacyValue('approved')).toBe(false);
    expect(isLegacyValue('toString')).toBe(false);
  });
});
