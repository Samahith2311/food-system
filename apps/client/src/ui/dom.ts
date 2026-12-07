// Tiny DOM helpers. Text is always set with textContent, never innerHTML.
export type Child = Node | string | null | undefined | false;
export type Attrs = Record<string, string | number | boolean | ((ev: Event) => void) | undefined>;
