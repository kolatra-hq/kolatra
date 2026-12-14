# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- History empty + stale faucet policy (2026-12-12): never treat an empty
  `/api/history` 200 as final (retry; keep non-empty cache). Persist History
  only under loan script hash `7511a991…` (`kolatra.history.v2`), drop legacy
  keys / mismatches. Show canonical faucet policy `b91c4c69…` (never stale
  `localStorage` `def683…`).

### Changed

- QA run 5 + docs cleanup (2026-12-12): add `qa/run5.md` (23/23 PASS on loan
  v3 @ `3929b2c`); update `qa/README.md` summary, final status, and Run 5
  on-chain evidence; retitle `qa/QA.md` as the v3 plan (historical
  `run1.md`–`run5.md`). Remove stale root `QA.md`; README QA section and
  `docs/local-dev.md` tree point to `qa/`. Security wording: two independent
  external audits required before mainnet (v3 external-review note unchanged).

- QA seed set (2026-12-12): `qa/QA.md` KOL-QA-03 / KOL-QA-23 expect exactly
  **8** Open offers when fully seeded (4 KOL + 4 NFT), listing the 2-minute KOL
  and the 2-minute single-fill Nft2 offer; Open count may drop by fills/cancels
  during the run.

- QA plan for v3 blind rerun (2026-12-12): `qa/QA.md` targets `main` @
  `3929b2c`, documents loan script v3 address/hash with v2 retired, and adds
  create-offer / cancel / no-v2-offers cases (KOL-QA-21–23) beside the existing
  lifecycle. Historical `run1.md`–`run4.md` unchanged.

### Added

- Added a copy of the pitch PDF at the repository root (2026-12-14), as requested by the organizers.

- Added pitch deck PDF (2026-12-12).

- Loan protocol **v3** (2026-12-12): Offer/Loan thread NFTs under the loan
  script minting policy (Plutus V3 spend+mint). An external review flagged
  forged Offer/Active UTxOs at the script address; v3 authenticates protocol
  UTxOs on-chain. Spec/threat-model updated; v2 loan script retired like v1.
  Off-chain builders mint/burn thread tokens; market aggregate filters by
  Offer NFT.

- Intersect-style root README (2026-12-12): theme-aware `<picture>` lockup
  (dark + light SVGs), centred title, three badge rows (Quality / Stack /
  Project), Overview with components/documents table, mermaid dependency
  diagram, Preprod table + drift check, Quickstart, Tests, QA, Security &
  known limitations, Team, Roadmap, Licence. Root `SECURITY.md`,
  `CONTRIBUTING.md`, and Contributor Covenant 2.1 `CODE_OF_CONDUCT.md`.
  `check-demo-docs` asserts lockups, governance files, and table paths.

- Polished root README (2026-12-12): centred brand lockup, verifiable shields
  (CI, BUSL-1.1, preprod, Aiken, MeshJS, contracts-library, QA reports, live
  links), Team, Features, Architecture, Preprod table from
  `deployments/preprod.json` (Cardanoscan links; `check-demo-docs` drift
  assert), Quickstart, Tests, QA, Security (not audited; two external audits
  before mainnet), Roadmap, Licence.

