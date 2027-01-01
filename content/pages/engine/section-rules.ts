/**
 * The validation rules of `page_sections.blocks` (ADR 0078 d), written out in
 * `schema/collections/page_sections.json`; `section-rules.test.ts` holds the
 * two together.
 *
 * A section is drawn live: no `publish` stands between a write and a visitor.
 * So the write itself is refused when it holds markup `scrubHtml` would strip.
 * `saveSection` scrubs first, and what `scrubHtml` returns passes; these rules
 * bind every other way in (the data API, an import, a job).
 *
 * CEL has no recursion and an expression is held to 1024 characters, so there
 * is one rule per level of nesting and `SECTION_MAX_DEPTH` levels at most.
 */
import { SECTION_MAX_DEPTH } from '@zveltio/sdk/page';

const TAGS =
  '[abipsu]|[bh]r|h[1-6]|span|div|strong|em|mark|small|su[bp]|del|ins|[uo]l|li|blockquote|code|pre|img|' +
  'figure|(fig)?caption|t(able|head|body|foot|[rhd])|col(group)?';
const PLAIN = '(title|alt|width|height|loading|(col|row)?span|scope|class)(="[^"<>]*")?';
/** Without a `target`, as `sanitize.ts` leaves it. Of two `rel` a browser reads the first, so an `opener` before `TARGET` would win. */
const REL = 'rel="nofollow"';
/** A named scheme, or nothing before the first `/`, `?` or `#` that could be one. */
const URL = '(href|src)="((?i:https?|mailto|tel):[^"<>]*|([^":&<>]|&amp;)*([/?#][^"<>]*)?)"';
/** The only function a value may call is one of plain numbers (`rgb(…)`), so never `url(…)`. */
const STYLE =
  'style="(((background-)?color|font-(weight|style)|text-(align|decoration)):[\\w#%., -]*(\\([\\d\\s.,%]+\\))?;?)*"';
/** A link that opens another tab cannot reach back through `window.opener`. */
const TARGET = 'target="[^"<>]*" rel="noopener noreferrer"';

/** Text, and allowed tags with allowed attributes: the whole string, or it is refused. */
export const SAFE_HTML = `^([^<]|</?(${TAGS})( (${PLAIN}|${REL}|${URL}|${STYLE}|${TARGET}))*( /)?>)*$`;

const LEVELS = ['a', 'b', 'c', 'd', 'e', 'f'];

/** The blocks a content `p` holds: a container's children and a data block's item template. */
const HELD = '((has(p.children)?p.children:[])+(has(p.item_template)?[p.item_template]:[]))';

/** `check` holds for every block `depth` levels down (1: the section's own list). */
function atDepth(depth: number, check: (block: string) => string): string {
  let body = check(LEVELS[depth - 1]!);
  for (let i = depth - 1; i > 0; i--) body = `[${LEVELS[i - 1]}.content].all(p,${HELD}.all(${LEVELS[i]},${body}))`;
  return `value.all(a,${body})`;
}

/** Every field `sanitize.ts` scrubs: `HTML_FIELDS`, and each of `items`. */
const htmlOf = (x: string) =>
  `[${x}.content].all(p,["html","code","content"].all(k,!(k in p)||p[k].matches(r))&&` +
  `(!has(p.items)||p.items.all(i,type(i)==type("")?i.matches(r):!has(i.content)||i.content.matches(r))))`;

export const SECTION_RULES = [
  {
    field: 'blocks',
    rule: 'custom',
    config: {
      expression: `type(value) == type([]) && ${atDepth(SECTION_MAX_DEPTH, (x) => `[${x}.content].all(p,${HELD}==[])`)}`,
    },
    message: `Section blocks: a list of blocks, nested at most ${SECTION_MAX_DEPTH} deep.`,
  },
  {
    field: 'blocks',
    rule: 'custom',
    config: {
      expression: Array.from({ length: SECTION_MAX_DEPTH }, (_, i) =>
        atDepth(i + 1, (x) => `${x}.type != "section"`),
      ).join(' && '),
    },
    message: 'Section blocks: a section does not hold another section.',
  },
  ...Array.from({ length: SECTION_MAX_DEPTH }, (_, i) => ({
    field: 'blocks',
    rule: 'custom',
    config: { expression: `[r'${SAFE_HTML}'].all(r,${atDepth(i + 1, htmlOf)})` },
    message:
      'Section blocks: the text holds markup a page does not allow (a script, an embedded frame, an event handler, a style or a link outside the allowed ones).',
  })),
];
