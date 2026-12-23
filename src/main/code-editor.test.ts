import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  codeEditorArguments,
  codeEditorCommand,
  findProgram,
  openInCodeEditor,
  startProgram,
  windowsCommandLine,
} from './code-editor';
import { editorProcessNames, focusEnvironment } from './code-editor-focus';

describe('codeEditorCommand', () => {
  it('is Visual Studio Code unless something else is chosen', () => {
    expect(codeEditorCommand(undefined)).toBe('code');
    expect(codeEditorCommand(null)).toBe('code');
    expect(codeEditorCommand({})).toBe('code');
    expect(codeEditorCommand({ codeEditor: '  ' })).toBe('code');
    expect(codeEditorCommand({ codeEditor: 42 })).toBe('code');
    expect(codeEditorCommand({ codeEditor: 'vscode' })).toBe('code');
  });

  it('knows the names of other editors, whatever their case', () => {
    expect(codeEditorCommand({ codeEditor: 'Cursor' })).toBe('cursor');
    expect(codeEditorCommand({ codeEditor: 'sublime' })).toBe('subl');
    expect(codeEditorCommand({ codeEditor: 'vscodium' })).toBe('codium');
    expect(codeEditorCommand({ codeEditor: 'webstorm' })).toBe('webstorm');
  });

  it('uses any other text as the command, without the quotes around it', () => {
    expect(codeEditorCommand({ codeEditor: 'nvim-qt' })).toBe('nvim-qt');
    expect(codeEditorCommand({ codeEditor: '"C:\\Tools\\My Editor\\edit.exe"' })).toBe(
      'C:\\Tools\\My Editor\\edit.exe',
    );
    expect(codeEditorCommand({ codeEditor: 'constructor' })).toBe('constructor');
  });
});

describe('codeEditorArguments', () => {
  let folder: string;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'easel-editor-args-'));
    mkdirSync(join(folder, 'src'));
    writeFileSync(join(folder, 'src', 'main.js'), '');
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('gives the project, and the file if there is one', () => {
    const file = join(folder, 'src', 'main.js');
    expect(codeEditorArguments('code', folder, file)).toEqual([folder, file]);
    expect(codeEditorArguments('code', folder)).toEqual([folder]);
  });

  it('leaves out what is not a file that exists', () => {
    const place = { line: 3, column: 7 };
    expect(codeEditorArguments('code', folder, folder)).toEqual([folder]);
    expect(codeEditorArguments('code', folder, join(folder, 'src'))).toEqual([folder]);
    expect(codeEditorArguments('code', folder, join(folder, 'gone.js'), place)).toEqual([folder]);
  });

  it('names the place in the file the way each editor knows', () => {
    const file = join(folder, 'src', 'main.js');
    const open = (command: string) =>
      codeEditorArguments(command, folder, file, { line: 3, column: 7 }).slice(1);
    expect(open('code')).toEqual(['--goto', `${file}:3:7`]);
    expect(open('C:\\Apps\\Cursor.EXE')).toEqual(['--goto', `${file}:3:7`]);
    expect(open('subl')).toEqual([`${file}:3:7`]);
    expect(open('webstorm')).toEqual(['--line', '3', '--column', '7', file]);
    expect(open('nvim-qt')).toEqual([file]);
    expect(open('constructor')).toEqual([file]);
  });
});

describe('windowsCommandLine', () => {
  it('puts every part in quotes, so spaces are no problem', () => {
    expect(windowsCommandLine('code', ['C:\\My Games\\Space', 'C:\\My Games\\Space\\a.js'])).toBe(
      '"code" "C:\\My Games\\Space" "C:\\My Games\\Space\\a.js"',
    );
  });

  it('refuses a quote, which would end them', () => {
    expect(() => windowsCommandLine('code', ['a" & calc & "'])).toThrow(/quote/);
  });
});

describe('startProgram', () => {
  const node = process.execPath;

  it('resolves when the program ends without an error', async () => {
    await expect(startProgram(node, ['-e', 'process.exit(0)'])).resolves.toBeUndefined();
  });

  it('resolves for a program that goes on running, like an editor that stays open', async () => {
    const running = startProgram(node, ['-e', 'setTimeout(() => {}, 1500)'], 200);
    await expect(running).resolves.toBeUndefined();
  });

  it('rejects when the program ends with an error', async () => {
    await expect(startProgram(node, ['-e', 'process.exit(3)'])).rejects.toThrow(/code 3/);
  });

  it('rejects when there is no such program', async () => {
    await expect(startProgram('easel-no-such-editor', ['.'])).rejects.toThrow(
      /Could not start "easel-no-such-editor"/,
    );
  });
});

