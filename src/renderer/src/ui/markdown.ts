/**
 * Shows Markdown, as Claude writes it. It makes elements itself instead of HTML, so nothing in the
 * text can run or load anything. Text that is still being written is fine too.
 */

import { h } from './dom';

/** Opens a file that a text links to, such as `src/scripts/walk.mjs`. */
export type OpenFile = (path: string) => void;

/** Lists and quotes in each other. Deeper ones are shown as they were written. */
const MAX_DEPTH = 8;

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*)$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}> ?/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+|$)/;
const TABLE_LINE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

export function renderMarkdown(text: string, openFile: OpenFile): HTMLElement[] {
  return renderBlocks(text.replaceAll('\r\n', '\n').split('\n'), openFile, 0);
}

function renderBlocks(lines: readonly string[], openFile: OpenFile, depth: number): HTMLElement[] {
  const blocks: HTMLElement[] = [];
  const inline = (text: string): Node[] => renderInline(text, openFile);
  let i = 0;
  /** Takes lines for as long as they belong to the block. */
  const take = (belongs: (line: string) => boolean): string[] => {
    const start = i;
    while (i < lines.length && belongs(lines[i]!)) i++;
    return lines.slice(start, i);
  };

  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim() === '') {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      i++;
      const [, marks = '', language = ''] = fence;
      const isEnd = (l: string): boolean => l.trim().startsWith(marks) && /^[`~]+$/.test(l.trim());
      const code = take((l) => !isEnd(l)).join('\n');
      i++; // the end, which is not there yet while it is being written
      blocks.push(h('pre', { dataset: { language } }, h('code', { text: code })));
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      i++;
      // Below the headings of the editor itself.
      const level = Math.min(heading[1]!.length + 2, 6) as 3 | 4 | 5 | 6;
      blocks.push(h(`h${level}`, {}, ...inline(heading[2]!.replace(/\s+#+\s*$/, ''))));
      continue;
    }
    if (RULE.test(line)) {
      i++;
      blocks.push(h('hr'));
      continue;
    }
    if (QUOTE.test(line) && depth < MAX_DEPTH) {
      const quoted = take((l) => QUOTE.test(l)).map((l) => l.replace(QUOTE, ''));
      blocks.push(h('blockquote', {}, ...renderBlocks(quoted, openFile, depth + 1)));
      continue;
    }
    if (ITEM.test(line) && depth < MAX_DEPTH) {
      const list = takeList(lines, i);
      i = list.end;
      const items = list.items.map((item) =>
        h('li', {}, ...unwrapFirst(renderBlocks(item, openFile, depth + 1))),
      );
      const { start } = list;
      blocks.push(
        start === null
          ? h('ul', {}, ...items)
          : h('ol', { attrs: { start: String(start) } }, ...items),
      );
      continue;
    }
    if (line.includes('|') && isTableLine(lines[i + 1])) {
      const [head = '', , ...rows] = take((l) => l.includes('|'));
      const cells = (row: string, tag: 'th' | 'td'): HTMLElement =>
        h('tr', {}, ...cellsOf(row).map((cell) => h(tag, {}, ...inline(cell))));
      const body = rows.map((row) => cells(row, 'td'));
      const table = h('table', {}, h('thead', {}, cells(head, 'th')), h('tbody', {}, ...body));
      blocks.push(h('div', { class: 'markdown-table' }, table));
      continue;
    }
    const first = i;
    const paragraph = take((l) => i === first || (l.trim() !== '' && !startsBlock(l)));
    blocks.push(h('p', {}, ...inline(paragraph.map((l) => l.trimStart()).join('\n'))));
  }
  return blocks;
}

function startsBlock(line: string): boolean {
  return [FENCE, HEADING, RULE, QUOTE, ITEM].some((pattern) => pattern.test(line));
}

function isTableLine(line: string | undefined): boolean {
  return line !== undefined && line.includes('|') && TABLE_LINE.test(line);
}

function cellsOf(row: string): string[] {
  const inner = row.trim().replace(/^\|/, '').replace(/\|$/, '');
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|'));
}

/** The items of the list that starts at a line, each as the lines in it. */
function takeList(
  lines: readonly string[],
  from: number,
): { items: string[][]; start: number | null; end: number } {
  const [, indent = '', marker = ''] = ITEM.exec(lines[from]!)!;
  const isOrdered = /^\d/.test(marker);
  const items: string[][] = [];
  /** Where the text of the item starts. Lines with this indent are a part of it. */
  let inset = 0;
  let i = from;
  for (; i < lines.length; i++) {
    const line = lines[i]!;
    const item = ITEM.exec(line);
    const depth = line.length - line.trimStart().length;
    if (item && depth < Math.max(inset, indent.length + 2) && !RULE.test(line)) {
      // Another kind of list, or one further out, is not this one.
      if (/^\d/.test(item[2]!) !== isOrdered || depth < indent.length) break;
      inset = depth + item[2]!.length + 1;
      items.push([line.slice(inset)]);
      continue;
    }
    if (line.trim() !== '' && depth < inset) {
      const isLazy = lines[i - 1]!.trim() !== '' && !startsBlock(line);
      if (!isLazy && depth <= indent.length) break;
    }
    items.at(-1)!.push(line.slice(Math.min(depth, inset)));
  }
  return { items, start: isOrdered ? parseInt(marker, 10) : null, end: i };
}

/** Text at the start of a list item is not a paragraph of its own. */
function unwrapFirst(blocks: HTMLElement[]): Node[] {
  const [first, ...others] = blocks;
  return first?.tagName === 'P' ? [...first.childNodes, ...others] : blocks;
}

const INLINE = new RegExp(
  [
    /(?<ticks>`+)(?<code>.+?)(?<!`)\k<ticks>(?!`)/,
    /\[(?<label>[^\]\n]+)\]\((?<target>[^()\s]+(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"\n]*")?\)/,
    /\*\*(?<strong>\S(?:.*?\S)?)\*\*/,
    /(?<![\w*])\*(?<em>[^\s*](?:[^*]*[^\s*])?)\*(?![\w*])/,
    /(?<!\w)_(?<emphasis>[^\s_](?:[^_]*[^\s_])?)_(?!\w)/,
    /~~(?<deleted>\S(?:.*?\S)?)~~/,
    /(?<url>https?:\/\/[^\s<>`"]*[^\s<>`".,;:!?)\]*_])/,
    /\\(?<escaped>[\\`*_{}[\]()#+\-.!|~<>])/,
    /(?<break> {2,}\n|\\\n)/,
  ]
    .map(({ source }) => source)
    .join('|'),
  'gs',
);

function renderInline(text: string, openFile: OpenFile): Node[] {
  const nodes: Node[] = [];
  const add = (plain: string): void => {
    if (plain !== '') nodes.push(document.createTextNode(plain));
  };
  let end = 0;
  for (const match of text.matchAll(INLINE)) {
    add(text.slice(end, match.index));
    end = match.index + match[0].length;
    const { code, label, target, strong, em, emphasis, deleted, url, escaped } = match.groups!;
    const inside = (content: string): Node[] => renderInline(content, openFile);
    if (code !== undefined) nodes.push(h('code', { text: code.replace(/^ (.*\S.*) $/s, '$1') }));
    else if (label !== undefined) nodes.push(link(target!, inside(label), openFile));
    else if (strong !== undefined) nodes.push(h('strong', {}, ...inside(strong)));
    else if (em !== undefined) nodes.push(h('em', {}, ...inside(em)));
    else if (emphasis !== undefined) nodes.push(h('em', {}, ...inside(emphasis)));
    else if (deleted !== undefined) nodes.push(h('del', {}, ...inside(deleted)));
    else if (url !== undefined) nodes.push(link(url, [document.createTextNode(url)], openFile));
    else if (escaped !== undefined) add(escaped);
    else nodes.push(h('br'));
  }
  add(text.slice(end));
  return nodes;
}

function link(target: string, content: Node[], openFile: OpenFile): HTMLElement {
  if (/^https?:\/\//i.test(target)) {
    const attrs = { href: target, target: '_blank', rel: 'noreferrer' };
    return h('a', { title: target, attrs }, ...content);
  }
  // Such as src/scripts/walk.mjs:12 or walk.mjs#L12, but no other protocols, such as javascript:.
  const path = decode(target.replace(/(?::\d+(?:[:-]\d+)*|#.*)$/, ''));
  if (path === '' || /^[a-z][\w+.-]+:/i.test(path)) return h('span', {}, ...content);
  const element = h('button', { class: 'link', title: path, attrs: { type: 'button' } });
  element.append(...content);
  element.addEventListener('click', () => openFile(path));
  return element;
}

function decode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
