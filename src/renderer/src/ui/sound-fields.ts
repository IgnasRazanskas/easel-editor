import { DEFAULT_SOUND_SLOT, isSoundSlotName, type SoundComponent } from '../core/components/sound';
import type { Editor } from '../core/editor';
import { uniqueName } from '../core/naming';
import { assetField } from './asset-field';
import { h } from './dom';
import {
  checkboxField,
  fieldGroup,
  groupField,
  numberField,
  visibleIf,
  type Field,
} from './fields';
import { icon } from './icons';
import { renameInPlace } from './inline-rename';
import { showNotification } from './notifications';
import { finishEditing } from './script-fields';

export function soundFields(editor: Editor, sounds: readonly SoundComponent[]): Field[] {
  const { history } = editor;
  const positional = checkboxField(
    '3D Sound',
    sounds,
    (sound) => sound.getProperty('positional'),
    (sound, value) => sound.setProperty('positional', value),
    history,
  );
  const items = h('div', { class: 'list-items' });
  const add = h('button', { class: 'list-add', text: 'Add Slot', attrs: { type: 'button' } });
  add.addEventListener('click', () => {
    const name = uniqueName(
      'Slot',
      sounds.flatMap((sound) => Object.keys(sound.slots)),
    );
    history.transact('Add Sound Slot', () => {
      for (const sound of sounds) {
        sound.setProperty('slots', { ...sound.slots, [name]: DEFAULT_SOUND_SLOT });
      }
    });
  });

  const groups = new Map<string, Field>();
  const refresh = (): void => {
    const names = new Set(
      Object.keys(sounds[0]?.slots ?? {}).filter((name) =>
        sounds.every((sound) => Object.hasOwn(sound.slots, name)),
      ),
    );
    for (const [name, group] of groups) {
      if (names.has(name)) continue;
      groups.delete(name);
      finishEditing(group.element);
      group.element.remove();
    }
    let position = 0;
    for (const name of names) {
      const group = groups.get(name) ?? slotFields(editor, sounds, name);
      groups.set(name, group);
      group.refresh();
      const next = items.children[position++] ?? null;
      if (next !== group.element) items.insertBefore(group.element, next);
    }
  };
  refresh();
  return [
    { ...positional, property: 'positional' },
    { element: fieldGroup('Slots', items, add), refresh, property: 'slots' },
  ];
}

function slotFields(editor: Editor, sounds: readonly SoundComponent[], name: string): Field {
  const { history, library } = editor;
  const get = (sound: SoundComponent) => sound.slots[name]!;
  const update = (sound: SoundComponent, changes: Partial<typeof DEFAULT_SOUND_SLOT>): void =>
    sound.setProperty('slots', { ...sound.slots, [name]: { ...get(sound), ...changes } });
  const audio = assetField(
    'Audio',
    { paths: library.pathsOfType('audio'), canShow: true },
    editor,
    sounds,
    (sound) => get(sound).audio,
    (sound, path) => update(sound, { audio: path }),
  );
  const playback = (
    [
      ['Volume', 'volume', { min: 0, max: 1 }],
      ['Pitch', 'pitch', { min: 0.01 }],
    ] as const
  ).map(([label, key, range]) =>
    numberField(
      label,
      sounds,
      (sound) => get(sound)[key],
      (sound, value) => update(sound, { [key]: value }),
      history,
      range,
    ),
  );
  const flags = (
    [
      ['Loop', 'loop'],
      ['Autoplay', 'autoplay'],
    ] as const
  ).map(([label, key]) =>
    checkboxField(
      label,
      sounds,
      (sound) => get(sound)[key],
      (sound, value) => update(sound, { [key]: value }),
      history,
    ),
  );

  const distance = visibleIf(
    () => sounds.some((sound) => sound.getProperty('positional')),
    groupField('Distance', [
      numberField(
        'Reference Distance',
        sounds,
        (sound) => get(sound).refDistance,
        (sound, value) => update(sound, { refDistance: Math.min(value, get(sound).maxDistance) }),
        history,
        { min: 0.01 },
      ),
      numberField(
        'Max Distance',
        sounds,
        (sound) => get(sound).maxDistance,
        (sound, value) => update(sound, { maxDistance: Math.max(value, get(sound).refDistance) }),
        history,
        { min: 0.01 },
      ),
      numberField(
        'Rolloff Factor',
        sounds,
        (sound) => get(sound).rollOffFactor,
        (sound, rollOffFactor) => update(sound, { rollOffFactor }),
        history,
        { min: 0, max: 1 },
      ),
    ]),
  );
  const rename = h('button', { class: 'list-add', text: 'Rename Slot', attrs: { type: 'button' } });
  rename.addEventListener('click', () => {
    renameInPlace(rename, name, (value) => {
      group.element.querySelector('.inline-rename')?.replaceWith(rename);
      const next = value?.trim();
      if (next === undefined || next === name) return;
      if (!sounds.every((sound) => Object.hasOwn(sound.slots, name))) return;
      if (!isSoundSlotName(next) || sounds.some((sound) => Object.hasOwn(sound.slots, next))) {
        showNotification('Enter a unique, valid sound slot name.');
        return;
      }
      history.transact('Rename Sound Slot', () => {
        for (const sound of sounds) {
          const slots = Object.entries(sound.slots).map(
            ([key, slot]) => [key === name ? next : key, slot] as const,
          );
          sound.setProperty('slots', Object.fromEntries(slots));
        }
      });
    });
  });
  const remove = h(
    'button',
    {
      class: 'icon-button',
      title: 'Remove Slot',
      attrs: { type: 'button', 'aria-label': `Remove slot ${name}` },
    },
    icon('minus'),
  );
  remove.addEventListener('click', () => {
    history.transact('Remove Sound Slot', () => {
      for (const sound of sounds) {
        const slots = { ...sound.slots };
        delete slots[name];
        sound.setProperty('slots', slots);
      }
    });
  });
  const actions = h('div', { class: 'list-item' }, rename, remove);
  const fields = [audio, ...playback, ...flags, distance];
  const group = {
    element: fieldGroup(name, ...fields.map((field) => field.element), actions),
    refresh: () => fields.forEach((field) => field.refresh()),
  };
  return group;
}
