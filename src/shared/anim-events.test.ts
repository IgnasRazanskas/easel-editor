import { expect, it } from 'vitest';
import { animEventsToJson, eventNameProblem, parseAnimEvents, setAnimEvents } from './anim-events';

it('keeps the events of clips in the order of their times', () => {
  const step = (time: number) => ({ time, name: 'step' });
  let events = setAnimEvents({}, 'Walk.anim.glb', [step(0.5), step(7 / 30)]);
  expect(events).toEqual({ 'Walk.anim.glb': [step(0.2333), step(0.5)] });
  events = setAnimEvents(events, 'Idle.anim.glb', [step(0)]);
  expect(parseAnimEvents(animEventsToJson(events))).toEqual(events);
  expect(Object.keys(setAnimEvents(events, 'Walk.anim.glb', []))).toEqual(['Idle.anim.glb']);
});

it('leaves out what is not valid in the file', () => {
  expect(parseAnimEvents('not json')).toEqual({});
  const list = [{ time: 1, name: 'ok' }, { time: -1, name: 'a' }, { name: 'b' }, { time: 1 }, 3];
  const reserved = [{ time: 0, name: 'set' }];
  const text = JSON.stringify({ clips: { 'a.anim.glb': list, 'b.anim.glb': reserved, c: 1 } });
  expect(parseAnimEvents(text)).toEqual({ 'a.anim.glb': [{ time: 1, name: 'ok' }] });
  expect(eventNameProblem('settle')).toBeNull();
  expect(eventNameProblem('set_speed')).toMatch(/engine uses/);
  expect(eventNameProblem(' ')).toMatch(/needs a name/);
});
