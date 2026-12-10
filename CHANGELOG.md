# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- Default target network is now `preprod` (root `.env` `CARDANO_NETWORK` and off-chain defaults).
- Removed `AGENTS.md` and `CLAUDE.md` from the repository.

### Added

- This changelog.
- `.gitattributes` to keep shell scripts and source files on LF line endings.
- Committed `off-chain/package-lock.json` and `on-chain/aiken.lock`.

## [0.1.0] - 2026-12-10

### Added

- Project scaffold via [cardano-init](https://github.com/input-output-hk/cardano-init) with ContractsLibrary and Yaci devnet.
