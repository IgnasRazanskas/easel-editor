import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import type { CatalogPackage, PackageChange, PackageChangeResult } from '../../shared/packages';
import { changePackage, isPackageChange, type PackageHost } from '../package-actions';
import { packageCatalog } from './package-catalog';
import type { Question } from './package-question';
import { importFolder, removePackage } from './packages';
import { packageManifest, type PackageLink } from './template/easel-packages.mjs';

/** A computer with projects, whose Git reads repositories of the test instead of a site. */
export class TestComputer {
  readonly root = mkdtempSync(join(realpathSync(tmpdir()), 'easel-packages-'));
  /** The project that is open. */
  readonly game = this.project('game');
  readonly trashed: string[] = [];
  readonly questions: Question[] = [];
  /** The button that the user presses, if they are asked something. */
  answer = 0;
  /** The folder that the user chooses. */
  chosenFolder: string | null = null;

  constructor() {
    vi.stubEnv('EASEL_USER_DATA_DIR', join(this.root, 'user'));
    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    const remotes = pathToFileURL(join(this.root, 'remotes')).href;
    vi.stubEnv('GIT_CONFIG_KEY_0', `url.${remotes}/.insteadOf`);
    vi.stubEnv('GIT_CONFIG_VALUE_0', 'https://packages.test/');
  }

  project(name: string): string {
    const folder = join(this.root, name);
    mkdirSync(folder);
    return folder;
  }

  host(project = this.game): PackageHost {
    return {
      root: project,
      projects: () => [project],
      chooseFolder: () => Promise.resolve(this.chosenFolder),
      askAboutEditor: () => Promise.reject(new Error('Nobody asked')),
      ask: (question) => {
        this.questions.push(question);
        return Promise.resolve(this.answer);
      },
      trash: (path) => {
        this.trashed.push(path);
        renameSync(path, join(this.root, `trash-${this.trashed.length}`));
        return Promise.resolve();
      },
    };
  }

  change(request: PackageChange, project = this.game): Promise<PackageChangeResult | null> {
    expect(isPackageChange(request)).toBe(true);
    return changePackage(request, this.host(project));
  }

  async item(name: string, project = this.game): Promise<CatalogPackage> {
    return (await packageCatalog(project)).find((item) => item.name === name)!;
  }

  links(project = this.game): Record<string, PackageLink> {
    const text = readFileSync(join(project, packageManifest), 'utf8');
    return (JSON.parse(text) as { packages: Record<string, PackageLink> }).packages;
  }

  writeLinks(packages: Record<string, unknown>, project = this.game): void {
    write(project, { [packageManifest]: JSON.stringify({ version: 1, packages }) });
  }

  /** The code of a package as a project gets it. */
  async code(name: string, project = this.game): Promise<string> {
    return readFileSync(join((await this.item(name, project)).folder!, 'index.js'), 'utf8');
  }
}

/** A repository at `https://packages.test/<name>`. */
export class TestRepository {
  readonly url: string;
  readonly folder: string;

  constructor(computer: TestComputer, name: string) {
    this.url = `https://packages.test/${name}`;
    this.folder = join(computer.root, 'remotes', name);
    mkdirSync(this.folder, { recursive: true });
    this.git('init', '--quiet', '--initial-branch=main');
    // Like the large sites do.
    this.git('config', 'uploadpack.allowFilter', 'true');
    this.git('config', 'uploadpack.allowAnySHA1InWant', 'true');
  }

  git(...args: string[]): string {
    const config = [
      'user.name=Test',
      'user.email=test@example.com',
      'commit.gpgsign=false',
      'core.autocrlf=false',
    ];
    const options = ['-C', this.folder, ...config.flatMap((setting) => ['-c', setting])];
    return execFileSync('git', [...options, ...args], { encoding: 'utf8' }).trim();
  }

  /**
   * Changes files of the repository. A tag with a message is one with its own date.
   * @returns The commit.
   */
  publish(files: Record<string, string>, tag?: string): string {
    write(this.folder, files);
    this.git('add', '.');
    this.git('commit', '--quiet', '-m', tag ?? 'Change');
    if (tag) this.git('tag', '--no-sign', '-m', tag, tag);
    return this.git('rev-parse', 'HEAD');
  }

  /** Publishes a package with little more than its version. */
  release(version: string, info: Record<string, unknown> = {}): string {
    const name = this.url.split('/').pop();
    return this.publish(
      {
        'package.json': JSON.stringify({ name, version, ...info }),
        'index.js': `export const version = '${version}';`,
      },
      `v${version}`,
    );
  }
}

export function write(folder: string, files: Record<string, string>): void {
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), contents);
  }
}

const refuse = (): Promise<never> => Promise.reject(new Error('Nobody asked'));

/** Links a folder of this computer to a project, for which nobody has to be asked. */
export function link(root: string, name: string): Promise<string | undefined> {
  return importFolder(root, name, { ask: refuse, trash: refuse });
}

export function unlink(root: string, name: string): Promise<void> {
  return removePackage(root, name, { ask: refuse, trash: refuse });
}

/** Gives each test of a file a computer of its own. */
export function useTestComputer(): () => TestComputer {
  // Each step starts Git a few times, which is slow on some computers.
  vi.setConfig({ testTimeout: 60_000 });
  let computer: TestComputer;
  beforeEach(() => {
    computer = new TestComputer();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(computer.root, { recursive: true, force: true, maxRetries: 5 });
  });
  return () => computer;
}
