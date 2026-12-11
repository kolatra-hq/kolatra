import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { BrowserWallet } from "@meshsdk/core";
import { BlockfrostProvider } from "@meshsdk/core";
import { LoanContract, paymentKeyHash } from "kolatra-off-chain";

import { configIssues, loadConfig, type AppConfig } from "../config";
import { ANALYTICS_EVENTS, trackEvent } from "../lib/analytics";
import { createProvider } from "../lib/provider";
import { formatWalletError } from "../lib/wallet-errors";
import {
  connectWallet,
  isWalletNetworkCompatible,
  listInstalledWallets,
  WALLET_POLL_DURATION_MS,
  WALLET_POLL_INTERVAL_MS,
  walletNetworkMismatchMessage,
  type InstalledWallet,
} from "../lib/wallet";

type AppContextValue = {
  config: AppConfig | null;
  configErrors: string[];
  provider: BlockfrostProvider | null;
  contract: LoanContract | null;
  wallets: InstalledWallet[];
  wallet: BrowserWallet | null;
  address: string | null;
  /** Lovelace balance string when known; null if not fetched. */
  balanceLovelace: string | null;
  keyHash: string | null;
  walletNetworkId: number | null;
  networkMismatch: boolean;
  networkMismatchMessage: string | null;
  /** True when a wallet is connected on the configured network. */
  canTransact: boolean;
  connecting: boolean;
  connectError: string | null;
  connect: (walletId: string) => Promise<void>;
  disconnect: () => void;
  refreshWallets: () => Promise<void>;
  clearConnectError: () => void;
};

const AppContext = createContext<AppContextValue | null>(null);

function lovelaceFromBalance(assets: { unit: string; quantity: string }[]): string {
  const coin = assets.find((a) => a.unit === "lovelace");
  return coin?.quantity ?? "0";
}

export function AppProvider({ children }: { children: ReactNode }) {
  const configErrors = useMemo(() => configIssues(), []);
  const config = useMemo(() => {
    try {
      return loadConfig();
    } catch {
      return null;
    }
  }, []);

  const provider = useMemo(
    () => (config ? createProvider(config) : null),
    [config],
  );

  const contract = useMemo(() => {
    if (!config || !provider) return null;
    return new LoanContract({
      provider,
      network: config.network,
      settings: config.settings,
    });
  }, [config, provider]);

  const [wallets, setWallets] = useState<InstalledWallet[]>([]);
  const [wallet, setWallet] = useState<BrowserWallet | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [balanceLovelace, setBalanceLovelace] = useState<string | null>(null);
  const [keyHash, setKeyHash] = useState<string | null>(null);
  const [walletNetworkId, setWalletNetworkId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const refreshWallets = useCallback(async () => {
    try {
      setWallets(await listInstalledWallets());
    } catch {
      // Keep the last good list; empty only if we never found any.
    }
  }, []);

  const clearConnectError = useCallback(() => setConnectError(null), []);

  // Extensions inject window.cardano asynchronously — poll briefly, then on focus.
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (cancelled) return;
      await refreshWallets();
    };
    void tick();
    const started = Date.now();
    const intervalId = window.setInterval(() => {
      if (Date.now() - started >= WALLET_POLL_DURATION_MS) {
        window.clearInterval(intervalId);
        return;
      }
      void tick();
    }, WALLET_POLL_INTERVAL_MS);
    const onFocus = () => {
      void tick();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshWallets]);

  const networkMismatch = Boolean(
    config &&
      walletNetworkId !== null &&
      !isWalletNetworkCompatible(walletNetworkId, config.network),
  );

  const networkMismatchMessage =
    networkMismatch && config
      ? walletNetworkMismatchMessage(config.network)
      : null;

  const canTransact = Boolean(wallet && address && !networkMismatch);

  const connect = useCallback(async (walletId: string) => {
    setConnecting(true);
    setConnectError(null);
    try {
      const enabled = await connectWallet(walletId);
      const [change, networkId, assets] = await Promise.all([
        enabled.getChangeAddress(),
        enabled.getNetworkId(),
        enabled.getBalance().catch(() => [] as { unit: string; quantity: string }[]),
      ]);
      setWallet(enabled);
      setAddress(change);
      setBalanceLovelace(lovelaceFromBalance(assets));
      setKeyHash(paymentKeyHash(change));
      setWalletNetworkId(networkId);
      trackEvent(ANALYTICS_EVENTS.wallet_connected);
      if (
        config &&
        !isWalletNetworkCompatible(networkId, config.network)
      ) {
        setConnectError(walletNetworkMismatchMessage(config.network));
      }
    } catch (err) {
      setWallet(null);
      setAddress(null);
      setBalanceLovelace(null);
      setKeyHash(null);
      setWalletNetworkId(null);
      setConnectError(formatWalletError(err));
    } finally {
      setConnecting(false);
    }
  }, [config]);

  const disconnect = useCallback(() => {
    setWallet(null);
    setAddress(null);
    setBalanceLovelace(null);
    setKeyHash(null);
    setWalletNetworkId(null);
    setConnectError(null);
  }, []);

  const value: AppContextValue = {
    config,
    configErrors,
    provider,
    contract,
    wallets,
    wallet,
    address,
    balanceLovelace,
    keyHash,
    walletNetworkId,
    networkMismatch,
    networkMismatchMessage,
    canTransact,
    connecting,
    connectError,
    connect,
    disconnect,
    refreshWallets,
    clearConnectError,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
