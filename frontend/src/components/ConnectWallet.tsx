import { useApp } from "../hooks/useAppContext";
import { shorten } from "../lib/format";

export function ConnectWallet() {
  const {
    wallets,
    wallet,
    address,
    connecting,
    connect,
    disconnect,
    refreshWallets,
  } = useApp();

  if (wallet && address) {
    return (
      <div className="wallet-bar" data-testid="wallet-connected">
        <span className="wallet-address" title={address}>
          {shorten(address, 10, 8)}
        </span>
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
          Any CIP-30 browser wallet via Mesh. Lace and Eternl are recommended
          for preprod (tested with Lace).
        </p>
      </div>
      {wallets.length === 0 ? (
        <div className="empty">
          <p>No CIP-30 wallets detected.</p>
          <button
            type="button"
            className="btn ghost"
            onClick={() => void refreshWallets()}
          >
            Retry detection
          </button>
        </div>
      ) : (
        <ul className="wallet-list">
          {wallets.map((w) => (
            <li key={w.id}>
              <button
                type="button"
                className="wallet-item"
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
    </div>
  );
}
