import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
  assertWalletMatchesAppNetwork,
  connectWallet,
  listInstalledWallets,
  subscribeWalletAccountChanges,
  WALLET_POLL_DURATION_MS,
  WALLET_POLL_INTERVAL_MS,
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

function lovelaceFromBalance(
  assets: { unit: string; quantity: string }[],
): string {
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
  const walletRef = useRef<BrowserWallet | null>(null);

  const refreshWallets = useCallback(async () => {
    try {
      setWallets(await listInstalledWallets());
    } catch {
      // Keep the last good list; empty only if we never found any.
    }
  }, []);

  const clearConnectError = useCallback(() => setConnectError(null), []);

  const clearSession = useCallback(() => {
    walletRef.current = null;
    setWallet(null);
    setAddress(null);
    setBalanceLovelace(null);
    setKeyHash(null);
    setWalletNetworkId(null);
  }, []);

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

  // Connected wallet must stay on the app network; refuse tx via canTransact=false.
  const networkMismatch = false; // mismatches never stay "connected"
  const networkMismatchMessage = null;
  const canTransact = Boolean(wallet && address && !connectError);

  const recheckConnectedNetwork = useCallback(async () => {
    const enabled = walletRef.current;
    if (!enabled) return;
    const appNetwork = config?.network ?? "preprod";
    try {
      const [change, networkId] = await Promise.all([
        enabled.getChangeAddress(),
        enabled.getNetworkId(),
      ]);
      assertWalletMatchesAppNetwork(appNetwork, networkId, change);
      setAddress(change);
      setWalletNetworkId(networkId);
      setKeyHash(paymentKeyHash(change));
    } catch (err) {
      clearSession();
      setConnectError(formatWalletError(err));
    }
  }, [clearSession, config?.network]);

  useEffect(() => {
    if (!wallet) return;
    return subscribeWalletAccountChanges(wallet, () => {
      void recheckConnectedNetwork();
    });
  }, [wallet, recheckConnectedNetwork]);

  const connect = useCallback(
    async (walletId: string) => {
      setConnecting(true);
      setConnectError(null);
      try {
        const enabled = await connectWallet(walletId);
        const [change, networkId, assets] = await Promise.all([
          enabled.getChangeAddress(),
          enabled.getNetworkId(),
          enabled
            .getBalance()
            .catch(() => [] as { unit: string; quantity: string }[]),
        ]);
        // Guard before committing session — stay disconnected on mismatch.
        // Default preprod when public Settings env is missing (local preview).
        const appNetwork = config?.network ?? "preprod";
        assertWalletMatchesAppNetwork(appNetwork, networkId, change);
        walletRef.current = enabled;
        setWallet(enabled);
        setAddress(change);
        setBalanceLovelace(lovelaceFromBalance(assets));
        setKeyHash(paymentKeyHash(change));
        setWalletNetworkId(networkId);
        trackEvent(ANALYTICS_EVENTS.wallet_connected);
      } catch (err) {
        clearSession();
        setConnectError(formatWalletError(err));
      } finally {
        setConnecting(false);
      }
    },
    [clearSession, config],
  );

  const disconnect = useCallback(() => {
    clearSession();
    setConnectError(null);
  }, [clearSession]);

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
