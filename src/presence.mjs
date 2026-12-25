import { execFileSync } from "node:child_process";

const CACHE_MS = 2000;
let cached = { at: 0, inputMs: 0 };

/**
 * When the keyboard, mouse or trackpad on the Mac was last used. An open terminal tab says nothing about whether
 * someone is there to read it. Returns 0 when macOS does not answer, so a missed read never hides a notification.
 */
export function lastMacInputMs() {
  const now = Date.now();
  if (now - cached.at < CACHE_MS) return cached.inputMs;
  let inputMs = 0;
  try {
    const out = execFileSync("/usr/sbin/ioreg", ["-c", "IOHIDSystem", "-r", "-d", "1", "-k", "HIDIdleTime"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 1000,
    });
    const idleNs = out.match(/"HIDIdleTime"\s*=\s*(\d+)/)?.[1];
    if (idleNs) inputMs = now - Number(idleNs) / 1e6;
  } catch {
    // Treat an unreadable idle time as nobody at the Mac.
  }
  cached = { at: now, inputMs };
  return inputMs;
}
