import { describe, expect, it } from "vitest";

import { cardanoscanBase, cardanoscanTxUrl } from "./explorer";

describe("cardanoscan links", () => {
  it("defaults to preprod", () => {
    expect(cardanoscanBase()).toBe("https://preprod.cardanoscan.io");
    expect(cardanoscanTxUrl("abc123")).toBe(
      "https://preprod.cardanoscan.io/transaction/abc123",
    );
  });

  it("supports preview and mainnet", () => {
    expect(cardanoscanBase("preview")).toContain("preview.cardanoscan");
    expect(cardanoscanBase("mainnet")).toBe("https://cardanoscan.io");
  });
});
