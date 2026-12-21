#!/bin/bash
# During a one-shot "tryboot" boot, reboot back to the normal config.txt
# unless /run/pitv-tryboot-ok is created within 5 minutes.
flag=/proc/device-tree/chosen/bootloader/tryboot
[ "$(od -An -tx1 "$flag" | tr -d ' \n')" = "00000001" ] || exit 0
echo "tryboot active: waiting 300s for /run/pitv-tryboot-ok"
for _ in $(seq 300); do
  [ -e /run/pitv-tryboot-ok ] && { echo "tryboot confirmed"; exit 0; }
  sleep 1
done
echo "tryboot NOT confirmed: rebooting to known-good config"
sync
systemctl reboot
