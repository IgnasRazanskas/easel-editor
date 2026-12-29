/*
 * Releases Easel: `npm run release`.
 *
 * It tests Easel on our own computers, see release-tests.mjs. Then it names the version, writes the
 * changelog from the commits since the last release into a tag, and pushes that as a candidate, such
 * as candidate/v0.2.0. It starts .github/workflows/release.yml, which runs CI and builds the editor.
 * Only if all of that passes, it makes the tag v0.2.0 and adds the editor to the releases on GitHub, where Easel itself reads the changelogs, see src/main/updates.ts.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { changesOf, nextVersion, releaseNotes, websiteOf } from './release-notes.mjs';
import { runReleaseTests } from './release-tests.mjs';

const BRANCH = 'master';
const USAGE = `Usage: npm run release -- [major | minor | patch | <version>] [options]

Without a version, features make it a minor release, and only fixes a patch.
--dry-run     Only shows the changelog. The working folder can have changes then.
--skip-linux  Tests only on this computer.
--skip-tests  Tests only on GitHub.`;

const root = join(import.meta.dirname, '..');

/** Runs Git and returns what it prints. */
function git(args, input) {
  const options = { cwd: root, encoding: 'utf8', input, maxBuffer: 64_000_000 };
  return execFileSync('git', args, { ...options, stdio: ['pipe', 'pipe', 'inherit'] }).trim();
}

/** Stops if this is not the newest version of the main branch, with everything committed. */
function checkReady() {
  const branch = git(['branch', '--show-current']);
  if (branch !== BRANCH) throw new Error(`Releases are made from ${BRANCH}, not from ${branch}.`);
  if (git(['status', '--porcelain', '--untracked-files=no'])) {
    throw new Error('Commit or stash your changes first.');
  }
  // Without the candidates: Git fails if one that it has was replaced.
  git(['fetch', '--quiet', '--no-tags', 'origin', 'refs/tags/v*:refs/tags/v*']);
  git(['fetch', '--quiet', '--no-tags', 'origin', BRANCH]);
  if (git(['rev-list', '--count', 'HEAD..FETCH_HEAD']) !== '0') {
    throw new Error(`origin/${BRANCH} has commits that are not here. Pull them first.`);
  }
}

/** The computer with Linux to test on. It is only in the settings of this copy of the repository. */
function linuxComputer() {
  try {
    return git(['config', '--get', 'easel.linux']);
  } catch {
    return null;
  }
}

/** The version of the last release that is in this branch, or null before the first one. */
function lastVersion() {
  const tags = git(['tag', '--merged', 'HEAD', '--sort=-version:refname', '--list', 'v*']);
  return (
    tags
      .split('\n')
      .find((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
      ?.slice(1) ?? null
  );
}

/** The commits since a version, the newest first. */
function commitsSince(version) {
  const format = '--format=%H%x1f%s%x1f%b%x1e';
  const records = git(['log', '--no-merges', format, `v${version}..HEAD`]).split('\x1e');
  return records.slice(0, -1).map((record) => {
    const [hash, subject, body] = record.trim().split('\x1f');
    return { hash, subject, body };
  });
}

/** Writes the version where npm keeps it. */
function saveVersion(version) {
  for (const name of ['package.json', 'package-lock.json']) {
    const file = join(root, name);
    const data = JSON.parse(readFileSync(file, 'utf8'));
    data.version = version;
    if (data.packages) data.packages[''].version = version;
    writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  }
}

async function confirm(question) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await terminal.question(`${question} (y/N) `)).trim());
  } finally {
    terminal.close();
  }
}

async function release() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      'dry-run': { type: 'boolean' },
      'skip-linux': { type: 'boolean' },
      'skip-tests': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || positionals.length > 1) return console.log(USAGE);
  const [wanted] = positionals;
  if (!values['dry-run']) checkReady();

  const current = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  const last = lastVersion();
  const changes = last ? changesOf(commitsSince(last)) : [];
  if (last && changes.length === 0 && !wanted) {
    throw new Error(
      `There are no features or fixes since v${last}. Name a version to release anyway.`,
    );
  }
  // Nothing was released before the first one, so it has the version that is there already.
  const version = last || wanted ? nextVersion(last ?? current, changes, wanted) : current;
  const website = websiteOf(git(['remote', 'get-url', 'origin']));
  const notes = last ? releaseNotes(changes, website) : 'The first release of Easel.';
  const tag = `v${version}`;
  console.log(`\nEasel ${version}${last ? `, after ${last}` : ''}\n\n${notes}\n`);
  if (values['dry-run']) return;

  if (!values['skip-tests']) {
    const linux = values['skip-linux'] ? null : linuxComputer();
    console.log(
      `Testing here${linux ? ' and on Linux' : ''} first. Easel opens windows: leave them.\n`,
    );
    const tested = git(['rev-parse', 'HEAD']);
    await runReleaseTests(linux);
    console.log(`\nAll tests passed. Easel ${version} is ready.\n`);
    checkReady(); // It took a while.
    if (git(['rev-parse', 'HEAD']) !== tested)
      throw new Error('There are new commits. Start again.');
  }
  if (!(await confirm(`Push ${BRANCH}, and release ${tag} if CI passes?`))) {
    return console.log('Nothing was changed.');
  }
  if (version !== current) {
    saveVersion(version);
    git(['commit', '--quiet', '-m', `chore(release): ${tag}`, 'package.json', 'package-lock.json']);
  }
  // As it is: Git would take the headings for comments.
  git(
    ['tag', '--annotate', '--cleanup=verbatim', '--file=-', tag],
    `Easel ${version}\n\n${notes}\n`,
  );
  try {
    // The plus replaces a candidate that failed.
    const candidate = `+refs/tags/${tag}:refs/tags/candidate/${tag}`;
    git(['push', '--atomic', 'origin', BRANCH, candidate]);
  } catch {
    throw new Error(`${tag} could not be pushed. Run this again to retry.`);
  } finally {
    // It is not released yet. The tag comes back from GitHub once it is.
    git(['tag', '--delete', tag]);
  }
  console.log(`Pushed ${tag} as a candidate. It is released once CI and all builds pass.`);
  if (website) console.log(`Progress: ${website}/actions\nReleases: ${website}/releases`);
}

release().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
