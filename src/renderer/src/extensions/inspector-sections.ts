import type { GameObject } from '../core/game-object';
import { Emitter } from '../core/events';
import { h } from '../ui/dom';
import type { Added, Cleanup, InspectorSectionOptions } from './editor-api';
import type { PackageScope } from './package-scope';
import { describeObject } from './scene-access';

/** The sections that packages add to the Inspector, below the components of the selection. */
export class InspectorSections {
  /** `changed`: there is another section, or one less. */
  readonly events = new Emitter<{ changed: void }>();
  private readonly sections = new Map<
    string,
    { scope: PackageScope; options: InspectorSectionOptions }
  >();
  /** Titles are folded for every selection, like components. */
  private readonly folded = new Set<string>();
  private mounted: Added[] = [];

  /**
   * @param key Of the package and the section, such as `maps/walls`.
   * @returns What takes it away.
   */
  add(key: string, scope: PackageScope, options: InspectorSectionOptions): Cleanup {
    const section = { scope, options };
    this.sections.set(key, section);
    this.events.emit('changed', undefined);
    return () => {
      if (this.sections.get(key) !== section) return;
      this.sections.delete(key);
      this.events.emit('changed', undefined);
    };
  }

  /** Builds the sections for the selected objects. Those from before are cleaned up first. */
  render(objects: readonly GameObject[]): HTMLElement[] {
    for (const section of this.mounted.splice(0)) section.remove();
    if (objects.length === 0 || this.sections.size === 0) return [];
    const described = objects.map(describeObject);
    return [...this.sections].flatMap(([key, { scope, options }]) => {
      if (!(scope.run(() => options.when?.(described) ?? true) ?? false)) return [];
      const body = h('div', { class: 'component-body' });
      const header = h(
        'div',
        { class: 'component-header' },
        h('span', { class: 'foldout', text: '▾' }),
        h('span', { class: 'component-title', text: options.title }),
      );
      const element = h('section', { class: 'component', dataset: { section: key } }, header, body);
      element.classList.toggle('collapsed', this.folded.has(key));
      header.addEventListener('click', () => {
        if (element.classList.toggle('collapsed')) this.folded.add(key);
        else this.folded.delete(key);
      });
      this.mounted.push(scope.mount(body, (inside) => options.mount(inside, described)));
      return [element];
    });
  }
}
