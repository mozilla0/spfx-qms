/**
 * Minimaler ZIP-Writer (Methode «Stored», ohne Komprimierung) – genügt für den Audit-Export
 * aus CSV/HTML/JSON und kommt ohne zusätzliche Bibliothek aus. Dateinamen in UTF-8 (Flag 11).
 */

export interface IZipEntry {
  name: string;
  data: Uint8Array;
  date?: Date;
}

let crcTable: number[] | undefined;

function table(): number[] {
  if (!crcTable) {
    crcTable = [];
    for (let n = 0; n < 256; n++) {
      let c: number = n;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable.push(c >>> 0);
    }
  }
  return crcTable;
}

export function crc32(data: Uint8Array): number {
  const t: number[] = table();
  let crc: number = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = t[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** UTF-8-Kodierung ohne TextEncoder-Abhängigkeit (ES5-Ziel, Jest/jsdom). */
export function utf8(text: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code: number = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next: number = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(out);
}

function dosTime(date: Date): { time: number; date: number } {
  const year: number = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

class ByteWriter {
  private readonly _parts: Uint8Array[] = [];
  public length: number = 0;

  public u16(value: number): void {
    this.bytes(new Uint8Array([value & 0xff, (value >>> 8) & 0xff]));
  }

  public u32(value: number): void {
    this.bytes(new Uint8Array([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]));
  }

  public bytes(data: Uint8Array): void {
    this._parts.push(data);
    this.length += data.length;
  }

  public toArray(): Uint8Array {
    const out: Uint8Array = new Uint8Array(this.length);
    let offset: number = 0;
    this._parts.forEach(p => {
      out.set(p, offset);
      offset += p.length;
    });
    return out;
  }
}

export function buildZip(entries: IZipEntry[]): Uint8Array {
  const body: ByteWriter = new ByteWriter();
  const central: ByteWriter = new ByteWriter();
  entries.forEach(entry => {
    const name: Uint8Array = utf8(entry.name);
    const crc: number = crc32(entry.data);
    const dt: { time: number; date: number } = dosTime(entry.date || new Date());
    const offset: number = body.length;

    body.u32(0x04034b50);
    body.u16(20); // Version needed
    body.u16(0x0800); // UTF-8
    body.u16(0); // Stored
    body.u16(dt.time);
    body.u16(dt.date);
    body.u32(crc);
    body.u32(entry.data.length);
    body.u32(entry.data.length);
    body.u16(name.length);
    body.u16(0);
    body.bytes(name);
    body.bytes(entry.data);

    central.u32(0x02014b50);
    central.u16(20); // Version made by
    central.u16(20);
    central.u16(0x0800);
    central.u16(0);
    central.u16(dt.time);
    central.u16(dt.date);
    central.u32(crc);
    central.u32(entry.data.length);
    central.u32(entry.data.length);
    central.u16(name.length);
    central.u16(0); // extra
    central.u16(0); // comment
    central.u16(0); // disk
    central.u16(0); // internal attrs
    central.u32(0); // external attrs
    central.u32(offset);
    central.bytes(name);
  });

  const out: ByteWriter = new ByteWriter();
  out.bytes(body.toArray());
  const centralStart: number = out.length;
  out.bytes(central.toArray());
  out.u32(0x06054b50);
  out.u16(0);
  out.u16(0);
  out.u16(entries.length);
  out.u16(entries.length);
  out.u32(central.length);
  out.u32(centralStart);
  out.u16(0);
  return out.toArray();
}
