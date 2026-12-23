/** What can be done with the selected objects from the Transform menus and the radial menu. */
export type ObjectAction =
  | 'set-to-view'
  | 'view-to-object'
  | 'move-to-view-center'
  | 'snap-to-grid'
  | 'drop-to-ground'
  | 'move-to-active'
  | 'move-to-origin'
  | 'reset-transform';

export const OBJECT_ACTION_LABELS: Record<ObjectAction, string> = {
  'set-to-view': 'Set Transform to View',
  'view-to-object': 'Align View to Object',
  'move-to-view-center': 'Move to View Center',
  'snap-to-grid': 'Snap to Grid',
  'drop-to-ground': 'Drop to Ground',
  'move-to-active': 'Move to Active',
  'move-to-origin': 'Move to World Origin',
  'reset-transform': 'Reset Transform',
};

/** The actions as menus list them: a separator goes between the groups. */
export const OBJECT_ACTION_GROUPS: readonly (readonly ObjectAction[])[] = [
  ['set-to-view', 'view-to-object', 'move-to-view-center'],
  ['snap-to-grid', 'drop-to-ground', 'move-to-active'],
  ['move-to-origin', 'reset-transform'],
];
