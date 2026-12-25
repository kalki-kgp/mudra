type Child = Node | string | null | false;
type Props<K extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[K], "style">> & {
  aria?: Record<string, string>;
};

/** Makes an element. Text always goes in as text, so nothing anyone says can become HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Props<K> = {}, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const { aria, ...rest } = props;
  const el = Object.assign(document.createElement(tag), rest);
  for (const [name, value] of Object.entries(aria ?? {})) el.setAttribute(`aria-${name}`, value);
  el.append(...children.filter((c) => c !== null && c !== false));
  return el;
}

export function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is missing from the page`);
  return el as T;
}
