import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { loadEnvFiles } from "./env-files.js";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "kolatra-env-"));
  dirs.push(dir);
  return dir;
}

describe("loadEnvFiles", () => {
  it("loads later non-empty values over earlier ones", () => {
    const dir = tempDir();
    const a = join(dir, "a.env");
    const b = join(dir, "b.env");
    writeFileSync(a, "DEMETER_API_KEY=from-a\nCARDANO_NETWORK=preview\n");
    writeFileSync(b, "DEMETER_API_KEY=from-b\n");
    const env: NodeJS.ProcessEnv = {};
    const loaded = loadEnvFiles([a, b], env);
    expect(loaded).toEqual([a, b]);
    expect(env.DEMETER_API_KEY).toBe("from-b");
    expect(env.CARDANO_NETWORK).toBe("preview");
  });

  it("ignores empty placeholders so off-chain/.env can still supply secrets", () => {
    const dir = tempDir();
    const rootLocal = join(dir, "root.local");
    const offChain = join(dir, "offchain.env");
    writeFileSync(
      rootLocal,
      "DEMETER_API_KEY=\nBLOCKFROST_PROJECT_ID=\nMNEMONIC=\n",
    );
    writeFileSync(offChain, "DEMETER_API_KEY=from-offchain\nMNEMONIC=one two three\n");
    const env: NodeJS.ProcessEnv = {};
    loadEnvFiles([rootLocal, offChain], env);
    expect(env.DEMETER_API_KEY).toBe("from-offchain");
    expect(env.MNEMONIC).toBe("one two three");
    expect(env.BLOCKFROST_PROJECT_ID).toBeUndefined();
  });

  it("preserves pre-existing non-empty process.env", () => {
    const dir = tempDir();
    const file = join(dir, "f.env");
    writeFileSync(file, "DEMETER_API_KEY=from-file\n");
    const env: NodeJS.ProcessEnv = { DEMETER_API_KEY: "from-process" };
    loadEnvFiles([file], env);
    expect(env.DEMETER_API_KEY).toBe("from-process");
  });
});
