import type { NetworkObjectComponent } from '../core/components/network';
import type { Editor } from '../core/editor';
import { checkboxField, selectField, textField, withProperties, type Field } from './fields';

export function networkFields({ history }: Editor, objects: NetworkObjectComponent[]): Field[] {
  const sync = (property: 'syncPosition' | 'syncRotation' | 'syncScale', label: string): Field =>
    checkboxField(
      label,
      objects,
      (o) => o.getProperty(property),
      (o, value) => o.setProperty(property, value),
      history,
    );
  return withProperties(
    [
      selectField(
        'Authority',
        [
          { value: 'server', label: 'Server' },
          { value: 'owner', label: 'Owner' },
        ],
        objects,
        (o) => o.getProperty('authority'),
        (o, value) => o.setProperty('authority', value === 'owner' ? 'owner' : 'server'),
        history,
      ),
      textField(
        'Behaviour',
        objects,
        (o) => o.getProperty('behaviour'),
        (o, value) => o.setProperty('behaviour', value.trim()),
        history,
        'None',
      ),
      sync('syncPosition', 'Sync Position'),
      sync('syncRotation', 'Sync Rotation'),
      sync('syncScale', 'Sync Scale'),
    ],
    ['authority', 'behaviour', 'syncPosition', 'syncRotation', 'syncScale'],
  );
}
