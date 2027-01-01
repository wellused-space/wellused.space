/**
 * Reading a JSON source in one careful way for every module.
 *
 * The caller supplies the network, the clock, the waiting function and the
 * limits. Nothing here reads global state, and a failed source never throws.
 */

export type FetchHeaders =
  | { get(name: string): string | null }
  | Record<string, string | undefined>
  | undefined;

export interface FetchResponse {
  status: number;
  headers?: FetchHeaders;
  ok?: boolean;
  text?: () => Promise<string>;
  arrayBuffer?: () => Promise<ArrayBuffer>;
  json?: () => Promise<unknown>;
  body?: unknown;
}

export interface FetchInit {
  method: string;
  headers: Record<string, string>;
  signal?: unknown;
  body?: string;
}

export type FetchLike = (
  address: string,
  init: FetchInit,
) => Promise<FetchResponse>;

export type WaitLike = (milliseconds: number) => Promise<void>;

export interface ReadSettings {
  /** The most time one read may take in all, in milliseconds. */
  timeoutMs?: number;
  /** The most attempts, including the first one. */
  maxTries?: number;
  /** The largest answer body accepted, in bytes. */
  maxBytes?: number;
}

export interface ReadJsonOptions extends ReadSettings {
  fetch: FetchLike;
  wait?: WaitLike;
  /** The clock used for read_at, the time limit and Retry-After dates. */
  clock?: () => number | Date;
  /** Another name for clock. */
  now?: () => number | Date;
  /** Limits may also be given together in one object. */
  settings?: ReadSettings;
  /** A token sent in the Authorization header, never in the address. */
  token?: string;
  /** Extra headers for a source that asks for them. */
  headers?: Record<string, string>;
  /** JSON value to send via POST; absent means GET. */
  jsonBody?: unknown;
  // Long-form aliases for the settings.
  timeLimitMs?: number;
  tries?: number;
  largestBytes?: number;
}

export type ReadResult =
  | { ok: true; value: unknown; read_at: string }
  | { ok: false; reason: string; read_at: string };

export const ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  "api.github.com",
  "api.scorecard.dev",
  "api.deps.dev",
  "api.osv.dev",
  "www.cisa.gov",
]);

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_TRIES = 3;
export const DEFAULT_MAX_BYTES = 1_000_000;

const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([
  429, 502, 503, 504,
]);

function defaultWait(milliseconds: number): Promise<void> {
  const schedule = (
    globalThis as {
      setTimeout?: (callback: () => void, delay: number) => unknown;
    }
  ).setTimeout;
  if (typeof schedule !== "function") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    schedule(() => resolve(), milliseconds);
  });
}

function defaultClock(): number {
  return Date.now();
}

function clockValue(clock: () => number | Date): number {
  const value = clock();
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return Date.now();
}

function isoAt(clock: () => number | Date): string {
  return new Date(clockValue(clock)).toISOString();
}

interface ParsedAddress {
  protocol: string;
  username: string;
  password: string;
  port: string;
  hostname: string;
}

function isAllowedAddress(address: string): boolean {
  const UrlClass = (
    globalThis as {
      URL?: new (input: string) => ParsedAddress;
    }
  ).URL;
  if (typeof UrlClass !== "function") return false;
  let parsed: ParsedAddress;
  try {
    parsed = new UrlClass(address);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username !== "" || parsed.password !== "") return false;
  if (parsed.port !== "") return false;
  return ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
}

function getHeader(headers: FetchHeaders, name: string): string | null {
  if (headers === undefined || headers === null) return null;
  const maybeGet = headers as { get?: unknown };
  if (typeof maybeGet.get === "function") {
    const value = (maybeGet.get as (key: string) => string | null)(name);
    return value ?? null;
  }
  const record = headers as Record<string, string | undefined>;
  const wanted = name.toLowerCase();
  for (const key of Object.keys(record)) {
    if (key.toLowerCase() === wanted) {
      const value = record[key];
      return value === undefined ? null : value;
    }
  }
  return null;
}

function parseRetryAfter(
  header: string | null,
  nowMs: number,
): number | null {
  if (header === null) return null;
  const text = header.trim();
  if (text === "") return null;
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    return Math.ceil(Number(text) * 1000);
  }
  const date = Date.parse(text);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - nowMs);
}

function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function decodeUtf8(bytes: Uint8Array): string {
  const Decoder = (
    globalThis as {
      TextDecoder?: new (label?: string) => {
        decode(input?: Uint8Array): string;
      };
    }
  ).TextDecoder;
  if (typeof Decoder === "function") {
    return new Decoder("utf-8").decode(bytes);
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  try {
    return decodeURIComponent(escape(binary));
  } catch {
    return binary;
  }
}

interface StreamReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel?(): Promise<void>;
}

