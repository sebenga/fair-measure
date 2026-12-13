import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";

import { ApiTracker } from "./api-tracker";

/**
 * Walk the Custom competition start flow: each scoring choice must stay clickable
 * after the draft API returns, and create must succeed.
 *
 * Requires E2E_EMAIL / E2E_PASSWORD.
 * Optional: BASE_URL (defaults to http://localhost:8100).
 */

function apiOrigin(baseURL: string | undefined): string {
  const url = new URL(baseURL || "http://127.0.0.1:8100");
  // Local Ionic app talks to Django on :8000; deployed apps use same-origin /api.
  if (url.port === "8100") url.port = "8000";
  return url.origin;
}

async function signIn(
  page: Page,
  request: APIRequestContext,
  email: string,
  password: string,
  baseURL: string | undefined,
): Promise<void> {
  const origin = apiOrigin(baseURL);
  const login = await request.post(`${origin}/api/v1/auth/login`, {
    data: { email, password },
  });
  expect(login.status(), await login.text()).toBe(200);
  const body = await login.json();
  expect(body.access).toBeTruthy();
  expect(body.refresh).toBeTruthy();

  await page.goto("/tabs/competitions", { waitUntil: "domcontentloaded" });
  await page.evaluate(
    ({ access, refresh, user }) => {
      localStorage.setItem("fm.access", access);
      localStorage.setItem("fm.refresh", refresh);
      localStorage.setItem("fm.user", JSON.stringify(user));
      sessionStorage.removeItem("fm.startDraft");
    },
    { access: body.access as string, refresh: body.refresh as string, user: body.user },
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("tab", { name: /My leagues|Profile/i }).first()).toBeVisible({
    timeout: 15_000,
  });
}

async function assertClickable(locator: Locator, label: string): Promise<void> {
  await expect(locator, label).toBeVisible();
  await expect(locator, `${label} enabled`).toBeEnabled();
  const box = await locator.boundingBox();
  expect(box, `${label} has a hit target`).toBeTruthy();
  expect((box?.width ?? 0) * (box?.height ?? 0), `${label} hit area`).toBeGreaterThan(0);
}

async function waitForDraftSaved(page: Page, timeoutMs = 30_000): Promise<void> {
  await expect(page.getByText(/Saved\. You can leave and find it under My leagues/i)).toBeVisible({
    timeout: timeoutMs,
  });
  await expect(page.getByRole("button", { name: /^Custom/i }).first()).toBeEnabled({
    timeout: timeoutMs,
  });
}

function choice(page: Page, title: string): Locator {
  // Titles are the leading strong text; avoid matching blurbs that reuse the words.
  return page.locator("#custom-scoring button.choice", { hasText: title }).filter({
    has: page.locator("strong", { hasText: title }),
  });
}

test.describe("custom competition start flow", () => {
  test("custom scoring choices stay clickable and draft APIs succeed", async ({
    page,
    request,
    baseURL,
  }) => {
    const email = process.env.E2E_EMAIL;
    const password = process.env.E2E_PASSWORD;
    test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run the custom create path.");

    const tracker = new ApiTracker(page);
    tracker.start();
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));

    await signIn(page, request, email!, password!, baseURL);
    await page.goto("/tabs/competitions/new", { waitUntil: "domcontentloaded" });

    // Stale past date used to 400 the draft recreate and leave scoring options missing.
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    await page.locator("#starts-on").fill(yesterday.toISOString().slice(0, 10));

    tracker.reset();
    const customCard = page.getByRole("button", { name: /^Custom/i }).first();
    await assertClickable(customCard, "Custom card");

    const createResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/competitions") &&
        response.request().method() === "POST" &&
        !response.url().includes("/demo"),
      { timeout: 30_000 },
    );
    await customCard.click();
    const created = await createResponse;
    expect(created.status(), await created.text()).toBeLessThan(400);
    expect(created.headers()["content-type"] || "").toMatch(/json/i);

    await waitForDraftSaved(page);
    await expect(page.locator("#custom-scoring")).toBeVisible();
    await expect(page.getByText(/start date cannot be in the past/i)).toHaveCount(0);

    const measure = choice(page, "Measure standard");
    const votes = choice(page, "Votes");
    const matches = choice(page, "Match results");
    const oneAtATime = choice(page, "One at a time");
    const everyone = choice(page, "Everyone on the same measure");

    for (const [locator, label] of [
      [measure, "Measure standard"],
      [votes, "Votes"],
      [matches, "Match results"],
      [oneAtATime, "One at a time"],
      [everyone, "Everyone on the same measure"],
    ] as const) {
      await assertClickable(locator, label);
    }

    tracker.reset();
    const votesPost = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/competitions") &&
        ["POST", "DELETE"].includes(response.request().method()),
      { timeout: 30_000 },
    );
    await votes.click();
    await votesPost;
    await waitForDraftSaved(page);
    await assertClickable(votes, "Votes after recreate");
    await assertClickable(measure, "Measure standard after votes");
    await expect(choice(page, "Everyone on the same measure")).toHaveCount(0);

    tracker.reset();
    const measuresPost = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/competitions") &&
        response.request().method() === "POST",
      { timeout: 30_000 },
    );
    await measure.click();
    await measuresPost;
    await waitForDraftSaved(page);
    await assertClickable(everyone, "Everyone after returning to measures");
    await everyone.click();
    await waitForDraftSaved(page);
    await expect(everyone).toHaveClass(/on/);

    tracker.reset();
    const matchesPost = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/competitions") &&
        response.request().method() === "POST",
      { timeout: 30_000 },
    );
    await matches.click();
    await matchesPost;
    await waitForDraftSaved(page);
    await assertClickable(choice(page, "League only"), "League only structure");
    await assertClickable(matches, "Match results after recreate");

    await measure.click();
    await waitForDraftSaved(page);
    const stamp = `E2E Custom ${Date.now()}`;
    await page.locator("#league-name-input").fill(stamp);
    await assertClickable(page.getByRole("button", { name: /Create draft/i }), "Create draft");

    const patchResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/competitions/") &&
        response.request().method() === "PATCH",
      { timeout: 30_000 },
    );
    await page.getByRole("button", { name: /Create draft/i }).click();
    const patched = await patchResponse;
    expect(patched.status(), await patched.text()).toBeLessThan(400);
    await page.waitForURL(/tabs\/competitions\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expect(page.getByText(stamp).first()).toBeVisible();

    const failed = tracker.failed().filter((call) => call.status >= 500);
    expect(failed, `Server errors:\n${tracker.summary()}`).toEqual([]);
    expect(failures, failures.join("\n")).toEqual([]);
    tracker.stop();
  });
});
