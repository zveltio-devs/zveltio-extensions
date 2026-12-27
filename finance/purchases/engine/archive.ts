// ANAF hands an invoice as a ZIP of two files: the invoice's XML and the
// signature over it. Runs in an action (Bun) and in a job (the engine's job
// runner), so it uses nothing but the web platform.

/** Why a document could not be read, in words for the person who will look at it. */
export class Unreadable extends Error {}

/** Past this an invoice is not one: a few MB of ZIP can hold gigabytes of zeros. */
const MAX_XML = 20 * 1024 * 1024;

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_XML) {
      await reader.cancel();
      throw new Unreadable('The XML in the archive is too large.');
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The invoice's XML of ANAF's archive, or the bytes themselves when they are the XML. */
export async function invoiceXml(bytes: Uint8Array): Promise<string> {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    if (bytes.length > MAX_XML) throw new Unreadable('The XML is too large.');
    return new TextDecoder().decode(bytes);
  }
  try {
    return await fromZip(bytes);
  } catch (err) {
    // A cut or damaged archive: an offset outside it, or data that does not inflate.
    if (err instanceof Unreadable) throw err;
    throw new Unreadable('The archive is damaged.');
  }
}

async function fromZip(bytes: Uint8Array): Promise<string> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== EOCD) end--;
  if (end < 0) throw new Unreadable('The archive is damaged.');
  let at = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    if (v.getUint32(at, true) !== CENTRAL) throw new Unreadable('The archive is damaged.');
    const method = v.getUint16(at + 10, true);
    const size = v.getUint32(at + 20, true);
    const nameLength = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    const file = name.slice(name.lastIndexOf('/') + 1);
    if (!/\.xml$/i.test(file) || /^semnatura/i.test(file)) continue;
    if (v.getUint32(local, true) !== LOCAL) throw new Unreadable('The archive is damaged.');
    const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = new Uint8Array(bytes.slice(from, from + size));
    if (method === 0) return new TextDecoder().decode(data);
    if (method === 8) return new TextDecoder().decode(await inflate(data));
    throw new Unreadable(`The archive is compressed in a way this does not read (${method}).`);
  }
  throw new Unreadable('The archive holds no invoice.');
}
