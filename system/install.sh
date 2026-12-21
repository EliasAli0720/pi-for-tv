#!/bin/bash
# First install on a fresh Raspberry Pi OS (64-bit, with desktop): system/install.sh
# Run it on your computer, not on the Pi. It installs the Debian packages HomeCore needs, sets up the few things of the system that
# HomeCore expects, and then runs deploy.sh, which copies HomeCore over and starts it. Running it again does no harm.
# Needs: system/local.env with PI=, a user on the Pi you can reach with an SSH key, and sudo without a password there
# (both are what Raspberry Pi Imager sets up).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f system/local.env ] && . system/local.env
: "${PI:?Write the SSH name of your Pi into system/local.env, see system/local.env.example}"
rsync -a system/90-pitv-journal.conf system/kanshi.config "$PI":
ssh -o BatchMode=yes "$PI" 'set -e
[ "$(uname -m)" = aarch64 ] || { echo "HomeCore needs the 64-bit Raspberry Pi OS"; exit 1; }
sudo apt-get update -q
# Backend, TV browser with Widevine for the streaming services, ad filter, video tools, remote over HDMI, screen tools, a font for Chinese, Japanese and Korean titles
sudo apt-get install -y -q --no-install-recommends python3-fastapi python3-uvicorn python3-websockets python3-wsproto python3-segno python3-dateutil \
  python3-pil python3-numpy python3-cryptography python3-dbus chromium rpi-chromium-mods libwidevinecdm0 dnscrypt-proxy ffmpeg v4l-utils grim wlr-randr \
  kanshi fonts-noto-cjk rsync curl
# HomeCore runs its own copy of the ad filter (homecore-dns). The one the package starts would sit on the same port.
sudo systemctl mask --now dnscrypt-proxy.service dnscrypt-proxy.socket
# The log survives a restart and stays small on the card
sudo install -D -m 644 ~/90-pitv-journal.conf /etc/systemd/journald.conf.d/90-pitv-journal.conf; sudo systemctl restart systemd-journald
# 1080p at 60 Hz on every screen: many TVs stay black in the 4K 30 Hz mode the Pi picks by itself
install -D -m 644 ~/kanshi.config ~/.config/kanshi/config; rm -f ~/90-pitv-journal.conf ~/kanshi.config
# The desktop starts by itself, signed in, and never blanks the screen: HomeCore is that desktop
sudo raspi-config nonint do_boot_behaviour B4
sudo raspi-config nonint do_blanking 1'
system/deploy.sh
echo "HomeCore is installed. Restart the Pi once: ssh $PI sudo reboot"
