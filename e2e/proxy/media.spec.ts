import { expect, test } from '@playwright/test';
import { deleteUsers, fillRegistration, logIn, newUser } from '../login';
import { remove, upload, video } from '../media';

// Only with TRUSTED_PROXY, as a login behind an HTTPS proxy needs it.
const trusted = process.env.PROXY_TEST_TRUSTED === 'true';
const proxied = 'https://first-door:8443';

test('a video of almost 50 MB is uploaded and sought in through the HTTPS proxy', async ({
  page,
  request,
}) => {
  test.skip(!trusted, 'a login behind an HTTPS proxy needs TRUSTED_PROXY');
  const { username, password } = newUser();
  try {
    await logIn(page, proxied, () => fillRegistration(page, username, password), '/quizzes');
    // The sample with nothing after it, up to a byte under the usual limit of a video.
    const padding = Buffer.alloc(50 * 1024 * 1024 - video().length - 1);
    padding.writeUInt32BE(padding.length, 0);
    padding.write('free', 4, 'latin1');
    const data = Buffer.concat([video(), padding]);

    const response = await upload(page.request, proxied, data);
    expect(response.status(), await response.text()).toBe(201);
    const { file } = await response.json();

    // Over it, the proxy that README.md describes lets it through for the app to answer.
    const over = await upload(page.request, proxied, Buffer.concat([data, Buffer.alloc(1 << 20)]));
    expect(over.status()).toBe(413);
    expect(await over.json()).toMatchObject({ code: 'file_too_large' });

    const part = await page.request.get(`${proxied}/media/${file}`, {
      headers: { Range: `bytes=${data.length - 100}-` },
    });
    expect(part.status()).toBe(206);
    expect(part.headers()['content-range']).toBe(
      `bytes ${data.length - 100}-${data.length - 1}/${data.length}`,
    );
    expect((await remove(page.request, proxied, file)).status()).toBe(204);
  } finally {
    await deleteUsers(request, username);
  }
});
