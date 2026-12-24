import type { Added, Cleanup } from './editor-api';

/** Everything that one package added to the editor, to take it away again at once. */
export class PackageScope {
  private readonly cleanups = new Set<Cleanup>();
  private _isStopped = false;

  /** @param report Tells the user about an error in the code of the package. */
  constructor(
    readonly name: string,
    readonly report: (error: unknown) => void,
  ) {}

  get isStopped(): boolean {
    return this._isStopped;
  }

  /** Takes something away when the package stops, or before that with the result. */
  add(cleanup: Cleanup): Added {
    if (this._isStopped) {
      this.run(cleanup);
      return { remove: () => undefined };
    }
    // Another one each time, because the same function can be added twice.
    const once = (): void => cleanup();
    this.cleanups.add(once);
    return {
      remove: () => {
        if (this.cleanups.delete(once)) this.run(cleanup);
      },
    };
  }

  /**
   * Calls code of the package. An error in it, also in a promise it returns, is told to the user
   * and does not get to the editor.
   * @param onError Called after an error.
   */
  run<T>(action: () => T, onError?: () => void): T | undefined {
    const fail = (error: unknown): void => {
      this.report(error);
      onError?.();
    };
    try {
      const result = action();
      if (result instanceof Promise) result.catch(fail);
      return result;
    } catch (error) {
      fail(error);
      return undefined;
    }
  }

  /** Lets the package fill an element, which it may clean up after. */
  mount(element: HTMLElement, fill: (element: HTMLElement) => void | Cleanup): Added {
    const cleanup = this.run(() => fill(element));
    return this.add(() => {
      if (typeof cleanup === 'function') this.run(cleanup);
      element.replaceChildren();
    });
  }

  /** Takes everything away, what was added last first. */
  stop(): void {
    if (this._isStopped) return;
    this._isStopped = true;
    const cleanups = [...this.cleanups].reverse();
    this.cleanups.clear();
    for (const cleanup of cleanups) this.run(cleanup);
  }
}
