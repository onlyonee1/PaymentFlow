/**
 * ReceiptDownloadButton — Issue #604, hardened in #861
 *
 * Downloads a PDF receipt for a confirmed payment.
 * Uses the backend GET /api/receipts/:txHash?format=pdf endpoint.
 *
 * The PDF is generated server-side by receiptPdfService. This component
 * triggers the download via a temporary <a> tag so it works on mobile
 * (iOS Safari, Android Chrome) without opening in a new tab.
 *
 * Issue #861 hardening:
 *   - Blob fetches retry with bounded exponential backoff (max 3 attempts)
 *     through fetchBlobWithRetry, shared with the reports download path.
 *   - A terminal failure renders an actionable inline error plus a retry
 *     button instead of failing silently.
 *   - Concurrent clicks are ignored while a download is in flight.
 */
import { useCallback, useRef, useState } from "react";
import { getReceiptDownloadUrl } from "../services/api";
import {
  downloadBlob,
  fetchBlobWithRetry,
  getServerFilename,
} from "../utils/downloadBlob";

export default function ReceiptDownloadButton({
  txHash,
  disabled = false,
  className = "",
}) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState(null);
  // Guards against overlapping clicks racing two retry cycles (#861).
  const inFlightRef = useRef(false);

  const handleDownload = useCallback(async () => {
    if (!txHash || downloading || inFlightRef.current) return;
    inFlightRef.current = true;
    setDownloading(true);
    setError(null);

    try {
      const url = getReceiptDownloadUrl(txHash);
      // Fetch as blob so the download works on iOS Safari and Android Chrome
      // (anchor[download] alone does not trigger a download cross-origin).
      const { response, blob } = await fetchBlobWithRetry(url, {
        headers: {
          Authorization: `Bearer ${
            (typeof localStorage !== "undefined" &&
              localStorage.getItem("adminToken")) ||
            ""
          }`,
        },
      });

      const filename = getServerFilename(
        response,
        `receipt-${String(txHash).slice(0, 12)}.pdf`
      );
      downloadBlob(blob, filename);
    } catch (err) {
      const status = err?.status;
      setError(
        status
          ? `Failed to download receipt (server returned ${status}). Please try again.`
          : "Failed to download receipt. Please check your connection and try again."
      );
    } finally {
      inFlightRef.current = false;
      setDownloading(false);
    }
  }, [txHash, downloading]);

  return (
    <div>
      <button
        type="button"
        className={`btn btn-secondary ${className}`}
        onClick={handleDownload}
        disabled={disabled || downloading || !txHash}
        aria-label={
          downloading
            ? "Downloading receipt PDF, please wait"
            : `Download PDF receipt for transaction ${
                txHash ? txHash.slice(0, 8) + "…" : ""
              }`
        }
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "0.5rem",
          minHeight: "44px",
          minWidth: "44px",
          width: "100%",
          justifyContent: "center",
          padding: "0.5rem 1rem",
          background: "var(--bg-subtle, #f8f9fa)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-sm)",
          color: "var(--text)",
          fontSize: "0.8125rem",
          fontWeight: 600,
          cursor: disabled || downloading || !txHash ? "not-allowed" : "pointer",
          opacity: disabled || !txHash ? 0.6 : 1,
          fontFamily: "inherit",
        }}
      >
        {downloading ? (
          <>
            <span
              aria-hidden="true"
              style={{
                display: "inline-block",
                width: 14,
                height: 14,
                border: "2px solid currentColor",
                borderTopColor: "transparent",
                borderRadius: "50%",
                animation: "receipt-btn-spin 0.7s linear infinite",
                flexShrink: 0,
              }}
            />
            Downloading…
          </>
        ) : (
          <>
            <span aria-hidden="true">⬇</span>
            Download Receipt
          </>
        )}
      </button>
      {error && (
        <div
          role="alert"
          aria-live="polite"
          data-testid="receipt-download-error"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            flexWrap: "wrap",
            marginTop: "0.375rem",
            color: "var(--danger, #ef4444)",
            fontSize: "0.8rem",
          }}
        >
          <span style={{ flex: 1, minWidth: "12rem" }}>{error}</span>
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className="btn btn-sm btn-ghost"
            aria-label="Retry receipt download"
            style={{
              color: "inherit",
              borderColor: "currentColor",
              cursor: downloading ? "not-allowed" : "pointer",
              fontFamily: "inherit",
              fontSize: "0.78rem",
              fontWeight: 600,
              padding: "0.25rem 0.6rem",
            }}
          >
            Retry
          </button>
        </div>
      )}
      <style>{`
        @keyframes receipt-btn-spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}
