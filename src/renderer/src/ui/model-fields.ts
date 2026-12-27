import { BUILTIN_MESHES } from '../../../shared/builtin-assets';
import { MADE_BY_SCRIPT } from '../../../shared/live-game';
import type { AnimComponent } from '../core/components/anim';
import type { MeshBounds, MeshRendererComponent } from '../core/components/mesh-renderer';
import type { Editor } from '../core/editor';
import type { Vec3 } from '../core/math';
import { assetField } from './asset-field';
import { h } from './dom';
import {
  checkboxField,
  fieldGroup,
  groupField,
  numberField,
  sharedValue,
  selectField,
  vec3Field,
  visibleIf,
  withProperties,
  type Field,
} from './fields';
import { objectField } from './object-field';

/** Inspector fields of Mesh Renderers: the mesh, and what its file says can be set for it. */
export function meshRendererFields(
  editor: Editor,
  meshes: readonly MeshRendererComponent[],
): Field[] {
  const { library, history } = editor;
  const mesh = assetField(
    'Mesh',
    {
      others: BUILTIN_MESHES.map(({ ref, name }) => ({ value: ref, label: name })),
      paths: library.meshes.map(({ path }) => path).sort((a, b) => a.localeCompare(b)),
      names: { [MADE_BY_SCRIPT]: 'Made by a script' },
    },
    editor,
    meshes,
    (m) => m.mesh,
    (m, ref) => {
      if (ref !== null) m.setMesh(ref);
    },
  );

  const isSkinned = (m: MeshRendererComponent): boolean =>
    m.rootBone !== null || (library.findMesh(m.mesh)?.bones.length ?? 0) > 0;
  const rootBone = objectField(
    'Root Bone',
    editor,
    meshes,
    (m) => m.rootBone,
    (m, id) => m.setProperties({ rootBone: id }),
  );
  rootBone.element.title =
    'The object to look for the bones in. None looks in the closest one that has them all.';

  const boundsOf = (m: MeshRendererComponent): Readonly<MeshBounds> =>
    m.bounds ?? library.findMesh(m.mesh)?.bounds ?? { center: [0, 0, 0], halfExtents: UNIT_HALF };
  const hasBounds = (): boolean => meshes.every((m) => m.bounds !== null);
  const bounds = groupField('Bounds', [
    checkboxField(
      'Custom Bounds',
      meshes,
      (m) => m.bounds !== null,
      (m, isCustom) => m.setProperties({ bounds: isCustom ? boundsOf(m) : null }),
      history,
    ),
    visibleIf(
      hasBounds,
      vec3Field(
        'Center',
        meshes,
        (m) => boundsOf(m).center,
        (m, center) => m.setProperties({ bounds: { ...boundsOf(m), center } }),
        history,
      ),
    ),
    visibleIf(
      hasBounds,
      vec3Field(
        'Half Extents',
        meshes,
        (m) => boundsOf(m).halfExtents,
        (m, v) => {
          const halfExtents = v.map((n) => Math.max(0, n)) as Vec3;
          m.setProperties({ bounds: { ...boundsOf(m), halfExtents } });
        },
        history,
      ),
    ),
  ]);
  bounds.element.title = 'The box that decides whether the mesh is in view of a camera.';

  const skin = visibleIf(() => meshes.some(isSkinned), rootBone);
  const batchGroup = selectField(
    'Batch Group',
    [
      { value: '', label: 'None' },
      ...library.game.batchGroups.map(({ name }) => ({ value: name, label: name })),
    ],
    meshes,
    (m) => m.getProperty('batchGroup') ?? '',
    (m, v) => m.setProperties({ batchGroup: v || null }),
    history,
  );
  const shadows = (['castShadows', 'receiveShadows'] as const).map((key) =>
    checkboxField(
      key === 'castShadows' ? 'Cast Shadows' : 'Receive Shadows',
      meshes,
      (m) => m.getProperty(key),
      (m, v) => m.setProperties({ [key]: v }),
      history,
    ),
  );
  const lightmapped = checkboxField(
    'Lightmapped',
    meshes,
    (m) => m.getProperty('lightmapped'),
    (m, lightmapped) => m.setProperties({ lightmapped }),
    history,
  );
  const fields = [
    mesh,
    materialsField(editor, meshes),
    skin,
    bounds,
    batchGroup,
    ...shadows,
    lightmapped,
  ];
  return withProperties(fields, [
    'mesh',
    'materials',
    'rootBone',
    'bounds',
    'batchGroup',
    'castShadows',
    'receiveShadows',
    'lightmapped',
  ]);
}

