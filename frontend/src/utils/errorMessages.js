import i18n from "../i18n";

/**
 * Maps backend API error codes to human-readable messages for display in the UI.
 * Falls back to the raw message if no mapping exists.
 *
 * @param {string} code - The error code from the API response.
 * @param {string} [fallback] - Raw message to use if no mapping is found.
 * @returns {string} Human-readable error message.
 */

const ERROR_MESSAGES = {
  // Student errors
  DUPLICATE_STUDENT:           "A student with this ID already exists.",
  STUDENT_NOT_FOUND:           "Student not found. Please check the ID and try again.",
  STUDENT_ID_GENERATION_FAILED:"Could not generate a student ID. Please try again.",
  STUDENT_PREVIOUSLY_DELETED:  "This student was previously deleted and cannot be re-registered.",
  NO_FEE_STRUCTURE:            "No fee structure found for this class. Please set one up first.",

  // Payment errors
  SYNC_IN_PROGRESS:            "A sync is already in progress. Please wait and try again.",
  DUPLICATE_TX:                "This transaction has already been recorded.",
  TX_FAILED:                   "The transaction failed on the Stellar network.",
  MISSING_MEMO:                "The transaction is missing the required student ID memo.",
  INVALID_DESTINATION:         "The transaction was sent to the wrong wallet address.",
  UNSUPPORTED_ASSET:           "Payment was made in an unsupported asset.",
  AMOUNT_TOO_LOW:              "Payment amount is below the minimum allowed.",
  AMOUNT_TOO_HIGH:             "Payment amount exceeds the maximum allowed.",
  UNDERPAID:                   "Payment amount is less than the required fee.",
  PAYMENT_LOCKED:              "This payment is currently being processed. Please wait.",
  INTENT_EXPIRED:              "The payment session has expired. Please start again.",
  INVALID_FEE_CATEGORY:        "Invalid fee category specified.",

  // Payment error taxonomy (docs/payment-error-taxonomy.md) — one entry per
  // stable backend code so the payment form can render the documented,
  // human-readable message instead of a generic toast.
  MISSING_XDR:                 "The transaction envelope is required.",
  INVALID_MEMO:                "The transaction memo format is invalid.",
  ASSET_NOT_ACCEPTED:          "This school does not accept the asset used.",
  PAYMENT_NOT_FOUND:           "The requested payment was not found.",
  INTENT_NOT_FOUND:            "The payment session was not found. Please start again.",
  UNAUTHORIZED:                "Authentication is required. Please log in again.",
  TOKEN_EXPIRED:               "Your session has expired. Please log in again.",
  FORBIDDEN:                   "You do not have permission to perform this action.",
  INTENT_MISMATCH:             "This payment does not belong to your school account.",
  TENANT_ACCESS_DENIED:        "Access to this school is denied.",
  DUPLICATE_PAYMENT_INTENT:    "A payment session already exists for this student.",
  DUPLICATE_IDEMPOTENCY_KEY:  "This request is already being processed. Please wait a moment.",
  STATE_CONFLICT:              "This record changed while you were working. Refresh and try again.",
  PROVIDER_ERROR:              "The payment provider failed unexpectedly. Please try again.",
  HORIZON_ERROR:               "The Stellar Horizon endpoint returned an error.",
  TX_SUBMISSION_FAILED:        "The payment could not be submitted to the Stellar network.",
  ONCHAIN_FAILURE:             "The transaction failed on the Stellar ledger.",
  TRANSIENT_FAILURE:           "A temporary error occurred. Please retry shortly.",
  QUEUE_UNAVAILABLE:           "Payment processing is temporarily unavailable. Please retry shortly.",
  RATE_LIMITED:                "Too many payment requests. Please slow down and try again.",

  // School errors
  DUPLICATE_SCHOOL:            "A school with this name or slug already exists.",
  SCHOOL_INACTIVE:             "This school account is inactive.",
  MISSING_SCHOOL_CONTEXT:      "School context is missing. Please log in again.",

  // Fee errors
  DUPLICATE_FEE_STRUCTURE:     "A fee structure for this class already exists.",
  DUPLICATE_RULE:              "This adjustment rule already exists.",

  // Auth errors
  INVALID_CREDENTIALS:         "Incorrect email or password.",
  INVALID_TOKEN:               "Your session is invalid. Please log in again.",
  INVALID_AUTH_TOKEN:          "Your session is invalid. Please log in again.",
  INVALID_REFRESH_TOKEN:       "Your session has expired. Please log in again.",
  MISSING_AUTH_TOKEN:          "Authentication required. Please log in.",
  MISSING_REFRESH_TOKEN:       "Session token missing. Please log in again.",
  INSUFFICIENT_ROLE:           "You do not have permission to perform this action.",
  AUTH_MISCONFIGURED:          "Authentication is misconfigured. Please contact support.",

  // Dispute errors
  DISPUTE_ALREADY_EXISTS:      "A dispute for this transaction already exists.",
  INVALID_TRANSITION:          "This dispute cannot be moved to the requested status.",

  // Validation errors
  VALIDATION_ERROR:            "Some fields are invalid. Please check your input.",
  INVALID_AMOUNT:              "The amount entered is not valid.",
  INVALID_STELLAR_ADDRESS:     "The Stellar address is not valid.",
  INVALID_WEBHOOK_URL:         "The webhook URL is not valid.",
  INVALID_TIMEZONE:            "The timezone specified is not valid.",
  INVALID_MEMO_FORMAT:         "The memo format is not valid.",
  INVALID_HASH_FORMAT:         "The transaction hash format is not valid.",
  INVALID_HASH_LENGTH:         "The transaction hash length is not valid.",
  INVALID_HASH_TYPE:           "The transaction hash type is not valid.",
  INVALID_DATE_FORMAT:         "The date format is not valid.",
  INVALID_SUSPICIOUS_PAYMENT_MULTIPLIER: "The suspicious payment multiplier value is not valid.",
  MISSING_HASH:                "A transaction hash is required.",
  MISSING_IDEMPOTENCY_KEY:     "An idempotency key is required for this request.",
  CSV_INVALID_FORMAT:          "The CSV file format is not valid.",
  CSV_TOO_MANY_ROWS:           "The CSV file contains too many rows.",
  CSV_TOO_LARGE:               "The CSV file is too large to process.",

  // Stellar / Horizon errors
  // These codes are surfaced by the backend or by parseStellarError() in
  // stellarErrors.js — all user-facing text for Stellar failures lives here so
  // every component shows identical wording for the same underlying failure.
  STELLAR_NETWORK_ERROR:       "The Stellar network is currently unavailable. Please try again later.",
  HORIZON_UNREACHABLE:         "The Stellar network is temporarily unavailable. Please check the network status and try again later.",
  HORIZON_UNAVAILABLE:         "The Stellar network is temporarily unavailable. Please check the network status and try again later.",
  // Horizon result codes (lowercase, as returned by the Stellar SDK)
  tx_insufficient_fee:         "The Stellar network is congested and rejected the transaction fee. Please try again in a few minutes or use a higher transaction fee.",
  op_underfunded:              "Insufficient XLM balance. Please fund your wallet with enough XLM to cover the payment and transaction fee.",

  // Rate limiting / system errors
  RATE_LIMIT_EXCEEDED:         "Too many requests. Please slow down and try again.",
  IP_BLOCKED:                  "Your IP address has been temporarily blocked.",
  QUEUE_FULL:                  "The processing queue is full. Please try again shortly.",
  NOT_FOUND:                   "The requested resource was not found.",
  INTERNAL_ERROR:              "An unexpected error occurred. Please try again.",
  SERVICE_UNAVAILABLE:         "The service is temporarily unavailable. Please try again later.",
  REQUEST_TIMEOUT:             "The request timed out. Please try again.",
  PROCESSING_ERROR:            "An error occurred while processing your request.",
  MAX_RETRIES_EXCEEDED:        "Maximum retry attempts exceeded. Please try again later.",
  CONFLICT:                    "A conflict occurred with the current state. Please refresh and try again.",
  INVALID_LOG_LEVEL:           "The log level specified is not valid.",
  NO_PAYMENT_OPERATIONS:       "No payment operations were found in this transaction.",
  DEDUP_ERROR:                 "A duplicate request was detected.",
  NETWORK_ERROR:               "A network error occurred. Please check your connection.",
};

