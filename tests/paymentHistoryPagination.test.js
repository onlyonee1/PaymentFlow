/**
 * @jest-environment jsdom
 *
 * Tests for issue #860 — skeleton loaders for payment-history pagination
 * transitions on the dashboard student/payment table.
 *
 * Covers loading, transition (previous page retained and dimmed), populated,
 * error (with and without prior rows) and completed-empty pagination states,
 * plus skeleton row height parity to prevent layout shift.
 */

"use strict";

import "@testing-library/jest-dom";
import React from "react";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";

import { SkeletonTableRow } from "../frontend/src/components/Skeleton";
import Dashboard from "../frontend/src/pages/dashboard";
import { invalidateDashboardData } from "../frontend/src/hooks/useDashboardLoader";
import * as api from "../frontend/src/services/api";

// ── Mocks required by Dashboard ──────────────────────────────────────────────

jest.mock("../frontend/src/services/api");
jest.mock("../frontend/src/components/SyncButton", () => () => null);
jest.mock("../frontend/src/components/ErrorBoundary", () => {
  const ErrorBoundary = function MockErrorBoundary({ children }) { return <>{children}</>; };
  const WidgetErrorBoundary = function MockWidgetErrorBoundary({ children }) { return <>{children}</>; };
  return { __esModule: true, default: ErrorBoundary, WidgetErrorBoundary };
});
jest.mock("../frontend/src/components/StudentForm", () => () => null);
jest.mock("../frontend/src/components/SseDegradedBanner", () => () => null);
jest.mock("../frontend/src/components/BlockchainStatusBadge", () => () => null);
jest.mock("../frontend/src/components/RequireAdmin", () =>
  function MockRequireAdmin({ children }) { return <>{children}</>; }
);
jest.mock("../frontend/src/components/PageHero", () => {
  const PageHero = function MockPageHero({ children }) { return <div>{children}</div>; };
  PageHero.StatCard = function MockStatCard({ label, value }) {
    return <div data-testid="stat-card">{label}: {value}</div>;
  };
  return PageHero;
});
jest.mock("../frontend/src/components/Icons", () => ({
  IconUsers:         () => null,
  IconCheck:         () => null,
  IconAlertTriangle: () => null,
  IconDollarSign:    () => null,
  IconSearch:        () => null,
  IconChevronLeft:   () => null,
  IconChevronRight:  () => null,
}));
jest.mock("../frontend/src/hooks/usePaymentEvents", () => ({
  usePaymentEvents: () => ({ degraded: false, connectionStatus: "connected" }),
}));
jest.mock("../frontend/src/components/TableDensityControl", () => ({
  TableDensityControl: () => null,
  useTableDensity: () => ({ density: "default", setDensity: () => {} }),
}));

// ── Fixtures ─────────────────────────────────────────────────────────────────

const PAGE_ONE_STUDENTS = [
  { studentId: "STU001", name: "Alice Nguyen", class: "5A", feeAmount: 250, status: "paid" },
  { studentId: "STU002", name: "Bode Adeyemi", class: "6B", feeAmount: 300, status: "partial" },
];

const PAGE_TWO_STUDENTS = [
  { studentId: "STU003", name: "Chidi Okafor", class: "5A", feeAmount: 180, status: "unpaid" },
];

function resolveSyncAndSummary() {
  api.getSyncStatus.mockResolvedValue({ data: { lastSyncAt: null } });
  api.getPaymentSummary.mockResolvedValue({
    data: { totalStudents: 3, paidCount: 1, unpaidCount: 2, totalXlmCollected: 550 },
  });
}

function resolveStudents(students, pagination = {}) {
  api.getStudents.mockResolvedValue({ data: { students, pagination } });
}

function loadStateOf(container) {
  return container.querySelector('[data-testid="students-table-container"]')
    ?.getAttribute("data-load-state");
}

beforeEach(() => {
  jest.clearAllMocks();
  invalidateDashboardData();
  resolveSyncAndSummary();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: jest.fn(() => ({ matches: false, addListener: jest.fn(), removeListener: jest.fn() })),
  });
});

// ── Skeleton row height parity ───────────────────────────────────────────────

describe("SkeletonTableRow height parity (#860)", () => {
  test("pins every cell to the supplied row height so pagination causes no layout shift", () => {
    const { container } = render(
      <table><tbody><SkeletonTableRow rowHeight={48} /></tbody></table>
    );
    const cells = container.querySelectorAll("td");
    expect(cells).toHaveLength(6);
    for (const cell of cells) {
      expect(cell).toHaveStyle({ height: "48px" });
    }
  });

  test("defaults to the populated data-row height", () => {
    const { container } = render(
      <table><tbody><SkeletonTableRow /></tbody></table>
    );
    expect(container.querySelector("td")).toHaveStyle({ height: "48px" });
  });

  test("still renders one skeleton block per column and stays hidden from AT", () => {
    const { container } = render(
      <table><tbody><SkeletonTableRow /></tbody></table>
    );
    expect(container.querySelectorAll(".skeleton-block")).toHaveLength(6);
    expect(container.querySelector("tr")).toHaveAttribute("aria-hidden", "true");
  });
});

// ── Pagination state machine ────────────────────────────────────────────────

