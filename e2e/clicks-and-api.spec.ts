import { expect, test, type Locator, type Page } from "@playwright/test";

import { ApiTracker } from "./api-tracker";

/**
 * Click through public (and optional signed-in) surfaces while asserting the
 * API calls those clicks trigger respond successfully with JSON.
 *
 * Optional: E2E_EMAIL / E2E_PASSWORD for the authenticated path.
 * Optional: BASE_URL (defaults to http://localhost:8100).
 */

async function expectHealthyApis(
  tracker: ApiTracker,
  allowedStatuses: number[] = [200, 201, 204],
) {
  await tracker.settle();
  const bad = tracker.calls.filter(
    (call) =>
      !allowedStatuses.includes(call.status) &&
      call.status !== 401 &&
      call.status !== 403,
  );
  expect(bad, `Unexpected API failures:\n${tracker.summary()}`).toEqual([]);
  for (const call of tracker.calls.filter((c) => allowedStatuses.includes(c.status))) {
    expect(call.contentType, `${call.method} ${call.path}`).toMatch(/json/i);
  }
}

async function waitForAnyApi(tracker: ApiTracker, timeoutMs = 12_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (tracker.calls.length === 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

async function clickAndWaitForApi(
  page: Page,
  tracker: ApiTracker,
  locator: Locator,
  pathHint?: string,
) {
  const before = tracker.calls.length;
  await locator.click();
  await tracker.settle();
  await waitForAnyApi(tracker);
  if (pathHint) {
    const matched = tracker.calls.slice(before).some((call) => call.path.includes(pathHint));
    expect(
      matched,
      `Expected an API call matching "${pathHint}" after click.\n${tracker.summary()}`,
    ).toBeTruthy();
  }
}

test.describe("clicks and API responses", () => {
  test("public nav clicks load pages with healthy API traffic", async ({ page }) => {
    const tracker = new ApiTracker(page);
    tracker.start();
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));

    const home = await page.goto("/", { waitUntil: "domcontentloaded" });
    expect(home?.ok()).toBeTruthy();
    await waitForAnyApi(tracker);
    await tracker.settle();
    expect(
      tracker.calls.some(
        (call) =>
          call.path.includes("/competitions") ||
          call.path.includes("/legal/company") ||
          call.path.includes("/platform/releases"),
      ),
      `Expected landing API traffic.\n${tracker.summary()}`,
    ).toBeTruthy();
    await expectHealthyApis(tracker);

    tracker.reset();
    await page.getByRole("link", { name: /^Contact$/i }).first().click();
    await expect(page).toHaveURL(/\/contact\/?$/);
    await tracker.settle();
    await expectHealthyApis(tracker);
    expect(failures, failures.join("\n")).toEqual([]);

    tracker.reset();
    await page.goto("/tabs/competitions", { waitUntil: "domcontentloaded" });
    await waitForAnyApi(tracker);
    await tracker.settle();
    expect(
      tracker.calls.some(
        (call) =>
          call.path.includes("/competitions") || call.path.includes("/platform/releases"),
      ),
      `Expected competitions API traffic.\n${tracker.summary()}`,
    ).toBeTruthy();
    // Guests may get 401 on member-only endpoints; treat those as allowed here.
    await expectHealthyApis(tracker, [200, 201, 204, 401]);
    expect(failures, failures.join("\n")).toEqual([]);

    tracker.stop();
  });

  test("login click posts auth and returns JSON", async ({ page }) => {
    const email = process.env.E2E_EMAIL;
    const password = process.env.E2E_PASSWORD;
    test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run login API checks.");

    const tracker = new ApiTracker(page);
    tracker.start();

    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await page.getByLabel(/email/i).fill(email!);
    await page.getByLabel(/password/i).fill(password!);

    const loginResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/auth/login") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    const response = await loginResponse;
    expect(response.status(), await response.text()).toBe(200);
    expect(response.headers()["content-type"] || "").toMatch(/json/i);
    const body = await response.json();
    expect(body.access).toBeTruthy();
    expect(body.user).toBeTruthy();

    await page.waitForURL(/tabs\//, { timeout: 30_000 });
    await tracker.settle();
    await expectHealthyApis(tracker);
    tracker.stop();
  });

  test("signed-in competition clicks hit competitions APIs", async ({ page }) => {
    const email = process.env.E2E_EMAIL;
    const password = process.env.E2E_PASSWORD;
    test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run signed-in click checks.");

    const tracker = new ApiTracker(page);
    tracker.start();

    await page.goto("/login");
    await page.getByLabel(/email/i).fill(email!);
    await page.getByLabel(/password/i).fill(password!);
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await page.waitForURL(/tabs\//, { timeout: 30_000 });

    tracker.reset();
    await page.goto("/tabs/competitions", { waitUntil: "domcontentloaded" });
    await waitForAnyApi(tracker);
    await tracker.settle();
    expect(tracker.byPath("/competitions").length).toBeGreaterThan(0);
    await expectHealthyApis(tracker);

    const createLink = page.getByRole("link", { name: /new|create|start/i }).first();
    if (await createLink.isVisible().catch(() => false)) {
      tracker.reset();
      await clickAndWaitForApi(page, tracker, createLink);
      await expectHealthyApis(tracker);
    }

    tracker.stop();
  });
});
