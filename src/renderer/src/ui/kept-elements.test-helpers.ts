/** What an element shows, whatever the order in which its attributes and classes were set. */
export function contentsOf(element: Element): unknown {
  const attributes = [...element.attributes].map(({ name, value }) => [
    name,
    name === 'class' ? value.split(' ').filter(Boolean).sort() : value,
  ]);
  const children = [...element.childNodes].map((child) =>
    child instanceof Element ? contentsOf(child) : child.textContent,
  );
  return [element.tagName, attributes.sort(), children];
}
