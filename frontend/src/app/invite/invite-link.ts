/** A new link to an invite. The token is not sent again. */
export interface InviteLink {
  id: string;
  token: string;
  expiresAt: string;
}

export function parseLink(body: unknown): InviteLink {
  const link = body as Partial<InviteLink> | null;
  if (typeof link?.token !== 'string' || typeof link.id !== 'string') {
    throw new Error('Unexpected response with a new invite link');
  }
  return link as InviteLink;
}
