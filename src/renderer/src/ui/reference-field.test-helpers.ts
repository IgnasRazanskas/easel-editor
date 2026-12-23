/** For tests of the fields that refer to files and objects, which are chosen in a menu. */

/** The button of such a field, which tells what it refers to after its label. */
export function referenceOf(label: string): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(
    `.object-field[aria-label^="${label}: "]`,
  );
  if (!button) throw new Error(`No field "${label}"`);
  return button;
}

/** What the field refers to, such as `None` or `textures/wood.png`. */
export function valueOf(label: string): string {
  return referenceOf(label)
    .getAttribute('aria-label')!
    .slice(label.length + 2);
}

/** Opens the menu of a field, searches it, and returns the names of what it lists. */
export function openMenu(label: string, search = ''): string[] {
  referenceOf(label).click();
  const input = document.querySelector<HTMLInputElement>('.add-search')!;
  input.value = search;
  input.dispatchEvent(new Event('input'));
  return [...document.querySelectorAll('.add-row .add-label')].map((e) => e.textContent ?? '');
}

/** Chooses what has this name in the menu of a field. */
export function chooseInMenu(label: string, name: string): void {
  openMenu(label, name);
  const rows = [...document.querySelectorAll<HTMLElement>('.add-item')];
  const row = rows.find((r) => r.querySelector('.add-label')?.textContent === name);
  if (!row) throw new Error(`No "${name}" in the menu of "${label}"`);
  row.click();
}
