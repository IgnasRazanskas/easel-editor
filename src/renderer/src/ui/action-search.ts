import type { Action } from './actions';

/** Other words that people use for what Easel calls something else. */
const SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  box: ['cube'],
  chatgpt: ['ai'],
  claude: ['ai'],
  clone: ['duplicate'],
  export: ['build'],
  git: ['version'],
  log: ['console'],
  logs: ['console'],
  options: ['settings'],
  preferences: ['settings'],
  publish: ['build'],
  remove: ['delete'],
  run: ['play'],
  start: ['play'],
  test: ['play'],
};

/** Results much worse than the best one are only similar by chance. */
const WORST_SHARE = 0.4;

/** The words of a text, in lower case and without punctuation. */
function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * How many letters have to be added, left out, replaced or swapped with the next one to turn `a`
 * into `b`.
 */
function typosBetween(a: string, b: string): number {
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const isSame = a[i - 1] === b[j - 1];
      let least = Math.min(
        rows[i - 1]![j]! + 1,
        row[j - 1]! + 1,
        rows[i - 1]![j - 1]! + (isSame ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        least = Math.min(least, rows[i - 2]![j - 2]! + 1);
      }
      row.push(least);
    }
    rows.push(row);
  }
  return rows[a.length]![b.length]!;
}

/** Whether the letters are in the word in this order, starting with the same one. */
function isAbbreviation(short: string, word: string): boolean {
  if (short[0] !== word[0]) return false;
  let at = 0;
  for (const letter of word) if (letter === short[at]) at++;
  return at === short.length;
}

/** How well a typed word fits one of an action, from 0 for not at all to 100. */
function scoreWord(typed: string, word: string): number {
  if (word === typed) return 100;
  if (word.startsWith(typed)) return 80 + (10 * typed.length) / word.length;
  if (typed.length >= 2 && word.includes(typed)) return 55;
  // Short words are too similar to each other to guess what was meant.
  const allowed = typed.length >= 8 ? 2 : typed.length >= 4 ? 1 : 0;
  if (allowed > 0) {
    // The word may not be typed to its end yet.
    const typos = Math.min(
      typosBetween(typed, word),
      typosBetween(typed, word.slice(0, typed.length)),
    );
    if (typos <= allowed) return 50 - 10 * typos;
  }
  const isShort = typed.length >= 3 && isAbbreviation(typed, word);
  return isShort ? 20 + (10 * typed.length) / word.length : 0;
}

function bestScore(typed: string, words: readonly string[]): number {
  return words.reduce((best, word) => Math.max(best, scoreWord(typed, word)), 0);
}

/** How well an action fits what was typed. 0 if one of the words does not fit, unless `isLoose`. */
function scoreAction(action: Action, typed: readonly string[], isLoose: boolean): number {
  const label = wordsOf(action.label);
  const path = action.path.flatMap(wordsOf);
  const about = wordsOf(action.about ?? '');
  const scores = typed.map((word) => {
    const others = SYNONYMS[word] ?? [];
    return Math.max(
      bestScore(word, label),
      0.6 * bestScore(word, path),
      // It is a whole sentence, in which nearly everything is similar to some word.
      0.4 * (about.some((other) => other.startsWith(word)) ? 100 : 0),
      others.some((other) => label.includes(other)) ? 60 : 0,
      others.some((other) => path.includes(other)) ? 30 : 0,
    );
  });
  const text = typed.join(' ');
  const name = label.join(' ');
  // The first letters of the words, such as "np" for New Project.
  const initials = [...path, ...label].map((word) => word[0]).join('');
  const isInitials = text.length >= 2 && !text.includes(' ') && initials.endsWith(text);
  if (isInitials) scores[0] = Math.max(scores[0]!, 60);
  if (scores.every((score) => score === 0)) return 0;
  if (!isLoose && scores.includes(0)) return 0;

  let score = scores.reduce((sum, each) => sum + each, 0) / typed.length;
  if (name === text) score += 40;
  else if (name.startsWith(text)) score += 20;
  // Of names that fit as well, the one with the fewest other words is meant.
  score += (10 * Math.min(typed.length, label.length)) / Math.max(typed.length, label.length, 1);
  return action.disabled ? score * 0.7 : score;
}

/**
 * The actions that what was typed can mean, the most likely first. Words can be in any order, cut
 * short, or have a typo. Without a word, these are all actions.
 * @param isRecent Whether an action was used lately. Those go first among similar ones.
 */
export function searchActions(
  actions: readonly Action[],
  search: string,
  isRecent: (action: Action) => boolean = () => false,
): Action[] {
  const typed = wordsOf(search);
  if (typed.length === 0) return search.trim() === '' ? [...actions] : [];
  const find = (isLoose: boolean): { action: Action; score: number }[] =>
    actions.flatMap((action) => {
      const score = scoreAction(action, typed, isLoose);
      return score > 0 ? [{ action, score: score + (isRecent(action) ? 8 : 0) }] : [];
    });
  const strict = find(false);
  const found = strict.length > 0 ? strict : find(true);
  found.sort((a, b) => b.score - a.score);
  const worst = (found[0]?.score ?? 0) * WORST_SHARE;
  return found.filter(({ score }) => score >= worst).map(({ action }) => action);
}
