#!/usr/bin/env bash
# Run on the Mac mini once the Home Box runs in its Linux virtual machine (see docs/mac-mini-setup.md).
#   curl -fsSL https://smart-calho.vercel.app/home-box/mac-link.sh | bash -s -- <user>@<vm-name>.local
# Makes http://localhost:8123 on the Mac reach Home Assistant in the virtual machine, all the time,
# so the wall app's doorbell pop-up can show the camera picture. Starts by itself when the Mac signs in.
set -euo pipefail
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }

TARGET="${1:-}"
if [ -z "$TARGET" ]; then
  echo "Type the virtual machine's login and name, like  family@homebox.local :"
  read -r TARGET < /dev/tty
fi
[ -n "$TARGET" ] || { echo "No address given."; exit 1; }

KEY="$HOME/.ssh/homebox_link"
if [ ! -f "$KEY" ]; then
  say "Making a key so the Mac can reach the Home Box without a password"
  mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh"
  ssh-keygen -q -t ed25519 -N "" -f "$KEY" -C "homebox-link"
fi
say "Adding the key to the Home Box (type the virtual machine's password once)"
ssh-copy-id -i "$KEY.pub" -o StrictHostKeyChecking=accept-new "$TARGET" < /dev/tty

# Stop the old Docker Home Box on the Mac, if there is one, so only one Home Box answers.
if command -v docker >/dev/null 2>&1 && [ -f "$HOME/home-box/docker-compose.yml" ] && docker info >/dev/null 2>&1; then
  say "Stopping the old Home Box in Docker on this Mac"
  (cd "$HOME/home-box" && docker compose --profile eufy down) || true
fi

LABEL="app.familycalendar.homebox-link"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array>
    <string>/usr/bin/ssh</string><string>-N</string>
    <string>-i</string><string>$KEY</string>
    <string>-o</string><string>ExitOnForwardFailure=yes</string>
    <string>-o</string><string>ServerAliveInterval=30</string>
    <string>-o</string><string>ServerAliveCountMax=3</string>
    <string>-o</string><string>StrictHostKeyChecking=accept-new</string>
    <string>-L</string><string>127.0.0.1:8123:127.0.0.1:8123</string>
    <string>$TARGET</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>15</integer>
  <key>StandardErrorPath</key><string>/tmp/homebox-link.log</string>
</dict></plist>
EOF
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"

# Start the virtual machine whenever the Mac signs in (UTM has no setting for this).
VM="${HOMEBOX_VM:-Home Box}"
UTMCTL="/Applications/UTM.app/Contents/MacOS/utmctl"
if [ -x "$UTMCTL" ]; then
  VLABEL="app.familycalendar.homebox-vm"
  VPLIST="$HOME/Library/LaunchAgents/$VLABEL.plist"
  cat > "$VPLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$VLABEL</string>
  <key>ProgramArguments</key><array><string>/bin/sh</string><string>-c</string>
    <string>open -g -a UTM; sleep 10; "$UTMCTL" start "$VM"</string></array>
  <key>RunAtLoad</key><true/>
</dict></plist>
EOF
  launchctl bootout "gui/$(id -u)/$VLABEL" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$VPLIST"
  say "The \"$VM\" virtual machine will start by itself when this Mac signs in."
fi

sleep 4
if curl -fsS -o /dev/null --max-time 5 http://localhost:8123/manifest.json; then
  say "Linked. http://localhost:8123 on this Mac now opens the Home Box."
else
  say "The link is set up, but Home Assistant didn't answer yet."
  echo "Check the virtual machine is running and the Home Box is installed in it, then open http://localhost:8123 again."
  echo "Details: /tmp/homebox-link.log"
fi
