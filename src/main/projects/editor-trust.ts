import { dirname, join } from 'node:path';
import {
  PACKAGE_USES,
  type LocalPackage,
  type PackageEditorCode,
  type PackageUse,
} from '../../shared/packages';
import { asRecord } from '../../shared/records';
import { readJson, writeJson } from './json-file';
import { findOnline, isDownload } from './online-packages';
import { registryFile } from './template/easel-packages.mjs';

/** What says where a package comes from. */
type Origin = Pick<LocalPackage, 'name' | 'url'>;

/**
 * Which packages the user lets run code in the editor, on this computer. That code can do all that
 * Easel can, so a project cannot decide it: it can come from anyone.
 */
export function trustFile(): string {
  return join(dirname(registryFile()), 'editor-packages.json');
}

/**
 * Where a package comes from: a repository, or a folder that the user chose.
 * @param folder Its real path.
 */
export function packageSource({ name, url }: Origin, folder: string): string {
  if (url !== undefined) return url; // the commit was checked when it was downloaded
  const online = findOnline(name);
  return online?.downloaded && isDownload(folder) ? online.url : folder;
}

/**
 * Whether the code of a package may run. Null if the user did not decide yet, or did for a package
 * of the same name from elsewhere.
 * @param folder Its real path.
 */
export function editorAllowed(item: Origin, folder: string): boolean | null {
  return givenAnswer(item, folder, true)?.allowed ?? null;
}

/**
 * What the user decided about a package.
 * @param uses What it wants to do now, which can be more than what they were asked about.
 * @param hasCode Whether it has code for the editor now.
 */
export function editorPermission(
  item: Origin,
  folder: string,
  uses: readonly PackageUse[],
  hasCode: boolean,
): Omit<PackageEditorCode, 'version'> {
  const given = givenAnswer(item, folder, hasCode);
  const can = given?.allowed ? uses.filter((use) => given.can.includes(use)) : [];
  const isNew = (use: PackageUse): boolean => !can.includes(use) && !given?.refused.includes(use);
  return {
    allowed: given?.allowed ?? null,
    ...(uses.length > 0 ? { uses: [...uses] } : {}),
    ...(can.length > 0 ? { can } : {}),
    // What was not allowed to run at all is left alone, whatever else it wants.
    ...(given?.allowed && uses.some(isNew) ? { asks: true as const } : {}),
  };
}

/**
 * Remembers an answer. One about more than what was allowed before leaves that as it is.
 * @param uses What the user was asked about, besides letting it run.
 * @param hasCode Whether the user was asked about letting it run.
 */
export function setEditorAllowed(
  item: Origin,
  folder: string,
  allowed: boolean,
  uses: readonly PackageUse[],
  hasCode: boolean,
): void {
  const {
    allowed: isOn = false,
    code = false,
    can = [],
  } = givenAnswer(item, folder, hasCode) ?? {};
  if (allowed) answer(item, folder, { allowed, code: hasCode, can: [...uses], refused: [] });
  else if (!isOn) answer(item, folder, { allowed, code: false, can: [], refused: [] });
  else {
    const refused = uses.filter((use) => !can.includes(use));
    answer(item, folder, { allowed: true, code, can, refused });
  }
}

/** Lets code run that Easel itself wrote to a package, which goes on with what it can already. */
export function allowOwnCode(item: Origin, folder: string): void {
  const { can = [], refused = [] } = givenAnswer(item, folder, false) ?? {};
  answer(item, folder, { allowed: true, code: true, can, refused });
}

interface Answer {
  allowed: boolean;
  /** Whether that is also for code, and not only for what the package tells the AI. */
  code: boolean;
  /** What else it can do. */
  can: PackageUse[];
  /** What it wanted too, and did not get. Nobody is asked about that again. */
  refused: PackageUse[];
  off?: boolean;
}

/** @param hasCode True to leave out an answer from before the package had code, which was not asked. */
function givenAnswer(item: Origin, folder: string, hasCode: boolean): Answer | undefined {
  const source = packageSource(item, folder);
  const given = answersFor(item.name).find(([, given]) => given.source === source)?.[1];
  return hasCode && given?.allowed && !given.code ? undefined : given;
}

/** @param next Null to forget the answer. */
function answer(item: Origin, folder: string, next: Answer | null): void {
  const source = packageSource(item, folder);
  const given = answersFor(item.name);
  const known = given.find(([, answer]) => answer.source === source);
  // A project can use a folder of the user while others use the same package from its repository.
  const key = known?.[0] ?? (given.length === 0 ? item.name : `${item.name} ${source}`);
  const answers = readAnswers();
  if (next) {
    const { allowed, code, can, refused, off } = next;
    answers[key] = {
      ...{ source, allowed },
      ...(allowed ? { can: [...(code ? ['editor'] : []), ...can] } : {}),
      ...(refused.length > 0 ? { refused } : {}),
      ...(off ? { off } : {}),
    };
  } else delete answers[key];
  writeAnswers(answers);
}

/**
 * Whether the user turned off all that a package adds to the editor. That is more than not letting it
 * run code: what it describes in files, such as components, is left out too.
 * @param folder Its real path.
 */
export function isTurnedOff(item: Origin, folder: string): boolean {
  const source = packageSource(item, folder);
  return answersFor(item.name).some(([, given]) => given.source === source && given.off === true);
}

/** Leaves out all that a package adds to the editor, until {@link turnOn} or another answer. */
export function turnOff(item: Origin, folder: string): void {
  answer(item, folder, { allowed: false, code: false, can: [], refused: [], off: true });
}

/** For a package without code for the editor, about which there is nothing to ask. */
export function turnOn(item: Origin, folder: string): void {
  answer(item, folder, null);
}

/** Asks again if a package of this name is added later. */
export function forgetEditorAnswer(name: string): void {
  const forgotten = new Set(answersFor(name).map(([key]) => key));
  if (forgotten.size === 0) return;
  const kept = Object.entries(readAnswers()).filter(([key]) => !forgotten.has(key));
  writeAnswers(Object.fromEntries(kept));
}

/** The first answer about a package has its name as the key, others also have the source. */
function answersFor(name: string): [string, Answer & { source: string }][] {
  return Object.entries(readAnswers()).flatMap(([key, value]) => {
    const { source, allowed, can, refused, off } = asRecord(value);
    if (key !== name && !key.startsWith(`${name} `)) return [];
    if (typeof source !== 'string' || typeof allowed !== 'boolean') return [];
    // Without a list, it is an answer from before packages could do more than add to the window.
    const lists = { can: usesIn(can), refused: usesIn(refused) };
    const code = !Array.isArray(can) || can.includes('editor');
    return [[key, { source, allowed, code, ...lists, off: off === true }]];
  });
}

function usesIn(value: unknown): PackageUse[] {
  return Array.isArray(value) ? PACKAGE_USES.filter((use) => value.includes(use)) : [];
}

/** Without a file, or with a damaged one, nothing is allowed. */
function readAnswers(): Record<string, unknown> {
  return asRecord(asRecord(readJson(trustFile()))['packages']);
}

function writeAnswers(packages: Record<string, unknown>): void {
  writeJson(trustFile(), { version: 1, packages });
}
