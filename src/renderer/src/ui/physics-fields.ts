import type { Component, ComponentProps } from '../core/component';
import type {
  CharacterControllerComponent,
  ColliderComponent,
  JointComponent,
  RigidbodyComponent,
} from '../core/components/physics';
import type { Editor } from '../core/editor';
import { h } from './dom';
import { objectField } from './object-field';
import {
  checkbox,
  checkboxField,
  fieldGroup,
  numberField,
  selectField,
  vectorField,
  visibleIf,
  type Field,
  type NumberRange,
} from './fields';

type Keys<P, V> = { [K in keyof P]: P[K] extends V ? K : never }[keyof P] & string;

function controls<P extends ComponentProps>({ history }: Editor, components: Component<P>[]) {
  const targets: Component[] = components;
  return {
    choice: (property: Keys<P, string>, label: string, names: Record<string, string>): Field => {
      const options = Object.entries(names).map(([value, label]) => ({ value, label }));
      return {
        property,
        ...selectField(
          label,
          options,
          targets,
          (c) => c.getProperty(property) as string,
          (c, value) => c.setProperty(property, value),
          history,
        ),
      };
    },
    scalar: (property: Keys<P, number>, label: string, range: NumberRange = { min: 0 }): Field => {
      return {
        property,
        ...numberField(
          label,
          targets,
          (c) => Number(c.getProperty(property)),
          (c, value) => c.setProperty(property, range.step === 1 ? Math.round(value) : value),
          history,
          range,
        ),
      };
    },
    vector: (property: Keys<P, number[]>, label: string, min = -Infinity): Field => {
      return {
        property,
        ...vectorField(
          label,
          3,
          targets,
          (c) => c.getProperty(property) as number[],
          (c, value) =>
            c.setProperty(
              property,
              value.map((n) => Math.max(min, n)),
            ),
          history,
        ),
      };
    },
    toggle: (property: Keys<P, boolean>, label: string): Field => {
      return {
        property,
        ...checkboxField(
          label,
          targets,
          (c) => Boolean(c.getProperty(property)),
          (c, value) => c.setProperty(property, value),
          history,
        ),
      };
    },
  };
}

function note(text: string): Field {
  return { element: h('div', { class: 'component-note', text }), refresh: () => undefined };
}

export function colliderFields(editor: Editor, colliders: ColliderComponent[]): Field[] {
  const { choice, scalar, vector, toggle } = controls(editor, colliders);
  const shapes =
    (...names: string[]) =>
    () =>
      colliders.every((c) => names.includes(c.getProperty('shape')));
  const bits = { min: 0, max: 65535, step: 1 };
  return [
    choice('shape', 'Shape', {
      box: 'Box',
      sphere: 'Sphere',
      capsule: 'Capsule',
      cylinder: 'Cylinder',
      cone: 'Cone',
      'convex-hull': 'Convex Hull',
      'triangle-mesh': 'Triangle Mesh',
    }),
    visibleIf(shapes('box'), vector('size', 'Size', 0.001)),
    visibleIf(
      shapes('sphere', 'capsule', 'cylinder', 'cone'),
      scalar('radius', 'Radius', { min: 0.001 }),
    ),
    visibleIf(shapes('capsule', 'cylinder', 'cone'), scalar('height', 'Height', { min: 0.001 })),
    visibleIf(
      shapes('convex-hull', 'triangle-mesh'),
      note("Uses this object's Mesh Renderer, even when disabled."),
    ),
    vector('offset', 'Offset'),
    scalar('friction', 'Friction'),
    scalar('bounciness', 'Bounciness', { min: 0, max: 1, slider: true }),
    scalar('density', 'Density'),
    scalar('groups', 'Collision Groups', bits),
    scalar('mask', 'Collision Mask', bits),
    toggle('trigger', 'Trigger'),
  ];
}

