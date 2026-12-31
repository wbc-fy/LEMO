// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { openPublicationIntake, publicationRuntime } from "../../international/archive/publication-runtime.mjs";
import { communityStore } from "../../international/archive/store.mjs";

const cli = fileURLToPath(new URL("../../services/moderation/run.mjs", import.meta.url));
const adapter = new URL("./global-moderation-fixture.mjs", import.meta.url);
const owner = "a".repeat(32);

it.each([
  ["off", "off", null, 0],
  ["risk", "risk", "risk", 1],
  ["error", "error", "error", 0],
  ["revoked", "error", "claimed", 0],
  ["wrong-review", "error", "error", 1],
  ["review-only", "clear", "clear", 1],
  ["wrong-permit", "error", "clear", 1],
  ["publish", "authorized", "clear", 1],
])("真实接收器断网联验 %s", (mode, result, stored, delivered) => {
  const dir = mkdtempSync(join(tmpdir(), "lemo-moderation-"));
  const env = { DB_PATH: join(dir, "community.db"), LEMO_PUBLICATION_CONFIG: join(dir, "config.json") };
  try {
    const args = mode === "off" ? [] : [mode === "review-only" ? "--once" : "--once-with-permit", fileURLToPath(adapter)];
    const child = spawnSync(process.execPath, ["--import", adapter.href, cli, ...args], {
      cwd: dir, input: owner + "\n", encoding: "utf8", windowsHide: true, timeout: 15000,
      env: { NODE_ENV: "test", TEST_REVIEW_MODE: String(mode), SystemRoot: process.env.SystemRoot, NODE_NO_WARNINGS: "1" },
    });
    expect(child.error).toBeUndefined();
    expect(child.stderr).toBe("");
    expect(child.stdout.trim()).toBe(result);
    expect(child.status).toBe(result === "error" ? 1 : 0);
    const db = new DatabaseSync(env.DB_PATH, { readOnly: true });
    try {
      const row = db.prepare("SELECT state,delivered,nonce_hash FROM publication_reviews").get();
      if (stored === null) {
        expect(row).toBeUndefined();
        const intake = openPublicationIntake(env);
        try {
          const task = intake.claim(owner);
          expect(() => intake.reject(owner, task.ticket, task.nonce, "clear")).toThrow();
          expect(() => intake.reject(owner, task.ticket, "0".repeat(48), "risk")).toThrow();
          expect(intake.reject(owner, task.ticket, task.nonce, "error")).toEqual({ state: "error" });
          expect(() => intake.reject(owner, task.ticket, task.nonce, "risk")).toThrow();
        } finally { intake.close(); }
      } else {
        expect(row?.state).toBe(stored);
        expect(row?.delivered).toBe(delivered);
        if (stored !== "claimed") expect(row?.nonce_hash).toBe("");
      }
      const grant = db.prepare("SELECT public_id FROM publication_grants").get();
      if (mode !== "publish") expect(grant).toBeUndefined();
      else {
        const runtime = publicationRuntime(env);
        const store = communityStore(env.DB_PATH);
        try {
          const actor = { subject: owner, eligible: true, paused: false };
          const detail = store.publicationDetail(actor, grant?.public_id, runtime.options.publicationAuthority);
          expect(detail.item.title).toBe("合成标题");
        } finally { store.close(); runtime.close(); }
      }
    } finally { db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 20000);
