import { useEffect, useState } from "react";

import { AnalyticsConsentBanner } from "./components/AnalyticsConsentBanner";
import { ConnectWallet } from "./components/ConnectWallet";
import { CreateOffer } from "./components/CreateOffer";
import { GetTestAssets } from "./components/GetTestAssets";
import { HistoryList } from "./components/HistoryList";
import { MarketList } from "./components/MarketList";
import { MyLoans } from "./components/MyLoans";
import { NetworkMismatchBanner } from "./components/NetworkMismatchBanner";
import { NetworkSelector } from "./components/NetworkSelector";
import { useApp } from "./hooks/useAppContext";

type Tab = "market" | "history" | "create" | "mine";

const TAB_IDS: readonly Tab[] = ["market", "history", "create", "mine"];

function tabFromHash(hash = window.location.hash): Tab {
  const raw = hash.replace(/^#\/?/, "").trim().toLowerCase();
  if ((TAB_IDS as readonly string[]).includes(raw)) return raw as Tab;
  return "market";
}

function hashForTab(tab: Tab): string {
  return `#${tab}`;
}

export default function App() {
  const { config, configErrors, address, networkMismatchMessage, listRefreshKey } =
    useApp();
  const [tab, setTab] = useState<Tab>(() =>
    typeof window !== "undefined" ? tabFromHash() : "market",
  );
  const network = config?.network ?? "preprod";

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!address && (tab === "create" || tab === "mine")) {
      setTab("market");
    }
  }, [address, tab]);

  useEffect(() => {
    const next = hashForTab(tab);
    if (window.location.hash !== next) {
      window.history.replaceState(null, "", next);
    }
  }, [tab]);

  const selectTab = (next: Tab) => {
    setTab(next);
    const hash = hashForTab(next);
    if (window.location.hash !== hash) {
      window.location.hash = hash;
    }
  };

  const tabs: { id: Tab; label: string; needsWallet?: boolean }[] = [
    { id: "market", label: "Market" },
    { id: "history", label: "History" },
    { id: "create", label: "Create offer", needsWallet: true },
    { id: "mine", label: "My loans", needsWallet: true },
  ];

  return (
    <div className="app-shell">
      <div className="atmosphere" aria-hidden />
      <AnalyticsConsentBanner />
      <header className="topbar">
        <div className="wrap topbar-inner">
          <a className="brand-mark" href="/" aria-label="Kolatra">
            <img
              className="logo logo--light"
              src="/brand/lockup-horizontal-light.svg"
              alt="Kolatra"
              height={32}
              width={99}
            />
            <img
              className="logo logo--dark"
              src="/brand/lockup-horizontal-dark.svg"
              alt=""
              height={32}
              width={99}
              aria-hidden
            />
          </a>
          <div className="topbar-meta">
            <NetworkSelector />
            <ConnectWallet />
          </div>
        </div>
      </header>

      <main className="main wrap">
        {configErrors.length > 0 ? (
          <div className="banner error" role="alert" data-testid="config-error">
            <strong>Configuration required</strong>
            <ul>
              {configErrors.map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
            </ul>
            <p className="muted">
              This deployment is missing public chain settings. Ask the site
              operator to finish configuration.
            </p>
          </div>
        ) : null}

        {networkMismatchMessage ? (
          <NetworkMismatchBanner message={networkMismatchMessage} />
        ) : null}

        {config ? (
          <>
            <nav className="tabs" aria-label="Primary">
              {tabs
                .filter((t) => !t.needsWallet || Boolean(address))
                .map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={tab === t.id ? "tab active" : "tab"}
                    onClick={() => selectTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
            </nav>

            {tab === "market" ? <MarketList /> : null}
            {/* Keep History mounted; `active` refetches on every tab entry (bypass caches). */}
            <div hidden={tab !== "history"}>
              <HistoryList
                refreshKey={listRefreshKey}
                active={tab === "history"}
              />
            </div>
            {address && tab === "create" ? <CreateOffer /> : null}
            {address && tab === "mine" ? (
              <MyLoans refreshKey={listRefreshKey} />
            ) : null}
            <GetTestAssets />
          </>
        ) : null}
      </main>

      <footer className="footer">
        <div className="wrap">
          <span>
            Fixed-rate loans for lenders and borrowers on Cardano {network}.
          </span>
        </div>
      </footer>
    </div>
  );
}
