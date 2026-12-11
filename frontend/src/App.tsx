import { useState } from "react";

import { AnalyticsConsentBanner } from "./components/AnalyticsConsentBanner";
import { ConnectWallet } from "./components/ConnectWallet";
import { CreateOffer } from "./components/CreateOffer";
import { GetTestCollateral } from "./components/GetTestCollateral";
import { HistoryList } from "./components/HistoryList";
import { MarketList } from "./components/MarketList";
import { MyLoans } from "./components/MyLoans";
import { NetworkMismatchBanner } from "./components/NetworkMismatchBanner";
import { useApp } from "./hooks/useAppContext";

type Tab = "market" | "history" | "create" | "mine";

export default function App() {
  const { config, configErrors, address, networkMismatchMessage } = useApp();
  const [tab, setTab] = useState<Tab>("market");
  const [refreshKey, setRefreshKey] = useState(0);

  const bump = () => setRefreshKey((n) => n + 1);
  const network = config?.network ?? "preprod";

  const publicTabs = [
    ["market", "Market"],
    ["history", "History"],
  ] as const;
  const walletTabs = [
    ["create", "Create offer"],
    ["mine", "My loans"],
  ] as const;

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
              height={36}
              width={111}
            />
            <img
              className="logo logo--dark"
              src="/brand/lockup-horizontal-dark.svg"
              alt=""
              height={36}
              width={111}
              aria-hidden
            />
          </a>
          <div className="topbar-meta">
            {config ? (
              <span className="pill" data-testid="network-pill">
                {config.network}
              </span>
            ) : null}
            {address ? <ConnectWallet /> : null}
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

        {!address ? (
          <section className="hero-connect" aria-labelledby="hero-title">
            <div className="hero-copy">
              <h1 id="hero-title" className="hero-title">
                Fixed-rate loans on Cardano
              </h1>
              <p className="hero-lede">
                Browse the public Market and History without a wallet. Connect
                Lace on Cardano {network} to create offers, borrow, repay, or
                claim.
              </p>
            </div>
            <ConnectWallet />
          </section>
        ) : null}

        {networkMismatchMessage ? (
          <NetworkMismatchBanner message={networkMismatchMessage} />
        ) : null}

        {config ? (
          <>
            <nav className="tabs" aria-label="Primary">
              {publicTabs.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={tab === id ? "tab active" : "tab"}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
              {address
                ? walletTabs.map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={tab === id ? "tab active" : "tab"}
                      onClick={() => setTab(id)}
                    >
                      {label}
                    </button>
                  ))
                : null}
            </nav>

            {tab === "market" ? <MarketList onBorrowed={bump} /> : null}
            {tab === "history" ? <HistoryList /> : null}
            {address && tab === "create" ? (
              <CreateOffer onCreated={bump} />
            ) : null}
            {address && tab === "mine" ? (
              <MyLoans refreshKey={refreshKey} />
            ) : null}
            <GetTestCollateral />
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
