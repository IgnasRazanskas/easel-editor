import type { EaselBridge } from '../shared/ipc';

declare global {
  interface Window {
    /** Present when running inside Electron; absent in a plain browser. */
    easel?: EaselBridge;
  }
}

export {};
