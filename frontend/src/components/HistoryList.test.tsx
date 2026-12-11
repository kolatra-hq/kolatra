import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { HistoryList } from "./HistoryList";

const getMock = vi.fn();
const useAppMock = vi.fn();

vi.mock("../hooks/useAppContext", () => ({
  useApp: () => useAppMock(),
}));

describe("HistoryList", () => {
  beforeEach(() => {
    getMock.mockReset();
    useAppMock.mockReturnValue({
      config: { network: "preprod" },
      contract: {
        getScripts: () => ({
          address: "addr_test1wz_loan",
          scriptHash: "b5d14d10c14377fdf4badf2df71da5dedeb3cef3cd799467c7a10936",
        }),
      },
      provider: { get: getMock },
    });
  });

  it("shows empty state", async () => {
    getMock.mockResolvedValueOnce([]);
    render(<HistoryList />);
    await waitFor(() => {
      expect(screen.getByTestId("history-empty")).toBeInTheDocument();
    });
  });

  it("shows error banner", async () => {
    getMock.mockRejectedValueOnce(new Error("proxy down"));
    render(<HistoryList />);
    await waitFor(() => {
      expect(screen.getByTestId("history-error")).toBeInTheDocument();
    });
  });
});
