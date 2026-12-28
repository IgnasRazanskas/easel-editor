import { access } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import type { ProjectInfo, RecentProject } from '../../shared/project';
import { readJson, writeJson } from './json-file';
import { resolveInside } from './paths';

export interface RegisteredProject extends ProjectInfo {
  lastOpened: number;
  /** Scene file to open with the project. */
  lastScene?: string;
}

/**
 * The projects the editor knows, stored as JSON in the user's app data. It is read again for
 * every operation, so there is no state to keep in sync.
 */
export class ProjectRegistry {
  constructor(private readonly file: string) {}

  /** Most recently opened first. */
  list(): RegisteredProject[] {
    const { projects } = (readJson(this.file) ?? {}) as { projects?: unknown };
    const valid = Array.isArray(projects) ? projects.filter(isRegisteredProject) : [];
    return valid.sort((a, b) => b.lastOpened - a.lastOpened);
  }

  /** The list as the launcher shows it, with folders marked that are gone. */
  recent(): Promise<RecentProject[]> {
    const check = async ({ path, name, lastOpened }: RegisteredProject): Promise<RecentProject> => {
      const missing = await access(path).then(
        () => false,
        () => true,
      );
      return { path, name, lastOpened, missing };
    };
    return Promise.all(this.list().map(check));
  }

  find(path: string): RegisteredProject | undefined {
    return this.list().find((p) => isSamePath(p.path, path));
  }

  /** Adds a project, or updates it if it is already listed, as opened just now. */
  add(project: ProjectInfo, now = Date.now()): void {
    const lastScene = this.find(project.path)?.lastScene;
    this.save([
      ...this.without(project.path),
      { ...project, lastOpened: now, ...(lastScene ? { lastScene } : {}) },
    ]);
  }

  /** Forgets a project. Its files are not touched. */
  remove(path: string): void {
    this.save(this.without(path));
  }

  /** Notes that a project is in another folder now. It keeps its place in the list and its last scene. */
  relocate(from: string, { path, name }: ProjectInfo): void {
    const project = this.find(from);
    if (!project) return;
    const { lastOpened, lastScene } = project;
    const inside = lastScene === undefined ? null : resolveInside(resolve(from), lastScene);
    const scene = inside === null ? lastScene : join(path, relative(resolve(from), inside));
    this.save([
      ...this.without(from).filter((p) => !isSamePath(p.path, path)),
      { path, name, lastOpened, ...(scene === undefined ? {} : { lastScene: scene }) },
    ]);
  }

  setLastScene(path: string, lastScene: string): void {
    const project = this.find(path);
    if (project) this.save([...this.without(path), { ...project, lastScene }]);
  }

  private without(path: string): RegisteredProject[] {
    return this.list().filter((p) => !isSamePath(p.path, path));
  }

  private save(projects: RegisteredProject[]): void {
    writeJson(this.file, { version: 1, projects });
  }
}

function isRegisteredProject(value: unknown): value is RegisteredProject {
  if (typeof value !== 'object' || value === null) return false;
  const { path, name, lastOpened } = value as Record<string, unknown>;
  return typeof path === 'string' && typeof name === 'string' && typeof lastOpened === 'number';
}

function isSamePath(a: string, b: string): boolean {
  const [first, second] = [resolve(a), resolve(b)];
  // Windows paths ignore case: `f:\Game` and `F:\game` are the same folder.
  if (process.platform === 'win32') return first.toLowerCase() === second.toLowerCase();
  return first === second;
}
