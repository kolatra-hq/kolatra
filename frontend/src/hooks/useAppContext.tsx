import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { BrowserWallet } from "@meshsdk/core";
import { BlockfrostProvider } from "@meshsdk/core";
import { LoanContract, paymentKeyHash } from "kolatra-off-chain";

import { configIssues, loadConfig, type AppConfig } from "../config";
import { ANALYTICS_EVENTS, trackEvent } from "../lib/analytics";
import {
  readChainLovelace,
  wrapWalletChainUtxos,
} from "../lib/chain-utxos";
import {
  INITIAL_OPTIMISTIC_STATE,
  optimisticReducer,
  type OptimisticState,
  type PendingTxKind,
} from "../lib/optimistic-ui";
import { createProvider } from "../lib/provider";
import { formatWalletError } from "../lib/wallet-errors";
import { waitUntilTxOnChain } from "../lib/wait-tx";
import {
  assertWalletMatchesAppNetwork,
  clearRememberedWalletId,
  connectWallet,
  listInstalledWallets,
  readRememberedWalletId,
  subscribeWalletAccountChanges,
  trySilentReconnect,
  WALLET_POLL_DURATION_MS,
  WALLET_POLL_INTERVAL_MS,
  writeRememberedWalletId,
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
  /** Re-read header balance from on-chain UTxOs (proxy `?fresh=1`). */
  refreshBalance: () => Promise<void>;
  /** Bumps when lists should reload with `?fresh=1`. */
  listRefreshKey: number;
  /** Optimistic offer removals / My loans pending marks. */
  optimistic: OptimisticState;
  /**
   * After a successful submit: optimistic update, cache-busting list refresh,
   * balance refresh, poll until on-chain (~2 min), then clear pending.
   */
  afterSubmit: (args: {
    txHash: string;
    kind: PendingTxKind;
    offerKey?: string;
    loanKey?: string;
  }) => Promise<void>;
  clearConnectError: () => void;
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
  const [balanceLovelace, setBalanceLovelace] = useState<string | null>(null);
  const [keyHash, setKeyHash] = useState<string | null>(null);
  const [walletNetworkId, setWalletNetworkId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [listRefreshKey, setListRefreshKey] = useState(0);
  const [optimistic, dispatchOptimistic] = useReducer(
    optimisticReducer,
    INITIAL_OPTIMISTIC_STATE,
  );
  const walletRef = useRef<BrowserWallet | null>(null);
  const providerRef = useRef<BlockfrostProvider | null>(null);
  providerRef.current = provider;
  const pollAbortRef = useRef<AbortController | null>(null);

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

  const refreshBalance = useCallback(async () => {
    const enabled = walletRef.current;
    if (!enabled) {
      setBalanceLovelace(null);
      return;
    }
    // Chain via proxy — never CIP-30 alone (Lace may retain spent UTxOs).
    const lovelace = await readChainLovelace(enabled, { fresh: true });
    if (lovelace !== null) {
      setBalanceLovelace(lovelace.toString());
    }
  }, []);

  const bumpLists = useCallback(() => {
    setListRefreshKey((n) => n + 1);
  }, []);

  const afterSubmit = useCallback(
    async (args: {
      txHash: string;
      kind: PendingTxKind;
      offerKey?: string;
      loanKey?: string;
    }) => {
      dispatchOptimistic({
        type: "submitted",
        txHash: args.txHash,
        kind: args.kind,
        offerKey: args.offerKey,
        loanKey: args.loanKey,
      });
      bumpLists();
      await refreshBalance();

      pollAbortRef.current?.abort();
      const ac = new AbortController();
      pollAbortRef.current = ac;
      const prov = providerRef.current;
      if (!prov) {
        dispatchOptimistic({ type: "timeout", txHash: args.txHash });
        bumpLists();
        await refreshBalance();
        return;
      }

      const result = await waitUntilTxOnChain(prov, args.txHash, {
        signal: ac.signal,
        onPoll: async () => {
          bumpLists();
          await refreshBalance();
        },
      });
      if (result === "aborted") return;
      dispatchOptimistic({
        type: result === "confirmed" ? "confirmed" : "timeout",
        txHash: args.txHash,
      });
      bumpLists();
      await refreshBalance();
    },
    [bumpLists, refreshBalance],
  );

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

  // Full-page reload: silent CIP-30 reconnect when previously authorized (isEnabled).
  useEffect(() => {
    let cancelled = false;
    const remembered = readRememberedWalletId();
    if (!remembered) return;

    const attempt = async () => {
      if (cancelled || walletRef.current) return;
      try {
        const enabled = await trySilentReconnect(remembered);
        if (cancelled || !enabled || walletRef.current) return;
        const [change, networkId] = await Promise.all([
          enabled.getChangeAddress(),
          enabled.getNetworkId(),
        ]);
        const appNetwork = config?.network ?? "preprod";
        assertWalletMatchesAppNetwork(appNetwork, networkId, change);
        const filtered = wrapWalletChainUtxos(enabled, { fresh: true });
        walletRef.current = filtered;
        setWallet(filtered);
        setAddress(change);
        setKeyHash(paymentKeyHash(change));
        setWalletNetworkId(networkId);
        const lovelace = await readChainLovelace(filtered, { fresh: true });
        setBalanceLovelace(lovelace !== null ? lovelace.toString() : null);
        writeRememberedWalletId(remembered);
      } catch {
        // Not authorized, locked, or wrong network — stay disconnected (no popup).
      }
    };

    void attempt();
    const started = Date.now();
    const intervalId = window.setInterval(() => {
      if (Date.now() - started >= WALLET_POLL_DURATION_MS) {
        window.clearInterval(intervalId);
        return;
      }
      if (!walletRef.current) void attempt();
    }, WALLET_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [config?.network]);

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
      await refreshBalance();
    } catch (err) {
      clearSession();
      setConnectError(formatWalletError(err));
    }
  }, [clearSession, config?.network, refreshBalance]);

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
        const [change, networkId] = await Promise.all([
          enabled.getChangeAddress(),
          enabled.getNetworkId(),
        ]);
        // Guard before committing session — stay disconnected on mismatch.
        // Default preprod when public Settings env is missing (local preview).
        const appNetwork = config?.network ?? "preprod";
        assertWalletMatchesAppNetwork(appNetwork, networkId, change);
        // Coin selection must not see CIP-30 stale (already-spent) UTxOs.
        const filtered = wrapWalletChainUtxos(enabled, { fresh: true });
        walletRef.current = filtered;
        setWallet(filtered);
        setAddress(change);
        setKeyHash(paymentKeyHash(change));
        setWalletNetworkId(networkId);
        const lovelace = await readChainLovelace(filtered, { fresh: true });
        setBalanceLovelace(lovelace !== null ? lovelace.toString() : null);
        writeRememberedWalletId(walletId);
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
    pollAbortRef.current?.abort();
    dispatchOptimistic({ type: "clear_all" });
    clearRememberedWalletId();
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
    refreshBalance,
    listRefreshKey,
    optimistic,
    afterSubmit,
    clearConnectError,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
