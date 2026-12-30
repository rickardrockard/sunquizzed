export const MAX_EMAIL = 254;
/** What browsers accept in an email field, with a dot in the domain as the server requires. */
const EMAIL =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

/** What the server would say of an address that is not empty; undefined if it takes it. */
export function emailFault(email: string) {
  if (email.length > MAX_EMAIL) {
    return { kind: 'too_long', max: MAX_EMAIL };
  }
  return EMAIL.test(email) ? undefined : { kind: 'invalid' };
}