function streamReader(body: unknown): StreamReader | null {
  if (typeof body !== "object" || body === null) return null;
  const getReader = (body as { getReader?: unknown }).getReader;
  if (typeof getReader !== "function") return null;
  try {
    const reader = (getReader as () => unknown).call(body);
    if (
      typeof reader === "object" &&
      reader !== null &&
      typeof (reader as { read?: unknown }).read === "function"
    ) {
      return reader as StreamReader;
    }
  } catch {
    return null;
  }
  return null;
}

type BodyOutcome =
  | { ok: true; text: string }
  | { ok: false; reason: "too large" | "unreadable" };

async function readBody(
  response: FetchResponse,
  maxBytes: number,
): Promise<BodyOutcome> {
  const declared = getHeader(response.headers, "content-length");
  if (declared !== null && /^\d+$/.test(declared.trim())) {
    if (Number(declared.trim()) > maxBytes) {
      return { ok: false, reason: "too large" };
    }
  }

  const reader = streamReader(response.body);
  if (reader !== null) {
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        const chunk = part.value;
        if (chunk !== undefined) {
          total += chunk.byteLength;
          if (total > maxBytes) {
            if (typeof reader.cancel === "function") {
              await reader.cancel().catch(() => undefined);
            }
            return { ok: false, reason: "too large" };
          }
          chunks.push(chunk);
        }
      }
    } catch {
      return { ok: false, reason: "unreadable" };
    }
    const all = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      all.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, text: decodeUtf8(all) };
  }

  if (typeof response.arrayBuffer === "function") {
    try {
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > maxBytes) {
        return { ok: false, reason: "too large" };
      }
      return {
        ok: true,
        text: decodeUtf8(new Uint8Array(buffer)),
      };
    } catch {
      return { ok: false, reason: "unreadable" };
    }
  }

  if (typeof response.text === "function") {
    try {
      const text = await response.text();
      if (utf8ByteLength(text) > maxBytes) {
        return { ok: false, reason: "too large" };
      }
      return { ok: true, text };
    } catch {
      return { ok: false, reason: "unreadable" };
    }
  }

  if (typeof response.json === "function") {
    try {
      const value = await response.json();
      const text = JSON.stringify(value) ?? "null";
      if (utf8ByteLength(text) > maxBytes) {
        return { ok: false, reason: "too large" };
      }
      return { ok: true, text };
    } catch {
      return { ok: false, reason: "unreadable" };
    }
  }

  return { ok: false, reason: "unreadable" };
}

