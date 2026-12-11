import { useEffect, useId, useRef, useState } from "react";

import { useApp } from "../hooks/useAppContext";
import { formatAda, shorten } from "../lib/format";

/**
 * Compact top-bar control: connected chip, or “Connect wallet” opening a
 * picker modal (Lace Recommended + Retry). Exact connect subtitle preserved.
 */
export function ConnectWallet() {
  const {
    wallets,
    wallet,
    address,
    balanceLovelace,
    connecting,
    connectError,
    connect,
    disconnect,
    refreshWallets,
    clearConnectError,
  } = useApp();
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (wallet && address) setOpen(false);
  }, [wallet, address]);

  if (wallet && address) {
    return (
      <div className="wallet-bar" data-testid="wallet-connected">
        <span
          className="wallet-address"
          title={address}
          data-testid="wallet-address"
        >
          {shorten(address, 10, 8)}
        </span>
        {balanceLovelace !== null ? (
          <span className="wallet-balance" data-testid="wallet-balance">
            {formatAda(BigInt(balanceLovelace))}
          </span>
        ) : null}
        <button type="button" className="btn ghost" onClick={disconnect}>
          Disconnect
        </button>
      </div>
    );
  }

  return (
    <div className="wallet-connect-compact" data-testid="wallet-connect">
      <button
        type="button"
        className="btn primary"
        data-testid="wallet-connect-open"
        onClick={() => {
          clearConnectError();
          void refreshWallets();
          setOpen(true);
        }}
      >
        Connect wallet
      </button>

      {open ? (
        <div
          className="wallet-modal-backdrop"
          data-testid="wallet-modal"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            className="wallet-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
          >
            <div className="wallet-modal-head">
              <h2 id={titleId}>Connect wallet</h2>
              <button
                ref={closeRef}
                type="button"
                className="btn ghost"
                data-testid="wallet-modal-close"
                aria-label="Close"
                onClick={() => setOpen(false)}
              >
                Close
              </button>
            </div>
            <p className="wallet-modal-sub">
              Any CIP-30 wallet. Lace is recommended and tested; other wallets
              should work but haven&apos;t been tested yet.
            </p>
            {wallets.length === 0 ? (
              <div className="empty">
                <p>No CIP-30 wallets detected yet.</p>
              </div>
            ) : (
              <ul className="wallet-list" data-testid="wallet-list">
                {wallets.map((w) => (
                  <li key={w.id}>
                    <button
                      type="button"
                      className="wallet-item"
                      data-testid={`wallet-item-${w.id}`}
                      disabled={connecting}
                      onClick={() => void connect(w.id)}
                    >
                      {w.icon ? (
                        <img src={w.icon} alt="" width={28} height={28} />
                      ) : (
                        <span className="wallet-fallback" aria-hidden>
                          {w.name.slice(0, 1)}
                        </span>
                      )}
                      <span className="wallet-item-label">
                        <span>{w.name}</span>
                        {w.recommended ? (
                          <span className="wallet-badge">Recommended</span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="wallet-connect-actions">
              <button
                type="button"
                className="btn ghost"
                data-testid="wallet-retry"
                disabled={connecting}
                onClick={() => {
                  clearConnectError();
                  void refreshWallets();
                }}
              >
                Retry
              </button>
            </div>
            {connectError ? (
              <p
                className="banner error"
                role="alert"
                data-testid="wallet-connect-error"
              >
                {connectError}
              </p>
            ) : null}
            {connecting ? (
              <p className="muted" data-testid="wallet-connecting">
                Waiting for wallet approval…
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
