import { useState, useEffect } from 'react';
import { getConversionRates } from '../services/api';

/**
 * Fetches the XLM→fiat conversion rate and computes a fiat amount for a given
 * XLM amount. Clears stale state immediately when xlmAmount changes so the
 * previous value never flashes during a new fetch.
 *
 * Issue #864 — precision contract:
 *   - `fiatAmount` is the RAW product `xlmAmount * rate`. It is never rounded
 *     here; rounding belongs to the display layer
 *     (`frontend/src/utils/formatCurrency.js`), so rendered values can never
 *     feed back into totals or submissions.
 *   - The target fiat currency's minor-unit rule (JPY → 0 dp, KWD → 3 dp, …)
 *     is applied by the formatting module, not by this hook.
 *
 * @param {number|null} xlmAmount – XLM amount to convert. null/0 returns idle state.
 * @param {string} [fiatCurrency='USD'] – Target ISO 4217 currency code.
 * @returns {{ fiatAmount: number|null, rate: number|null, currency: string, loading: boolean, error: string|null }}
 */
export function useFiatConversion(xlmAmount, fiatCurrency = 'USD') {
  const targetCurrency = String(fiatCurrency || 'USD');
  const [fiatAmount, setFiatAmount] = useState(null);
  const [rate, setRate]             = useState(null);
  const [currency, setCurrency]     = useState(targetCurrency);
  const [loading, setLoading]       = useState(false);
  const [error, setError]           = useState(null);

  useEffect(() => {
    // Clear stale values synchronously before any async work.
    setFiatAmount(null);
    setRate(null);
    setError(null);
    setCurrency(targetCurrency);

    if (xlmAmount == null || xlmAmount <= 0) {
      setLoading(false);
      return;
    }

    setLoading(true);

    getConversionRates()
      .then(({ data }) => {
        const key = targetCurrency.toUpperCase();
        const fetchedRate = data?.rates?.[key] ?? data?.rates?.USD ?? data?.[key] ?? data?.USD ?? null;
        if (fetchedRate == null) throw new Error('Rate unavailable');
        setRate(fetchedRate);
        setCurrency(key);
        // Raw arithmetic only — display rounding happens in the formatter.
        setFiatAmount(xlmAmount * fetchedRate);
      })
      .catch((err) => {
        setError(err.message || 'Failed to fetch conversion rate');
      })
      .finally(() => {
        setLoading(false);
      });
  }, [xlmAmount, targetCurrency]); // eslint-disable-line react-hooks/exhaustive-deps

  return { fiatAmount, rate, currency, loading, error };
}

export default useFiatConversion;
