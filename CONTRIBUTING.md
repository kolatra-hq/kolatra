# Contributing

Thanks for your interest in Kolatra. Contributions are welcome via pull request.

## Branch and pull request

1. Branch from current `main` using a Conventional Commit–friendly prefix:
   `feat/`, `fix/`, `docs/`, `chore/`, or `test/`.
2. Keep changes focused. Prefer one logical change per PR.
3. Open a PR against `main`. Describe what changed and why.
4. Wait for CI (`ci-ok`) to pass before requesting review.

## Changelog

User-facing or operator-visible changes belong in [`CHANGELOG.md`](CHANGELOG.md)
under `[Unreleased]` (Keep a Changelog format). Date entries when they land.

## Tests

Run the suite that matches your change:

```bash
just test-unit          # Aiken + off-chain unit (no Yaci)
just test-frontend      # Vitest
just test               # unit + e2e (needs yaci-devkit + JDK 21)
just check-demo-docs    # docs / README ↔ deployments/preprod.json
```

At minimum, `just test-unit` (and frontend tests when touching `frontend/`)
should pass locally before you open a PR.

## Secrets and environment

- Never commit secrets, mnemonics, or API keys.
- Copy `.env.example` to `.env.local` (or `frontend/.env.local`) for local work.
- Provider keys stay server-side (`DEMETER_API_KEY` / `BLOCKFROST_PROJECT_ID`).
  Never put them in `VITE_*` or a committed `.env`.

## Conduct

Participation is governed by [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).
Security reports follow [`SECURITY.md`](SECURITY.md).
