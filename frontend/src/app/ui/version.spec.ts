import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  answer,
  close,
  loseConnection,
  open,
  page,
  runs,
  signedIn,
  until,
} from '../testing/harness';

const version = () => page.querySelector('app-version')?.textContent?.trim();

describe('the version that runs', () => {
  beforeEach(() => signedIn(null));
  afterEach(close);

  it('is at the end of the start page', async () => {
    await open('/');
    await until(() => expect(page.querySelector('app-version')).not.toBeNull());
    expect(version()).toBe('');
    await answer('GET', '/api/info', { message: 'Hi', version: '1.2.0' });
    expect(version()).toBe('Sunquizzed 1.2.0');
  });

  it('is at the end of a page in the shell', async () => {
    await open('/account');
    await until(() => expect(version()).toBe('Sunquizzed 1.2.0'));
  });

  it('is not said when the server cannot be asked', async () => {
    runs(undefined);
    await open('/account');
    await until(() => expect(page.querySelector('app-version')).not.toBeNull());
    await loseConnection('GET', '/api/info');
    expect(version()).toBe('');
    expect(page.querySelector('[role=alert]')).toBeNull();
  });

  it('is not on the page where a player joins', async () => {
    await open('/play');
    expect(page.querySelector('app-version')).toBeNull();
  });
});
