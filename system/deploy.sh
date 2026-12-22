#!/bin/bash
# Installs HomeCore on the Pi from this folder and checks that it answers: system/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f system/local.env ] && . system/local.env
: "${PI:?Write the SSH name of your Pi into system/local.env, see system/local.env.example}"
mkdir -p backups/data
rsync -a --rsync-path='sudo rsync' "$PI":/var/lib/homecore/backups/ backups/data/ 2>/dev/null || true      # keep a copy off the SD card
rsync -a --delete --exclude data --exclude 'test_*' --exclude conftest.py --exclude dev.py --exclude __pycache__ apps/api apps/tv-ui/ui apps/tv-ui/extension system/ads system/homecore-*.service system/homecore-*.path system/homecore-*.socket system/homecore-remote.hwdb system/homecore-pointer.py system/homecore-bluetooth-remote.py system/homecore-mac.py system/homecore-whatsapp.py system/homecore-wechat.py system/homecore-dictation.py system/homecore-repair.sh system/homecore-power.conf system/labwc.xml system/chromium-policy.json system/wireplumber-homecore.conf "$PI":homecore/
ssh -o BatchMode=yes "$PI" "PROXY_HOST='${PROXY_HOST:-}'"'
set -e
ME=$(id -un)                  # the user of the screen: the one this is installed for
sudo mkdir -p /opt/homecore
sudo install -d -o $ME -g $(id -gn) -m 755 /srv/homecore /srv/homecore/{Movies,Music,Photos,"Family videos"}
sudo rsync -a --delete --chown=root:root ~/homecore/api ~/homecore/ui ~/homecore/ads /opt/homecore/
# The names of the devices at home are known to the router only: the ad filter asks it for them. Its address is where this Pi sends everything.
GW=$(ip -4 route show default | head -1 | cut -d" " -f3)
{ echo "# Names of devices at home are known to the router only."; case "$GW" in *.*.*.*) echo "lan $GW"; echo "$(echo $GW | cut -d. -f3).$(echo $GW | cut -d. -f2).$(echo $GW | cut -d. -f1).in-addr.arpa $GW";; esac; } | sudo tee /opt/homecore/ads/forwarding.txt > /dev/null
# Only with a proxy on another computer at home (PROXY_HOST in system/local.env): homecore-mac keeps its address known.
[ -z "$PROXY_HOST" ] || echo "PROXY_HOST=$PROXY_HOST" | sudo tee /etc/homecore.conf > /dev/null
# Chromium keeps running the old background script of an extension folder that it knows, so every install gets a new folder.
EXT=/opt/homecore/extension/$(date +%s)
sudo rm -rf /opt/homecore/extension; sudo mkdir -p $EXT; sudo rsync -a --chown=root:root ~/homecore/extension/ $EXT/; sudo install -m 644 ~/homecore/ui/fonts/MonaSans.ttf $EXT/
sudo install -m 644 ~/homecore/homecore-{api,dns,dns-switch,repair}.service ~/homecore/homecore-{dns-switch,repair}.path ~/homecore/homecore-remote@.service ~/homecore/homecore-{bluetooth-remote,mac,whatsapp,wechat,wechat-net,dictation,power}.service ~/homecore/homecore-silk{.socket,@.service} /etc/systemd/system/
sudo groupadd -rf homecore; sudo install -d /opt/homecore/empty
# The backend may write into three folders of the media: what phones send, and the pictures from the family groups. The user of the screen still owns them and can tidy up.
sudo install -d -o $ME -g homecore -m 2775 /srv/homecore/Photos/Phone "/srv/homecore/Family videos/Phone" /srv/homecore/Contacts
sudo groupadd -rf homecore-photos; sudo usermod -aG homecore-photos $ME; sudo install -d -o $ME -g homecore-photos -m 2775 /srv/homecore/Photos/Family
sudo install -m 644 ~/homecore/homecore-remote.hwdb /etc/udev/hwdb.d/70-homecore-remote.hwdb; sudo systemd-hwdb update; sudo udevadm trigger --action=change /sys/class/input/event*
sudo install -m 644 ~/homecore/homecore-pointer.py /opt/homecore/pointer.py
sudo install -m 644 ~/homecore/homecore-bluetooth-remote.py /opt/homecore/bluetooth-remote.py
sudo install -m 644 ~/homecore/homecore-mac.py /opt/homecore/mac.py
sudo install -m 644 ~/homecore/homecore-repair.sh /opt/homecore/repair.sh
sudo install -m 644 ~/homecore/homecore-whatsapp.py /opt/homecore/whatsapp.py
sudo install -m 644 ~/homecore/homecore-wechat.py /opt/homecore/wechat.py
sudo install -m 644 ~/homecore/homecore-dictation.py /opt/homecore/dictation.py
sudo install -m 644 ~/homecore/homecore-power.conf /etc/NetworkManager/conf.d/
# Lets HomeCore send the command that opens the microphone of the remote. BlueZ only allows reading by default.
grep -q "^ExportClaimedServices = read-write" /etc/bluetooth/main.conf || { sudo sed -i.homecore "s/^#\?ExportClaimedServices.*/ExportClaimedServices = read-write/" /etc/bluetooth/main.conf; sudo systemctl restart bluetooth; }
# The TV browser asks nothing: no passwords to save, no notifications, no location. Its bubbles take the keys and cannot be reached with the remote.
sudo install -D -m 644 ~/homecore/chromium-policy.json /etc/chromium/policies/managed/homecore.json
# The sound goes to the HDMI port with the TV on it, whichever of the two that is. A restart of the sound service stops what plays, so only after a change.
cmp -s ~/homecore/wireplumber-homecore.conf ~/.config/wireplumber/wireplumber.conf.d/50-homecore.conf || { install -D -m 644 ~/homecore/wireplumber-homecore.conf ~/.config/wireplumber/wireplumber.conf.d/50-homecore.conf; systemctl --user restart wireplumber; }
install -D -m 644 ~/homecore/labwc.xml ~/.config/labwc/rc.xml; pkill -HUP -x labwc || true      # reads its settings again
mkdir -p ~/.config/systemd/user; cp ~/homecore/homecore-screen.service ~/homecore/homecore-pointer.service ~/.config/systemd/user/
sed "s#=/opt/homecore/extension #=$EXT #" ~/homecore/homecore-ui.service > ~/.config/systemd/user/homecore-ui.service
grep -q "=$EXT " ~/.config/systemd/user/homecore-ui.service
sudo systemctl daemon-reload; systemctl --user daemon-reload
sudo systemctl enable -q homecore-api homecore-dns homecore-dns-switch.path homecore-repair.path; sudo systemctl enable -q --now homecore-remote@cec0 homecore-remote@cec1; sudo rm -f /run/homecore/repair; sudo systemctl restart homecore-api homecore-dns homecore-dns-switch.path homecore-repair.path; sudo systemctl enable -q homecore-bluetooth-remote homecore-mac homecore-whatsapp homecore-wechat homecore-dictation homecore-power homecore-silk.socket; sudo systemctl restart homecore-bluetooth-remote homecore-mac homecore-whatsapp homecore-wechat-net homecore-wechat homecore-dictation homecore-power homecore-silk.socket
systemctl --user enable -q homecore-ui homecore-screen homecore-pointer; systemctl --user restart homecore-screen; systemctl --user restart homecore-ui      # homecore-pointer starts and stops with the screen
curl -sf --retry 20 --retry-delay 1 --retry-connrefused http://127.0.0.1:8000/api/state; echo
systemctl is-active homecore-api homecore-dns homecore-dns-switch.path homecore-repair.path homecore-bluetooth-remote homecore-mac homecore-whatsapp homecore-wechat homecore-dictation homecore-power homecore-silk.socket; systemctl --user is-active homecore-ui homecore-screen'
