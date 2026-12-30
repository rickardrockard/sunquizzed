/**
 * Whether the user has moved on to something outside `within` since the request was made. A late
 * answer must then leave the focus alone. Ask before the page is changed.
 */
export function focusIsElsewhere(within: Element | null | undefined): boolean {
  const active = document.activeElement;
  return !!active && active !== document.body && !within?.contains(active);
}
