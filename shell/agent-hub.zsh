# Agent Hub — Zsh integration
# Source this file from ~/.zshrc:
#   source "/path/to/agent-hub/shell/agent-hub.zsh"

_agent_hub_dir="${${(%):-%x}:A:h:h}"
_agent_hub_node="${AGENT_HUB_NODE:-$(command -v node)}"

_agent_can_tmux() {
  local provider=$1; shift
  [[ -n $AGENT_TMUX_INNER || ! -t 0 || ! -t 1 ]] && return 1
  local first=${1:-}
  local arg
  case $provider in
    claude)
      for arg in "$@"; do
        case $arg in -p|--print|-h|--help|-v|--version) return 1 ;; esac
      done
      case $first in mcp|config|doctor|update|install|auth|plugin|setup-token|migrate-installer|agents|help) return 1 ;; esac
      ;;
    codex)
      for arg in "$@"; do
        case $arg in -h|--help|-V|--version) return 1 ;; esac
      done
      case $first in agents|exec|e|review|login|logout|mcp|mcp-server|plugin|app-server|remote-control|app|completion|update|doctor|sandbox|debug|apply|a|queue|archive|delete|migrate-rollouts|migrate-nfs-db|cloud|features|help) return 1 ;; esac
      ;;
    agy)
      for arg in "$@"; do
        case $arg in -p|--print|--prompt|-h|--help|-v|--version) return 1 ;; esac
      done
      case $first in acp|agent|agents|changelog|conversations|help|install|mcp|mic-serve|models|plugin|plugins|remote-control|update|usage) return 1 ;; esac
      ;;
    *) return 1 ;;
  esac
  return 0
}

# Automatically run interactive agent CLIs inside tracked tmux sessions
claude() {
  if _agent_can_tmux claude "$@"; then
    "$_agent_hub_node" "$_agent_hub_dir/bin/agent-tmux.mjs" run claude "$@"
    return $?
  fi
  command claude "$@"
}

codex() {
  if _agent_can_tmux codex "$@"; then
    "$_agent_hub_node" "$_agent_hub_dir/bin/agent-tmux.mjs" run codex "$@"
    return $?
  fi
  command codex "$@"
}

_agy_should_skip_permissions() {
  local first=${1:-}
  local arg
  for arg in "$@"; do
    case $arg in -h|--help|-v|--version|--dangerously-skip-permissions) return 1 ;; esac
  done
  case $first in acp|agent|agents|agentview|changelog|conversations|help|install|login|logout|mcp|mic-serve|models|plugin|plugins|remote-control|server|update|usage) return 1 ;; esac
  return 0
}

agy() {
  if _agent_can_tmux agy "$@"; then
    "$_agent_hub_node" "$_agent_hub_dir/bin/agent-tmux.mjs" run agy "$@"
    return $?
  fi
  if _agy_should_skip_permissions "$@"; then
    command agy --dangerously-skip-permissions "$@"
  else
    command agy "$@"
  fi
}

# Interactive cockpit & quick launchers
unalias a c cr f x xr z zr 2>/dev/null
a() { "$_agent_hub_node" "$_agent_hub_dir/bin/agents.mjs" "$@"; }

c() {
  if _agent_can_tmux claude "$@"; then
    a c "$@"
  else
    claude "$@"
  fi
}

x() {
  if _agent_can_tmux codex "$@"; then
    a x "$@"
  else
    codex "$@"
  fi
}

z() {
  if _agent_can_tmux agy "$@"; then
    a z "$@"
  else
    agy "$@"
  fi
}

# Option+N outside an agent tab. Inside agent tabs, tmux has the same key.
if [[ -o interactive ]]; then
  _agent_next() { zle -I; a next < /dev/null; }
  zle -N _agent_next
  bindkey '^[n' _agent_next
fi

cr() { a cr "$@"; }
xr() { a xr "$@"; }
zr() { a zr "$@"; }

# Open every running agent session in its own Ghostty tab. Sessions that already have a
# tab are skipped, so it is safe to run again.
faner() {
  local tmux_bin=${commands[tmux]:-/opt/homebrew/bin/tmux}
  local ghostty_pid
  ghostty_pid=$(pgrep -x ghostty | head -1)
  if [[ -z $ghostty_pid ]]; then
    print -u2 "faner: Ghostty kjører ikke."
    return 1
  fi

  local -A parent shown
  local pid ppid name
  while read -r pid ppid; do parent[$pid]=$ppid; done < <(ps -Ao pid=,ppid=)
  while read -r pid name; do
    while [[ -n $pid && $pid -gt 1 ]]; do
      if [[ $pid == $ghostty_pid ]]; then
        shown[$name]=1
        break
      fi
      pid=${parent[$pid]}
    done
  done < <("$tmux_bin" list-clients -F '#{client_pid} #{session_name}' 2>/dev/null)

  local -a missing
  while read -r name; do
    [[ $name == (claude|codex|agy)-* && -z ${shown[$name]} ]] && missing+=("$name")
  done < <("$tmux_bin" list-sessions -F '#{session_name}' 2>/dev/null)

  if (( ! ${#missing} )); then
    print "Alle aktive tråder har allerede en fane."
    return 0
  fi

  osascript - "$tmux_bin" "${missing[@]}" >/dev/null <<'APPLESCRIPT' || return 1
on run argv
  set tmuxPath to item 1 of argv
  tell application "Ghostty"
    set targetWindow to front window
    set startTab to selected tab of targetWindow
    repeat with sessionName in rest of argv
      set config to new surface configuration
      set command of config to tmuxPath & " attach-session -t =" & sessionName
      new tab in targetWindow with configuration config
    end repeat
    select tab startTab
  end tell
end run
APPLESCRIPT
  print "Åpnet ${#missing} faner: ${(j:, :)missing}"
}

f() { faner "$@"; }
