import { dirname, join } from 'node:path';
import type { LocalPackage } from '../../shared/packages';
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
 * Null if the user did not decide yet, or did for a package of the same name from elsewhere.
 * @param folder Its real path.
 */
export function editorAllowed(item: Origin, folder: string): boolean | null {
  const source = packageSource(item, folder);
  const answer = answersFor(item.name).find(([, given]) => given.source === source);
  return answer?.[1].allowed ?? null;
}

export function setEditorAllowed(item: Origin, folder: string, allowed: boolean): void {
  answer(item, folder, { allowed });
}

interface Answer {
  allowed: boolean;
  off?: boolean;
}

/** @param next Null to forget the answer. */
function answer(item: Origin, folder: string, next: Answer | null): void {
  const source = packageSource(item, folder);
  const given = answersFor(item.name);
  const known = given.find(([, answer]) => answer.source === source);
  // A project can use a folder of the user while others use the same package from its repository.
  const key = known?.[0] ?? (given.length === 0 ? item.name : `${item.name} ${source}`);
  const answers = readAnswers();
  if (next) answers[key] = { source, ...next };
  else delete answers[key];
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
  answer(item, folder, { allowed: false, off: true });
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
    const { source, allowed, off } = asRecord(value);
    if (key !== name && !key.startsWith(`${name} `)) return [];
    if (typeof source !== 'string' || typeof allowed !== 'boolean') return [];
    return [[key, { source, allowed, off: off === true }]];
  });
}

/** Without a file, or with a damaged one, nothing is allowed. */
function readAnswers(): Record<string, unknown> {
  return asRecord(asRecord(readJson(trustFile()))['packages']);
}

function writeAnswers(packages: Record<string, unknown>): void {
  writeJson(trustFile(), { version: 1, packages });
}
