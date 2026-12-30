import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  account,
  accounts,
  deleteUsers,
  newUser,
  refuseToTakeQuizzes,
  register,
  userIds,
} from '../login';

const base = new URL(process.env.BASE_URL!).origin;

test.beforeAll(refuseToTakeQuizzes);

/** The header that a page of the app sends with a change, from the cookie. */
async function proof(browser: APIRequestContext) {
  const { cookies } = await browser.storageState();
  return { 'X-XSRF-TOKEN': cookies.find(({ name }) => name === 'XSRF-TOKEN')!.value };
}

async function createQuiz(browser: APIRequestContext) {
  const title = `E2E Account ${randomUUID()}`;
  const response = await browser.post(`${base}/api/quizzes`, {
    data: { title },
    headers: await proof(browser),
  });
  expect(response.status()).toBe(201);
  return { title, id: (await response.json()).id as string };
}

async function titles(browser: APIRequestContext) {
  const response = await browser.get(`${base}/api/quizzes`);
  expect(response.status()).toBe(200);
  const { quizzes } = await response.json();
  return (quizzes as { title: string }[]).map(({ title }) => title);
}

test('a user has their own quizzes, and deleting the account removes all of it', async ({
  playwright,
  request,
}) => {
  const [anna, bo] = [newUser(), newUser()];
  const contexts = await Promise.all(Array.from({ length: 3 }, () => playwright.request.newContext()));
  const [annas, bos, bosOther] = contexts;
  try {
    // Anna first: were Bo's the earliest account, deleting it would delete what it took over.
    await register(annas, base, anna);
    await register(bos, base, bo);
    const boId = await userIds(request, [bo.username]);
    const hers = await createQuiz(annas);
    const his = await createQuiz(bos);

    expect(await titles(bos)).toEqual([his.title]);
    expect((await bos.get(`${base}/api/quizzes/${hers.id}`)).status()).toBe(404);

    // Bo again, from another browser: Keycloak asks for the password there.
    const form = await (await bosOther.get(`${base}/api/login/keycloak`)).text();
    const action = /action="([^"]*\/login-actions\/authenticate[^"]*)"/.exec(form)![1];
    await bosOther.post(new URL(action.replaceAll('&amp;', '&'), base).href, { form: bo });
    expect(await titles(bosOther)).toEqual([his.title]);

    const deleted = await bos.delete(`${base}/api/account`, { headers: await proof(bos) });
    expect(deleted.status()).toBe(204);

    expect(await account(bos, base)).toBeNull();
    expect((await bos.storageState()).cookies.map(({ name }) => name)).not.toContain('sunquizzed-login');
    expect(await userIds(request, [bo.username])).toEqual([]);
    expect(await accounts(boId)).toBe(0);
    // The other browser is logged out too: it reaches no quiz any more.
    expect(await account(bosOther, base)).toEqual({ lapsed: true });
    expect((await bosOther.get(`${base}/api/quizzes`)).status()).toBe(401);
    expect((await bosOther.get(`${base}/api/quizzes/${his.id}`)).status()).toBe(401);
    // Anna is not touched.
    expect(await titles(annas)).toContain(hers.title);
  } finally {
    await deleteUsers(request, anna.username, bo.username);
    await Promise.all(contexts.map((browser) => browser.dispose()));
  }
});
