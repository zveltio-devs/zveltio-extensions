// The little of XML an invoice needs: elements by local name, attributes and
// text. No document type and no entities but XML's five and character codes, so
// a document cannot make the reader fetch or expand anything.
import { Unreadable } from './archive.js';

export interface Node {
  /** Without its namespace prefix. */
  name: string;
  attrs: Record<string, string>;
  text: string;
  children: Node[];
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

const plain = (s: string) =>
  s.includes('&')
    ? s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w{1,8});/gi, (all, e: string) => {
        if (e[0] !== '#') return ENTITIES[e] ?? all;
        const code = /^#x/i.test(e) ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      })
    : s;

const local = (name: string) => name.slice(name.indexOf(':') + 1);

const broken = () => new Unreadable('The file is not well-formed XML.');

/** Where the tag opened at `from` ends; a `>` inside a quoted value does not end it. */
function tagEnd(xml: string, from: number): number {
  let quote = '';
  for (let i = from; i < xml.length; i++) {
    const c = xml[i]!;
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return i;
  }
  throw broken();
}

export function parseXml(xml: string): Node {
  // The database keeps no NUL, and XML allows none.
  if (xml.includes('\0')) throw broken();
  const top: Node = { name: '', attrs: {}, text: '', children: [] };
  const open: Node[] = [top];
  const past = (mark: string, from: number) => {
    const i = xml.indexOf(mark, from);
    if (i < 0) throw broken();
    return i + mark.length;
  };
  let at = 0;
  while (at < xml.length) {
    const here = open[open.length - 1]!;
    const lt = xml.indexOf('<', at);
    here.text += plain(xml.slice(at, lt < 0 ? xml.length : lt));
    if (lt < 0) break;
    if (xml.startsWith('<!--', lt)) at = past('-->', lt + 4);
    else if (xml.startsWith('<![CDATA[', lt)) {
      at = past(']]>', lt + 9);
      here.text += xml.slice(lt + 9, at - 3);
    } else if (xml.startsWith('<?', lt)) at = past('?>', lt + 2);
    else if (xml[lt + 1] === '!') throw new Unreadable('The XML declares a document type, which an invoice never does.');
    else {
      const gt = tagEnd(xml, lt);
      at = gt + 1;
      if (xml[lt + 1] === '/') {
        if (open.length < 2 || local(xml.slice(lt + 2, gt).trim()) !== here.name) throw broken();
        open.pop();
        continue;
      }
      const closed = xml[gt - 1] === '/';
      const tag = xml.slice(lt + 1, closed ? gt - 1 : gt);
      const name = /^[^\s/>]+/.exec(tag)?.[0];
      if (!name) throw broken();
      const node: Node = { name: local(name), attrs: {}, text: '', children: [] };
      for (const m of tag.slice(name.length).matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        node.attrs[local(m[1]!)] = plain(m[2] ?? m[3] ?? '');
      }
      here.children.push(node);
      if (!closed) {
        if (open.length > 100) throw broken();
        open.push(node);
      }
    }
  }
  if (open.length !== 1 || top.children.length !== 1) throw broken();
  return top.children[0]!;
}

/** Every element at `path` (`Party/PartyName/Name`) under `node`. */
export function all(node: Node | undefined, path: string): Node[] {
  let found = node ? [node] : [];
  for (const step of path.split('/')) found = found.flatMap((n) => n.children.filter((c) => c.name === step));
  return found;
}

/** The text of the first element at `path`, or null when there is none or it is empty. */
export const text = (node: Node | undefined, path: string): string | null =>
  all(node, path)
    .map((n) => n.text.trim())
    .find(Boolean) ?? null;
