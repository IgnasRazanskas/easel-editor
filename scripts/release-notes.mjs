// What a release says about itself, made from the messages of its commits.

/**
 * @typedef {object} Commit
 * @property {string} hash The whole hash.
 * @property {string} subject The first line of its message.
 * @property {string} [body] The rest of it.
 */

/**
 * @typedef {object} Change
 * @property {string} hash
 * @property {string} type
 * @property {string} scope Empty if it has none.
 * @property {string} summary
 */

/** The kinds of commits that a release lists. Others, such as docs and tests, change nothing. */
const SECTIONS = [
  { type: 'feat', title: 'Features' },
  { type: 'fix', title: 'Fixes' },
];

const SUBJECT = /^([a-z]+)(?:\(([^)]*)\))?!?: +(.+)$/i;
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/**
 * The features and fixes among commits, without those that another one of them took back.
 * @param {readonly Commit[]} commits
 * @returns {Change[]}
 */
export function changesOf(commits) {
  const reverted = new Set();
  // The newest first, because a revert can be reverted too.
  for (const { hash, body = '' } of commits) {
    if (reverted.has(hash)) continue;
    for (const [, target] of body.matchAll(/^This reverts commit ([0-9a-f]{40})\b/gm)) {
      reverted.add(target);
    }
  }
  return commits.flatMap(({ hash, subject }) => {
    const [, type = '', scope = '', summary = ''] = SUBJECT.exec(subject) ?? [];
    const isListed = SECTIONS.some((section) => section.type === type.toLowerCase());
    if (!isListed || reverted.has(hash)) return [];
    return [{ hash, type: type.toLowerCase(), scope, summary }];
  });
}

/**
 * Lists changes as Markdown, numbered through, each with its commit.
 * @param {readonly Change[]} changes
 * @param {string | null} website Where the repository is on the web, for links to the commits.
 */
export function releaseNotes(changes, website) {
  let number = 0;
  const line = ({ hash, scope, summary }) => {
    const short = hash.slice(0, 7);
    const commit = website ? `[${short}](${website}/commit/${hash})` : short;
    return `${++number}. ${scope ? `**${scope}:** ` : ''}${summary} (${commit})`;
  };
  const sections = SECTIONS.flatMap(({ type, title }) => {
    const lines = changes.filter((change) => change.type === type).map(line);
    return lines.length > 0 ? [`## ${title}\n\n${lines.join('\n')}`] : [];
  });
  return sections.join('\n\n') || 'No new features or fixes.';
}

/**
 * The version of the next release.
 * @param {string} current
 * @param {readonly Change[]} changes Features make it a minor version, only fixes a patch.
 * @param {string} [wanted] `major`, `minor`, `patch` or a version, to choose it yourself.
 */
export function nextVersion(current, changes, wanted) {
  const [major, minor, patch] = parseVersion(current);
  const step = wanted ?? (changes.some(({ type }) => type === 'feat') ? 'minor' : 'patch');
  if (step === 'major') return `${major + 1}.0.0`;
  if (step === 'minor') return `${major}.${minor + 1}.0`;
  if (step === 'patch') return `${major}.${minor}.${patch + 1}`;
  const next = parseVersion(step);
  const difference = next[0] - major || next[1] - minor || next[2] - patch;
  if (difference <= 0) throw new Error(`${step} is not newer than ${current}.`);
  return step;
}

function parseVersion(text) {
  const parts = VERSION.exec(text);
  if (!parts) throw new Error(`"${text}" is not major, minor, patch or a version such as 1.2.0.`);
  return parts.slice(1).map(Number);
}

/**
 * The address of a repository on GitHub, or null for one that is elsewhere.
 * @param {string} remote As Git has it, with https or ssh.
 */
export function websiteOf(remote) {
  const path =
    /^(?:https:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git@)github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/;
  const [, name] = path.exec(remote.trim()) ?? [];
  return name ? `https://github.com/${name}` : null;
}
