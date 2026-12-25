/*
 * What the console of play windows and the Console panel of the editor share about stacks: where in
 * the project a message comes from. Vite serves this file to the window, see `play-server.ts`.
 */

/** Longer names of functions do not push the places of the others to the right. */
const MAX_NAME_WIDTH = 40;

/** Such as `src/scripts/door.ts:12:5`, but not in a longer path, which is from somewhere else. */
const PLACE =
  /(?<![\w/\\.:-])((?:src|public)\/[^\s():"'“”][^():"\n]*?\.(?:[cm]?[jt]s|vue)):([1-9]\d*):([1-9]\d*)(?!\d)/g;

/** The places in scripts of the project that a text names, such as the error of a program. */
export function placesIn(text) {
  return [...text.matchAll(PLACE)].map(([, path, line, column]) => {
    return { path, line: Number(line), column: Number(column), name: '' };
  });
}

/** Whether two stacks go through the same places. */
export function isSameStack(a, b) {
  return (
    a.length === b.length &&
    a.every(({ path, line, column }, i) => {
      const other = b[i];
      return path === other.path && line === other.line && column === other.column;
    })
  );
}

/**
 * Splits what a message shows into plain text and links. The places that are in its text already,
 * as in that of an error, are links there. The others are listed one per line, to show below it.
 */
export function linkStack(text, stack) {
  const frames = new Map(stack.map((frame) => [`${placeOf(frame)}:${frame.column}`, frame]));
  if (frames.size === 0) return { text: [text], rest: [] };
  const names = [...frames.keys()].map((name) => name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'));
  // Whole places only: not `a.ts:1:2` in `data.ts:1:2` or `a.ts:1:23`.
  const parts = text.split(new RegExp(`(?<![\\w/.-])(${names.join('|')})(?!\\d)`));
  const found = new Set(parts.filter((_, i) => i % 2 === 1));
  const others = [...frames].filter(([name]) => !found.has(name)).map(([, frame]) => frame);
  const width = Math.min(MAX_NAME_WIDTH, Math.max(0, ...others.map(({ name }) => name.length)));
  return {
    text: parts
      .map((part, i) => (i % 2 === 1 ? { text: part, frame: frames.get(part) } : part))
      .filter((part) => part !== ''),
    rest: others.flatMap((frame, i) => {
      const start = (i > 0 ? '\n' : '') + (width > 0 ? `${frame.name.padEnd(width)}  ` : '');
      return [...(start ? [start] : []), { text: placeOf(frame), frame }];
    }),
  };
}

function placeOf({ path, line }) {
  return `${path}:${line}`;
}
