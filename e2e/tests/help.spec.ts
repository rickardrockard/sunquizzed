import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { test } from "../host";

// Help in the app and the manual.

test("help in the studio leaves an unsaved question as it was", async ({
  page,
  request,
}) => {
  const created = await request.post("/api/quizzes", {
    data: { title: `E2E Help ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  const { id } = await created.json();

  // The texts are fetched at need: without them the dialog says so, and can try again.
  let lost = true;
  await page.route("**/*.js", async (route) => {
    const response = await route.fetch();
    if (
      lost &&
      (await response.text()).includes("A question is built from areas")
    )
      return route.abort();
    await route.fulfill({ response });
  });
  await page.goto(`/quizzes/${id}`);
  await page.getByRole("button", { name: "Add question" }).click();
  await page.getByRole("button", { name: /True or false A question/ }).click();
  const sentence = page.getByRole("textbox", {
    name: "Write your question or a text",
  });
  await sentence.fill("Is this kept?");

  // By keyboard: opened with Enter, closed with Escape or "Close", and back where one was.
  const mark = page.getByRole("button", { name: "Help", exact: true }).first();
  await mark.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("The help could not be fetched.");
  lost = false;
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(
    dialog.getByRole("link", { name: "More in the manual" }),
  ).toHaveAttribute("href", /^\/manual#/);
  await expect(dialog).not.toContainText("could not be fetched");
  await dialog.getByRole("button", { name: "Close" }).click();

  await expect(page.locator("dialog")).toHaveCount(0);
  const again = page.getByRole("button", { name: /^Help/ }).first();
  await expect(again).toBeFocused();
  await again.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(again).toBeFocused();
  await expect(sentence).toHaveValue("Is this kept?");

  const { version } = await (await request.get(`/api/quizzes/${id}`)).json();
  expect(
    (await request.delete(`/api/quizzes/${id}?version=${version}`)).status(),
  ).toBe(204);
});

test("the manual is read without logging in, and leads to the text in the address", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 640 },
  });
  const page = await context.newPage();
  await page.goto("/manual#privacy");

  await expect(
    page.getByRole("heading", { level: 1, name: "Manual" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Getting started" }),
  ).toBeAttached();
  await expect(page.locator("#privacy")).toBeFocused();
  await expect(page.locator("#privacy")).toBeInViewport();
  await context.close();
});
