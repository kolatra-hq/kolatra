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
import {
  connectWallet,
  isWalletNetworkCompatible,
  listInstalledWallets,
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
  keyHash: string | null;
  walletNetworkId: number | null;
  networkMismatch: boolean;
  networkMismatchMessage: string | null;
  /** True when a wallet is connected on the configured network. */
  canTransact: boolean;
  connecting: boolean;
  connect: (walletId: string) => Promise<void>;
  disconnect: () => void;
  refreshWallets: () => Promise<void>;
};

const AppContext = createContext<AppContextValue | null>(null);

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
  const [keyHash, setKeyHash] = useState<string | null>(null);
  const [walletNetworkId, setWalletNetworkId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);

  const refreshWallets = useCallback(async () => {
    try {
      setWallets(await listInstalledWallets());
    } catch {
      setWallets([]);
    }
  }, []);

  useEffect(() => {
    void refreshWallets();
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
    try {
      const enabled = await connectWallet(walletId);
      const [change, networkId] = await Promise.all([
        enabled.getChangeAddress(),
        enabled.getNetworkId(),
      ]);
      setWallet(enabled);
      setAddress(change);
      setKeyHash(paymentKeyHash(change));
      setWalletNetworkId(networkId);
      trackEvent(ANALYTICS_EVENTS.wallet_connected);
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(() => {
    setWallet(null);
    setAddress(null);
    setKeyHash(null);
    setWalletNetworkId(null);
  }, []);

  const value: AppContextValue = {
    config,
    configErrors,
    provider,
    contract,
    wallets,
    wallet,
    address,
    keyHash,
    walletNetworkId,
    networkMismatch,
    networkMismatchMessage,
    canTransact,
    connecting,
    connect,
    disconnect,
    refreshWallets,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
