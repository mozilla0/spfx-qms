/** CSV für Excel (Semikolon, CRLF, BOM) – identisch für Register-Export und Audit-Export. */

export type CsvValue = string | number | boolean | Date | undefined;

function cell(value: CsvValue): string {
  let text: string;
  if (value === undefined || (value as unknown) === null) {
    text = '';
  } else if (value instanceof Date) {
    text = isNaN(value.getTime()) ? '' : value.toISOString();
  } else {
    text = String(value);
  }
  // Formel-Injektion in Excel verhindern (=, +, -, @ am Anfang)
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+([.,]\d+)?$/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsv(header: string[], rows: CsvValue[][]): string {
  return '\ufeff' + [header.map(cell).join(';')].concat(rows.map(r => r.map(cell).join(';'))).join('\r\n');
}
