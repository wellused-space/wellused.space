import { describe, expect, it } from "vitest";
import {
  nullable,
  nullableBoolean,
  nullableDate,
  nullableNumber,
  nullableText,
  nullableYesNo,
  readJson,
  type FetchResponse,
  type ReadJsonOptions,
} from "@wellused/sources/reader";

interface RecordedCall {
  address: string;
  headers: Record<string, string>;
}

function reply(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): FetchResponse {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    status,
    headers,
    text: async () => text,
  };
}

function makeReader(
  responses: Array<FetchResponse | Error>,
  options: Partial<ReadJsonOptions> = {},
) {
  let now = Date.parse("2026-05-01T10:00:00.000Z");
  const waited: number[] = [];
  const calls: RecordedCall[] = [];
  let index = 0;

  const fetch: ReadJsonOptions["fetch"] = async (address, init) => {
    calls.push({ address, headers: { ...init.headers } });
    const next = responses[index];
    index += 1;
    if (next === undefined) throw new Error("no more fake responses");
    if (next instanceof Error) throw next;
    return next;
  };

  const wait = async (milliseconds: number) => {
    waited.push(milliseconds);
    now += milliseconds;
  };

  const fullOptions: ReadJsonOptions = {
    fetch,
    wait,
    clock: () => now,
    timeoutMs: 10_000,
    maxTries: 3,
    maxBytes: 1000,
    ...options,
  };

  return { fullOptions, waited, calls, advance: (ms: number) => (now += ms) };
}

const URL_OK = "https://api.github.com/repos/wellused/demo";

