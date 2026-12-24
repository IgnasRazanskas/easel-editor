import { fitsVersion, type LocalPackage, type PackageNeed } from '../../shared/packages';
import type { PackageNeeds } from './package-needs';
import { dependentsOf, needSentence } from './package-resolver';
import { labelOf, projectStates, unusableReason, type PackageState } from './package-states';
import { gameApi } from './template/easel-packages.mjs';

/** Fills in what the packages of a project need, and what is wrong with that. */
export function describeNeeds(root: string, items: readonly LocalPackage[]): void {
  if (!items.some(({ linked }) => linked)) return;
  const states = projectStates(root);
  const api = gameApi(root);
  for (const item of items) {
    const state = item.linked ? states.find(({ name }) => name === item.name) : undefined;
    if (!state) continue;
    const { needs, auto } = state;
    if (auto) item.auto = true;
    if (needs.api !== undefined) item.api = needs.api;
    if (needs.dependencies.length > 0) item.needs = listNeeds(needs);
    const dependents = dependentsOf(state.name, states).map(({ name }) => name);
    if (dependents.length > 0) item.neededBy = dependents;
    const { problems, canFix } = problemsOf(state, states, api);
    if (problems.length > 0) item.problems = problems;
    if (canFix) item.canFix = true;
  }
}

/**
 * Throws if the files of Easel in a game are too old for one of its packages. Those from before the
 * API had versions do not tell that themselves, and would leave code of the package out of a build.
 */
export function checkPackageApis(root: string): void {
  const api = gameApi(root);
  const state = projectStates(root).find(({ needs }) => (needs.api ?? 1) > api);
  if (!state) return;
  const reason = `${labelOf(state)} needs newer Easel files in this project. The Package Manager can update them.`;
  throw new Error(unusableReason(state) ?? reason);
}

/** For the Package Manager. */
export function listNeeds({ dependencies }: PackageNeeds): PackageNeed[] {
  return dependencies.map(({ name, version, optional }) => ({
    ...{ name, version },
    ...(optional ? { optional } : {}),
  }));
}

/** @returns What is wrong, and whether importing the package again can solve some of it. */
function problemsOf(
  state: PackageState,
  states: readonly PackageState[],
  api: number,
): { problems: string[]; canFix: boolean } {
  const reason = unusableReason(state);
  if (reason !== null) return { problems: [reason], canFix: false };
  const problems: string[] = [];
  let canFix = false;
  if ((state.needs.api ?? 1) > api) {
    problems.push(`${labelOf(state)} needs newer Easel files in this project.`);
    canFix = true;
  }
  for (const need of state.needs.dependencies) {
    const other = states.find(({ name }) => name === need.name);
    if (!other) {
      if (need.optional) continue;
      problems.push(`${needSentence(state, need)} It is not in this project.`);
      canFix = true;
    } else if (!fitsVersion(other.version, need.version)) {
      const has = `This project has ${labelOf(other)}.`;
      problems.push(`${needSentence(state, need, other.title)} ${has}`);
      canFix ||= !other.isFolder;
    }
  }
  return { problems, canFix };
}
