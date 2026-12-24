/**
 * @jest-environment jsdom
 *
 * Unit tests for the focus-visible policy — issue #972.
 *
 * These tests verify that the CSS token definitions and policy document
 * exist and contain the required content, without requiring a browser.
 */
"use strict";

const fs = require("fs");
const path = require("path");

describe("Focus-visible policy document (issue #972)", () => {
  const policyPath = path.join(__dirname, "../docs/focus-visible-policy.md");

  test("policy document exists", () => {
    expect(fs.existsSync(policyPath)).toBe(true);
  });

  test("policy documents focus-ring tokens", () => {
    const content = fs.readFileSync(policyPath, "utf8");
    expect(content).toContain("--focus-ring-color");
    expect(content).toContain("--focus-ring-width");
    expect(content).toContain("--focus-ring-offset");
  });

  test("policy prohibits outline:none without replacement", () => {
    const content = fs.readFileSync(policyPath, "utf8");
    expect(content.toLowerCase()).toMatch(/outline.*none.*without|never.*outline.*none/i);
  });

  test("policy mentions both light and dark themes", () => {
    const content = fs.readFileSync(policyPath, "utf8");
    expect(content.toLowerCase()).toContain("dark");
    expect(content.toLowerCase()).toContain("light");
  });
});

describe("CSS tokens contain focus-ring definitions (issue #972)", () => {
  const tokensPath = path.join(__dirname, "../frontend/src/styles/tokens.css");

  test("tokens.css defines --focus-ring-color", () => {
    const content = fs.readFileSync(tokensPath, "utf8");
    expect(content).toContain("--focus-ring-color");
  });

  test("tokens.css defines --focus-ring-width", () => {
    const content = fs.readFileSync(tokensPath, "utf8");
    expect(content).toContain("--focus-ring-width");
  });

  test("tokens.css defines --focus-ring-offset", () => {
    const content = fs.readFileSync(tokensPath, "utf8");
    expect(content).toContain("--focus-ring-offset");
  });

  test("tokens.css defines --focus-ring-shadow", () => {
    const content = fs.readFileSync(tokensPath, "utf8");
    expect(content).toContain("--focus-ring-shadow");
  });
});

describe("globals.css applies :focus-visible styles (issue #972)", () => {
  const globalsPath = path.join(__dirname, "../frontend/src/styles/globals.css");

  test("globals.css contains :focus-visible for .btn", () => {
    const content = fs.readFileSync(globalsPath, "utf8");
    expect(content).toMatch(/\.btn:focus-visible/);
  });

  test("globals.css contains :focus-visible for form inputs", () => {
    const content = fs.readFileSync(globalsPath, "utf8");
    expect(content).toMatch(/form-input:focus-visible|input.*:focus-visible/);
  });

  test("globals.css contains :focus-visible for pagination buttons", () => {
    const content = fs.readFileSync(globalsPath, "utf8");
    expect(content).toMatch(/page-btn:focus-visible/);
  });

  test("globals.css uses --focus-ring-color token", () => {
    const content = fs.readFileSync(globalsPath, "utf8");
    expect(content).toContain("--focus-ring-color");
  });
});
