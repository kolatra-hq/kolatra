#!/usr/bin/env bash
# Cloudflare Pages / clean Linux build for the Kolatra dApp.
# Requires Node.js 22 only — no `just`, no setup-aiken action.
# Pins Aiken v1.1.24 from the official GitHub release tarball + sha256.
set -euo pipefail

AIKEN_VERSION="1.1.24"
AIKEN_TARGET="x86_64-unknown-linux-musl"
AIKEN_TARBALL="aiken-${AIKEN_TARGET}.tar.gz"
AIKEN_URL="https://github.com/aiken-lang/aiken/releases/download/v${AIKEN_VERSION}/${AIKEN_TARBALL}"
# Official release asset checksum (aiken-x86_64-unknown-linux-musl.tar.gz.sha256).
AIKEN_SHA256="c378acccdaf9533f3375ea623c948d3dcb21f7e8c5ecbb741162c53653470b13"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

die() {
  echo "pages-build-frontend: $*" >&2
  exit 1
}

require_linux_node22() {
  case "$(uname -s)" in
    Linux) ;;
    *) die "Linux only (got $(uname -s)); Cloudflare Pages / CI use Linux" ;;
  esac

  case "$(uname -m)" in
    x86_64 | amd64) ;;
    *) die "x86_64 Linux only (got $(uname -m)); pinned Aiken asset is ${AIKEN_TARGET}" ;;
  esac

  command -v node >/dev/null 2>&1 || die "node not found"
  local major
  major="$(node -p "process.versions.node.split('.')[0]")"
  if [[ "$major" != "22" ]]; then
    die "Node.js 22 required (got $(node -v))"
  fi

  command -v npm >/dev/null 2>&1 || die "npm not found"
  command -v curl >/dev/null 2>&1 || die "curl not found"
  command -v tar >/dev/null 2>&1 || die "tar not found"
  command -v sha256sum >/dev/null 2>&1 || die "sha256sum not found"
}

install_aiken() {
  local dest="${ROOT}/.pages-build/aiken"
  local archive="${ROOT}/.pages-build/${AIKEN_TARBALL}"
  mkdir -p "${ROOT}/.pages-build"

  if [[ -x "${dest}/aiken" ]]; then
    local have
    have="$("${dest}/aiken" --version 2>/dev/null || true)"
    if [[ "$have" == *"${AIKEN_VERSION}"* ]]; then
      export PATH="${dest}:${PATH}"
      return 0
    fi
  fi

  echo "▶ downloading Aiken v${AIKEN_VERSION} (${AIKEN_TARGET})"
  curl -fsSL --retry 3 --retry-delay 2 -o "$archive" "$AIKEN_URL"
  echo "${AIKEN_SHA256}  ${archive}" | sha256sum -c -
  rm -rf "$dest"
  mkdir -p "$dest"
  tar -xzf "$archive" -C "$dest" --strip-components=1
  chmod +x "${dest}/aiken"
  "${dest}/aiken" --version
  export PATH="${dest}:${PATH}"
}

# Public VITE_* defaults from deployments/preprod.json when unset (no secrets).
read_preprod_field() {
  local json="$1"
  local expr="$2"
  node -e "const fs=require('fs'); const d=JSON.parse(fs.readFileSync(process.argv[1],'utf8')); process.stdout.write(String(${expr}))" "$json"
}

