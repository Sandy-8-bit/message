import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd(), true);

const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: process.env,
});

let stopped = false;
let controller;
function stop(signal) {
  stopped = true;
  controller?.abort();
  if (!next.killed) next.kill(signal);
}
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
next.on("exit", (code) => {
  stopped = true;
  controller?.abort();
  process.exitCode = code ?? 0;
});
next.on("error", () => {
  stopped = true;
  controller?.abort();
  console.error("Could not start Next.js.");
  process.exitCode = 1;
});

let origin;
try {
  const url = new URL(process.env.APP_URL || "");
  if (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) origin = url.origin;
} catch { /* The application will report its configuration error. */ }

if (origin && (process.env.INTERNAL_WORKER_SECRET || "").trim().length >= 32) {
  console.log("Local worker scheduler enabled (checks every minute).");
  while (!stopped) {
    await delay(60000, undefined, { ref: false });
    if (stopped) break;
    controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(`${origin}/api/internal/worker`, {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.INTERNAL_WORKER_SECRET.trim()}` },
        signal: controller.signal,
      });
      if (!response.ok) console.error(`Local worker request failed (${response.status}); retrying in one minute.`);
    } catch {
      if (!stopped) console.error("Local worker request failed; retrying in one minute.");
    } finally {
      clearTimeout(timeout);
      controller = undefined;
    }
  }
} else {
  console.warn("Local worker scheduler disabled: configure a local HTTP APP_URL and INTERNAL_WORKER_SECRET.");
}
