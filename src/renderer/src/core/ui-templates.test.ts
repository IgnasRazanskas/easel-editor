import { describe, expect, it } from 'vitest';
import { WorldUiComponent } from './components/world-ui';
import { Editor } from './editor';
import type { GameObject } from './game-object';
import { UI_TEMPLATES } from './ui-templates';

const uiTypesOf = (object: GameObject): string[] =>
  object.components.flatMap((c) => (c instanceof WorldUiComponent ? [c.type] : []));

describe('UI templates', () => {
  it('creates a Screen scaled to cover 3.2 by 1.8 world units', () => {
    const editor = new Editor();
    const screen = editor.createUi('screen');
    expect(uiTypesOf(screen)).toEqual(['screen']);
    expect(screen.transform.scale).toEqual([0.01, 0.01, 0.01]);
    expect(editor.activeObject).toBe(screen);
  });

  it('puts an element in a new Screen when the parent is not inside of one', () => {
    const editor = new Editor();
    const parent = editor.createEmpty();
    const panel = editor.createUi('panel', { parent });
    expect(panel.parent?.name).toBe('Screen');
    expect(panel.parent?.parent).toBe(parent);
    expect(editor.activeObject).toBe(panel);
  });

  it('creates a Screen that covers the window, which others go into', () => {
    const editor = new Editor();
    const screen = editor.createUi('overlay-screen');
    const component = screen.getComponentByType('screen')!;
    expect(component.toJSON()).toEqual({
      type: 'screen',
      space: 'overlay',
      resolution: [1280, 720],
    });
    const button = editor.createUi('button', { parent: screen });
    expect(button.parent).toBe(screen);
  });

  it('uses the Screen the parent is inside of, however deep', () => {
    const editor = new Editor();
    const screen = editor.createUi('screen');
    const panel = editor.createUi('panel', { parent: screen });
    const text = editor.createUi('text', { parent: panel });
    expect(text.parent).toBe(panel);
    expect([...editor.scene.objects()].filter((o) => o.name === 'Screen')).toHaveLength(1);
  });

  it('creates a Button with a label and a Scroll View that refers to its content', () => {
    const editor = new Editor();
    const screen = editor.createUi('screen');
    const button = editor.createUi('button', { parent: screen });
    expect(uiTypesOf(button)).toEqual(['element', 'button']);
    expect(button.children.map((c) => c.name)).toEqual(['Label']);

    const view = editor.createUi('scroll-view', { parent: screen });
    const content = view.children[0]!;
    expect(content.name).toBe('Content');
    const scroll = view.components.find(
      (c) => c instanceof WorldUiComponent && c.type === 'scroll-view',
    );
    expect(scroll?.getProperty('content')).toBe(content.id);
  });

  it('is one undo step, also with the Screen made around it', () => {
    const editor = new Editor();
    editor.createUi('button');
    expect([...editor.scene.objects()]).toHaveLength(3);
    editor.history.undo();
    expect([...editor.scene.objects()]).toHaveLength(0);
  });

  it('can create every template', () => {
    const editor = new Editor();
    for (const { template } of UI_TEMPLATES) {
      expect(() => editor.createUi(template)).not.toThrow();
    }
  });
});
