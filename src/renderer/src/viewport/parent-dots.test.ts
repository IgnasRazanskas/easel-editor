import { expect, it } from 'vitest';
import { GameObject } from '../core/game-object';
import { Scene } from '../core/scene';
import { parentsOf } from './parent-dots';

it('finds the parents of the selected objects that have a gizmo', () => {
  const scene = new Scene();
  const parent = scene.add(new GameObject('Parent'));
  const a = scene.add(new GameObject('A'), parent);
  const b = scene.add(new GameObject('B'), parent);
  const inside = scene.add(new GameObject('Inside'), a);

  expect([...parentsOf([])]).toEqual([]);
  expect([...parentsOf([parent])]).toEqual([]);
  expect([...parentsOf([a, b])]).toEqual([parent]);
  expect([...parentsOf([inside])]).toEqual([a]);
  // They move with the selected object above them.
  expect([...parentsOf([parent, inside])]).toEqual([]);
  expect([...parentsOf([a, inside])]).toEqual([parent]);
});