describe("readJson", () => {
  it("reads a good answer and records when it was read", async () => {
    const { fullOptions, calls } = makeReader([reply(200, { a: 1 })]);

    const result = await readJson(URL_OK, fullOptions);

    expect(result).toEqual({
      ok: true,
      value: { a: 1 },
      read_at: "2026-05-01T10:00:00.000Z",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.address).toBe(URL_OK);
    expect(calls[0]?.headers.accept).toBe("application/json");
  });

  it("sends JSON via POST on every retry with the usual protections", async () => {
    const requests: Array<{ method: string; body?: string; headers: Record<string, string> }> = [];
    const reader = makeReader([reply(503, {}), reply(200, { ok: true })], { jsonBody: { query: "query { viewer { id } }" }, token: "secret" });
    const fetch = reader.fullOptions.fetch;
    reader.fullOptions.fetch = async (address, init) => {
      requests.push({ method: init.method, body: init.body, headers: init.headers });
      return fetch(address, init);
    };
    expect((await readJson(URL_OK, reader.fullOptions)).ok).toBe(true);
    expect(requests).toHaveLength(2);
    for (const request of requests) {
      expect(request.method).toBe("POST");
      expect(JSON.parse(request.body ?? "{}")).toEqual({ query: "query { viewer { id } }" });
      expect(request.headers["content-type"]).toBe("application/json");
      expect(request.headers.authorization).toBe("Bearer secret");
      expect(request.body).not.toContain("secret");
    }
    const blocked = makeReader([reply(200, {})], { jsonBody: {} });
    expect((await readJson("https://evil.example/", blocked.fullOptions)).ok).toBe(false);
    expect(blocked.calls).toHaveLength(0);
    const large = makeReader([reply(200, { value: "oversize" })], { jsonBody: {}, maxBytes: 2 });
    expect((await readJson(URL_OK, large.fullOptions)).ok).toBe(false);
  });

  it("treats 404 as not found and does not try again", async () => {
    const { fullOptions, calls } = makeReader([
      reply(404, { message: "Not Found" }),
      reply(200, { shouldNotBeRead: true }),
    ]);

    const result = await readJson(URL_OK, fullOptions);

    expect(result).toEqual({
      ok: false,
      reason: "not found",
      read_at: "2026-05-01T10:00:00.000Z",
    });
    expect(calls).toHaveLength(1);
  });

  it("tries again on 429 and respects Retry-After", async () => {
    const { fullOptions, calls, waited } = makeReader([
      reply(429, { message: "slow down" }, { "Retry-After": "2" }),
      reply(200, { ok: true }),
    ]);

    const result = await readJson(URL_OK, fullOptions);

    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(waited).toEqual([2000]);
  });

  it("gives up when Retry-After is longer than the time limit", async () => {
    const { fullOptions, calls, waited } = makeReader(
      [reply(429, {}, { "Retry-After": "60" })],
      { timeoutMs: 10_000 },
    );

    const result = await readJson(URL_OK, fullOptions);

    expect(result).toEqual({
      ok: false,
      reason: "time limit",
      read_at: "2026-05-01T10:00:00.000Z",
    });
    expect(calls).toHaveLength(1);
    expect(waited).toEqual([]);
  });

  it("tries again on 502, 503 and 504, and on a lost connection", async () => {
    for (const status of [502, 503, 504]) {
      const { fullOptions, calls } = makeReader([
        reply(status, {}),
        reply(200, { status }),
      ]);
      const result = await readJson(URL_OK, fullOptions);
      expect(result.ok).toBe(true);
      expect(calls).toHaveLength(2);
    }

    const { fullOptions, calls } = makeReader([
      new Error("connection reset"),
      reply(200, { back: true }),
    ]);
    const result = await readJson(URL_OK, fullOptions);
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it("stops after the number of tries runs out", async () => {
    const { fullOptions, calls } = makeReader(
      [reply(503, {}), reply(503, {}), reply(503, {})],
      { maxTries: 2 },
    );

    const result = await readJson(URL_OK, fullOptions);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("http 503");
    expect(calls).toHaveLength(2);
  });

  it("rejects an answer that is too large by header or by body", async () => {
    const fromHeader = makeReader([
      reply(200, { big: "x".repeat(2000) }, { "content-length": "2000" }),
    ]);
    const headerResult = await readJson(URL_OK, fromHeader.fullOptions);
    expect(headerResult.ok).toBe(false);
    if (!headerResult.ok) expect(headerResult.reason).toBe("too large");

    const fromBody = makeReader([reply(200, { big: "x".repeat(2000) })], {
      maxBytes: 100,
    });
    const bodyResult = await readJson(URL_OK, fromBody.fullOptions);
    expect(bodyResult.ok).toBe(false);
    if (!bodyResult.ok) expect(bodyResult.reason).toBe("too large");
  });

  it("reports no JSON", async () => {
    const { fullOptions } = makeReader([reply(200, "<html>not json</html>")]);

    const result = await readJson(URL_OK, fullOptions);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not JSON");
  });

  it("stops when the time limit is used up", async () => {
    // Move the caller's clock past the limit while fetch is in flight.
    const reader = makeReader([reply(200, { late: true })], {
      timeoutMs: 500,
    });
    const innerFetch = reader.fullOptions.fetch;
    reader.fullOptions.fetch = async (address, init) => {
      const response = await innerFetch(address, init);
      reader.advance(1000);
      return response;
    };

    const result = await readJson(URL_OK, reader.fullOptions);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("time limit");
  });

  it("allows only https and the hosts from decision 006", async () => {
    const blocked = [
      "http://api.github.com/repos/wellused/demo",
      "https://evil.example/repos/wellused/demo",
      "https://api.github.com.evil.example/repo",
      "https://user:pass@api.github.com/repo",
      "ftp://api.github.com/repo",
      "not a url",
    ];
    for (const address of blocked) {
      const { fullOptions, calls } = makeReader([reply(200, {})]);
      const result = await readJson(address, fullOptions);
      expect(result).toEqual({
        ok: false,
        reason: "not allowed",
        read_at: "2026-05-01T10:00:00.000Z",
      });
      expect(calls).toHaveLength(0);
    }

    const allowed = [
      "https://api.github.com/repos/wellused/demo",
      "https://api.scorecard.dev/projects/github.com/wellused/demo",
      "https://api.deps.dev/v3/systems/npm/packages/left-pad",
      "https://api.osv.dev/v1/query",
      "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
    ];
    for (const address of allowed) {
      const { fullOptions } = makeReader([reply(200, { ok: true })]);
      const result = await readJson(address, fullOptions);
      expect(result.ok).toBe(true);
    }
  });

  it("sends the token in a header and never shows it in an address or reason", async () => {
    const token = "ghp_super_secret_token_123";
    const { fullOptions, calls } = makeReader(
      [new Error(`failed with ${token}`), reply(500, {})],
      { token, maxTries: 2 },
    );
    fullOptions.fetch = async (address, init) => {
      calls.push({ address, headers: { ...init.headers } });
      throw new Error(`connection failed with token ${token}`);
    };

    const result = await readJson(URL_OK, fullOptions);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).not.toContain(token);
    }
    expect(JSON.stringify(result)).not.toContain(token);
    expect(calls[0]?.address).not.toContain(token);
    expect(calls[0]?.headers.authorization).toBe(`Bearer ${token}`);
  });

  it("does not put a token in the address when none is given", async () => {
    const { fullOptions, calls } = makeReader([reply(200, {})]);
    await readJson(URL_OK, fullOptions);
    expect(calls[0]?.headers.authorization).toBeUndefined();
    expect(calls[0]?.address).toBe(URL_OK);
  });
});

describe("nullable helpers", () => {
  it("reads a number or gives null", () => {
    expect(nullableNumber(42)).toBe(42);
    expect(nullableNumber(0)).toBe(0);
    expect(nullableNumber(-1.5)).toBe(-1.5);
    expect(nullableNumber("42")).toBeNull();
    expect(nullableNumber(Number.NaN)).toBeNull();
    expect(nullableNumber(Infinity)).toBeNull();
    expect(nullableNumber(null)).toBeNull();
    expect(nullableNumber(undefined)).toBeNull();
    expect(nullableNumber(true)).toBeNull();
    expect(nullable.number(3)).toBe(3);
  });

  it("reads text or gives null", () => {
    expect(nullableText("hello")).toBe("hello");
    expect(nullableText("")).toBe("");
    expect(nullableText(12)).toBeNull();
    expect(nullableText(null)).toBeNull();
    expect(nullableText({})).toBeNull();
    expect(nullable.text("x")).toBe("x");
  });

  it("reads a yes or no or gives null", () => {
    expect(nullableBoolean(true)).toBe(true);
    expect(nullableBoolean(false)).toBe(false);
    expect(nullableYesNo(true)).toBe(true);
    expect(nullableBoolean("true")).toBeNull();
    expect(nullableBoolean(1)).toBeNull();
    expect(nullableBoolean(null)).toBeNull();
    expect(nullable.boolean(false)).toBe(false);
    expect(nullable.yesNo(true)).toBe(true);
  });

  it("reads a date or gives null", () => {
    expect(nullableDate("2026-01-02T03:04:05Z")).toBe("2026-01-02T03:04:05Z");
    expect(nullableDate("not a date")).toBeNull();
    expect(nullableDate("")).toBeNull();
    expect(nullableDate(1767323045000)).toBe("2026-01-02T03:04:05.000Z");
    expect(nullableDate(null)).toBeNull();
    expect(nullableDate(123)).not.toBeNull();
    expect(nullable.date("2026-01-02T03:04:05Z")).toBe("2026-01-02T03:04:05Z");
  });
});