describe("payment history pagination states (#860)", () => {
  test("initial load renders skeleton rows sized like real rows", () => {
    api.getStudents.mockReturnValue(new Promise(() => {}));
    const { container } = render(<Dashboard />);

    expect(loadStateOf(container)).toBe("loading");
    const skeletonRows = container.querySelectorAll('tbody tr[data-testid="skeleton-table-row"]');
    expect(skeletonRows.length).toBeGreaterThan(0);
    for (const cell of container.querySelectorAll('tr[data-testid="skeleton-table-row"] td')) {
      expect(cell).toHaveStyle({ height: "48px" });
    }
    // Loading is never reported as an empty result set.
    expect(loadStateOf(container)).not.toBe("empty");
  });

  test("page transitions retain the previous rows in a dimmed, non-interactive state", async () => {
    resolveStudents(PAGE_ONE_STUDENTS, { nextCursor: "cursor-page-2", prevCursor: null });
    const { container } = render(<Dashboard />);

    await waitFor(() => {
      expect(screen.getByText("Alice Nguyen")).toBeInTheDocument();
    });
    expect(loadStateOf(container)).toBe("populated");

    // Next page fetch stays pending while the transition is in flight.
    api.getStudents.mockReturnValue(new Promise(() => {}));
    fireEvent.click(screen.getByRole("button", { name: /actions\.nextPage|next page/i }));

    await waitFor(() => {
      expect(api.getStudents).toHaveBeenCalledTimes(2);
    });
    await act(async () => { await Promise.resolve(); });

    expect(loadStateOf(container)).toBe("transition");
    const tableContainer = container.querySelector('[data-testid="students-table-container"]');
    expect(tableContainer).toHaveAttribute("aria-busy", "true");
    expect(tableContainer).toHaveStyle({ opacity: "0.55", pointerEvents: "none" });
    expect(container.querySelector("tbody")).toHaveClass("tbody-transitioning");
    // Previous rows remain mounted and are marked disabled, not replaced by skeletons.
    expect(screen.getByText("Alice Nguyen")).toBeInTheDocument();
    expect(screen.getByText("Bode Adeyemi")).toBeInTheDocument();
    expect(container.querySelectorAll('tr[data-testid="skeleton-table-row"]')).toHaveLength(0);
    expect(container.querySelector('tbody tr[aria-disabled="true"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="pagination-load-status"]'))
      .toHaveTextContent("dashboard.studentsLoadingAria");
    expect(loadStateOf(container)).not.toBe("empty");
  });

  test("populated state renders real rows without skeletons", async () => {
    resolveStudents(PAGE_ONE_STUDENTS, { nextCursor: "cursor-page-2", prevCursor: null });
    const { container } = render(<Dashboard />);

    await waitFor(() => {
      expect(screen.getByText("Alice Nguyen")).toBeInTheDocument();
    });

    expect(loadStateOf(container)).toBe("populated");
    expect(container.querySelectorAll('tr[data-testid="skeleton-table-row"]')).toHaveLength(0);
    expect(container.querySelector('[data-testid="pagination-load-status"]').style.display).toBe("none");
    // New-page rows appear only after the fetch completes.
    expect(screen.queryByText("Chidi Okafor")).toBeNull();

    resolveStudents(PAGE_TWO_STUDENTS, { nextCursor: null, prevCursor: "cursor-page-1" });
    fireEvent.click(screen.getByRole("button", { name: /actions\.nextPage|next page/i }));
    await waitFor(() => {
      expect(screen.getByText("Chidi Okafor")).toBeInTheDocument();
    });
    expect(loadStateOf(container)).toBe("populated");
    expect(screen.queryByText("Alice Nguyen")).toBeNull();
  });

  test("empty state is rendered only after a completed fetch returns zero rows", async () => {
    api.getStudents.mockReturnValue(new Promise(() => {}));
    const { container } = render(<Dashboard />);

    expect(loadStateOf(container)).toBe("loading");
    expect(screen.queryByText("dashboard.noStudentsYet")).toBeNull();

    // Complete the fetch with an empty page.
    api.getStudents.mockResolvedValue({ data: { students: [], pagination: {} } });
    // Re-render path: trigger a filter-driven refetch.
    fireEvent.change(container.querySelector('input[type="search"]'), { target: { value: "zz" } });

    await waitFor(() => {
      expect(loadStateOf(container)).toBe("empty");
    }, { timeout: 4000 });
    expect(container.querySelectorAll('tr[data-testid="skeleton-table-row"]')).toHaveLength(0);
    expect(screen.getByText(/dashboard\.(emptyTitle|noStudentsYet)/)).toBeInTheDocument();
  });

  test("error state surfaces a retry affordance when the first page fails", async () => {
    api.getStudents.mockRejectedValue(new Error("Network error"));
    const { container } = render(<Dashboard />);

    await waitFor(() => {
      expect(loadStateOf(container)).toBe("error");
    });
    expect(container.querySelector('[data-testid="students-pagination-error"]')).toBeNull();
    expect(screen.getAllByRole("button", { name: /retry/i }).length).toBeGreaterThan(0);
  });

  test("error during a transition keeps the previous rows visible with an inline retry", async () => {
    resolveStudents(PAGE_ONE_STUDENTS, { nextCursor: "cursor-page-2", prevCursor: null });
    const { container } = render(<Dashboard />);

    await waitFor(() => {
      expect(screen.getByText("Alice Nguyen")).toBeInTheDocument();
    });

    api.getStudents.mockRejectedValue(new Error("Network error"));
    fireEvent.click(screen.getByRole("button", { name: /actions\.nextPage|next page/i }));

    await waitFor(() => {
      expect(loadStateOf(container)).toBe("error");
    });
    // Rows from the previous page are still rendered alongside the failure.
    expect(screen.getByText("Alice Nguyen")).toBeInTheDocument();
    const inlineError = container.querySelector('[data-testid="students-pagination-error"]');
    expect(inlineError).toHaveAttribute("role", "alert");
    expect(screen.getAllByRole("button", { name: /retry/i }).length).toBeGreaterThan(0);
    expect(container.querySelectorAll('tr[data-testid="skeleton-table-row"]')).toHaveLength(0);
  });
});
