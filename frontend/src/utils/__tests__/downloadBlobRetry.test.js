/**
 * Tests for fetchBlobWithRetry — issue #861.
 *
 * Pure-logic coverage of the bounded exponential-backoff retry policy used by
 * the receipt download button: retryable statuses retry up to three attempts,
 * non-retryable client errors fail fast, and network-level failures retry.
 * Fetch and the backoff delay are injected so no timers or network are used.
 */

import {
  DOWNLOAD_MAX_ATTEMPTS,
  fetchBlobWithRetry,
} from "../downloadBlob";

const instantSleep = jest.fn(() => Promise.resolve());

function okResponse() {
  return {
    ok: true,
    status: 200,
    blob: async () => ({ size: 8, type: "application/pdf" }),
    headers: { get: () => null },
  };
}

function errorResponse(status) {
  return { ok: false, status, blob: async () => { throw new Error("no body"); } };
}

describe("fetchBlobWithRetry", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("returns the response and blob on the first attempt without sleeping", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(okResponse());
    const { response, blob } = await fetchBlobWithRetry("http://localhost/r", {
      fetchImpl,
      sleepImpl: instantSleep,
    });
    expect(response.ok).toBe(true);
    expect(blob.size).toBe(8);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(instantSleep).not.toHaveBeenCalled();
  });

  test("retries a 500 response up to the attempt cap and throws the status", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(errorResponse(500));
    await expect(fetchBlobWithRetry("http://localhost/r", {
      fetchImpl,
      sleepImpl: instantSleep,
    })).rejects.toThrow("Server returned 500");
    expect(fetchImpl).toHaveBeenCalledTimes(DOWNLOAD_MAX_ATTEMPTS);
    // Exponential backoff: 1x base delay, then 2x.
    expect(instantSleep.mock.calls.map((call) => call[0])).toEqual([250, 500]);
  });

  test("recovers when a retryable failure precedes a success", async () => {
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce(errorResponse(503))
      .mockResolvedValueOnce(okResponse());
    const result = await fetchBlobWithRetry("http://localhost/r", {
      fetchImpl,
      sleepImpl: instantSleep,
    });
    expect(result.response.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("retries a 429 rate-limited response", async () => {
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce(errorResponse(429))
      .mockResolvedValueOnce(okResponse());
    await fetchBlobWithRetry("http://localhost/r", { fetchImpl, sleepImpl: instantSleep });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("fails fast on a non-retryable client error such as 404", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(errorResponse(404));
    await expect(fetchBlobWithRetry("http://localhost/r", {
      fetchImpl,
      sleepImpl: instantSleep,
    })).rejects.toThrow("Server returned 404");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(instantSleep).not.toHaveBeenCalled();
  });

  test("retries network-level rejections and surfaces the terminal error", async () => {
    const fetchImpl = jest.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(fetchBlobWithRetry("http://localhost/r", {
      fetchImpl,
      sleepImpl: instantSleep,
    })).rejects.toThrow("Failed to fetch");
    expect(fetchImpl).toHaveBeenCalledTimes(DOWNLOAD_MAX_ATTEMPTS);
  });

  test("exposes attempts on the terminal error for UI messaging", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(errorResponse(500));
    let caught;
    try {
      await fetchBlobWithRetry("http://localhost/r", { fetchImpl, sleepImpl: instantSleep });
    } catch (err) {
      caught = err;
    }
    expect(caught.attempts).toBe(DOWNLOAD_MAX_ATTEMPTS);
    expect(caught.status).toBe(500);
  });

  test("honours a custom attempt cap and base delay", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(errorResponse(500));
    await expect(fetchBlobWithRetry("http://localhost/r", {
      fetchImpl,
      sleepImpl: instantSleep,
      maxAttempts: 2,
      baseDelayMs: 10,
    })).rejects.toThrow("Server returned 500");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(instantSleep.mock.calls.map((call) => call[0])).toEqual([10]);
  });

  test("throws a clear error when fetch is unavailable", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = undefined;
    try {
      await expect(fetchBlobWithRetry("http://localhost/r", {
        fetchImpl: null,
        sleepImpl: instantSleep,
      })).rejects.toThrow("fetch is not available");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("caps attempts at the documented bound of three", () => {
    expect(DOWNLOAD_MAX_ATTEMPTS).toBe(3);
  });
});
