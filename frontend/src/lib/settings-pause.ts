import {
  decodeSettings,
  findSettingsUtxo,
  type SettingsRef,
} from "kolatra-off-chain";
import type { IFetcher } from "@meshsdk/core";

import { ERR_BORROW_PAUSED } from "./wallet-errors";

/**
 * Read Settings pause_protocol. Throws ERR_BORROW_PAUSED when Borrow is blocked.
 * No-op when the Settings UTxO cannot be found (borrow will fail on-chain anyway).
 */
export async function assertBorrowNotPaused(
  provider: IFetcher,
  settings: SettingsRef,
): Promise<void> {
  const utxo = await findSettingsUtxo(provider, settings);
  if (!utxo?.output?.plutusData) return;
  const { state } = decodeSettings(utxo.output.plutusData);
  if (state.paused) {
    throw new Error(ERR_BORROW_PAUSED);
  }
}
