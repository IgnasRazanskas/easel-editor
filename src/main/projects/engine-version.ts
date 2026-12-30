import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import manifest from '../../../package.json';
import { compareVersions } from '../../shared/packages';
import { asRecord } from '../../shared/records';
import { findProgram, windowsCommandLine } from '../code-editor';
import { killTree } from '../kill-tree';
import { readJson } from './json-file';
import type { Question } from './package-question';

const ENGINE = 'playcanvas';

/** The one version of PlayCanvas that this Easel is made for. Its `package.json` names it exactly. */
export const ENGINE_VERSION = manifest.dependencies.playcanvas;

const TIMEOUT_MS = 5 * 60_000;

/** How each package manager installs an exact version, by the files that tell it is used. */
const MANAGERS = [
  { files: ['pnpm-lock.yaml'], name: 'pnpm', args: ['add', '--save-exact'] },
  { files: ['yarn.lock'], name: 'yarn', args: ['add', '--exact'] },
  { files: ['bun.lock', 'bun.lockb'], name: 'bun', args: ['add', '--exact'] },
  { files: ['package-lock.json'], name: 'npm', args: ['install', '--save-exact'] },
] as const;

/**
 * The version of PlayCanvas that is installed for a project, if it is not that of Easel. Null if
 * it is, if none is installed, so that Play and builds use Easel's, or if the project has an engine
 * of its own choice, such as a folder or a fork.
 */
export function otherEngine(root: string): string | null {
  const { dependencies, devDependencies } = asRecord(readJson(join(root, 'package.json')));
  const wanted = asRecord(dependencies)[ENGINE] ?? asRecord(devDependencies)[ENGINE];
  if (typeof wanted === 'string' && /[:/]/.test(wanted)) return null;
  const folder = findAbove(root, [`node_modules/${ENGINE}/package.json`]);
  if (!folder) return null;
  const { version } = asRecord(readJson(join(folder, `node_modules/${ENGINE}/package.json`)));
  return typeof version === 'string' && version !== ENGINE_VERSION ? version : null;
}

/** Asks whether to install the PlayCanvas of Easel in a project. The first button does. */
export function questionAboutEngine(name: string, installed: string): Question {
  const isOlder = compareVersions(installed, ENGINE_VERSION) < 0;
  return {
    message: `“${name}” uses another PlayCanvas than Easel`,
    detail:
      `The project has PlayCanvas ${installed} installed, and this Easel uses ${ENGINE_VERSION}. ` +
      'The game can look or behave differently than in the Scene view, or not start.\n\n' +
      `${isOlder ? 'Updating' : 'Changing it'} installs PlayCanvas ${ENGINE_VERSION} in the ` +
      'project, which can take a minute.',
    buttons: [isOlder ? 'Update' : `Use ${ENGINE_VERSION}`, 'Not Now'],
  };
}

/** What installs the PlayCanvas of Easel in a project, with the package manager it uses. */
export function engineCommand(root: string): { name: string; args: string[] } {
  const folder = findAbove(
    root,
    MANAGERS.flatMap(({ files }) => files),
  );
  const isUsed = ({ files }: (typeof MANAGERS)[number]): boolean =>
    folder !== null && files.some((file) => existsSync(join(folder, file)));
  const { name, args } = MANAGERS.find(isUsed) ?? MANAGERS[3];
  return { name, args: [...args, `${ENGINE}@${ENGINE_VERSION}`] };
}

/** Installs the PlayCanvas of Easel in a project. Throws with a message for the user. */
export async function installEngine(root: string): Promise<void> {
  const { name, args } = engineCommand(root);
  const byHand = `To do it yourself, run this in the folder of the project:\n${name} ${args.join(' ')}`;
  const program = findProgram(name);
  if (!program) throw new Error(`${name} was not found on this computer.\n\n${byHand}`);
  const problem = await run(program, args, root);
  if (problem !== null) throw new Error(`${problem}\n\n${byHand}`);
  const other = otherEngine(root);
  if (other) throw new Error(`The project still has PlayCanvas ${other}.\n\n${byHand}`);
}

/** Resolves to what went wrong, or null. */
function run(program: string, args: readonly string[], cwd: string): Promise<string | null> {
  return new Promise((resolve) => {
    const isWindows = process.platform === 'win32';
    const options = { cwd, windowsHide: true, detached: !isWindows };
    // The package managers are scripts on Windows, which only a shell can run.
    const child = isWindows
      ? spawn(windowsCommandLine(program, args), { ...options, shell: true })
      : spawn(program, args, options);
    let output = '';
    const keep = (text: string): void => {
      output = (output + text).slice(-2000);
    };
    child.stdout.setEncoding('utf8').on('data', keep);
    child.stderr.setEncoding('utf8').on('data', keep);
    child.stdin.on('error', () => undefined);
    child.stdin.end(); // so that nothing waits for an answer
    const timer = setTimeout(() => {
      killTree(child, 'SIGKILL');
      resolve('It took too long.');
    }, TIMEOUT_MS);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve(error.message);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? null : output.trim() || `It stopped with the code ${code}.`);
    });
  });
}

/** The nearest folder that has one of the files, from this one up. */
function findAbove(folder: string, files: readonly string[]): string | null {
  if (files.some((file) => existsSync(join(folder, file)))) return folder;
  const parent = dirname(folder);
  return parent === folder ? null : findAbove(parent, files);
}
