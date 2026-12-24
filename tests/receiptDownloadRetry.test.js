/**
 * @jest-environment jsdom
 *
 * Tests for issue #861 — harden receipt download with retry and a
 * user-visible failure state.
 *
 * Covers the ReceiptDownloadButton component against the blob endpoint:
 *   - Bounded exponential retry (max 3 attempts) for 500 responses.
 *   - Recovery when a retryable failure is followed by success.
 *   - Retry of network-level failures (fetch rejection).
 *   - Concurrent clicks are ignored while a download is in flight.
 *   - Terminal failures render an actionable inline error with a retry button.
 *   - The server-provided filename is honoured on success.
 */

"use strict";

import "@testing-library/jest-dom";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

import ReceiptDownloadButton from "../frontend/src/components/ReceiptDownloadButton";
import { getReceiptDownloadUrl } from "../frontend/src/services/api";

jest.mock("../frontend/src/services/api", () => ({
  getReceiptDownloadUrl: jest.fn((txHash) => `http://localhost:5000/api/receipts/${txHash}?format=pdf`),
}));

jest.setTimeout(15000);

// ── jsdom shims for the object-URL / anchor lifecycle ────────────────────────

let anchors;
let blobUrlCount;

beforeEach(() => {
  jest.clearAllMocks();
  blobUrlCount = 0;
  anchors = [];

  global.URL.createObjectURL = jest.fn(() => {
    blobUrlCount += 1;
    return `blob:http://localhost/fake-${blobUrlCount}`;
  });
  global.URL.revokeObjectURL = jest.fn();

  jest.spyOn(document.body, "appendChild").mockImplementation(() => {});
  jest.spyOn(document.body, "removeChild").mockImplementation(() => {});
  jest.spyOn(document, "createElement").mockImplementation((tag) => {
    const el = { tag, href: "", download: "", click: jest.fn() };
    if (tag === "a") anchors.push(el);
    return el;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

// ── Response fixtures ─────────────────────────────────────────────────────────

function serverError(status = 500) {
  return { ok: false, status, blob: async () => { throw new Error("no body"); } };
}

function successReceipt(contentDisposition = null) {
  return {
    ok: true,
    status: 200,
    blob: async () => ({ size: 4, type: "application/pdf" }),
    headers: {
      get: (name) => (String(name).toLowerCase() === "content-disposition" ? contentDisposition : null),
    },
  };
}

function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

function renderButton() {
  render(<ReceiptDownloadButton txHash="abc123def456abc1" />);
  return screen.getByRole("button", { name: /download pdf receipt for transaction/i });
}

// ── Retry policy ─────────────────────────────────────────────────────────────

describe("receipt download retry (#861)", () => {
  test("retries a 500 response at most three times, then surfaces an inline error with retry", async () => {
    global.fetch = jest.fn().mockResolvedValue(serverError(500));
    const button = renderButton();
    fireEvent.click(button);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(3);
    }, { timeout: 5000 });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/failed to download receipt \(server returned 500\)/i);
    expect(screen.getByRole("button", { name: /retry receipt download/i })).toBeEnabled();
    expect(anchors).toHaveLength(0); // nothing was downloaded
  });

  test("recovers when a 500 response is followed by a successful retry", async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(serverError(500))
      .mockResolvedValueOnce(successReceipt());
    const button = renderButton();
    fireEvent.click(button);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(2);
    }, { timeout: 5000 });

    await waitFor(() => {
      expect(anchors).toHaveLength(1);
      expect(anchors[0].click).toHaveBeenCalledTimes(1);
    });
    expect(global.URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: /retry receipt download/i })).toBeNull();
  });

  test("retries network-level failures and recovers on the third attempt", async () => {
    global.fetch = jest.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(successReceipt());
    const button = renderButton();
    fireEvent.click(button);

    await waitFor(() => {
      expect(anchors).toHaveLength(1);
      expect(anchors[0].click).toHaveBeenCalledTimes(1);
    }, { timeout: 5000 });
    expect(global.fetch).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("surfaces a connection-specific message after terminal network failures", async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const button = renderButton();
    fireEvent.click(button);

    const alert = await screen.findByRole("alert", undefined, { timeout: 5000 });
    expect(alert).toHaveTextContent(/check your connection/i);
    expect(global.fetch).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("button", { name: /retry receipt download/i })).toBeEnabled();
  });

  test("ignores concurrent clicks while a download is in flight", async () => {
    const pending = deferred();
    global.fetch = jest.fn(() => pending.promise);
    const button = renderButton();

    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    pending.resolve(successReceipt());
    await waitFor(() => {
      expect(anchors).toHaveLength(1);
    }, { timeout: 5000 });
    // Only one download cycle ever ran.
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test("uses the server-provided filename from Content-Disposition on success", async () => {
    global.fetch = jest.fn().mockResolvedValue(
      successReceipt('attachment; filename="receipt-STU001-final.pdf"')
    );
    const button = renderButton();
    fireEvent.click(button);

    await waitFor(() => {
      expect(anchors).toHaveLength(1);
    }, { timeout: 5000 });
    expect(anchors[0].download).toBe("receipt-STU001-final.pdf");
  });

  test("falls back to the txHash-based filename when no header is present", async () => {
    global.fetch = jest.fn().mockResolvedValue(successReceipt(null));
    const button = renderButton();
    fireEvent.click(button);

    await waitFor(() => {
      expect(anchors).toHaveLength(1);
    }, { timeout: 5000 });
    expect(anchors[0].download).toBe("receipt-abc123def456.pdf");
  });

  test("keeps the download URL derived from the txHash", async () => {
    global.fetch = jest.fn().mockResolvedValue(successReceipt());
    const button = renderButton();
    fireEvent.click(button);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });
    expect(getReceiptDownloadUrl).toHaveBeenCalledWith("abc123def456abc1");
    expect(global.fetch).toHaveBeenCalledWith(
      "http://localhost:5000/api/receipts/abc123def456abc1?format=pdf",
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: expect.stringContaining("Bearer") }) })
    );
  });
});
