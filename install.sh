#!/bin/sh
# Installs the hourly T3 chat sync as systemd user units. Run as the user who runs T3 Code.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
node=$(command -v node) || { echo "node not found" >&2; exit 1; }
"$node" -e 'if (typeof WebSocket === "undefined") process.exit(1)' || { echo "Node 22 or newer is needed" >&2; exit 1; }
app="$HOME/.local/share/t3-chat-sync"
units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$app" "$units"
cp "$here/sync.mjs" "$app/sync.mjs"
sed "s#@NODE@#$node#" "$here/systemd/t3-chat-sync.service" > "$units/t3-chat-sync.service"
cp "$here/systemd/t3-chat-sync.timer" "$units/"
echo "Installed. Preview what T3 would scan:  $node $app/sync.mjs"
echo "Then turn on the hourly run:           systemctl --user daemon-reload && systemctl --user enable --now t3-chat-sync.timer"
echo "To run without being logged in:        sudo loginctl enable-linger $(id -un)"