- QA folder (2026-12-12): root `qa/` with test plan and run 1–4 reports; summary
  table links History fix [#72](https://github.com/kolatra-hq/kolatra/pull/72)
  (`1e54a8b`); README points to `qa/README.md`.

- Landing How it works (2026-12-12): four cropped WebP product steps (faucet mint,
  review before signing, My loans, History repay/claim) with lazy-load, alt text,
  and responsive 2×2 grid. Keeps Cardano-only / Preprod live / Mainnet Coming soon
  / Lace recommended wording.

### Fixed

- History stale empty (2026-12-12): Refresh and History tab entry always bypass
  client/HTTP caches (`?fresh=1`, `cache: no-store`); never persist or memoize an
  empty History snapshot (client + aggregate); ignore empty edge HITs; generation
  guard so older in-flight loads cannot overwrite a newer Refresh.

- Landing How it works History shot (2026-12-12): re-crop `step-history.webp` to
  start at the Kolatra header (no browser address bar).

- QA3 minor UX (2026-12-12): friendly settle copy when lovelace/inputs are still
  confirming after submit; My loans shows decoded collateral names (KOL /
  KolatraDemoNft*); History reloads on every tab entry; silent CIP-30 Lace
  reconnect via `isEnabled` + remembered wallet id; My loans Refresh throttles /
  dedupes in-flight Blockfrost reads and keeps last-good rows on 429; confirm
  insufficient-balance messages use `KOL` / decoded names (no raw asset hex).

- Repay / claim / cancel / borrow UTxO lookup (2026-12-12): never call
  Blockfrost as `GET /txs/{hash}:{index}` (invalid; 400/404). Resolve live loan
  UTxOs from the script-address unspent set (and `txs/{hash}/utxos` + index for
  spent confirmation). Treat 404 / malformed outref errors as lookup failures,
  not "already spent". Hardens Mesh BlockfrostProvider `get` / `fetchUTxOs`.

- Faucet cosign on Cloudflare Pages (2026-12-12): replace Mesh/WASM signing with
  pure-JS CIP-3 + ed25519 + CBOR so `POST /api/test-assets/cosign` no longer
  500s with `Wasm code generation disallowed by embedder`. Keeps 24h cooldown,
  `<1000` KOL cap, and script-address 400. Adds Workers-like regression tests and
  a live `scripts/cosign-prod-smoke.mjs` (CI on main) that fails on any 5xx.

- Insufficient-balance UX (2026-12-12): map known faucet asset units to `KOL` /
  `KolatraDemoNft1–3` (e.g. `Not enough KOL: this needs 5000 KOL and your wallet
  has 0.`).

- History Cancelled rows (2026-12-11): render Offer `min_fill` as ADA
  (`Min fill 1.00 ₳`), not lovelace as native units (`1000000 KOL`).

- History cold path (2026-12-11): durable last-good snapshot in Cache API (7d);
  `/api/history` never returns 503 to browsers on upstream failure (STALE /
  LAST_GOOD / EMPTY 200); client silent-retries under a loading state with no
  error banner.

- Mobile Market/History tables (2026-12-11): clip page-level horizontal scroll at
  ~390px; keep overflow inside `.table-wrap`.

### Changed

- Official event name (2026-12-12): Cardano DevX Hackathon (was DevEx) in root
  README, LICENSE Additional Use Grant text, and prior CHANGELOG event-name
  strings only.

- Market pricing copy (2026-12-11): show ADA per 1000 collateral units; rename
  collateral column to “Lock for full” (qty for remaining principal).

- Network menu (2026-12-11): drop Midnight rows; Cardano Preprod selectable,
  Mainnet Coming soon.

- Landing History CTAs (2026-12-11): deep-link to `app.kolatra.com/#history`;
  dApp hash-routes tabs (`#market` / `#history` / …).

### Changed

- On-chain package metadata (2026-12-11): `aiken.toml` license BUSL-1.1 and
  repository `kolatra-hq/kolatra`.

### Fixed

- Faucet eligibility (2026-12-11): script / non-wallet addresses return **400**
  (not 500).

### Security

- Pages _headers (2026-12-11): CSP + baseline security headers for
  kolatra-app without blocking Lace CIP-30 or optional GA4.

## [0.2.0] - 2026-12-11


### Changed

- Judge-facing docs (2026-12-11): shorten root README (~60 lines); move detail to
  `docs/local-dev.md`; fix lifecycle table for v2; drop “when deployed”; QA.md
  is v2-only; local faucet proxies to `app.kolatra.com` when `FAUCET_MNEMONIC`
  is unset.

- Keeper reliability (2026-12-11): `kolatra-keeper` Cron dispatches
  `keeper-preprod.yml` via GitHub `workflow_dispatch` (`KEEPER_GITHUB_TOKEN`),
  then acks Pages; top-up script also Claims expired seed-lender Actives.
  Docs: `docs/keeper.md`.

### Fixed

- Landing preprod addresses (2026-12-11): replace retired v1 loan script with
  v2 address/hash and lifecycle Offer/Borrow/Repay/Claim/Cancel txs from
  `deployments/preprod.json`.

- History for judges (2026-12-11): longer aggregate SWR (3 min fresh / 30 min
  stale), server + client retries on `/api/history`, never show a hard error
  banner; Collateral column shows native units + asset name for
  Borrowed/Claimed/Repaid and labels Offer min fill in ADA.

### Added

- Preprod market keeper automation (2026-12-11): Cloudflare Worker
  `workers/kolatra-keeper` Cron `*/10 * * * *` acks Pages `/api/keeper`;
  GitHub Actions `.github/workflows/keeper-preprod.yml` builds on-chain +
  off-chain then runs Mesh top-up (Workers cannot generate Mesh Wasm).
  Docs: `docs/keeper.md`.

### Fixed

- Cloudflare Pages Functions build (2026-12-11): enable `nodejs_compat` in
  `frontend/wrangler.toml` so Mesh/CBOR Node builtins (`stream`) resolve during
  Functions bundling; add `scripts/pages-functions-bundle.test.mjs` to CI.

### Changed

- Faucet-gated preprod test assets (2026-12-11): replace always-true mint with
  native `sig(faucetKeyHash)` policy; Pages `/api/test-assets/eligibility` +
  `/api/test-assets/cosign` (24h cooldown + &lt;1000 KOL); UI refuses before
  Lace prompt; reseed KOL A–D + 3 NFT offers; market pledge-KOL borrow;
  keeper top-up every 10 min (`docs/keeper.md`). Loan validator v2 unchanged.

### Added

- Loan protocol **v2** (2026-12-11): native-asset collateral (never ADA), exact
  `price_num`/`price_den`, `min_fill`, and `Borrow { amount }` partial fills with
  continuing Offer outputs. Aiken unit + property tests; Mesh builders; dApp
  Get test assets (1000 `$KOL` + NFT); curated asset picker; market contention
  refresh. Preprod redeployed (new loan script address); full lifecycle hashes
  (two fills, repay, claim, cancel) + market reseed in
  `deployments/preprod.{json,md}`. Market, History, and My loans read **v2 only**
  (`preprod-deployment.ts` ↔ `deployments/preprod.json`; unit test fails on
  drift). Former v1 script is retired/abandoned (historical note in deployments
  only). Same-block eUTxO contention documented as known/future work in
  `spec/loan.md`.

### Changed

- App v2-only (2026-12-11): drop dual v1+v2 History/My loans reads and all v1
  repay/claim/cancel builders from the dApp and `/api/*` aggregators.

### Changed

- Header network selector (2026-12-11): replace the plain `preprod` pill with a
  compact Cardano-logo + **Preprod** control. Dropdown lists Cardano Preprod
  (selected, only selectable), Cardano Mainnet, Midnight Preprod, and Midnight
  Mainnet (latter three disabled with Coming soon). Esc / outside click closes;
  no network-switching logic. Official Cardano and Midnight marks under
  `frontend/public/brand/networks/` with attribution in `docs/brand-attribution.md`.
  Unit test covers selectable-only Preprod; QA-01/QA-02 updated.

### Fixed

- Shared preprod test-assets policy (2026-12-11): always-true Aiken
  `test_assets` mint so Get test assets and market seeds share one policy id
  (`def68337…88ea`). Mints 1000 `$KOL` + fixed `KolatraDemoNft1–3`. Cancel +
  reseed market offers under that policy (KOL mix + 3 NFT offers). CIP-25
  strings stay ≤64 UTF-8 bytes.

- Get test assets CIP-25 metadata (2026-12-11): keep every label-721 string
  ≤64 UTF-8 bytes (chunk longer text). Fixes Lace submit failure
  `text longer than 64 bytes` on the NFT description.

- Header balance / coin selection vs Lace CIP-30 (2026-12-11): verified that
  Lace/`getBalance` can still include a **spent** UTxO (e.g. 998.604161 +
  984.464727 → header 1983.06 while stake holds 984.464727). Header lovelace
  now sums **on-chain** UTxOs via `/api/blockfrost` (`accounts/{stake}/utxos`
  or address UTxOs) with `?fresh=1` cache bypass — never CIP-30 alone. Wallet
  passed to Mesh is wrapped so `getUtxos` drops outputs absent on-chain (coin
  selection). Also: optimistic Market/My loans after submit, Market/History
  `?fresh=1`, poll tx ≤~2 min, balance refresh on account/Refresh, `formatAda`
  2dp truncated. Unit tests cover the stale-UTxO case + optimistic reducer.

### Changed

- My loans **As borrower** (2026-12-11): owed/interest ADA uses up to 6
  decimals (lovelace, trim trailing zeros, min 2); also shows **Interest at
  deadline** (full-term). Unit tests cover `formatAdaPrecise` +
  `interestAtDeadline`. QA.md updated.
- Market + History aggregators (2026-12-11): `GET /api/history` and
  `GET /api/market` Pages Functions (and matching Vite middleware) fetch loan
  txs server-side, decode with the existing datum/redeemer classifier, and
  return one JSON each. Cache API ~60s SWR (stale on upstream error; never
  cache errors; immutable per-tx TTL; serialize under ~15 r/s). Clients issue
  **one** request per tab. Unit tests cover aggregator + cache/stale. QA.md
  updated for the single-request flow. Follow-up: do not treat upstream 429 as
  empty redeemers (avoids caching misclassified History). CF free-tier fix:
  History cold build caps ≤12 txs, ≤44 upstream calls, per-tx event reuse,
  last-good on failure, friendly 503 JSON (never raw CF/provider bodies).
- Blockfrost limit clarity (2026-12-11): 429s set `X-Kolatra-Limit: proxy|upstream`;
  soft per-IP default raised to **2000**/min so shared-IP History never trips
  proxy; isolate outbound token-bucket default **15** req/s (`UPSTREAM_RPS`);
  client 429 backoff unchanged.
- Local Vite `/api/blockfrost` cache parity (2026-12-11): shared
  `blockfrost-cache.ts` TTL policy (immutable long; addr/utxo/list ~20s) with
  in-memory LRU for `just frontend`, matching CF Cache API; unit tests + README
  note.
- History 429 hardening (2026-12-11): Cache API on `/api/blockfrost` GETs
  (immutable long TTL for txs/datum; ~20s for addr/utxo/list). Client History
  uses concurrency 3, 429 backoff+jitter, ~20-row pages + **Load more**, and
  memory/sessionStorage cache with a subtle stale notice (never a red 429).
  Unit tests cover retry/concurrency and cache TTLs.
- Compact dApp shell (2026-12-11): remove large hero; top bar is logo + network
  pill + **Connect wallet** (opens picker modal with exact Lace subtitle,
  **Recommended**, **Retry**). Tabs on load: **Market** (default) +
  **History**; **Create offer** / **My loans** when connected. **Get test
  collateral** is a small secondary control. Landing design tokens unchanged.
  `QA.md` updated for the new chrome.
- Landing polish (2026-12-11): hero “Fixed-rate collateralised lending on
  Cardano” (preprod); How it works Offer → Borrow → Repay or Claim; CTAs Launch
  app / public History / GitHub; footer BUSL-1.1; Lace is recommended and tested
  (no Mesh). Consent-gated GA4 via `analytics.js` + empty `analytics-config.js`
  (id from `GA_MEASUREMENT_ID` / `LANDING_GA_MEASUREMENT_ID` at
  `scripts/build-landing.mjs` / CF Pages env — never hardcoded). Added
  `robots.txt` + `sitemap.xml`. Brand favicons/og already matched `brand/`.

### Added

- Public **Market** + **History** without wallet (2026-12-11): tabs readable via
  `/api/blockfrost`; wallet only to act. History classifies loan-script txs
  (Offer / Borrowed / Repaid / Claimed / Cancelled) from datum + redeemer Constr
  index; newest first with Cardanoscan links. Unit tests cover decode against
  live lifecycle CBOR samples. Disconnected preprod hint for **Get test
  collateral**. QA.md / README updated. `.gitignore` includes `.tmp/`.
- Root [`LICENSE`](LICENSE) (2026-12-11): Business Source License 1.1
  (mariadb.com/bsl11). Licensor Joel Domenech; Licensed Work Kolatra (c) 2026;
  Additional Use Grant for non-production (evaluation, testing, education,
  Cardano DevX Hackathon 2026 judging/promotion — no production/commercial);
  Change Date 2028-01-01; Change License Apache License, Version 2.0.
  README licence summary + `frontend`/`off-chain` `package.json` `"license":
  "BUSL-1.1"`. README layout tree marks cardano-init scaffold folders vs
  additions (`docs/`, `brand/`, `QA.md`, …).
- Preprod-only **Get test collateral** (2026-12-11): dApp panel mints a
  `KolatraTestCollateral` CIP-25 NFT via `ForgeScript.withOneSignature` (Lace
  recommended for signing); hidden on mainnet/preview. CLI:
  `just mint-test-collateral` (MNEMONIC + provider key; refuses mainnet).
  Black-box QA guide at root `QA.md` (Lace on Preprod).

### Changed

- README layout accuracy (2026-12-11): Justfile is not “unchanged” — scaffold
  recipes (`build`, `test`, `devnet`, …) keep the same names and are extended
  with frontend, deploy, and test-collateral recipes; scaffold sub-Justfiles
  and `devnet/scripts/devnet-test.sh` adapted to the loan validator.
- `QA.md` blind-tester rewrite (2026-12-11): exact UI labels/values from
  Create offer / Market (APR %, Duration hours, ADA collateral); pinned
  shortest Claim duration `0.025` h (90s) with ≥2 min wait; run order so
  QA-06 wait overlaps; QA-07 requires a separate Offer C; collateral = ADA
  and QA-10 NFT independent; exact preprod faucet URL + ≥50 tADA budget;
  per-case PASS text (`Offer submitted:`, `Borrow submitted:`, etc.).
- dApp shell layout (2026-12-11): flex column instead of 3-row grid so consent +
  header no longer inherit the `1fr` stretch (~200–300px empty under the
  topbar border).
- dApp layout follow-up (2026-12-11): real hero headline (“Fixed-rate loans on
  Cardano”) in a landing-style two-column hero; full-width within `--k-max`
  (no ~450px left stub); consent Accept uses primary button; prod smoke checks
  headline + centred main at 1280×800.
- dApp layout (2026-12-11): reuse landing brand tokens / lockup; single brand
  mark in the header (no duplicate Kolatra hero); tighter hero → Connect wallet
  spacing; centred main container at `--k-max` for desktop and mobile.

### Fixed

- dApp wallet network guard (2026-12-11): after `enable()`, require matching
  CIP-30 `getNetworkId()` **and** bech32 prefix (`addr1` / `addr_test1`) for
  `VITE_CARDANO_NETWORK`; mainnet wallets stay disconnected with
  “This wallet is on Mainnet. Switch it to Preprod and connect again.”
  (wallet-agnostic — Lace, Eternl, any CIP-30); re-check on account-change
  hooks when present; `canTransact` refuses builds on mismatch; market empty
  copy points to Create offer; Lace alone is Recommended; prod smoke blocks
  mainnet Lace + Eternl mocks.
- dApp CIP-30 wallet connect (2026-12-11): poll `getAvailableWallets` (~300ms
  for ~3s) plus focus/Retry so late-injected extensions (Eternl+) appear;
  surface enable() failures and wrong-network as visible errors (Mesh previously
  hid rejections via `JSON.stringify(Error) → "{}"` and connect used
  try/finally with no catch); prod smoke injects two delayed mock wallets and
  asserts both list + connect to address/balance.
- dApp gtag stub (2026-12-11): queue `arguments` (IArguments) into `dataLayer`
  instead of a rest-params Array so gtag.js accepts consent/config/event calls;
  Vitest asserts queued entries are Arguments, not Arrays.

### Added

- Browser Node polyfills for the dApp production bundle (2026-12-11):
  `vite-plugin-node-polyfills` in full mode (`globals` Buffer/global/process,
  `protocolImports`, all Node built-in polyfills) so Mesh / readable-stream /
  cardano-sdk no longer blank app.kolatra.com with
  `ReferenceError: process is not defined`. Lazy `@harmoniclabs/cbor` SubCborRef
  keeps circular CJS init safe under full inject. CI frontend job serves `dist/`
  with Vite preview in headless Chromium and fails on any `pageerror` or empty
  `#root` (`npm run test:prod-smoke`).
- dApp Claim-after-deadline Vitest (2026-12-11): lender Claim stays disabled
  before deadline, enables with claimable badge after; borrower never sees Claim;
  tip copy under As lender — active.
- `just demo` (2026-12-11): read-only printer of the recorded preprod
  Settings→Offer→Borrow→Repay path from `deployments/preprod.json` (step, tx
  hash, Cardanoscan); no API key or `MNEMONIC`. `scripts/demo-recorded.mjs` +
  unit test; linked from `docs/demo.md` / README; CI `landing` job runs it.
- dApp clear error copy (2026-12-11): distinct messages for wrong network,
  insufficient collateral vs wallet balance, Borrow paused (Settings preflight),
  wallet reject, and provider HTTP 429; Vitest coverage for each mapping.
- `docs/judges.md` (2026-12-11): human-facing criterion→artifact map (technical
  execution, innovation/applicability, completion, security, cardano-init /
  contracts-library); linked from the root README. `check-demo-docs` also asserts
  relative repo links in `docs/judges.md` resolve to existing files.
- Optional dApp GA4 analytics with consent (2026-12-11): `VITE_GA_MEASUREMENT_ID`
  (empty = no gtag); Accept/Decline banner; Consent Mode v2 default denied; load
  gtag only after Accept; `localStorage` persistence; `page_view` plus generic
  `wallet_connected` / `offer_created` / `borrow_submitted` / `repay_submitted`
  with no addresses, tx hashes, or amounts. Vitest coverage; README note.
- Pages Function `/api/blockfrost` best-effort in-memory rate limit (2026-12-11):
  per `CF-Connecting-IP`, `PROXY_RATE_LIMIT_PER_MIN` (default **300**, **`0` = off**),
  **429** + `Retry-After`; prune expired buckets when the map exceeds ~10k keys;
  Vitest coverage for limit / window reset / off / prune. Default 300 justified by
  a preprod MeshJS Offer→Borrow→Repay measure of **56** provider calls (24+16+14)
  plus dApp refreshes and shared-IP `wrangler pages dev`. Docs note that
  production should also use a Cloudflare rate-limit rule (isolate memory is not
  global).
- `docs/demo.md` (2026-12-11): ~3-minute judge walkthrough of the recorded
  preprod lifecycle (Settings → Offer → Borrow → Repay) with Cardanoscan links
  and expected datum/state changes; hashes only from `deployments/preprod.json`.
  Linked from the root README preprod table. `just check-demo-docs` /
  `scripts/check-demo-docs.mjs` asserts every tx hash in the walkthrough is in
  that deployment file (wired into the CI `landing` job).
- `just preprod-status` (2026-12-11): read-only preprod view of Settings pause
  flag and loan script UTxOs with decoded Offer/Active state; loads
  `DEMETER_API_KEY` / `BLOCKFROST_PROJECT_ID` from `.env.local` /
  `off-chain/.env` and never prints the key; unit tests for loan decode/status.
- Validator security suite (2026-12-11): Aiken `aiken/fuzz` property tests for
  interest, validity windows, underpay Repay, Claim before deadline, Cancel by
  non-lender, double satisfaction, and malformed datum; `spec/threat-model.md`
  linked from README Security.
- dApp full loan lifecycle UX (2026-12-11): Create Offer, Borrow, Repay, Claim
  after deadline, Cancel; loan state badges (`open` / `active` / `repaid` /
  `overdue` / `claimable` / `cancelled`) via brand `--k-state-*` tokens;
  interest + deadline review before wallet sign; Cardanoscan preprod tx links;
  readable wallet errors; MyLoans + interest calc tests matching on-chain.

### Changed

- Root README Prior work (2026-12-11): reused vs new table (cardano-init,
  contracts-library, Mesh/Aiken vs original loan/dApp/landing/deploy work).
- `frontend/README.md` (2026-12-11): CSP / no-secrets guidance (no secrets in
  `VITE_*`, server-side proxy, GA only after consent, recommended Pages headers).
- Provider guidance (2026-12-11): root `.env.example` and README recommend
  `DEMETER_API_KEY`; document Blockfrost shutdown dates (preprod **30 Dec 2026**,
  mainnet **31 Jan 2027**) and keep `BLOCKFROST_PROJECT_ID` as a temporary
  fallback only.
- Root README: Team section (Joel Domenech, sole builder, Systems Architect,
  [@jowy81](https://github.com/jowy81)); Prior work states cardano-init as first
  commit and contracts-library Settings, and that only new work is judged
  (2026-12-11).
- Landing / frontend brand integration: remove Google Fonts CDNs; `check-landing`
  requires `og.png` and bans `fonts.googleapis` / `fonts.gstatic`; delete
  `landing/og.svg`.
- Root README rewritten for judges: pitch, Try it, hackathon checklist, mermaid
  architecture + loan lifecycle, Testing, Security, Prior work, Licence TBD
  (developer detail retained below the fold).
- Clarified Cloudflare Pages settings in root, `frontend/`, and `landing/` READMEs
  (two projects: `app.kolatra.com` vs `kolatra.com`; build/output/Node; Settings seeding).
- Default target network is now `preprod` (root `.env` `CARDANO_NETWORK` and off-chain defaults).
- Removed scaffold-generated contributor note files.
- CI runs parallel `unit`, `e2e`, `frontend`, `landing`, and `pages-build` jobs with a `ci-ok` aggregate check (was a single `build and test` job).
- Ephemeral Yaci DevKit uses 200 ms block/slot times (`--block-time 0.2 --slot-length 0.2`) for faster e2e.
- Settings `PROPOSE_TTL_MS` is 30 s (was 180 s), matching `@contracts-library/meshjs` defaults so e2e does not wait minutes between propose and apply.
- Off-chain Yaci `resolveNetwork` prefers `YACI_SLOT_LENGTH_MS` (pinned to 200 by the ephemeral harness), snaps tip/genesis measurements to 100 ms when unpinned, and uses genesis `system_start` with that length (tip-fitted starts were putting Mesh `invalidBefore` ahead of the tip so Settings apply was `REJECTED`).
- Settings propose/apply backdate `validFrom` by 2 s; e2e uses a 5 s propose TTL (`SETTINGS_PROPOSE_TTL_MS`, must exceed the skew) so pause/unpause stays fast on 200 ms slots.
- Replaced the gift-card example with the Kolatra loan spending validator (`loan.ak`) and Mesh off-chain builders.
- Loan spends require exactly one input whose payment credential is this script per transaction (double-satisfaction guard; stake credential ignored).
- Loan Borrow continuing Active must keep the spent Offer's full address (staking preserved); continuing outputs are matched by script payment credential.
- Loan Borrow/Repay require a Finite validity upper bound with width ≤ 1 h; Repay accrues interest to the upper bound (not the lower).

### Added

- Brand kit **Maturity**: repo `brand/` (tokens, logos, favicons, OG, OFL fonts);
  landing + dApp use self-hosted Sora/Inter/JetBrains Mono (no Google Fonts);
  `landing/og.png` 1200×630; dApp `public/brand/` theme mapping + favicons.
- `scripts/pages-build-frontend.sh`: Cloudflare Pages / clean Linux dApp build
  on **Node 22 only** (no `just`). Pins Aiken **v1.1.24** from the official
  `x86_64-unknown-linux-musl` tarball with sha256 verify; builds on-chain →
  off-chain → `frontend/dist` + Functions. CI `pages-build` job runs in
  `container: node:22`. Docs: `frontend/README.md` + `landing/README.md` Pages
  settings. Contract test: `scripts/pages-build-frontend.test.mjs`.
- `landing/`: static English marketing site for **kolatra.com** (separate
  Cloudflare Pages project from the dApp). No build/tracking; CTA to
  `https://app.kolatra.com` + GitHub; preprod refs → Cardanoscan; `just landing`
  / `just check-landing`; CI `landing` job required by `ci-ok`.
- `frontend/`: Vite + React + TypeScript dApp with MeshJS CIP-30 wallet connect
  (any wallet; Lace/Eternl recommended, Lace first; tested with Lace; network-id
  mismatch blocks txs), market (open Offers + Borrow), create Offer, and My loans
  (Repay / Claim / Cancel), reusing `kolatra-off-chain` builders; Vitest + Testing
  Library; CI `frontend` job required by `ci-ok`. Public config via `VITE_*`.
- Same-origin Cloudflare Pages Function proxy at `/api/blockfrost` injects
  server secret `BLOCKFROST_PROJECT_ID` (never `VITE_`); Mesh endpoint allowlist;
  `VITE_BLOCKFROST_PROJECT_ID` kept only as documented local-dev fallback.
- Preprod deploy recipes (`just ensure-deploy-env`, `just deploy-preprod`,
  `just record-preprod-deployment`) and `deployments/preprod.*` for public
  Settings policy id / address after `settings-init`.
- `just frontend`: build on/off-chain, sync public Settings from
  `deployments/preprod.json` when present, run Vite against preprod via a
  server-side `/api/blockfrost` proxy (`DEMETER_API_KEY` or `BLOCKFROST_PROJECT_ID`,
  never `VITE_`).
- Pages Function `/api/blockfrost` prefers `DEMETER_API_KEY` (Demeter host URL,
  key scrubbed from responses) with `BLOCKFROST_PROJECT_ID` fallback.
- Root committed `.env.example` and gitignored `.env.local` for judges; loaders
  read root then `frontend/.env.local` / `off-chain/.env` (later non-empty wins).
  Secrets never belong in the committed root `.env` (connection seam only).
- Root README **Run locally** section (prereqs + Lace/Eternl + faucet +
  `just test-unit` / `test-e2e` / `frontend`) and an in-README Preprod deployment
  table (Settings + loan script + smoke txs).
- `record-preprod-deployment` writes loan script hash/address and Settings NFT
  UTxO into `deployments/preprod.json`.
- This changelog.

### Fixed

- Blockfrost proxy POST allowlist matches exact paths or `${prefix}/` only
  (rejects prefix collisions such as `tx/submitfoo`).

### Security

- Documented that Origin-less requests pass the proxy same-origin check and can
  consume Blockfrost quota; recommend a Cloudflare rate-limit on `/api/blockfrost*`.

- `.gitattributes` to keep shell scripts and source files on LF line endings.
- Committed `off-chain/package-lock.json` and `on-chain/aiken.lock`.
- Root `just test-unit` and `just test-e2e` recipes (shared by local runs and CI); `just test` still runs both.
- `loan.ak`: Offer/Active datum; Borrow, Repay, Claim, Cancel redeemers; simple interest
  `ceil(principal * rate_bps * elapsed / (10_000 * 31_536_000_000))`; Settings `pause_protocol` gates Borrow only; unit tests per redeemer and interest property tests.
- Spec `spec/loan.md` (replaces `spec/giftcard.md`), including known limitations (no thread token).
- On-chain dependency `aiken-lang/fuzz` v3 for property tests.
- Off-chain `LoanContract` Mesh builders (`offer`, `borrow`, `repay`, `claim`, `cancel`) that enforce single script input, Finite upper bound with width ≤ 1 h, and interest to the upper bound; Yaci e2e covers the full lifecycle plus paused-borrow and double-script-input rejection.

## [0.1.0] - 2026-12-10

### Added

- Project scaffold via [cardano-init](https://github.com/input-output-hk/cardano-init) with ContractsLibrary and Yaci devnet.
