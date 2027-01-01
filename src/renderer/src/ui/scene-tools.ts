import { isPressed, type Shortcut } from '../../../shared/shortcuts';
import type { Editor } from '../core/editor';
import type { PackageToolHandlers } from '../viewport/package-view';
import { h } from './dom';

export interface SceneTool extends PackageToolHandlers {
  /** The package and its own name for the tool, such as `maps/block`. */
  readonly id: string;
  readonly title: string;
  readonly icon: SVGElement;
  readonly hint: string;
  /** Such as `Shift+B`. Empty without {@link keys}. */
  readonly shortcut: string;
  readonly keys: Shortcut | null;
  activate(): void;
  deactivate(): void;
}

/**
 * The tools that packages add to the Scene view: a strip of buttons at its left, and a line at the
 * bottom that says how to use the one whose button the mouse is over.
 */
export class SceneTools {
  private readonly strip = h('div', {
    class: 'scene-tools',
    attrs: { role: 'toolbar', 'aria-label': 'Tools of packages' },
  });
  private readonly hint = h('div', { class: 'scene-tool-hint', attrs: { role: 'status' } });
  private readonly tools = new Map<string, { tool: SceneTool; button: HTMLElement }>();
  private active: SceneTool | null = null;
  private hovered: SceneTool | null = null;

  /** @param use Gives the active tool the mouse over the Scene view. */
  constructor(
    sceneView: HTMLElement,
    private readonly editor: Editor,
    private readonly use: (tool: SceneTool | null) => void,
  ) {
    sceneView.append(this.strip, this.hint);
    editor.events.on('package-tool-changed', (id) => this.switchTo(id));
    // Ids of objects that a tool holds on to mean nothing in another scene.
    for (const event of ['scene-replaced', 'prefab-mode-changed'] as const) {
      editor.events.on(event, () => editor.setPackageTool(null));
    }
    this.hover(null);
    this.update();
  }

  /** @returns What takes the tool away. */
  add(tool: SceneTool): () => void {
    const { id, title, shortcut } = tool;
    const button = h('button', {
      class: 'scene-tool',
      title: shortcut ? `${title} (${shortcut})` : title,
      attrs: { type: 'button', 'aria-label': title },
    });
    if (tool.hint) button.setAttribute('aria-description', tool.hint);
    if (shortcut) button.setAttribute('aria-keyshortcuts', shortcut.replace('Ctrl', 'Control'));
    button.append(tool.icon);
    button.addEventListener('click', () => this.toggle(id));
    button.addEventListener('mouseenter', () => this.hover(tool));
    button.addEventListener('mouseleave', () => this.hover(null));
    this.tools.set(id, { tool, button });
    this.strip.append(button);
    this.update();
    return () => {
      if (this.tools.get(id)?.tool !== tool) return;
      if (this.active === tool) this.editor.setPackageTool(null);
      if (this.hovered === tool) this.hover(null);
      this.tools.delete(id);
      button.remove();
      this.update();
    };
  }

  toggle(id: string): void {
    this.editor.setPackageTool(this.editor.packageTool === id ? null : id);
  }

  /** @returns Whether the keys are those of a tool. */
  handleShortcut(e: KeyboardEvent): boolean {
    for (const { tool } of this.tools.values()) {
      if (!tool.keys || !isPressed(tool.keys, e)) continue;
      if (!e.repeat) this.toggle(tool.id);
      return true;
    }
    return false;
  }

  private switchTo(id: string | null): void {
    const next = (id !== null && this.tools.get(id)?.tool) || null;
    const previous = this.active;
    this.active = next;
    // First, so that a drag which is cut short is cancelled before the tool ends.
    this.use(next);
    previous?.deactivate();
    next?.activate();
    this.update();
  }

  private update(): void {
    this.strip.hidden = this.tools.size === 0;
    for (const { tool, button } of this.tools.values()) {
      const isActive = tool === this.active;
      button.classList.toggle('active', isActive);
      button.setAttribute('aria-pressed', String(isActive));
    }
  }

  private hover(tool: SceneTool | null): void {
    this.hovered = tool;
    this.hint.hidden = !tool?.hint;
    this.hint.textContent = tool?.hint ?? '';
  }
}
