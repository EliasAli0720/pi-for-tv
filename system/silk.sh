#!/bin/bash
# Builds the player for WeChat voice messages from older phones on the Pi: system/silk.sh
# Their format is SILK, which nothing in Debian plays. Its whole source code is printed in an internet standards draft from Skype (1.4 MB, BSD),
# which is fetched once, compared with its known checksum and kept in downloads/silk. silk.c around it is ours.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f system/local.env ] && . system/local.env
: "${PI:?Write the SSH name of your Pi into system/local.env, see system/local.env.example}"
FILE=draft-vos-silk-02.txt SUM=50ef49c78b4effca4cf1ce0c317cab6e5fb1365b5432ff0b2f693809be794b95
mkdir -p downloads/silk
[ -f downloads/silk/$FILE ] || { curl -fL --retry 3 -o downloads/silk/$FILE.part https://www.ietf.org/archive/id/$FILE; mv downloads/silk/$FILE.part downloads/silk/$FILE; }
echo "$SUM  downloads/silk/$FILE" | shasum -a 256 -c -
CODE=$(mktemp -d); trap 'rm -rf "$CODE"' EXIT
# Takes the C files out of the pages
python3 - downloads/silk/$FILE "$CODE" <<'END'
import re, sys
from pathlib import Path
text = re.sub(r'(\\?)\n+Vos, et al\. .*\[Page \d+\]\n\f?\n*Internet-Draft .*\n\n\n?', r'\1\n', Path(sys.argv[1]).read_text())
parts = re.split(r'^A\.\d+\.  (?:interface|src)/(\S+\.[ch])\n', text[:text.index('\nA.139.  test/')], flags=re.M)
for name, code in zip(parts[1::2], parts[2::2]):
    (Path(sys.argv[2]) / name).write_text(code)
END
cp system/silk.c "$CODE"
rsync -a --delete "$CODE/" "$PI":silk/
ssh -o BatchMode=yes "$PI" 'set -e
gcc -O2 -w -D_FORTIFY_SOURCE=3 -fstack-protector-strong -o silk/silk silk/*.c -lm
sudo install -D -m 755 silk/silk /opt/homecore/silk/silk; rm -rf ~/silk
ls -l /opt/homecore/silk/silk'
