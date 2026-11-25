// An independent ZIP writer for tests (Node's zlib for CRC and deflate): ZIPs the app never makes itself, i.e. what
// other tools make when someone zips a backup again by hand: deflated entries, data descriptors, other flags and
// methods, names without the UTF-8 flag, comments, sizes that lie.
//   files: [{ name | nameBytes, data, method = 0, comp?, crc?, size?, flags = 0x0800, descriptor?, descriptorSignature?,
//             localExtra?, madeBy? }]
import zlib from 'node:zlib';

const utf8 = (s) => new TextEncoder().encode(s);

export function buildZip(files, { comment = new Uint8Array(0) } = {}) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const nameBytes = f.nameBytes ?? utf8(f.name);
    const method = f.method ?? 0;
    const comp = f.comp ?? (method === 8 ? new Uint8Array(zlib.deflateRawSync(f.data)) : f.data);
    const crc = f.crc ?? zlib.crc32(f.data);
    const size = f.size ?? f.data.length;
    const flags = (f.flags ?? 0x0800) | (f.descriptor ? 0x0008 : 0);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0x6000, 10);                  // 12:00:00
    local.writeUInt16LE((46 << 9) | (11 << 5) | 1, 12); // 2026-11-01
    local.writeUInt32LE(f.descriptor ? 0 : crc, 14);
    local.writeUInt32LE(f.descriptor ? 0 : comp.length, 18);
    local.writeUInt32LE(f.descriptor ? 0 : size, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const localExtra = f.localExtra ?? new Uint8Array(0);
    local.writeUInt16LE(localExtra.length, 28);
    parts.push(local, nameBytes, localExtra, comp);
    let length = 30 + nameBytes.length + localExtra.length + comp.length;
    if (f.descriptor) {
      const signed = f.descriptorSignature !== false;
      const dd = Buffer.alloc(signed ? 16 : 12);
      if (signed) dd.writeUInt32LE(0x08074b50, 0);
      dd.writeUInt32LE(crc, signed ? 4 : 0);
      dd.writeUInt32LE(comp.length, signed ? 8 : 4);
      dd.writeUInt32LE(size, signed ? 12 : 8);
      parts.push(dd);
      length += dd.length;
    }
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(f.madeBy ?? 20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(flags, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(0x6000, 12);
    cd.writeUInt16LE((46 << 9) | (11 << 5) | 1, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(size, 24);
    cd.writeUInt16LE(nameBytes.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBytes);
    offset += length;
  }
  const cdSize = central.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(comment.length, 20);
  return new Uint8Array(Buffer.concat([...parts, ...central, eocd, comment]));
}
