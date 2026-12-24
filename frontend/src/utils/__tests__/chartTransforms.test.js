import {
  transformVolumeTrend,
  transformCategorySplit,
  transformClassComparison,
  formatChartCsv,
  resolveSeriesPalette,
  seriesVisual,
  GRIDLINE_COLORS,
} from "../chartTransforms";

describe("chartTransforms utilities", () => {
  describe("transformVolumeTrend", () => {
    it("returns empty state structure when data is empty or invalid", () => {
      expect(transformVolumeTrend([])).toEqual(
        expect.objectContaining({ isEmpty: true, items: [] })
      );
      expect(transformVolumeTrend(null)).toEqual(
        expect.objectContaining({ isEmpty: true, items: [] })
      );
    });

    it("calculates xlm and fiat coordinates correctly", () => {
      const mockData = [
        { date: "2026-01-01", totalAmount: 100, paymentCount: 5 },
        { date: "2026-01-02", totalAmount: 200, paymentCount: 10 },
      ];
      const result = transformVolumeTrend(mockData, 0.15, 600, 240, 40);

      expect(result.isEmpty).toBe(false);
      expect(result.items).toHaveLength(2);
      expect(result.maxAmount).toBe(200);
      expect(result.maxFiat).toBe(30); // 200 * 0.15
      expect(result.items[0].fiat).toBe(15);
      expect(result.items[1].fiat).toBe(30);
      expect(result.pointsXlm).toContain(",");
      expect(result.areaXlm).toContain("M");
    });
  });

  describe("transformCategorySplit", () => {
    it("handles empty and zero data gracefully", () => {
      expect(transformCategorySplit([])).toEqual({ items: [], totalAmount: 0, isEmpty: true });
      expect(transformCategorySplit([{ category: "Tuition", totalAmount: 0 }])).toEqual({
        items: [],
        totalAmount: 0,
        isEmpty: true,
      });
    });

    it("computes accurate percentages and SVG donut arc paths", () => {
      const mockCategories = [
        { category: "Tuition", totalAmount: 750, count: 15 },
        { category: "Transport", totalAmount: 250, count: 5 },
      ];
      const result = transformCategorySplit(mockCategories);

      expect(result.isEmpty).toBe(false);
      expect(result.totalAmount).toBe(1000);
      expect(result.items).toHaveLength(2);
      expect(result.items[0].percent).toBe(75);
      expect(result.items[1].percent).toBe(25);
      expect(result.items[0].path).toMatch(/^M /);
      expect(result.items[0].color).toBeDefined();
    });

    it("uses the requested theme palette and keeps a non-color series treatment", () => {
      const result = transformCategorySplit(
        [
          { category: "Tuition", totalAmount: 750 },
          { category: "Transport", totalAmount: 250 },
        ],
        130,
        130,
        95,
        55,
        "dark",
      );

      expect(result.items.map(({ color }) => color)).toEqual(resolveSeriesPalette("dark").slice(0, 2));
      expect(result.items[0].strokeDasharray).not.toBe(result.items[1].strokeDasharray);
    });
  });

  describe("dark chart palette", () => {
    function contrastRatio(hexA, hexB) {
      function luminance(hex) {
        const channels = hex.match(/[a-f\d]{2}/gi).map((part) => parseInt(part, 16) / 255);
        const linear = channels.map((channel) =>
          channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
        );
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
      }

      const values = [luminance(hexA), luminance(hexB)].sort((a, b) => b - a);
      return (values[0] + 0.05) / (values[1] + 0.05);
    }

    it("provides separated series colors with at least 3:1 contrast on dark surfaces", () => {
      const surface = "#111827";
      const palette = resolveSeriesPalette("dark");

      expect(new Set(palette).size).toBe(palette.length);
      expect(palette.every((color) => contrastRatio(color, surface) >= 3)).toBe(true);
      expect(palette).not.toContain(GRIDLINE_COLORS.dark);
    });

    it("varies line and marker treatment in addition to color", () => {
      const first = seriesVisual("dark", 0);
      const second = seriesVisual("dark", 1);

      expect(first.color).not.toBe(second.color);
      expect(first.strokeDasharray).not.toBe(second.strokeDasharray);
      expect(first.marker).not.toBe(second.marker);
    });
  });

  describe("transformClassComparison", () => {
    it("handles empty data", () => {
      expect(transformClassComparison([])).toEqual({ items: [], maxVal: 0, isEmpty: true });
    });

    it("normalizes collected and outstanding per grade/class", () => {
      const mockClasses = [
        { class: "Grade 1", totalCollected: 500, totalOutstanding: 100 },
        { class: "Grade 2", totalCollected: 300, totalOutstanding: 300 },
      ];
      const result = transformClassComparison(mockClasses);

      expect(result.isEmpty).toBe(false);
      expect(result.items).toHaveLength(2);
      expect(result.maxVal).toBe(500);
      expect(result.items[0].rate).toBe(83.3);
      expect(result.items[1].rate).toBe(50);
    });
  });

  describe("formatChartCsv", () => {
    it("generates structured CSV with headers and sections", () => {
      const csv = formatChartCsv({
        volumeData: [{ date: "2026-01-01", count: 2, xlm: 100, fiat: 12 }],
        categoryData: [{ category: "Tuition", amount: 100, percent: 100 }],
        classData: [{ className: "Grade 1", collected: 80, outstanding: 20, rate: 80 }],
        startDate: "2026-01-01",
        endDate: "2026-01-31",
        fiatCurrency: "USD",
      });

      expect(csv).toContain("PAYMENTFLOW SCHOOL FINANCE ANALYTICS REPORT");
      expect(csv).toContain("2026-01-01 to 2026-01-31");
      expect(csv).toContain("Tuition");
      expect(csv).toContain("Grade 1");
    });
  });

  // ── Issue #864: precision derives from asset/currency metadata ────────────
  describe("display precision derives from asset and fiat metadata (#864)", () => {
    it("keeps converted fiat values raw so totals still sum exactly", () => {
      const result = transformVolumeTrend(
        [{ date: "2026-02-01", totalAmount: 100, paymentCount: 1 }],
        0.123456
      );

      // 100 * 0.123456 = 12.3456 — raw, not pre-rounded to 12.35.
      expect(result.items[0].fiat).toBeCloseTo(12.3456, 10);
      expect(result.maxFiat).toBeCloseTo(12.3456, 10);
    });

    it("keeps category totals raw instead of rounding to 2 dp", () => {
      const result = transformCategorySplit([
        { category: "Tuition", totalAmount: 100.1234567 },
      ]);

      expect(result.totalAmount).toBeCloseTo(100.1234567, 10);
    });

    it("exports XLM columns with asset precision and fiat columns with fiat precision", () => {
      const csv = formatChartCsv({
        volumeData: [{ date: "2026-02-01", count: 1, xlm: 100.1234567, fiat: 12.3456 }],
        categoryData: [],
        classData: [],
        fiatCurrency: "USD",
        assetCode: "XLM",
      });

      expect(csv).toContain("100.1234567"); // XLM column keeps 7 dp
      expect(csv).toContain("12.35"); // USD column uses its 2-dp rule
    });

    it("applies the target fiat currency minor-unit rule in exports", () => {
      const csv = formatChartCsv({
        volumeData: [{ date: "2026-02-01", count: 1, xlm: 1, fiat: 0.073456 }],
        categoryData: [],
        classData: [],
        fiatCurrency: "KWD",
        assetCode: "XLM",
      });

      expect(csv).toContain("0.073"); // KWD → 3 dp
      expect(csv).not.toContain("0.0734");
    });
  });
});
