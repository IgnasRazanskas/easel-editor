import { describe, expect, it } from 'vitest';
import {
  fillScriptTemplate,
  scriptClassName,
  scriptFileName,
  scriptRegisteredName,
  scriptTemplate,
} from './script-template';

describe('scriptFileName', () => {
  it('adds .mjs unless the name already ends like a script', () => {
    expect(scriptFileName('Enemy')).toBe('Enemy.mjs');
    expect(scriptFileName(' Enemy ')).toBe('Enemy.mjs');
    expect(scriptFileName('Enemy.ts')).toBe('Enemy.ts');
    expect(scriptFileName('Enemy.JS')).toBe('Enemy.JS');
    expect(scriptFileName('Enemy.mts')).toBe('Enemy.mts');
    expect(scriptFileName('boss.v2')).toBe('boss.v2.mjs');
    expect(scriptFileName('New Script (1)')).toBe('New Script (1).mjs');
  });
});

describe('scriptClassName', () => {
  it('turns the name of a file into the name of a class', () => {
    expect(scriptClassName('enemy.mjs')).toBe('Enemy');
    expect(scriptClassName('enemy-spawner.mjs')).toBe('EnemySpawner');
    expect(scriptClassName('New Script (1).mjs')).toBe('NewScript1');
    expect(scriptClassName('enemyAI.ts')).toBe('EnemyAI');
    expect(scriptClassName('player_controller.js')).toBe('Player_controller');
  });

  it('keeps the name a valid one, and is null when there is nothing to name it by', () => {
    expect(scriptClassName('2d-mover.mjs')).toBe('Script2dMover');
    expect(scriptClassName('Script.mjs')).toBe('CustomScript');
    expect(scriptClassName('---.mjs')).toBeNull();
    expect(scriptClassName('_.mjs')).toBeNull();
    expect(scriptClassName('.mjs')).toBeNull();
  });
});

describe('fillScriptTemplate', () => {
  it('names the class of the template after the file', () => {
    const text = `import { Bot } from 'bots';
export class NewScript extends Bot {
  static scriptName = 'newScript'; // renewScript stays
}`;
    expect(fillScriptTemplate(text, 'night-guard.ts')).toBe(`import { Bot } from 'bots';
export class NightGuard extends Bot {
  static scriptName = 'nightGuard'; // renewScript stays
}`);
    // It cannot be called like what it extends.
    expect(fillScriptTemplate(text, 'bot.ts')).toContain('class CustomBot extends Bot');
    expect(fillScriptTemplate(text, 'NewScript.ts')).toBe(text);
  });
});

describe('scriptRegisteredName', () => {
  it('starts with a lower-case letter, as Easel does for scripts without a name', () => {
    expect(scriptRegisteredName('EnemySpawner')).toBe('enemySpawner');
    expect(scriptRegisteredName('Script2dMover')).toBe('script2dMover');
  });
});

describe('scriptTemplate', () => {
  it('writes a script with a class, a name, an attribute and the two usual methods', () => {
    const text = scriptTemplate('enemy-spawner.mjs')!;
    expect(text).toContain("import { Script } from 'playcanvas';");
    expect(text).toContain('export class EnemySpawner extends Script {');
    expect(text).toContain("static scriptName = 'enemySpawner';");
    expect(text).toContain('@attribute');
    expect(text).toContain('speed = 1;');
    expect(text).toContain('initialize() {');
    expect(text).toContain('update(dt) {');
  });

  it('is TypeScript for .ts and .mts', () => {
    for (const name of ['boss.ts', 'boss.mts']) {
      const text = scriptTemplate(name)!;
      expect(text).toContain('update(dt: number): void {');
      expect(text).toContain('initialize(): void {');
    }
  });

  it('is nothing for what is not a script, or has no name to give the class', () => {
    expect(scriptTemplate('notes.txt')).toBeNull();
    expect(scriptTemplate('boss')).toBeNull();
    expect(scriptTemplate('---.mjs')).toBeNull();
  });
});
