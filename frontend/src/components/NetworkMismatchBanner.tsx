type Props = {
  message: string;
};

/** Shown when the CIP-30 wallet network does not match app config. */
export function NetworkMismatchBanner({ message }: Props) {
  return (
    <div
      className="banner error"
      role="alert"
      data-testid="network-mismatch"
    >
      <strong>{message}</strong>
      <p className="muted">
        Transaction actions are blocked until your wallet matches the configured
        network.
      </p>
    </div>
  );
}
