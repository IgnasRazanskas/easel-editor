import { describe, expect, it, vi } from 'vitest';
import { Emitter } from './events';

describe('Emitter', () => {
  it('calls listeners with the payload and stops after unsubscribe', () => {
    const emitter = new Emitter<{ ping: number }>();
    const listener = vi.fn();
    const off = emitter.on('ping', listener);
    emitter.emit('ping', 1);
    off();
    emitter.emit('ping', 2);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(1);
  });

  it('lets a listener unsubscribe while being notified', () => {
    const emitter = new Emitter<{ ping: void }>();
    const second = vi.fn();
    const off = emitter.on('ping', () => off());
    emitter.on('ping', second);
    emitter.emit('ping', undefined);
    expect(second).toHaveBeenCalledOnce();
  });
});
