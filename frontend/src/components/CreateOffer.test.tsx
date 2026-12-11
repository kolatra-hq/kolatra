import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CreateOffer } from "./CreateOffer";

vi.mock("../hooks/useAppContext", () => ({
  useApp: () => ({
    contract: {},
    wallet: null,
    canTransact: false,
    afterSubmit: vi.fn(),
  }),
}));

describe("CreateOffer", () => {
  it("renders lender offer form fields", () => {
    render(<CreateOffer />);
    expect(screen.getByTestId("create-offer")).toBeInTheDocument();
    expect(screen.getByLabelText(/principal/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/apr/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/duration/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/min fill/i)).toBeInTheDocument();
    expect(screen.getByTestId("asset-mode")).toBeInTheDocument();
    expect(screen.getByLabelText(/collateral policy/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /review offer/i })).toBeDisabled();
  });
});
