// Library entry point. Re-exports the framework-agnostic core so the package
// can be imported from a backend or a frontend:
//
//   import { getBundledValidators, ProtocolSettings } from "kolatra-off-chain";
//
// Node-only helpers (building a wallet from environment variables, persisting
// the Settings deployment) live behind the "kolatra-off-chain/node" subpath so
// they never reach a browser bundle.
export * from "./contract.js";
export * from "./legacy-loan.js";
export * from "./settings.js";
export * from "./preprod-status.js";
