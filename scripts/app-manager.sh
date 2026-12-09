#!/usr/bin/env bash
set -euo pipefail

SERVICE=agent-harness
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UNIT_SRC="$ROOT/scripts/$SERVICE.service"
UNIT_DIR="$HOME/.config/systemd/user"

load_node() {
  if ! command -v pnpm >/dev/null 2>&1; then
    # shellcheck disable=SC1091
    source "$HOME/.nvm/nvm.sh"
  fi
}

cmd_install() {
  if [[ ! -f "$ROOT/data/config.json" ]]; then
    echo "Missing $ROOT/data/config.json" >&2
    echo "Create it: mkdir -p data && cp config.example.json data/config.json, then set pmToken." >&2
    exit 1
  fi
  echo "Will copy $UNIT_SRC to $UNIT_DIR/$SERVICE.service and run systemctl --user daemon-reload."
  mkdir -p "$UNIT_DIR"
  cp "$UNIT_SRC" "$UNIT_DIR/$SERVICE.service"
  systemctl --user daemon-reload
  echo "Installed. Enable on login with: systemctl --user enable $SERVICE"
}

cmd_build() {
  load_node
  cd "$ROOT/app"
  pnpm install
  pnpm build
}

case "${1:-}" in
  install) cmd_install ;;
  start) systemctl --user start "$SERVICE" ;;
  stop) systemctl --user stop "$SERVICE" ;;
  restart) systemctl --user restart "$SERVICE" ;;
  status) systemctl --user status "$SERVICE" --no-pager ;;
  logs) journalctl --user -u "$SERVICE" -f ;;
  build) cmd_build ;;
  *)
    echo "Usage: $0 {install|start|stop|restart|status|logs|build}" >&2
    exit 2
    ;;
esac
