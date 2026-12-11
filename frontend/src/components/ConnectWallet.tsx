import { useApp } from "../hooks/useAppContext";
import { formatAda, shorten } from "../lib/format";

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
    <div className="wallet-connect" data-testid="wallet-connect">
      <div className="wallet-connect-head">
        <h2>Connect wallet</h2>
        <p>
          Any CIP-30 wallet. Lace is recommended and tested; other wallets
          should work but haven&apos;t been tested yet.
        </p>
      </div>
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
          Retry detection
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
  );
}
