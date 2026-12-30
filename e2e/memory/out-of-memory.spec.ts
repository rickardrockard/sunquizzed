import { expect, test } from '@playwright/test';
import { deleteUsers, newUser, register } from '../login';
import { png, upload } from '../media';

test('a backend that runs out of memory comes back', async ({ request, baseURL }) => {
  const base = baseURL!;
  const user = newUser();
  try {
    await register(request, base, user);
    // A few kilobytes that decode to 96 MB.
    const response = await upload(request, base, png(4000, 3000, true));
    expect(response.status()).toBeGreaterThanOrEqual(500);

    await expect
      .poll(async () => (await request.get(`${base}/api/info`)).status(), { timeout: 90_000 })
      .toBe(200);
  } finally {
    await deleteUsers(request, user.username);
  }
});
