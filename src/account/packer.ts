import { gzip, gzipSync, strToU8 } from 'fflate';

/** One file within a zip, packed. */
export interface Part {
  path: string;
  method: 0 | 8;
  crc: Uint8Array;
  size: number;
  data: Uint8Array;
}

/** Above this many bytes a file is packed on another thread: a painted map has 20 MB, half a second's work. */
const LARGE = 50_000, GIVE_UP = 20_000;

/** A gzip file holds what a zip needs: after ten bytes the packed data, then the CRC-32 and the size. */
function partOf(path: string, size: number, gz: Uint8Array): Part {
  return { path, method: 8, size, crc: gz.slice(-8, -4), data: gz.subarray(10, -8) };
}

const packNow = (path: string, bytes: Uint8Array, level: 1 | 6): Part => partOf(path, bytes.length, gzipSync(bytes, { level, mtime: 0 }));

function packAway(path: string, bytes: Uint8Array): Promise<Part> {
  const copy = bytes.slice();
  return new Promise((done) => {
    const late = setTimeout(() => done(packNow(path, copy, 6)), GIVE_UP);
    gzip(copy, { level: 6, mtime: 0 }, (wrong, gz) => {
      clearTimeout(late);
      done(wrong ? packNow(path, copy, 6) : partOf(path, copy.length, gz));
    });
  });
}

/** Tells two states of a file apart; one changed byte always shows. */
function markOf(bytes: Uint8Array): string {
  let a = 0x811c9dc5, b = 0x9747b28c, i = 0;
  const at = bytes.byteOffset, whole = at % 4 ? 0 : bytes.length >> 2, words = whole ? new Uint32Array(bytes.buffer, at, whole) : [];
  for (let k = 0; k < whole; k++) {
    a = Math.imul(a ^ words[k], 0x01000193);
    a ^= a >>> 15;
    b = Math.imul(b ^ words[k], 0x5bd1e995);
    b ^= b >>> 13;
  }
  for (i = whole * 4; i < bytes.length; i++) {
    a = Math.imul(a ^ bytes[i], 0x01000193);
    b = Math.imul(b ^ bytes[i], 0x5bd1e995);
  }
  return `${bytes.length}:${a >>> 0}:${b >>> 0}`;
}

/** Packs the same files again and again as they change: what didn't change is packed once. */
export class Packer {
  private known = new Map<string, { mark: string; part: Part | null; coming: Promise<Part> }>();

  /** The files as they are now, in their order. In a hurry everything is done before this returns, but for the promise. */
  pack(files: Record<string, Uint8Array>, hurry = false): Promise<Part[]> {
    const known: typeof this.known = new Map(), parts = Object.entries(files).map(([path, bytes]) => {
      const mark = markOf(bytes), had = this.known.get(path);
      if (had?.mark === mark && (had.part || !hurry)) {
        known.set(path, had);
        return had.coming;
      }
      const part = hurry || bytes.length < LARGE ? packNow(path, bytes, hurry && bytes.length >= LARGE ? 1 : 6) : null;
      const one = { mark, part, coming: part ? Promise.resolve(part) : packAway(path, bytes) };
      if (!part) void one.coming.then((p) => (one.part = p));
      known.set(path, one);
      return one.coming;
    });
    this.known = known;
    return Promise.all(parts);
  }
}

const crcs = new WeakMap<Uint8Array, Uint8Array>();

/** A picture, which is packed already. */
export function stored(path: string, data: Uint8Array): Part {
  let crc = crcs.get(data);
  if (!crc) crcs.set(data, (crc = gzipSync(data, { level: 0, mtime: 0 }).slice(-8, -4)));
  return { path, method: 0, size: data.length, crc, data };
}

export function writeZip(parts: Part[]): Uint8Array {
  const names = parts.map((p) => strToU8(p.path)), sum = (f: (p: Part, i: number) => number) => parts.reduce((n, p, i) => n + f(p, i), 0);
  const list = sum((_, i) => 46 + names[i].length), body = sum((p, i) => 30 + names[i].length + p.data.length);
  const out = new Uint8Array(body + list + 22), view = new DataView(out.buffer);
  let at = 0;
  /** What both the file's own head and its line in the list hold: version, UTF-8 name, method, 1980-01-01, CRC and sizes. */
  const common = (p: Part, name: Uint8Array) => {
    for (const v of [20, 0x0800, p.method, 0, 0x21]) view.setUint16(((at += 2), at - 2), v, true);
    out.set(p.crc, at);
    view.setUint32(at + 4, p.data.length, true);
    view.setUint32(at + 8, p.size, true);
    view.setUint16(at + 12, name.length, true);
    at += 16;
  };
  const starts = parts.map((p, i) => {
    const start = at;
    view.setUint32(at, 0x04034b50, true);
    at += 4;
    common(p, names[i]);
    out.set(names[i], at);
    out.set(p.data, at + names[i].length);
    at += names[i].length + p.data.length;
    return start;
  });
  parts.forEach((p, i) => {
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, 20, true);
    at += 6;
    common(p, names[i]);
    view.setUint32(at + 10, starts[i], true);
    at += 14;
    out.set(names[i], at);
    at += names[i].length;
  });
  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 8, parts.length, true);
  view.setUint16(at + 10, parts.length, true);
  view.setUint32(at + 12, list, true);
  view.setUint32(at + 16, body, true);
  return out;
}