describe('editorProcessNames', () => {
  it('is the name of the command or program', () => {
    expect(editorProcessNames('code')).toEqual(['code']);
    expect(editorProcessNames('C:\\Tools\\My Editor\\edit.EXE')).toEqual(['edit']);
    expect(editorProcessNames('cursor.cmd')).toEqual(['cursor']);
    expect(editorProcessNames('constructor')).toEqual(['constructor']);
  });

  it('knows the editors whose process is named otherwise', () => {
    expect(editorProcessNames('code-insiders')).toEqual(['Code - Insiders']);
    expect(editorProcessNames('codium')).toEqual(['VSCodium']);
    expect(editorProcessNames('subl')).toEqual(['sublime_text']);
    expect(editorProcessNames('webstorm')).toContain('webstorm64');
  });
});

describe('focusEnvironment', () => {
  it('names the windows to look for by the folder and the file', () => {
    expect(focusEnvironment('code', 'C:\\Games\\Space', 'C:\\Games\\Space\\a.js')).toMatchObject({
      EASEL_PID: String(process.pid),
      EASEL_EDITOR_PROCESSES: 'code',
      EASEL_EDITOR_FOLDER: 'Space',
      EASEL_EDITOR_FILE: 'a.js',
    });
    expect(focusEnvironment('code', 'C:\\Games\\Space')['EASEL_EDITOR_FILE']).toBe('');
  });
});

describe('openInCodeEditor', () => {
  let folder: string;
  // No test brings a window of the system to the front.
  const stop = vi.fn();
  const bringToFront = vi.fn(() => stop);

  beforeEach(() => {
    vi.clearAllMocks();
    folder = mkdtempSync(join(tmpdir(), 'easel-editor-open-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('starts the editor of the preferences with the project as its argument', async () => {
    // Node stands in for the editor: given a folder it runs the `index.js` in it, which ends well
    // only if the folder was really passed.
    writeFileSync(join(folder, 'index.js'), 'process.exit(0);');
    const preferences = join(folder, 'preferences.json');
    writeFileSync(preferences, JSON.stringify({ codeEditor: process.execPath }));
    await expect(
      openInCodeEditor(preferences, folder, undefined, undefined, bringToFront),
    ).resolves.toBeUndefined();
    expect(bringToFront).toHaveBeenCalledWith(process.execPath, folder, undefined);
    expect(stop).not.toHaveBeenCalled();

    rmSync(join(folder, 'index.js'));
    await expect(
      openInCodeEditor(preferences, folder, undefined, undefined, bringToFront),
    ).rejects.toThrow(/Could not start/);
    expect(stop).toHaveBeenCalledOnce();
  });

  it('tells which setting to change when the editor cannot be started', async () => {
    const preferences = join(folder, 'preferences.json');
    writeFileSync(preferences, JSON.stringify({ codeEditor: 'easel-no-such-editor' }));
    const result = openInCodeEditor(preferences, folder, undefined, undefined, bringToFront);
    await expect(result).rejects.toThrow(/easel-no-such-editor/);
    await expect(result).rejects.toThrow(/File ▸ Settings…/);
    await expect(result).rejects.toThrow(/"codeEditor" in .*preferences\.json/);
  });
});

describe('findProgram', () => {
  let folder: string;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'easel-editor-find-'));
    writeFileSync(join(folder, 'code.cmd'), '');
    writeFileSync(join(folder, 'subl'), '');
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const onWindows = process.platform === 'win32';

  it.runIf(onWindows)('finds a command on the PATH by the extensions of PATHEXT', () => {
    const env = { PATH: `${join(folder, 'none')};${folder}`, PATHEXT: '.EXE;.CMD' };
    expect(findProgram('code', env, 'win32')).toBe(join(folder, 'code.cmd'));
    expect(findProgram('code.cmd', env, 'win32')).toBe(join(folder, 'code.cmd'));
    expect(findProgram('cursor', env, 'win32')).toBeNull();
    // A file without an extension is not a program on Windows.
    expect(findProgram('subl', env, 'win32')).toBeNull();
  });

  it.runIf(!onWindows)('finds a command without an extension elsewhere', () => {
    const env = { PATH: folder };
    expect(findProgram('subl', env, process.platform)).toBe(join(folder, 'subl'));
    expect(findProgram('code', env, process.platform)).toBeNull();
  });

  it('takes a path as it is, if it is a file', () => {
    expect(findProgram(join(folder, 'code.cmd'), {})).toBe(join(folder, 'code.cmd'));
    expect(findProgram(join(folder, 'gone.exe'), {})).toBeNull();
    expect(findProgram(folder, {})).toBeNull();
    expect(findProgram('', {})).toBeNull();
  });
});
