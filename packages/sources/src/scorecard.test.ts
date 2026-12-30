import { describe, expect, it } from "vitest";
import type { FetchResponse, ReadJsonOptions } from "./reader";
import {
  DEFAULT_SCORECARD_BASE_URL,
  readScorecard,
  type ScorecardOptions,
} from "./scorecard";

// @ts-expect-error Node built-in is available in Vitest but not in Workers types.
import { readFileSync } from "node:fs";

const example = JSON.parse(
  readFileSync("packages/sources/src/examples/scorecard.json", "utf8"),
) as Record<string, unknown>;

const PROJECT = {
  host: "github.com",
  owner: "ossf",
  name: "scorecard",
};

interface RecordedCall {
  address: string;
  headers: Record<string, string>;
}

function reply(status: number, body: unknown): FetchResponse {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    status,
    headers: {},
    text: async () => text,
  };
}

function makeReader(
  responses: Array<FetchResponse | Error>,
  options: Partial<ScorecardOptions> = {},
) {
  let now = Date.parse("2026-05-01T10:00:00.000Z");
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

  const fullOptions: ScorecardOptions = {
    fetch,
    wait: async () => undefined,
    clock: () => now,
    timeoutMs: 10_000,
    maxTries: 1,
    maxBytes: 100_000,
    ...options,
  };

  return { fullOptions, calls, advance: (ms: number) => (now += ms) };
}

describe("readScorecard", () => {
  it("reads the saved example with its score, date and checks", async () => {
    const { fullOptions, calls } = makeReader([reply(200, example)]);

    const result = await readScorecard(PROJECT, fullOptions);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.address).toBe(
      `${DEFAULT_SCORECARD_BASE_URL}/github.com/ossf/scorecard`,
    );
    expect(result).toEqual({
      ok: true,
      value: {
        score: 8.4,
        date: "2026-12-30T01:46:40Z",
        checks: example.checks,
      },
      read_at: "2026-05-01T10:00:00.000Z",
    });
    expect(result.ok && result.value.checks).toHaveLength(18);
  });

  it("uses the address from the settings", async () => {
    const { fullOptions, calls } = makeReader(
      [reply(200, example)],
      { baseUrl: "https://api.scorecard.dev/projects/" },
    );

    await readScorecard(PROJECT, fullOptions);

    expect(calls[0]?.address).toBe(
      "https://api.scorecard.dev/projects/github.com/ossf/scorecard",
    );
  });

  it("gives null for every missing field", async () => {
    const { fullOptions } = makeReader([reply(200, {})]);

    const result = await readScorecard(PROJECT, fullOptions);

    expect(result).toEqual({
      ok: true,
      value: { score: null, date: null, checks: null },
      read_at: "2026-05-01T10:00:00.000Z",
    });
  });

  it("keeps the fields that are there when one is missing", async () => {
    const { fullOptions } = makeReader([
      reply(200, { date: "2026-12-30T01:46:40Z", checks: [] }),
    ]);

    const result = await readScorecard(PROJECT, fullOptions);

    expect(result).toEqual({
      ok: true,
      value: { score: null, date: "2026-12-30T01:46:40Z", checks: [] },
      read_at: "2026-05-01T10:00:00.000Z",
    });
  });

  it("gives null for a field of another kind", async () => {
    const { fullOptions } = makeReader([
      reply(200, {
        score: "8.4",
        date: { value: "2026-12-30" },
        checks: [
          { name: 42, score: "10" },
          { name: "Maintained", score: 10 },
          null,
          { name: "License" },
        ],
      }),
    ]);

    const result = await readScorecard(PROJECT, fullOptions);

    expect(result).toEqual({
      ok: true,
      value: {
        score: null,
        date: null,
        checks: [
          { name: null, score: null },
          { name: "Maintained", score: 10 },
          { name: "License", score: null },
        ],
      },
      read_at: "2026-05-01T10:00:00.000Z",
    });
  });

  it("gives null for checks when the source gives another kind", async () => {
    const { fullOptions } = makeReader([
      reply(200, { score: 7.5, checks: "none" }),
    ]);

    const result = await readScorecard(PROJECT, fullOptions);

    expect(result).toEqual({
      ok: true,
      value: { score: 7.5, date: null, checks: null },
      read_at: "2026-05-01T10:00:00.000Z",
    });
  });

  it("says not scanned when the project is not in the weekly scan", async () => {
    const { fullOptions, calls } = makeReader([reply(404, "")]);

    const result = await readScorecard(PROJECT, fullOptions);

    expect(result).toEqual({
      ok: false,
      reason: "not scanned",
      read_at: "2026-05-01T10:00:00.000Z",
    });
    expect(calls).toHaveLength(1);
  });

  it("reports a failed source without throwing", async () => {
    const { fullOptions } = makeReader([new Error("network down")]);

    const result = await readScorecard(PROJECT, fullOptions);

    expect(result).toEqual({
      ok: false,
      reason: "lost connection",
      read_at: "2026-05-01T10:00:00.000Z",
    });
  });

  it("reports an HTTP error with its status", async () => {
    const { fullOptions } = makeReader([reply(500, { error: "boom" })]);

    const result = await readScorecard(PROJECT, fullOptions);

    expect(result).toEqual({
      ok: false,
      reason: "http 500",
      read_at: "2026-05-01T10:00:00.000Z",
    });
  });

  it("does not let one failed read take the next one with it", async () => {
    const { fullOptions } = makeReader([
      new Error("network down"),
      reply(200, example),
    ]);

    const first = await readScorecard(PROJECT, fullOptions);
    const second = await readScorecard(PROJECT, fullOptions);

    expect(first.ok).toBe(false);
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.value.score).toBe(8.4);
  });

  it("accepts a project string and rejects an invalid project", async () => {
    const { fullOptions, calls } = makeReader([
      reply(200, example),
      reply(200, example),
    ]);

    const fromString = await readScorecard("github.com/ossf/scorecard", fullOptions);
    const invalid = await readScorecard("not a project", fullOptions);

    expect(fromString.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(invalid).toEqual({
      ok: false,
      reason: "invalid project",
      read_at: "2026-05-01T10:00:00.000Z",
    });
  });
});
