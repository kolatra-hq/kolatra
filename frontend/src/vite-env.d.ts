/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CARDANO_NETWORK: string;
  readonly VITE_BLOCKFROST_PROJECT_ID: string;
  readonly VITE_BLOCKFROST_API_URL?: string;
  readonly VITE_SETTINGS_POLICY_ID: string;
  readonly VITE_SETTINGS_TOKEN_NAME: string;
  readonly VITE_SETTINGS_ADDRESS: string;
  /** Optional GA4 measurement id. Empty → no gtag / no consent banner. */
  readonly VITE_GA_MEASUREMENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
