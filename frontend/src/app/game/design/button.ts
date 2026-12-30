/** What the page's button to send says, for a design that is not sent by a press on it. */
export interface DesignButton {
  key: string;
  params: Record<string, number>;
  ready: boolean;
  /** A press; false when it only asked whether to send with parts missing. */
  press: () => boolean;
  /** With several parts, what is filled in is kept on the server. */
  draft: boolean;
}