function resolveSetting(
  options: ReadJsonOptions,
  keys: Array<"timeoutMs" | "maxTries" | "maxBytes">,
): number | undefined {
  for (const key of keys) {
    const value = options[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    const fromSettings = options.settings?.[key];
    if (typeof fromSettings === "number" && Number.isFinite(fromSettings)) {
      return fromSettings;
    }
  }
  return undefined;
}

function abortTools(): {
  controller: { signal: unknown; abort(): void } | null;
  schedule: ((callback: () => void, delay: number) => () => void) | null;
} {
  const Controller = (
    globalThis as {
      AbortController?: new () => { signal: unknown; abort(): void };
    }
  ).AbortController;
  const setTimer = (
    globalThis as {
      setTimeout?: (callback: () => void, delay: number) => unknown;
    }
  ).setTimeout;
  const clearTimer = (
    globalThis as {
      clearTimeout?: (handle: unknown) => void;
    }
  ).clearTimeout;
  const controller =
    typeof Controller === "function" ? new Controller() : null;
  const schedule =
    typeof setTimer === "function" && typeof clearTimer === "function"
      ? (callback: () => void, delay: number): (() => void) => {
          const handle = setTimer(callback, delay);
          return () => clearTimer(handle);
        }
      : null;
  return { controller, schedule };
}

/**
 * Reads a JSON answer from one of the allowed sources.
 *
 * Retries for 429, 502, 503, 504 and a lost connection. A 404 is reported as
 * "not found" straight away. A token, when given, is sent only in the
 * Authorization header and is never placed in an address or a reason.
 */
export async function readJson(
  address: string,
  options: ReadJsonOptions,
): Promise<ReadResult> {
  const clock = options.clock ?? options.now ?? defaultClock;
  const readAt = () => isoAt(clock);
  const fail = (reason: string): ReadResult => ({
    ok: false,
    reason,
    read_at: readAt(),
  });

  const fetchSource = options.fetch;
  const wait = options.wait ?? defaultWait;

  const timeoutMs =
    resolveSetting(options, ["timeoutMs"]) ??
    (typeof options.timeLimitMs === "number" &&
    Number.isFinite(options.timeLimitMs)
      ? options.timeLimitMs
      : DEFAULT_TIMEOUT_MS);
  const maxTries = Math.max(
    1,
    Math.floor(
      resolveSetting(options, ["maxTries"]) ??
        (typeof options.tries === "number" && Number.isFinite(options.tries)
          ? options.tries
          : DEFAULT_MAX_TRIES),
    ),
  );
  const maxBytes = Math.max(
    0,
    resolveSetting(options, ["maxBytes"]) ??
      (typeof options.largestBytes === "number" &&
      Number.isFinite(options.largestBytes)
        ? options.largestBytes
        : DEFAULT_MAX_BYTES),
  );

  if (typeof fetchSource !== "function") return fail("no fetch");
  if (!isAllowedAddress(address)) return fail("not allowed");
  if (
    typeof options.token === "string" &&
    options.token !== "" &&
    address.includes(options.token)
  ) {
    return fail("not allowed");
  }

  const startedAt = clockValue(clock);
  const deadline = startedAt + timeoutMs;
  const remaining = () => deadline - clockValue(clock);

  const requestHeaders: Record<string, string> = {
    accept: "application/json",
    ...(options.headers ?? {}),
  };
  if (typeof options.token === "string" && options.token !== "") {
    requestHeaders.authorization = `Bearer ${options.token}`;
  }

  let requestBody: string | undefined;
  if (options.jsonBody !== undefined) {
    try {
      requestBody = JSON.stringify(options.jsonBody);
      if (requestBody === undefined) return fail("not JSON");
    } catch {
      return fail("not JSON");
    }
    requestHeaders["content-type"] = "application/json";
  }

  let lastReason = "lost connection";

  for (let attempt = 1; attempt <= maxTries; attempt += 1) {
    const left = remaining();
    if (left <= 0) return fail("time limit");

    const { controller, schedule } = abortTools();
    let timedOut = false;
    let cancelTimer: () => void = () => undefined;

    let response: FetchResponse;
    try {
      const init: FetchInit = {
        method: requestBody === undefined ? "GET" : "POST",
        headers: requestHeaders,
      };
      if (requestBody !== undefined) init.body = requestBody;
      if (controller !== null) init.signal = controller.signal;
      const request = fetchSource(address, init);
      if (controller !== null && schedule !== null) {
        const timeout = new Promise<never>((_, reject) => {
          cancelTimer = schedule(() => {
            timedOut = true;
            try {
              controller.abort();
            } catch {
              // Ignore an abort that the source did not accept.
            }
            reject(new Error("time limit"));
          }, left);
        });
        response = await Promise.race([request, timeout]);
      } else {
        response = await request;
      }
    } catch {
      cancelTimer();
      if (timedOut) return fail("time limit");
      lastReason = "lost connection";
      if (attempt < maxTries) {
        if (remaining() <= 0) return fail("time limit");
        continue;
      }
      return fail(lastReason);
    }
    cancelTimer();

    if (
      typeof response !== "object" ||
      response === null ||
      typeof response.status !== "number"
    ) {
      lastReason = "lost connection";
      if (attempt < maxTries) {
        if (remaining() <= 0) return fail("time limit");
        continue;
      }
      return fail(lastReason);
    }

    if (remaining() <= 0) return fail("time limit");

    const status = response.status;
    if (status === 404) return fail("not found");

    if (RETRYABLE_STATUSES.has(status)) {
      const retryAfter = parseRetryAfter(
        getHeader(response.headers, "retry-after"),
        clockValue(clock),
      );
      if (attempt < maxTries) {
        if (retryAfter !== null) {
          if (retryAfter > remaining()) return fail("time limit");
          if (retryAfter > 0) {
            try {
              await wait(retryAfter);
            } catch {
              return fail("time limit");
            }
          }
          if (remaining() <= 0) return fail("time limit");
        }
        lastReason = `http ${status}`;
        continue;
      }
      return fail(`http ${status}`);
    }

    if (status < 200 || status >= 300) {
      return fail(`http ${status}`);
    }

    const body = await readBody(response, maxBytes);
    if (!body.ok) {
      if (body.reason === "too large") return fail("too large");
      return fail("not JSON");
    }

    let value: unknown;
    try {
      value = JSON.parse(body.text);
    } catch {
      return fail("not JSON");
    }

    return { ok: true, value, read_at: readAt() };
  }

  return fail(lastReason);
}

/** Reads a finite number from an unknown value, or null. */
export function nullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Reads text from an unknown value, or null. */
export function nullableText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** Reads a yes or no from an unknown value, or null. */
export function nullableBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

/** Another name for reading a yes or no. */
export const nullableYesNo = nullableBoolean;

/** Reads a date text from an unknown value, or null. */
export function nullableDate(value: unknown): string | null {
  if (typeof value === "string") {
    if (value.trim() === "") return null;
    return Number.isNaN(Date.parse(value)) ? null : value;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  return null;
}

export const nullable = {
  number: nullableNumber,
  text: nullableText,
  boolean: nullableBoolean,
  yesNo: nullableYesNo,
  date: nullableDate,
};