/**
 * Resolves a locale key to a translated string.
 *
 * Returns the active-language translation when the key exists (falling back to
 * English via i18next), or the provided English fallback when the key itself is
 * missing. Used for non-React code paths (e.g. utils); components should use
 * `useTranslation()` instead.
 *
 * @param {string} key - i18n key, e.g. "errors.DUPLICATE_STUDENT".
 * @param {string} enFallback - English fallback text if the key is absent.
 * @returns {string} Translated string.
 */
export function tr(key, enFallback) {
  const resolved = i18n.t(key);
  return typeof resolved === "string" && resolved !== key ? resolved : enFallback;
}

/**
 * Field-level mapping for the payment error taxonomy (#859).
 *
 * Backend codes are mapped to the offending payment-form input so the form can
 * highlight exactly the control the operator must fix instead of flattening
 * every failure into a single toast:
 *   - amount  → fee/amount inputs (precision, limits, underpayment)
 *   - asset   → asset/wallet selection
 *   - student → student identifier / memo inputs
 * Codes with no owning field (auth, provider, conflict, internal) map to null
 * and render as a form-level alert.
 */
export const PAYMENT_ERROR_FIELDS = {
  amount: [
    "INVALID_AMOUNT",
    "AMOUNT_TOO_LOW",
    "AMOUNT_TOO_HIGH",
    "UNDERPAID",
    "INVALID_FEE_CATEGORY",
  ],
  asset: [
    "UNSUPPORTED_ASSET",
    "ASSET_NOT_ACCEPTED",
    "INVALID_DESTINATION",
  ],
  student: [
    "STUDENT_NOT_FOUND",
    "MISSING_MEMO",
    "INVALID_MEMO",
    "DUPLICATE_PAYMENT_INTENT",
  ],
};

/**
 * Resolves the payment-form field an error code belongs to, or null when the
 * code has no owning input.
 *
 * @param {string} code - Backend error code.
 * @returns {"amount"|"asset"|"student"|null}
 */
export function getPaymentErrorField(code) {
  if (!code) return null;
  for (const [field, codes] of Object.entries(PAYMENT_ERROR_FIELDS)) {
    if (codes.includes(code)) return field;
  }
  return null;
}

/**
 * Returns a human-readable message for the given error code.
 * Falls back to the raw message string, or a generic error if neither is available.
 */
export function getErrorMessage(code, fallback) {
  if (code && ERROR_MESSAGES[code]) {
    return tr(`errors.${code}`, ERROR_MESSAGES[code]);
  }
  if (fallback && typeof fallback === "string" && fallback.trim()) return fallback;
  // Unknown codes keep the stable generic wording but carry the raw code so
  // support can escalate without users having to screenshot a stack trace.
  const generic = tr("errors.UNKNOWN", "An unexpected error occurred. Please try again.");
  if (code && typeof code === "string" && code.trim()) {
    return `${generic} (code: ${code.trim()})`;
  }
  return generic;
}

export default ERROR_MESSAGES;
