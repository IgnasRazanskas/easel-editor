// Makes a desktop app for Windows of a game that is built: a copy of the Electron that Easel itself runs
// in, with the name, version and icon of the game, and what packages add for such apps.
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';
import type { AppPart } from '../../shared/build';
import { fileNameOf, toPackageName } from '../projects/project-info';
import mainSource from './app/main.js?raw';
import preloadSource from './app/preload.js?raw';

/** What makes the app one of this game. */
export interface AppDetails {
  name: string;
  /** The program that the app becomes a copy of, with the files of Electron next to it. */
  electron: string;
  /** An `.ico` file. Without it, Windows shows its picture for any program. */
  icon?: Uint8Array | undefined;
  /** Size of the window at first. */
  width: number;
  height: number;
}

/** What a package adds. */
export interface AppAddition extends AppPart {
  /** The package, a slash and its name for the step. */
  key: string;
  /** What to call it in messages. */
  name: string;
  /** The folder with its files. */
  folder: string;
}

/** Where the marker of a build is in an app, out of the way of players. */
export const APP_MARKER_FOLDER = 'resources';

/** The files of Electron that every app needs. Others next to it are of Easel. */
const ELECTRON_FILE = /^LICENSE|\.(?:dll|pak|bin|dat|json)$/;
const EN_US = 1033;
const UTF16 = 1200;
/** What Windows calls the images of icons, the lists of them, and the name and version. */
const REPLACED_TYPES: readonly unknown[] = [3, 14, 16];
/** Electron takes the icon of its windows from this one. */
const ICON_ID = 1;

/**
 * Puts a desktop app into an empty folder.
 * @param game The folder with the web build.
 */
export async function writeDesktopApp(
  folder: string,
  app: AppDetails,
  version: string,
  game: string,
  additions: readonly AppAddition[],
): Promise<void> {
  const inside = join(folder, 'resources', 'app');
  await mkdir(inside, { recursive: true });
  const programs: { key: string; program: string; args: string[] }[] = [];
  for (const { key, name, folder, program, args } of additions) {
    if (program !== null) {
      const file = `${program}.exe`;
      if (!existsSync(join(folder, file))) throw new Error(`${name} made no ${file}.`);
      programs.push({ key, program: file, args });
    }
    await cp(folder, join(inside, 'programs', key), { recursive: true });
  }
  const { name, width, height } = app;
  const fileName = fileNameOf(name);
  const manifest = {
    // Electron names the folder with saved games after it.
    ...{ name: toPackageName(name), productName: fileName, version, main: 'main.js' },
    easel: { title: name, width, height, programs },
  };
  await writeFile(join(inside, 'package.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  await writeFile(join(inside, 'main.js'), mainSource, 'utf8');
  await writeFile(join(inside, 'preload.js'), preloadSource, 'utf8');
  await cp(game, join(inside, 'game'), { recursive: true });

  const source = dirname(app.electron);
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const { name } = entry;
    if (entry.isDirectory() ? name !== 'locales' : !ELECTRON_FILE.test(name)) continue;
    await cp(join(source, name), join(folder, name), { recursive: true });
  }
  const file = `${fileName}.exe`;
  const program = brand(await readFile(app.electron), app, version, file);
  await writeFile(join(folder, file), program);
}

/** Gives a program the name, version and icon of a game, as Windows shows them. */
export function brand(
  program: Uint8Array,
  { name, icon }: Pick<AppDetails, 'name' | 'icon'>,
  version: string,
  file: string,
): Uint8Array {
  // A signature is only good for the program as it was.
  const executable = NtExecutable.from(program, { ignoreCert: true });
  const resources = NtExecutableResource.from(executable);
  resources.entries = resources.entries.filter(({ type }) => !REPLACED_TYPES.includes(type));
  if (icon) {
    const images = Data.IconFile.from(icon).icons.map(({ data }) => data);
    Resource.IconGroupEntry.replaceIconsForResource(resources.entries, ICON_ID, EN_US, images);
  }
  const about = Resource.VersionInfo.createEmpty();
  // Each part of it has 16 bits there.
  const [major = 0, minor = 0, patch = 0] = version.split('.').map((n) => Math.min(+n, 0xffff));
  about.setFileVersion(major, minor, patch, 0, EN_US);
  about.setProductVersion(major, minor, patch, 0, EN_US);
  about.setStringValues(
    { lang: EN_US, codepage: UTF16 },
    {
      ...{ FileDescription: name, ProductName: name, InternalName: name, OriginalFilename: file },
      ...{ FileVersion: version, ProductVersion: version },
    },
  );
  about.outputToResourceEntries(resources.entries);
  resources.outputResource(executable);
  return new Uint8Array(executable.generate());
}
