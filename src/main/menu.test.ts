import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ Menu: {} }));
const { packagesMenu } = await import('./menu');

const command = { id: 'maps/fill', title: 'Fill & Close', group: 'Maps', shortcut: 'Ctrl+Alt+F' };

describe('packagesMenu', () => {
  it('has a menu for each package, and is not there without commands', () => {
    expect(packagesMenu([], () => () => undefined, false)).toEqual([]);
    const run = vi.fn();
    const other = { id: 'trees/plant', title: 'Plant', group: 'Trees', shortcut: '' };
    const again = { id: 'maps/clear', title: 'Clear', group: 'Maps', shortcut: '' };
    const [menu] = packagesMenu([command, other, again], (id) => () => void run(id), false);
    const submenu = menu!.submenu as { label: string; submenu: { label: string }[] }[];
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
