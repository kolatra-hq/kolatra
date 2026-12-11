import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LoanStateBadge } from "./LoanStateBadge";
import type { LoanState } from "../lib/loan-state";

describe("LoanStateBadge", () => {
  it.each([
    "open",
    "active",
    "repaid",
    "overdue",
    "claimable",
    "cancelled",
  ] as LoanState[])("renders %s with brand state class", (state) => {
    render(<LoanStateBadge state={state} />);
    const el = screen.getByTestId(`loan-state-${state}`);
    expect(el).toHaveClass("k-state", `k-state--${state}`);
  });
});
