import { toCsv } from '../csv';
import { buildZip, crc32, utf8 } from '../zip';
import { endOfDay, statusAsOf } from '../auditDates';

function u32(data: Uint8Array, offset: number): number {
  return (data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16) | (data[offset + 3] << 24)) >>> 0;
}

describe('csv', () => {
  it('quotes, escapes and uses semicolons', () => {
    expect(toCsv(['a', 'b'], [['x"y', 3]])).toBe('\ufeff"a";"b"\r\n"x""y";"3"');
  });

  it('neutralises spreadsheet formulas but keeps negative numbers', () => {
    const csv: string = toCsv(['v'], [['=HYPERLINK("http://evil")'], ['-5'], ['@SUM(A1)']]);
    expect(csv).toContain('"\'=HYPERLINK');
    expect(csv).toContain('"-5"');
    expect(csv).toContain('"\'@SUM');
  });
});

describe('zip', () => {
  it('crc32 matches the reference value', () => {
    expect(crc32(utf8('123456789')).toString(16)).toBe('cbf43926');
  });

  it('utf8 encodes umlauts and emoji', () => {
    expect(Array.prototype.slice.call(utf8('ä'))).toEqual([0xc3, 0xa4]);
    expect(utf8('😀').length).toBe(4);
  });

  it('writes local headers, central directory and end record', () => {
    const zip: Uint8Array = buildZip([
      { name: 'a.txt', data: utf8('hallo') },
      { name: 'Lesebestätigungen.csv', data: utf8('x;y') }
    ]);
    expect(u32(zip, 0)).toBe(0x04034b50);
    const end: number = zip.length - 22;
    expect(u32(zip, end)).toBe(0x06054b50);
    expect(zip[end + 10]).toBe(2); // Anzahl Einträge
    const centralStart: number = u32(zip, end + 16);
    expect(u32(zip, centralStart)).toBe(0x02014b50);
    expect(u32(zip, 14)).toBe(crc32(utf8('hallo')));
  });
});

describe('audit dates', () => {
  it('end of day', () => {
    const d: Date = endOfDay(new Date(2026, 5, 30, 8));
    expect(d.getHours()).toBe(23);
    expect(d.getDate()).toBe(30);
  });

  it('decisions after the reference date count as pending', () => {
    const asOf: Date = new Date(2026, 5, 30);
    expect(statusAsOf({ status: 'approved', decidedOn: new Date(2026, 6, 2) }, asOf)).toBe('pending');
    expect(statusAsOf({ status: 'approved', decidedOn: new Date(2026, 5, 1) }, asOf)).toBe('approved');
    expect(statusAsOf({ status: 'pending' }, asOf)).toBe('pending');
  });
});
