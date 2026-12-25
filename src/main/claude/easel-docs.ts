import type { ToolResult } from '../../shared/claude';
import type { PackagePage } from '../projects/package-ai';

/** The documentation of Easel, which is a part of the app: `docs/` is not on every computer. */
const files = import.meta.glob<string>('../../../docs/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const easelPages: Pages = new Map(
  Object.entries(files).map(([path, text]) => [
    path.slice(path.lastIndexOf('/') + 1, -'.md'.length),
    text.replaceAll('\r\n', '\n'),
  ]),
);

/** Claude Code cuts off the results of tools that are much longer. */
const MAX_LENGTH = 40_000;

/** Texts by the name of their page. */
type Pages = ReadonlyMap<string, string>;

interface Section {
  page: string;
  title: string;
  level: number;
  /** Without the sections below it. */
  text: string;
}

/**
 * Reads a page or section of the docs, or finds the sections that have a text in them.
 * @param packagePages The docs of packages, which are next to those of Easel.
 */
export function readDocs(
  { page, section, search }: Record<string, unknown>,
  packagePages: readonly PackagePage[] = [],
): ToolResult {
  const pages: Pages = new Map([
    ...easelPages,
    ...packagePages.map(({ name, text }) => [name, text] as const),
  ]);
  const name = typeof page === 'string' ? nameOf(pages, page) : null;
  if (page !== undefined && name === null) {
    return { text: `There is no such page. Pages: ${[...pages.keys()].join(', ')}`, isError: true };
  }
  if (typeof search === 'string' && search.trim() !== '') return find(pages, name, search.trim());
  if (name === null) {
    if (packagePages.length === 0) return { text: listPages(pages, easelPages.keys()) };
    const names = packagePages.map((page) => page.name);
    return {
      text: `${listPages(pages, easelPages.keys())}\n\nOf packages, written by their authors:\n${linesOf(pages, names)}`,
    };
  }

  const sections = sectionsOf(pages, name);
  if (typeof section === 'string' && section !== '') {
    const text = readSection(sections, section);
    if (text !== null) return { text: cut(text) };
    return {
      text: `There is no section "${section}". Sections:\n${contents(sections)}`,
      isError: true,
    };
  }
  const text = pages.get(name)!;
  if (text.length <= MAX_LENGTH) return { text };
  const intro = cut(sections[0]?.text ?? '');
  return {
    text: `${intro}\n\nThis page is long. Read a part of it with "section":\n${contents(sections)}`,
  };
}

/**
 * `docs/scripts.md#tags` and the like are how pages link to each other, and `inventory/guide` is one
 * of a package. Null if there is no such page.
 */
function nameOf(pages: Pages, page: string): string | null {
  const path = page.replace(/#.*$/, '').replace(/\.md$/, '');
  const packaged = path.replace(/^([^/]+)\/docs\//, '$1/');
  if (pages.has(packaged)) return packaged;
  // Not a page of Easel in place of one that a package does not have.
  const start = path.slice(0, path.indexOf('/') + 1);
  if (start && [...pages.keys()].some((name) => name.startsWith(start))) return null;
  const name = path.replace(/^.*\//, '');
  return pages.has(name) ? name : null;
}

function listPages(pages: Pages, names: Iterable<string>): string {
  return `Pages, with their sections:\n${linesOf(pages, names)}`;
}

function linesOf(pages: Pages, names: Iterable<string>): string {
  const lines = [...names].map((name) => {
    const title = /^# (.+)$/m.exec(pages.get(name)!)?.[1] ?? name;
    return `- ${name}: ${title}. ${sectionsOf(pages, name)
      .filter(({ level }) => level === 2)
      .map((section) => section.title)
      .join(', ')}`;
  });
  return lines.join('\n');
}

function sectionsOf(pages: Pages, page: string): Section[] {
  const sections: Section[] = [];
  let isCode = false;
  for (const line of pages.get(page)!.split('\n')) {
    if (line.startsWith('```')) isCode = !isCode;
    const heading = isCode ? null : /^(#+) (.+)$/.exec(line);
    if (heading) {
      const title = heading[2]!.replaceAll('`', '');
      sections.push({ page, title, level: heading[1]!.length, text: line });
    } else if (sections.length > 0) sections.at(-1)!.text += `\n${line}`;
    // Packages have pages that start without a heading.
    else sections.push({ page, title: page, level: 1, text: line });
  }
  return sections;
}

/** A section with those below it. Links give its name in lower case with dashes. */
function readSection(sections: readonly Section[], name: string): string | null {
  const simple = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const start = sections.findIndex(({ title }) => simple(title) === simple(name));
  if (start < 0) return null;
  const after = sections.findIndex((s, i) => i > start && s.level <= sections[start]!.level);
  const all = sections.slice(start, after < 0 ? undefined : after);
  return all.map(({ text }) => text).join('\n');
}

function find(pages: Pages, page: string | null, search: string): ToolResult {
  const wanted = search.toLowerCase();
  const found = (page === null ? [...pages.keys()] : [page])
    .flatMap((name) => sectionsOf(pages, name))
    .filter(({ text }) => text.toLowerCase().includes(wanted));
  if (found.length === 0) return { text: `Nothing in the docs has "${search}" in it.` };
  // Those that are about it come first.
  const isAbout = ({ title }: Section): number => Number(title.toLowerCase().includes(wanted));
  found.sort((a, b) => isAbout(b) - isAbout(a));
  let text = '';
  const left: string[] = [];
  for (const section of found) {
    const next = `<!-- ${section.page} -->\n${section.text.trim()}\n\n`;
    if (text === '' || text.length + next.length <= MAX_LENGTH) text += next;
    else left.push(`${section.page}: ${section.title}`);
  }
  if (left.length > 0) text += `Also in these sections:\n${left.join('\n')}`;
  return { text: cut(text) };
}

function contents(sections: readonly Section[]): string {
  return sections
    .slice(1)
    .map(({ title, level }) => `${'  '.repeat(Math.max(0, level - 2))}- ${title}`)
    .join('\n');
}

function cut(text: string): string {
  return text.length > MAX_LENGTH * 1.5 ? `${text.slice(0, MAX_LENGTH * 1.5)}…` : text;
}
