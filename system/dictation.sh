#!/bin/bash
# Installs the engine for dictation on the Pi: system/dictation.sh
# Not part of Debian, so three files (128 MB) are fetched once, compared with their known checksums and kept in downloads/dictation.
# Engine: https://github.com/k2-fsa/sherpa-onnx (Apache 2.0). English speech model: NVIDIA Parakeet 110M (CC BY 4.0).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f system/local.env ] && . system/local.env
: "${PI:?Write the SSH name of your Pi into system/local.env, see system/local.env.example}"
mkdir -p downloads/dictation; cd downloads/dictation
fetch() { [ -f "$2" ] || { curl -fL --retry 3 -o "$2.part" "$1/$2"; mv "$2.part" "$2"; }; echo "$3  $2" | shasum -a 256 -c -; }
PY=https://files.pythonhosted.org/packages
ENGINE=sherpa_onnx-2.0.4-cp313-cp313-manylinux2014_aarch64.manylinux_2_17_aarch64.whl CORE=sherpa_onnx_core-2.0.4-py3-none-manylinux2014_aarch64.whl MODEL=sherpa-onnx-nemo-parakeet_tdt_transducer_110m-en-36000-int8
fetch $PY/1d/98/85fec18177d519e7a78f5dfea45455334785c65a99017c4231559c0aaac4 $ENGINE e6d37cbc0c68f944e22dd920b26dcabf7a83c395ed05d99165c06ab8c1fc83e8
fetch $PY/5a/70/2f2e7e829a55e445dd63ab1833e4fdb7853f22eb35d165dff7175356ffec $CORE a3660eb06de68740740877fc9362ef871f2ea37f9bc4b9daf1b6309f5ede54a0
fetch https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models $MODEL.tar.bz2 f628312e9fdf8686374cb01a69425c41732529d540860311f16f37cbc32cfe9b
rsync -a $ENGINE $CORE $MODEL.tar.bz2 "$PI":dictation/
ssh -o BatchMode=yes "$PI" "set -e
sudo apt-get install -y -q python3-numpy bzip2
cd ~/dictation; rm -rf new; mkdir -p new/python
python3 -m zipfile -e $ENGINE new/python; python3 -m zipfile -e $CORE new/python
tar -xjf $MODEL.tar.bz2 -C new --strip-components=2; rm -rf new/test_wavs
ls new/encoder.int8.onnx new/decoder.int8.onnx new/joiner.int8.onnx new/tokens.txt
sudo rm -rf /opt/homecore/dictation; sudo cp -r new /opt/homecore/dictation; cd; rm -rf ~/dictation
sudo systemctl restart homecore-dictation; sleep 2
cd /opt/homecore/api; sudo python3 -B -c 'import time, dictation; t = time.time(); dictation.load(); print(\"The engine loads in\", round(time.time() - t, 1), \"seconds\")'"
