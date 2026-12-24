/**
 * @jest-environment jsdom
 *
 * Tests for accessible chart alternatives — issue #973.
 *
 * Verifies:
 *  - ChartAccessibleSummary renders accessible text summary
 *  - "View as table" toggle renders data table with correct structure
 *  - Table has caption, thead with scope, and tbody rows
 *  - Toggle button has aria-expanded
 *  - Summary is announced via aria-live
 */
"use strict";

import "@testing-library/jest-dom";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

import ChartAccessibleSummary from "../frontend/src/components/ChartAccessibleSummary";

const COLUMNS = ["Date", "XLM Volume", "Transactions"];
const ROWS = [
  ["2024-01-01", "250 XLM", "8"],
  ["2024-01-02", "310 XLM", "12"],
];

describe("ChartAccessibleSummary", () => {
  test("renders the summary text", () => {
    render(
      <ChartAccessibleSummary
        title="Volume Trend"
        summary="Total: 560 XLM across 20 transactions"
        columns={COLUMNS}
        rows={ROWS}
      >
        <div data-testid="chart" />
      </ChartAccessibleSummary>
    );
    expect(screen.getByText("Total: 560 XLM across 20 transactions")).toBeInTheDocument();
  });

  test("summary has aria-live=polite for announcements", () => {
    const { container } = render(
      <ChartAccessibleSummary
        title="Volume Trend"
        summary="Total: 560 XLM"
        columns={COLUMNS}
        rows={ROWS}
      >
        <div />
      </ChartAccessibleSummary>
    );
    const summary = container.querySelector(".chart-a11y-summary");
    expect(summary).toHaveAttribute("aria-live", "polite");
  });

  test("shows toggle button when columns and rows are provided", () => {
    render(
      <ChartAccessibleSummary title="Volume Trend" summary="Total: 560 XLM" columns={COLUMNS} rows={ROWS}>
        <div />
      </ChartAccessibleSummary>
    );
    expect(screen.getByRole("button", { name: /view as table/i })).toBeInTheDocument();
  });

  test("toggle button starts with aria-expanded=false", () => {
    render(
      <ChartAccessibleSummary title="Volume Trend" summary="Total: 560 XLM" columns={COLUMNS} rows={ROWS}>
        <div />
      </ChartAccessibleSummary>
    );
    expect(screen.getByRole("button", { name: /view as table/i })).toHaveAttribute("aria-expanded", "false");
  });

  test("clicking toggle reveals the data table", () => {
    render(
      <ChartAccessibleSummary title="Volume Trend" summary="Total: 560 XLM" columns={COLUMNS} rows={ROWS}>
        <div />
      </ChartAccessibleSummary>
    );
    fireEvent.click(screen.getByRole("button", { name: /view as table/i }));
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  test("data table has a caption with the chart title", () => {
    render(
      <ChartAccessibleSummary title="Volume Trend" summary="Total: 560 XLM" columns={COLUMNS} rows={ROWS}>
        <div />
      </ChartAccessibleSummary>
    );
    fireEvent.click(screen.getByRole("button", { name: /view as table/i }));
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("Volume Trend")).toBeInTheDocument();
  });

  test("data table header cells have scope=col", () => {
    render(
      <ChartAccessibleSummary title="Volume Trend" summary="Total: 560 XLM" columns={COLUMNS} rows={ROWS}>
        <div />
      </ChartAccessibleSummary>
    );
    fireEvent.click(screen.getByRole("button", { name: /view as table/i }));
    const headers = screen.getAllByRole("columnheader");
    headers.forEach((th) => expect(th).toHaveAttribute("scope", "col"));
  });

  test("renders correct number of data rows", () => {
    render(
      <ChartAccessibleSummary title="Volume Trend" summary="Total: 560 XLM" columns={COLUMNS} rows={ROWS}>
        <div />
      </ChartAccessibleSummary>
    );
    fireEvent.click(screen.getByRole("button", { name: /view as table/i }));
    const dataRows = screen.getAllByRole("row").filter((r) => r.closest("tbody"));
    expect(dataRows).toHaveLength(ROWS.length);
  });

  test("clicking toggle again hides the table and shows chart", () => {
    render(
      <ChartAccessibleSummary title="Volume Trend" summary="Total: 560 XLM" columns={COLUMNS} rows={ROWS}>
        <div data-testid="chart" />
      </ChartAccessibleSummary>
    );
    const btn = screen.getByRole("button", { name: /view as table/i });
    fireEvent.click(btn);
    expect(screen.getByRole("table")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /show chart/i }));
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByTestId("chart")).toBeInTheDocument();
  });

  test("does not render toggle when no data provided", () => {
    render(
      <ChartAccessibleSummary title="Volume Trend" summary="No data" columns={[]} rows={[]}>
        <div />
      </ChartAccessibleSummary>
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("renders child chart content", () => {
    render(
      <ChartAccessibleSummary title="Volume Trend" summary="Total: 560 XLM" columns={COLUMNS} rows={ROWS}>
        <div data-testid="my-chart">Chart here</div>
      </ChartAccessibleSummary>
    );
    expect(screen.getByTestId("my-chart")).toBeInTheDocument();
  });
});
