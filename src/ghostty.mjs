import { spawnSync } from "node:child_process";
import { TMUX_BIN } from "./paths.mjs";

const FOCUS_SCRIPT = `
on run argv
  set wanted to item 1 of argv
  tell application "Ghostty"
    repeat with candidate in terminals
      if tty of candidate is wanted then
        focus candidate
        return "found"
      end if
    end repeat
  end tell
  return "missing"
end run`;

const OPEN_SCRIPT = `
on run argv
  tell application "Ghostty"
    activate
    set config to new surface configuration
    set command of config to (item 1 of argv) & " attach-session -t =" & (item 2 of argv)
    if (count of windows) is 0 then
      new window with configuration config
    else
      new tab in front window with configuration config
    end if
  end tell
end run`;

function osascript(script, args) {
  return spawnSync("/usr/bin/osascript", ["-", ...args], { input: script, encoding: "utf8", timeout: 10_000 });
}

/** Opens a tmux session in its own Ghostty tab. */
export function openSessionTab(name) {
  return osascript(OPEN_SCRIPT, [TMUX_BIN, name]).status === 0;
}

/** Goes to the Ghostty tab that already shows the session, or opens one. */
export function showSession(name) {
  const clients = spawnSync(TMUX_BIN, ["list-clients", "-t", `=${name}`, "-F", "#{client_tty}"], { encoding: "utf8" });
  for (const tty of (clients.stdout ?? "").split("\n").filter(Boolean)) {
    if ((osascript(FOCUS_SCRIPT, [tty]).stdout ?? "").trim() === "found") return true;
  }
  return openSessionTab(name);
}
