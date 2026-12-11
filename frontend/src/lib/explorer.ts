import type { CardanoNetwork } from "../config";

/** Cardanoscan base URL for a network (default preprod). */
export function cardanoscanBase(network: CardanoNetwork = "preprod"): string {
  if (network === "mainnet") return "https://cardanoscan.io";
  if (network === "preview") return "https://preview.cardanoscan.io";
  return "https://preprod.cardanoscan.io";
}

/** Transaction explorer URL. */
export function cardanoscanTxUrl(
  txHash: string,
  network: CardanoNetwork = "preprod",
): string {
  return `${cardanoscanBase(network)}/transaction/${txHash}`;
}
