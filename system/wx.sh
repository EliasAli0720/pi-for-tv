#!/bin/bash
# Installs wx (agent-wechat) on the Pi, it gives the TV a WeChat account of its own: system/wx.sh
# Not part of Debian, so one file (98 MB) is fetched, compared with its known checksum and kept in downloads/wechat.
# https://github.com/thisnick/agent-wechat (MIT). Not from WeChat, see apps/api/wechat.py. It runs only in its box, system/homecore-wechat.py.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f system/local.env ] && . system/local.env
: "${PI:?Write the SSH name of your Pi into system/local.env, see system/local.env.example}"
VERSION=4.8.0 SUM=079ca17e9e3050d641f741c7a54ce7af005e9ac1b6be191cf2c9f1ca8cd73388
FILE=wx-v$VERSION-linux-arm64-gnu
mkdir -p downloads/wechat; cd downloads/wechat
[ -f $FILE ] || { curl -fL --retry 3 -o $FILE.part https://github.com/thisnick/agent-wechat/releases/download/v$VERSION/$FILE; mv $FILE.part $FILE; }
echo "$SUM  $FILE" | shasum -a 256 -c -
ssh -o BatchMode=yes "$PI" 'set -e
sudo tee /usr/local/bin/wx.new > /dev/null; sudo chmod 755 /usr/local/bin/wx.new; sudo mv /usr/local/bin/wx.new /usr/local/bin/wx
! systemctl is-enabled -q homecore-wechat || sudo systemctl restart homecore-wechat' < $FILE
