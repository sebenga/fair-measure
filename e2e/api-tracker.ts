import type { Page, Request, Response } from "@playwright/test";

export type TrackedApiCall = {
  method: string;
  url: string;
  path: string;
  status: number;
  ok: boolean;
  contentType: string;
  startedAt: number;
  finishedAt: number;
};

/**
 * Watches `/api/v1` traffic while the page is used. Use around click sequences
 * to assert each request finished with an expected status / JSON body.
 */
export class ApiTracker {
  readonly calls: TrackedApiCall[] = [];
  private readonly pending = new Map<Request, number>();
  private attached = false;

  constructor(
    private readonly page: Page,
    private readonly pathPrefix = "/api/v1",
  ) {}

  start(): void {
    if (this.attached) return;
    this.attached = true;
    this.page.on("request", this.onRequest);
    this.page.on("response", this.onResponse);
  }

  stop(): void {
    if (!this.attached) return;
    this.attached = false;
    this.page.off("request", this.onRequest);
    this.page.off("response", this.onResponse);
  }

  reset(): void {
    this.calls.length = 0;
    this.pending.clear();
  }

  /** Wait until in-flight API requests settle (or timeout). */
  async settle(timeoutMs = 15_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (this.pending.size > 0 && Date.now() < deadline) {
      await this.page.waitForTimeout(100);
    }
  }

  byPath(substring: string): TrackedApiCall[] {
    return this.calls.filter((call) => call.path.includes(substring));
  }

  failed(): TrackedApiCall[] {
    return this.calls.filter((call) => !call.ok);
  }

  summary(): string {
    if (!this.calls.length) return "(no API calls)";
    return this.calls
      .map((call) => `${call.method} ${call.path} → ${call.status}`)
      .join("\n");
  }

  private readonly onRequest = (request: Request): void => {
    if (!this.isApi(request.url())) return;
    this.pending.set(request, Date.now());
  };

  private readonly onResponse = (response: Response): void => {
    const request = response.request();
    if (!this.isApi(request.url())) return;
    const startedAt = this.pending.get(request) ?? Date.now();
    this.pending.delete(request);
    const url = response.url();
    let path = url;
    try {
      path = new URL(url).pathname + new URL(url).search;
    } catch {
      /* keep raw url */
    }
    this.calls.push({
      method: request.method(),
      url,
      path,
      status: response.status(),
      ok: response.ok(),
      contentType: response.headers()["content-type"] || "",
      startedAt,
      finishedAt: Date.now(),
    });
  };

  private isApi(url: string): boolean {
    try {
      return new URL(url).pathname.startsWith(this.pathPrefix);
    } catch {
      return url.includes(this.pathPrefix);
    }
  }
}
