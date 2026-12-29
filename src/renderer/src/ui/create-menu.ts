import { BUILTIN_MESHES } from '../../../shared/builtin-assets';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { UI_TEMPLATES } from '../core/ui-templates';
import type { MenuEntry } from './context-menu';
import { icon, meshIcon } from './icons';

/** Object creation entries shared by the Hierarchy's + button and its menu. */
export function createMenuEntries(editor: Editor, parent: GameObject | null): MenuEntry[] {
  return [
    {
      label: 'Create Empty',
      icon: () => icon('gameObject'),
      action: () => editor.createEmpty({ parent }),
    },
    { label: 'Camera', icon: () => icon('camera'), action: () => editor.createCamera({ parent }) },
    {
      label: 'Light',
      icon: () => icon('light'),
      submenu: [
        {
          label: 'Directional Light',
          icon: () => icon('light'),
          action: () => editor.createLight('directional', { parent }),
        },
        {
          label: 'Point Light',
          icon: () => icon('light'),
          action: () => editor.createLight('point', { parent }),
        },
        {
          label: 'Spot Light',
          icon: () => icon('light'),
          action: () => editor.createLight('spot', { parent }),
        },
      ],
    },
    {
      label: 'Particle System',
      icon: () => icon('particles'),
      action: () => editor.createParticleSystem({ parent }),
    },
    {
      label: 'Audio',
      icon: () => icon('sound'),
      submenu: [
        { label: 'Sound', icon: () => icon('sound'), action: () => editor.createSound({ parent }) },
        {
          label: 'Audio Listener',
          icon: () => icon('audioListener'),
          action: () => editor.createAudioListener({ parent }),
        },
      ],
    },
    {
      label: '3D Object',
      icon: () => icon('mesh'),
      submenu: BUILTIN_MESHES.map((mesh) => ({
        label: mesh.name,
        icon: () => meshIcon(mesh.primitive),
        action: () => editor.createMesh(mesh.ref, { parent }),
      })),
    },
    {
      label: 'UI',
      icon: () => icon('ui'),
      // The UI view does not show a Screen that stands in the world.
      submenu: UI_TEMPLATES.filter(({ template }) => !editor.uiView || template !== 'screen').map(
        ({ template, label }) => ({
          label,
          icon: () => icon('ui'),
          action: () => {
            const object = editor.createUi(template, { parent, inOverlay: editor.uiView });
            editor.showInView([object]);
          },
        }),
      ),
    },
  ];
}
