/** What the page's button to send says. */
export interface DesignButton {
  key: string;
  params: Record<string, number>;
  ready: boolean;
  /** A press; false when it only asked whether to send with parts missing. */
  press: () => boolean;
}
