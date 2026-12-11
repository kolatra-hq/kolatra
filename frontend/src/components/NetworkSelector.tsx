import { useEffect, useId, useRef, useState } from "react";

export type NetworkOptionId =
  | "cardano-preprod"
  | "cardano-mainnet"
  | "midnight-preprod"
  | "midnight-mainnet";

export type NetworkOption = {
  id: NetworkOptionId;
  label: string;
  triggerLabel: string;
  logoSrc: string;
  logoAlt: string;
  selectable: boolean;
};

/** Header network menu. Only Cardano Preprod is selectable today. */
export const NETWORK_OPTIONS: readonly NetworkOption[] = [
  {
    id: "cardano-preprod",
    label: "Cardano Preprod",
    triggerLabel: "Preprod",
    logoSrc: "/brand/networks/cardano-mark.svg",
    logoAlt: "Cardano",
    selectable: true,
  },
  {
    id: "cardano-mainnet",
    label: "Cardano Mainnet",
    triggerLabel: "Mainnet",
    logoSrc: "/brand/networks/cardano-mark.svg",
    logoAlt: "Cardano",
    selectable: false,
  },
  {
    id: "midnight-preprod",
    label: "Midnight Preprod",
    triggerLabel: "Preprod",
    logoSrc: "/brand/networks/midnight-mark.svg",
    logoAlt: "Midnight",
    selectable: false,
  },
  {
    id: "midnight-mainnet",
    label: "Midnight Mainnet",
    triggerLabel: "Mainnet",
    logoSrc: "/brand/networks/midnight-mark.svg",
    logoAlt: "Midnight",
    selectable: false,
  },
] as const;

const SELECTED_ID: NetworkOptionId = "cardano-preprod";

/**
 * Compact header control: Cardano mark + “Preprod”, opening a small network
 * menu. Mainnet / Midnight rows stay disabled (coming soon); no network switch.
 */
export function NetworkSelector() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected =
    NETWORK_OPTIONS.find((o) => o.id === SELECTED_ID) ?? NETWORK_OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onPointer = (e: MouseEvent | PointerEvent) => {
      const el = rootRef.current;
      if (el && !el.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <div className="network-selector" ref={rootRef} data-testid="network-selector">
      <button
        type="button"
        className="network-selector-trigger"
        data-testid="network-pill"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
      >
        <img
          className="network-selector-logo"
          src={selected.logoSrc}
          alt=""
          width={16}
          height={16}
          aria-hidden
        />
        <span className="network-selector-label">{selected.triggerLabel}</span>
        <span className="network-selector-caret" aria-hidden>
          ▾
        </span>
      </button>

      {open ? (
        <ul
          id={listId}
          className="network-selector-menu"
          role="listbox"
          aria-label="Network"
          data-testid="network-selector-menu"
        >
          {NETWORK_OPTIONS.map((opt) => {
            const isSelected = opt.id === SELECTED_ID;
            if (opt.selectable) {
              return (
                <li key={opt.id} role="presentation">
                  <button
                    type="button"
                    role="option"
                    className={
                      isSelected
                        ? "network-selector-option is-selected"
                        : "network-selector-option"
                    }
                    aria-selected={isSelected}
                    data-testid={`network-option-${opt.id}`}
                    onClick={() => setOpen(false)}
                  >
                    <img
                      className="network-selector-logo"
                      src={opt.logoSrc}
                      alt=""
                      width={16}
                      height={16}
                      aria-hidden
                    />
                    <span className="network-selector-option-label">
                      {opt.label}
                    </span>
                  </button>
                </li>
              );
            }
            return (
              <li key={opt.id} role="presentation">
                <button
                  type="button"
                  role="option"
                  className="network-selector-option is-disabled"
                  aria-selected={false}
                  aria-disabled="true"
                  disabled
                  tabIndex={-1}
                  data-testid={`network-option-${opt.id}`}
                >
                  <img
                    className="network-selector-logo"
                    src={opt.logoSrc}
                    alt=""
                    width={16}
                    height={16}
                    aria-hidden
                  />
                  <span className="network-selector-option-label">
                    {opt.label}
                  </span>
                  <span className="network-selector-soon">Coming soon</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
