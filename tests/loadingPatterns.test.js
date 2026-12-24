/**
 * @jest-environment jsdom
 *
 * Tests for the unified loading pattern components (issue #974).
 *
 * Verifies:
 *  - LoadingSpinner renders with correct role and aria-label
 *  - LoadingSpinner respects prefers-reduced-motion
 *  - DeterminateProgress renders correct progressbar role and aria attributes
 *  - DeterminateProgress clamps value to [0, 100]
 *  - Pattern guide exists and documents all three patterns
 */
"use strict";

import "@testing-library/jest-dom";
import React from "react";
import { render, screen } from "@testing-library/react";

import LoadingSpinner from "../frontend/src/components/LoadingSpinner";
import DeterminateProgress from "../frontend/src/components/DeterminateProgress";
const fs = require("fs");
const path = require("path");

// ── LoadingSpinner ─────────────────────────────────────────────────────────

describe("LoadingSpinner", () => {
  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: jest.fn(() => ({ matches: false, addListener: jest.fn(), removeListener: jest.fn() })),
    });
  });

  test("renders with role=status", () => {
    render(<LoadingSpinner />);
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  test("uses provided label as aria-label", () => {
    render(<LoadingSpinner label="Saving payment" />);
    expect(screen.getByRole("status")).toHaveAttribute("aria-label", "Saving payment");
  });

  test("defaults aria-label to Loading…", () => {
    render(<LoadingSpinner />);
    expect(screen.getByRole("status")).toHaveAttribute("aria-label", "Loading…");
  });

  test("renders static ellipsis when prefers-reduced-motion is set", () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: jest.fn((query) => ({
        matches: query.includes("reduce"),
        addListener: jest.fn(),
        removeListener: jest.fn(),
      })),
    });
    const { container } = render(<LoadingSpinner />);
    // Should NOT contain the spinning span (no border style)
    const spinner = container.querySelector('[style*="border-radius: 50%"]');
    expect(spinner).toBeNull();
  });
});

// ── DeterminateProgress ───────────────────────────────────────────────────

describe("DeterminateProgress", () => {
  test("renders with role=progressbar", () => {
    render(<DeterminateProgress value={50} max={100} label="Upload" />);
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });

  test("sets aria-valuenow, aria-valuemin, aria-valuemax", () => {
    render(<DeterminateProgress value={30} max={100} label="Upload" />);
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "30");
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "100");
  });

  test("clamps value above max to 100%", () => {
    render(<DeterminateProgress value={150} max={100} label="Upload" />);
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "150");
    // The fill div should be clamped to 100%
    const fill = bar.firstChild;
    expect(fill.style.width).toBe("100%");
  });

  test("clamps negative value to 0%", () => {
    render(<DeterminateProgress value={-10} max={100} label="Upload" />);
    const fill = screen.getByRole("progressbar").firstChild;
    expect(fill.style.width).toBe("0%");
  });

  test("shows label text when provided", () => {
    render(<DeterminateProgress value={60} max={100} label="Importing students" />);
    expect(screen.getByText("Importing students")).toBeInTheDocument();
  });

  test("shows percent by default", () => {
    render(<DeterminateProgress value={75} max={100} label="Upload" />);
    expect(screen.getByText("75%")).toBeInTheDocument();
  });

  test("hides percent when showPercent=false", () => {
    render(<DeterminateProgress value={75} max={100} label="Upload" showPercent={false} />);
    expect(screen.queryByText("75%")).not.toBeInTheDocument();
  });
});

// ── Pattern guide document ────────────────────────────────────────────────

describe("Loading pattern guide (issue #974)", () => {
  const guidePath = path.join(__dirname, "../docs/loading-patterns.md");

  test("pattern guide file exists", () => {
    expect(fs.existsSync(guidePath)).toBe(true);
  });

  test("guide documents skeleton pattern", () => {
    const content = fs.readFileSync(guidePath, "utf8");
    expect(content.toLowerCase()).toContain("skeleton");
  });

  test("guide documents inline spinner pattern", () => {
    const content = fs.readFileSync(guidePath, "utf8");
    expect(content.toLowerCase()).toMatch(/spinner|inline/);
  });

  test("guide documents determinate progress pattern", () => {
    const content = fs.readFileSync(guidePath, "utf8");
    expect(content.toLowerCase()).toMatch(/determinate|progress/);
  });
});
