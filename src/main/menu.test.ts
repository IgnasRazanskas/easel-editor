import type { BrowserWindow, MenuItem } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import type { ListedItem } from './menu';

vi.mock('electron', () => ({ Menu: {} }));
const { menuActions, packageItems, packagesMenu, runMenuAction } = await import('./menu');

const item = (label: string, more: object = {}): ListedItem => ({
  id: '',
  label,
  type: 'normal',
  visible: true,
  accelerator: null,
  ...more,
});

const menu = 'packages' as const;
const command = {
  ...{ id: 'maps/fill', title: 'Fill & Close', group: 'Maps', shortcut: 'Ctrl+Alt+F' },
  menu,
};

describe('menuActions', () => {
  const click = vi.fn();
  const menu = [
    item('Easel', { role: 'appMenu', submenu: { items: [item('Hide')] } }),
    item('View', {
      type: 'submenu',
      submenu: {
        items: [
          item('Find Action…', { id: 'view.find-action' }),
          item('', { type: 'separator' }),
          item('Console', { accelerator: 'CmdOrCtrl+Shift+C' }),
          item('Zoom In', { accelerator: 'CommandOrControl+Plus' }),
          item('Gone', { visible: false }),
        ],
      },
    }),
    item('Packages', { submenu: { items: [item('Fill && Close', { click })] } }),
  ];

  it('lists what can be chosen, except for itself', () => {
    expect(menuActions(menu, false)).toMatchObject([
      { label: 'Console', path: ['View'], shortcut: 'Ctrl+Shift+C' },
      { label: 'Zoom In', path: ['View'], shortcut: 'Ctrl+Plus' },
      { label: 'Fill & Close', path: ['Packages'], shortcut: '' },
    ]);
    expect(menuActions(menu, true)[0]).toMatchObject({ shortcut: 'Cmd+Shift+C' });
  });

  it('clicks an item for a window, unless it is gone', () => {
    const win = { webContents: {} } as BrowserWindow;
    const { id } = menuActions(menu, false)[2]!;
    runMenuAction(menu as unknown as MenuItem[], id, win);
    expect(click).toHaveBeenCalledExactlyOnceWith({}, win, win.webContents);
    runMenuAction([], id, win);
    expect(click).toHaveBeenCalledOnce();
  });
});

describe('packagesMenu', () => {
  it('has a menu for each package, and is not there without commands', () => {
    const run = vi.fn();
    const runId = (id: string) => () => void run(id);
    const inFile = { ...command, id: 'maps/save', title: 'Save Map', menu: 'file' as const };
    expect(packagesMenu([inFile], runId, false)).toEqual([]);
    const other = { id: 'trees/plant', title: 'Plant', group: 'Trees', shortcut: '', menu };
    const again = { id: 'maps/clear', title: 'Clear', group: 'Maps', shortcut: '', menu };
    const all = [command, inFile, other, again];
    expect(packageItems(all, 'file', runId, false)).toMatchObject([{ label: 'Save Map' }]);
    const [packages] = packagesMenu(all, runId, false);
    const submenu = packages!.submenu as { label: string; submenu: { label: string }[] }[];
    expect(submenu.map(({ label, submenu }) => [label, submenu.map((e) => e.label)])).toEqual([
      ['Maps', ['Fill && Close', 'Clear']],
      ['Trees', ['Plant']],
    ]);
  });

  it('shows shortcuts, which only the editor handles', () => {
    const first = (isMac: boolean): unknown => {
      const [menu] = packagesMenu([command], () => () => undefined, isMac);
      return (menu!.submenu as { submenu: unknown[] }[])[0]!.submenu[0];
    };
    expect(first(false)).toMatchObject({
      accelerator: 'CmdOrCtrl+Alt+F',
      registerAccelerator: false,
    });
    expect(first(true)).not.toHaveProperty('accelerator');
  });
});
