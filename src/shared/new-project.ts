/** What the New Project screen offers and what it sends, for the main process and the pages. */

/** What a new project starts with, in the order they are shown. */
export const PROJECT_TEMPLATES = {
  basic: { title: 'Basic', description: 'A cube that turns, with a menu and a HUD' },
  'first-person': {
    title: 'First person',
    description: 'Walk, run and jump in a small level with crates',
  },
  empty: { title: 'Empty', description: 'Only a camera and a light' },
} as const;

export type ProjectTemplate = keyof typeof PROJECT_TEMPLATES;

export function isProjectTemplate(value: unknown): value is ProjectTemplate {
  return typeof value === 'string' && Object.hasOwn(PROJECT_TEMPLATES, value);
}

/** A package on the list of this computer that a new project can start with. */
export interface NewProjectPackage {
  /** The name that code imports it by. */
  name: string;
  title: string;
  description?: string;
}

/** What the screen shows when it opens. */
export interface NewProjectState {
  /** A name that is free in the folder. */
  name: string;
  /** Where the last new project was made, in which the folder of this one is made. */
  folder: string;
  /** The version of Easel, and that of the PlayCanvas in it. */
  easel: string;
  engine: string;
  /** A released Easel that is newer than this one, with the page to download it from. */
  newer: { version: string; downloads: string } | null;
  packages: NewProjectPackage[];
}

export interface NewProjectRequest {
  /** The name of the project and of its folder. */
  name: string;
  /** The folder to make that in. */
  folder: string;
  template: ProjectTemplate;
  /** Names of packages to add. */
  packages: string[];
}

/** Where a project with a name would be, and why it cannot be there, if so. */
export interface NewProjectPlace {
  path: string;
  problem: string | null;
}