export function rigidbodyFields(editor: Editor, bodies: RigidbodyComponent[]): Field[] {
  const { choice, scalar, toggle } = controls(editor, bodies);
  const dynamic = () => bodies.every((b) => b.getProperty('bodyType') === 'dynamic');
  // One row in the group: each axis letter with its checkbox.
  const locks = (property: 'lockPosition' | 'lockRotation', label: string): Field => {
    const axes = ['X', 'Y', 'Z'].map((axis, i) => {
      const { input, refresh } = checkbox(
        label + ' ' + axis,
        bodies,
        (b) => b.getProperty(property)[i]!,
        (b, value) => b.setProperties({ [property]: b.getProperty(property).with(i, value) }),
        editor.history,
      );
      const letter = h('span', { class: `axis-${axis.toLowerCase()}`, text: axis });
      return { element: h('label', { class: 'vector-axis' }, letter, input), refresh };
    });
    return {
      property,
      element: fieldGroup(label, h('div', { class: 'vector' }, ...axes.map((a) => a.element))),
      refresh: () => {
        for (const axis of axes) axis.refresh();
      },
    };
  };
  return [
    choice('bodyType', 'Body Type', {
      static: 'Static',
      dynamic: 'Dynamic',
      kinematic: 'Kinematic',
    }),
    ...[
      scalar('mass', 'Mass (kg)'),
      note('Set mass to 0 to use collider density.'),
      scalar('linearDamping', 'Linear Damping'),
      scalar('angularDamping', 'Angular Damping'),
      scalar('gravityScale', 'Gravity Scale', {}),
      locks('lockPosition', 'Lock Position'),
      locks('lockRotation', 'Lock Rotation'),
      toggle('ccd', 'Continuous Detection (CCD)'),
    ].map((field) => visibleIf(dynamic, field)),
  ];
}

export function jointFields(editor: Editor, joints: JointComponent[]): Field[] {
  const { choice, vector, scalar, toggle } = controls(editor, joints);
  const spring = () => joints.every((j) => j.getProperty('jointType') === 'spring');
  const axis = () => joints.every((j) => ['hinge', 'slider'].includes(j.getProperty('jointType')));
  return [
    choice('jointType', 'Joint Type', {
      fixed: 'Fixed',
      hinge: 'Hinge',
      slider: 'Slider',
      ball: 'Ball',
      spring: 'Spring',
    }),
    {
      property: 'connectedBody',
      ...objectField(
        'Connected Body',
        editor,
        joints,
        (j) => j.getProperty('connectedBody'),
        (j, id) => j.setProperty('connectedBody', id),
      ),
    },
    vector('anchor', 'Anchor'),
    vector('connectedAnchor', 'Connected Anchor'),
    visibleIf(axis, vector('axis', 'Axis')),
    visibleIf(spring, scalar('restLength', 'Rest Length')),
    visibleIf(spring, scalar('stiffness', 'Stiffness')),
    visibleIf(spring, scalar('damping', 'Damping')),
    toggle('collide', 'Collide Connected'),
  ];
}

export function characterFields(
  editor: Editor,
  characters: CharacterControllerComponent[],
): Field[] {
  const { toggle, scalar } = controls(editor, characters);
  const angle = { min: 0, max: 90 };
  return [
    note('Drives a kinematic capsule. Add a solid convex Collider to change the shape.'),
    scalar('skinWidth', 'Skin Width', { min: 0.001 }),
    toggle('slide', 'Slide'),
    scalar('maxSlope', 'Max Slope (°)', angle),
    scalar('slideSlope', 'Slide Slope (°)', angle),
    scalar('stepHeight', 'Step Height'),
    visibleIf(
      () => characters.every((c) => c.getProperty('stepHeight') > 0),
      scalar('stepWidth', 'Step Width', { min: 0.001 }),
    ),
    scalar('snapToGround', 'Snap to Ground'),
    scalar('gravityScale', 'Gravity Scale'),
  ];
}