const UNIT_HALF: Vec3 = [0.5, 0.5, 0.5];

/** A material for each slot of the mesh. Which slots there are depends on the mesh. */
function materialsField(editor: Editor, meshes: readonly MeshRendererComponent[]): Field {
  const { library } = editor;
  const slotsOf = (m: MeshRendererComponent): readonly string[] => {
    const known = library.findMesh(m.mesh)?.slots ?? ['Material'];
    // Of a mesh that is missing, or that had more slots before.
    const more = m.materials.slice(known.length).map((_, i) => `Slot ${known.length + i + 1}`);
    return [...known, ...more];
  };
  const slotField = (name: string, slot: number): Field => {
    const targets = meshes.filter((m) => slot < slotsOf(m).length);
    const others = [{ value: '', label: 'Default' }];
    return assetField(
      name,
      { paths: library.materials.paths, others, canShow: true },
      editor,
      targets,
      (m) => m.materialAt(slot),
      (m, path) => m.setMaterial(slot, path),
    );
  };

  const items = h('div');
  let fields: Field[] = [];
  let shown = '';
  const refresh = (): void => {
    const slots: string[] = [];
    for (const m of meshes) slots.push(...slotsOf(m).slice(slots.length));
    const key = JSON.stringify([slots, meshes.map((m) => slotsOf(m).length)]);
    if (key === shown) {
      for (const field of fields) field.refresh();
      return;
    }
    shown = key;
    fields = slots.map(slotField);
    items.replaceChildren(...fields.map((f) => f.element));
  };
  refresh();
  return { element: fieldGroup('Materials', items), refresh };
}

/** Inspector fields of Anim components. A graph has the clips and whether they loop in itself. */
export function animFields(editor: Editor, anims: readonly AnimComponent[]): Field[] {
  const { library, history } = editor;
  const usesClip = (): boolean => anims.some((a) => a.graph === null);
  const edit = h('button', { class: 'list-add', text: 'Edit Graph', attrs: { type: 'button' } });
  const graph = (): string | null => sharedValue(anims, (a) => a.graph) ?? null;
  edit.addEventListener('click', () => {
    const path = graph();
    if (path !== null) library.events.emit('graph-requested', path);
  });
  const editGraph = visibleIf(() => library.animGraphs.get(graph()) !== undefined, {
    element: edit,
    refresh: () => undefined,
  });
  const fields = [
    assetField(
      'Graph',
      { paths: library.animGraphs.paths, canShow: true },
      editor,
      anims,
      (a) => a.graph,
      (a, graph) => a.setProperties({ graph }),
    ),
    visibleIf(
      usesClip,
      assetField(
        'Clip',
        { paths: library.pathsOfType('animation') },
        editor,
        anims,
        (a) => a.clip,
        (a, clip) => a.setProperties({ clip }),
      ),
    ),
    numberField(
      'Speed',
      anims,
      (a) => a.speed,
      (a, speed) => a.setProperties({ speed }),
      history,
      { min: 0 },
    ),
    visibleIf(
      usesClip,
      checkboxField(
        'Loop',
        anims,
        (a) => a.getProperty('loop'),
        (a, loop) => a.setProperties({ loop }),
        history,
      ),
    ),
    checkboxField(
      'Autoplay',
      anims,
      (a) => a.getProperty('autoplay'),
      (a, autoplay) => a.setProperties({ autoplay }),
      history,
    ),
  ];
  const all = withProperties(fields, ['graph', 'clip', 'speed', 'loop', 'autoplay']);
  return all.toSpliced(1, 0, editGraph);
}
