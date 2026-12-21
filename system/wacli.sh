#!/bin/bash
# Installs wacli on the Pi, it connects HomeCore to WhatsApp: system/wacli.sh
# Not part of Debian, so one file (8.7 MB) is fetched, compared with its known checksum and kept in downloads/wacli.
# https://github.com/openclaw/wacli (MIT). Not from WhatsApp, see apps/api/whatsapp.py.
# apps/api/whatsapp.py reads its database. Run test_whatsapp.py and connect a phone again after changing the version here.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f system/local.env ] && . system/local.env
: "${PI:?Write the SSH name of your Pi into system/local.env, see system/local.env.example}"
VERSION=0.28.0 SUM=3cd1781b70980b78e0f1086b11fed28db6193311870ccf1118520a6d87ee1521
FILE=wacli_${VERSION}_linux_arm64.tar.gz
mkdir -p downloads/wacli; cd downloads/wacli
[ -f $FILE ] || { curl -fL --retry 3 -o $FILE.part https://github.com/openclaw/wacli/releases/download/v$VERSION/$FILE; mv $FILE.part $FILE; }
echo "$SUM  $FILE" | shasum -a 256 -c -
tar -xzOf $FILE ./wacli | ssh -o BatchMode=yes "$PI" 'set -e
sudo tee /usr/local/bin/wacli.new > /dev/null; sudo chmod 755 /usr/local/bin/wacli.new; sudo mv /usr/local/bin/wacli.new /usr/local/bin/wacli
sudo systemctl restart homecore-whatsapp'