seed_public_vite_env() {
  local json="${ROOT}/deployments/preprod.json"
  [[ -f "$json" ]] || return 0

  if [[ -z "${VITE_CARDANO_NETWORK:-}" ]]; then
    export VITE_CARDANO_NETWORK
    VITE_CARDANO_NETWORK="$(read_preprod_field "$json" "d.network||'preprod'")"
  fi
  if [[ -z "${VITE_BLOCKFROST_API_URL:-}" ]]; then
    export VITE_BLOCKFROST_API_URL="/api/blockfrost"
  fi
  if [[ -z "${VITE_SETTINGS_POLICY_ID:-}" ]]; then
    export VITE_SETTINGS_POLICY_ID
    VITE_SETTINGS_POLICY_ID="$(read_preprod_field "$json" "d.settings.policyId")"
  fi
  if [[ -z "${VITE_SETTINGS_TOKEN_NAME:-}" ]]; then
    export VITE_SETTINGS_TOKEN_NAME
    VITE_SETTINGS_TOKEN_NAME="$(read_preprod_field "$json" "d.settings.tokenName")"
  fi
  if [[ -z "${VITE_SETTINGS_ADDRESS:-}" ]]; then
    export VITE_SETTINGS_ADDRESS
    VITE_SETTINGS_ADDRESS="$(read_preprod_field "$json" "d.settings.address")"
  fi
  if [[ -z "${VITE_LOAN_SCRIPT_ADDRESS:-}" ]]; then
    export VITE_LOAN_SCRIPT_ADDRESS
    VITE_LOAN_SCRIPT_ADDRESS="$(read_preprod_field "$json" "d.loan.address")"
  fi
  if [[ -z "${VITE_LOAN_SCRIPT_HASH:-}" ]]; then
    export VITE_LOAN_SCRIPT_HASH
    VITE_LOAN_SCRIPT_HASH="$(read_preprod_field "$json" "d.loan.scriptHash")"
  fi
  if [[ -z "${LOAN_SCRIPT_ADDRESS:-}" ]]; then
    export LOAN_SCRIPT_ADDRESS="${VITE_LOAN_SCRIPT_ADDRESS}"
  fi
  if [[ -z "${LOAN_SCRIPT_HASH:-}" ]]; then
    export LOAN_SCRIPT_HASH="${VITE_LOAN_SCRIPT_HASH}"
  fi
  if [[ -z "${VITE_LEGACY_LOAN_SCRIPT_ADDRESS:-}" ]]; then
    export VITE_LEGACY_LOAN_SCRIPT_ADDRESS
    VITE_LEGACY_LOAN_SCRIPT_ADDRESS="$(read_preprod_field "$json" "d.legacyLoan&&d.legacyLoan.address||''")"
  fi
  if [[ -z "${VITE_LEGACY_LOAN_SCRIPT_HASH:-}" ]]; then
    export VITE_LEGACY_LOAN_SCRIPT_HASH
    VITE_LEGACY_LOAN_SCRIPT_HASH="$(read_preprod_field "$json" "d.legacyLoan&&d.legacyLoan.scriptHash||''")"
  fi
  if [[ -z "${LEGACY_LOAN_SCRIPT_ADDRESS:-}" && -n "${VITE_LEGACY_LOAN_SCRIPT_ADDRESS}" ]]; then
    export LEGACY_LOAN_SCRIPT_ADDRESS="${VITE_LEGACY_LOAN_SCRIPT_ADDRESS}"
  fi
  if [[ -z "${LEGACY_LOAN_SCRIPT_HASH:-}" && -n "${VITE_LEGACY_LOAN_SCRIPT_HASH}" ]]; then
    export LEGACY_LOAN_SCRIPT_HASH="${VITE_LEGACY_LOAN_SCRIPT_HASH}"
  fi
}

build_on_chain() {
  echo "▶ on-chain · aiken build"
  (
    cd "${ROOT}/on-chain"
    aiken build
  )
  mkdir -p "${ROOT}/blueprint"
  cp -f "${ROOT}/on-chain/plutus.json" "${ROOT}/blueprint/plutus.json"
}

build_off_chain() {
  echo "▶ off-chain · npm ci + build"
  (
    cd "${ROOT}/off-chain"
    npm ci --no-fund --no-audit
    npm run build
  )
}

build_frontend() {
  echo "▶ frontend · npm ci + build"
  (
    cd "${ROOT}/frontend"
    npm ci --no-fund --no-audit
    npm run build
  )
  [[ -d "${ROOT}/frontend/dist" ]] || die "frontend/dist missing after build"
  [[ -d "${ROOT}/frontend/functions" ]] || die "frontend/functions missing (Pages Functions)"
  echo "✓ frontend dist ready at frontend/dist (Functions under frontend/functions)"
}

main() {
  require_linux_node22
  install_aiken
  seed_public_vite_env
  build_on_chain
  build_off_chain
  build_frontend
  echo "✓ pages-build-frontend complete"
}

main "$@"
