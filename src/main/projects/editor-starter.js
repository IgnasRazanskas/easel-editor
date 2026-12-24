// @ts-check

/**
 * Runs when Easel opens a project that uses this package, and again each time you change the code
 * and return to Easel. Everything it adds is taken away first.
 *
 * easel.d.ts next to this file lists all that a package can do.
 *
 * @param {import('./easel').Easel} easel
 */
export function activate(easel) {
  const size = easel.ui.number('Size', {
    value: easel.storage.get('size', 1),
    min: 0.1,
    max: 10,
    slider: true,
    onChange: (value) => easel.storage.set('size', value),
  });

  // The sidebar of the Scene view, which N opens.
  easel.sceneView.addSection({
    id: 'main',
    title: easel.package.title,
    mount: (element) =>
      element.append(
        size.element,
        easel.ui.button('Add Cube', () => addCube()),
      ),
  });

  // In the Packages menu of the window.
  easel.commands.add({ id: 'add-cube', title: 'Add Cube', run: () => addCube() });

  function addCube(position = /** @type {import('./easel').Vec3} */ ([0, size.value / 2, 0])) {
    const scale = /** @type {import('./easel').Vec3} */ ([size.value, size.value, size.value]);
    const components = [{ type: 'mesh-renderer', mesh: 'builtin:cube' }];
    easel.scene.select(easel.scene.create([{ name: 'Cube', position, scale, components }]));
  }
}
