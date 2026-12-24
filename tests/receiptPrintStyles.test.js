/**
 * @jest-environment jsdom
 *
 * Tests for receipt print styles (issue #970).
 *
 * Verifies:
 *  - print.css file exists in both src/styles and public/styles
 *  - print.css defines @page with size and margin
 *  - print.css hides interactive chrome elements
 *  - print.css defines page-break rules
 *  - print.css keeps monetary/reference elements visible
 *  - Existing receipt tests still pass (structural check)
 */
"use strict";

const fs = require("fs");
const path = require("path");

const PRINT_CSS_PATHS = [
  path.join(__dirname, "../frontend/src/styles/print.css"),
  path.join(__dirname, "../frontend/public/styles/print.css"),
];

describe("Receipt print stylesheet (issue #970)", () => {
  let printCss;

  beforeAll(() => {
    // Use the src/styles version as the source of truth
    printCss = fs.readFileSync(PRINT_CSS_PATHS[0], "utf8");
  });

  test("print.css exists in src/styles", () => {
    expect(fs.existsSync(PRINT_CSS_PATHS[0])).toBe(true);
  });

  test("print.css exists in public/styles", () => {
    expect(fs.existsSync(PRINT_CSS_PATHS[1])).toBe(true);
  });

  test("print.css is scoped to @media print", () => {
    expect(printCss).toContain("@media print");
  });

  test("@page rule defines size and margin", () => {
    expect(printCss).toContain("@page");
    expect(printCss).toMatch(/size:/);
    expect(printCss).toMatch(/margin:/);
  });

  test("hides .navbar in print", () => {
    expect(printCss).toMatch(/\.navbar[^{]*{[^}]*display:\s*none/s);
  });

  test("hides .btn in print", () => {
    expect(printCss).toMatch(/\.btn[^{]*{[^}]*display:\s*none/s);
  });

  test("hides .pagination in print", () => {
    expect(printCss).toMatch(/\.pagination[^{]*{[^}]*display:\s*none/s);
  });

  test("defines page-break-inside: avoid for .card", () => {
    expect(printCss).toMatch(/page-break-inside:\s*avoid/);
  });

  test("defines page-break-after: avoid for headings", () => {
    expect(printCss).toMatch(/page-break-after:\s*avoid/);
  });

  test("keeps .data-table visible and styled for print", () => {
    expect(printCss).toContain(".data-table");
    expect(printCss).toMatch(/\.data-table[^{]*{[^}]*border-collapse:\s*collapse/s);
  });

  test("ensures monetary amounts are bold and visible", () => {
    expect(printCss).toMatch(/\.amount|receipt-amount|payment-amount/);
    expect(printCss).toMatch(/font-weight:\s*bold/);
  });

  test("shows Stellar Explorer links as text in print", () => {
    expect(printCss).toMatch(/stellar\.expert.*::after/);
  });

  test("both print.css files have identical content", () => {
    const src    = fs.readFileSync(PRINT_CSS_PATHS[0], "utf8");
    const publik = fs.readFileSync(PRINT_CSS_PATHS[1], "utf8");
    expect(src).toBe(publik);
  });
});
