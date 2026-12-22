// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { ParticleControls } from './particle-controls';
import type { ParticleStatus } from './scene-sync';

const status: ParticleStatus = {
  names: ['Fire'],
  transport: 'playing',
  loop: true,
  finished: false,
};

it('offers pause while playing and play otherwise, and toggles the loop', () => {
  const actions = { play: vi.fn(), pause: vi.fn(), stop: vi.fn(), setLoop: vi.fn() };
  const parent = document.createElement('div');
  const controls = new ParticleControls(parent, actions);
  const button = (name: string): HTMLButtonElement | null =>
    parent.querySelector(`button[aria-label="${name}"]`);
  expect(controls.element.hidden).toBe(true);

  controls.show(status);
  expect(controls.element.hidden).toBe(false);
  expect(controls.element.textContent).toBe('Fire');
  button('Pause')!.click();
  expect(actions.pause).toHaveBeenCalledOnce();
  button('Stop')!.click();
  expect(actions.stop).toHaveBeenCalledOnce();
  expect(button('Loop')!.getAttribute('aria-pressed')).toBe('true');
  button('Loop')!.click();
  expect(actions.setLoop).toHaveBeenLastCalledWith(false);

  controls.show({ ...status, names: ['Fire', 'Smoke'], transport: 'stopped', loop: false });
  expect(controls.element.textContent).toBe('2 particle effects');
  expect(button('Stop')!.disabled).toBe(true);
  button('Play')!.click();
  expect(actions.play).toHaveBeenCalledOnce();

  // An effect that ran to its end can be played again.
  controls.show({ ...status, loop: false, finished: true });
  expect(button('Play')).not.toBeNull();

  controls.show(null);
  expect(controls.element.hidden).toBe(true);
});
