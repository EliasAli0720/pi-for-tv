# Install

HomeCore is installed from your computer over SSH. Nothing is typed on the Pi itself. This page has the steps in detail, the optional parts and what to check when something does not work.

HomeCore has run on one Raspberry Pi 4 so far. `system/install.sh` was written from what that Pi has and its package list was checked there, but it has not been run on a fresh card yet. If a step fails, the cause is most likely a small difference in the system.

## 1. The Pi

- Raspberry Pi 4 Model B with a fan, a good microSD card of 32 GB or more, the official power supply, a micro-HDMI cable.
- With [Raspberry Pi Imager](https://www.raspberrypi.com/software/) write **Raspberry Pi OS (64-bit)** with the desktop, based on Debian 13 ("Trixie"). The desktop version is needed: HomeCore's screen is a fullscreen browser on that desktop.
- In the Imager's settings:
  - a host name, for example `homecore`
  - a user name and a password. The password is only for you. HomeCore never needs it
  - your Wi-Fi and its country
  - SSH switched on, with "public key only" and your key
- Start the Pi with the TV connected. Wait until the desktop shows.
- From your computer: `ssh <user>@<host>.local hostname`. If that answers without asking for a password, the Pi is ready.

The user that the Imager makes may use `sudo` without a password. `install.sh` and `deploy.sh` rely on that.

## 2. Your computer

You need `git`, `ssh` and `rsync` (macOS and Linux have them).

```sh
git clone https://github.com/EliasAli0720/pi-for-tv.git
cd pi-for-tv
cp system/local.env.example system/local.env
```

`system/local.env` holds what belongs to your home. Git never commits it.

| Line | Meaning |
|---|---|
| `PI=pi@homecore.local` | How you reach the Pi with SSH: `user@host`, or a name from your `~/.ssh/config` |
| `PROXY_HOST=proxy.local` | Optional. The name of a computer at home whose HTTP proxy the TV uses, see "Your country" below |

## 3. First install

```sh
system/install.sh
```

What it does on the Pi:

1. Installs packages from Debian and Raspberry Pi: the backend's Python modules (FastAPI, uvicorn and others), Chromium with Widevine, `dnscrypt-proxy` for the ad filter, `ffmpeg`, `v4l-utils` for the remote over HDMI, `grim`, `wlr-randr` and `kanshi` for the screen, and a font for Chinese, Japanese and Korean titles.
2. Masks the two units that the `dnscrypt-proxy` package starts by itself. HomeCore runs its own copy.
3. Makes the system log survive a restart, at most 64 MB.
4. Sets 1080p at 60 Hz for every screen. Many TVs stay black in the 4K 30 Hz mode that the Pi picks by itself.
5. Makes the desktop start signed in, and never blank the screen.
6. Runs `system/deploy.sh`.

What `system/deploy.sh` does, at the first install and at every update:

- copies the backend, the TV interface and the extension to `/opt/homecore`
- installs the service files and starts them
- makes the media folders in `/srv/homecore`: `Movies`, `Music`, `Photos`, `Family videos`
- installs a Chromium policy, so the TV browser never asks to save passwords, to translate, for notifications or for the location. Those bubbles cannot be reached with a remote
- sends the sound to the HDMI port that has the cable
- restarts the screen. Do updates when nobody is watching

Then restart the Pi once: `ssh <pi> sudo reboot`.

## 4. Check that it runs

```sh
ssh <pi> 'systemctl is-active homecore-api homecore-dns; systemctl --user is-active homecore-ui homecore-screen; curl -s localhost:8000/api/system'
```

All four say `active`, and the last line is a small JSON answer with the temperature. The TV shows the home screen.

On the TV:

- Switch on HDMI-CEC in the TV's settings (Samsung: Anynet+, LG: Simplink, Sony: Bravia Sync). Then the TV's own remote moves around in HomeCore.
- Open Settings, then Home screen, and choose your place for the weather.
- Open an app in Entertainment and sign in. A keyboard comes up on the screen.

Copy your own media to the Pi whenever you like, for example `rsync -a ~/Movies/ <pi>:/srv/homecore/Movies/`.

## 5. Optional parts

### Samsung Smart Remote over Bluetooth

A Samsung Smart Remote (it calls itself "Smart Control" over Bluetooth) can be paired with the Pi instead of the TV. Then its microphone works for voice search and voice messages. Its buttons still reach the TV's own menus: HomeCore passes them to the TV over the network, and the TV hands them back over HDMI when HomeCore fills the screen. This was done with one Samsung TV. Other models may differ.

1. Hold Back and Play/Pause on the remote for three seconds, close to the Pi, then on the Pi: `bluetoothctl`, `scan on`, and for the address that shows as Smart Control: `pair`, `trust`, `connect`.
2. Give the TV a fixed address in your router and tell HomeCore: `echo 192.168.1.50 | sudo tee /var/lib/homecore-tv/address`.
3. `sudo systemctl restart homecore-bluetooth-remote`, then press a button on the remote. The TV asks once whether HomeCore may control it. Choose Allow.

The service may only talk to addresses in `192.168.0.0/16`. If your home uses another range, change `IPAddressAllow` in `system/homecore-bluetooth-remote.service`.

### Voice search

```sh
system/dictation.sh
```

Fetches the speech engine sherpa-onnx and an English model (128 MB in all, with fixed checksums) and installs them on the Pi. It runs without network: what you say stays on the Pi. Needs the microphone of the Samsung remote.

### Family Voice

Voice messages between the TV and a chat group. The two programs that do it are not official, see "Good to know" in the README. Use an account made only for the TV.

```sh
system/wx.sh       # WeChat
system/wacli.sh    # WhatsApp
system/silk.sh     # only for WeChat: plays voice messages from older phones
```

Each fetches one release with a fixed checksum and installs it on the Pi, where it runs locked in. Then on the TV: Settings, Family circles. The TV shows a code to scan with the phone that has the TV's account, and lets you choose the group.

### Ad filter for the whole home

`homecore-dns` answers DNS on port 53 and refuses the names of ad and tracker servers. To use it, set the Pi's address as the DNS server on a device, or in your router for everybody. Give the Pi a fixed address first. Start with one device: when the Pi is off, devices that use it have no internet.

The filter asks two DNS services in China. Outside China replace them, see "In other countries" below.

### AirDrop from a Mac

```sh
system/airdrop-to-tv.sh install
```

From then on, pictures, music and videos that somebody AirDrops to the Mac also go to the Pi's media folders. Screenshots stay on the Mac: iPhones and Macs mark them inside the file. A picture whose name begins with "Portrait" or "Contact" is not shown among the photos, the TV offers it as a picture for a circle.

The same helper copies once a day what only the Pi has to `~/Library/Application Support/HomeCore/backups` on the Mac: the database, voice messages, pictures for contacts, and what came from phones and family groups. macOS asks once whether "HomeCore AirDrop" may read Downloads. `system/airdrop-to-tv.sh uninstall` takes it away.

### Your family pictures

The home screen can show your own pictures behind the text, and Family Voice shows faces instead of names. The pictures are prepared on a Mac (the script finds faces with Apple's Vision framework):

1. Put pictures into `~/Desktop/pitv photo`.
2. `python3 apps/tv-ui/make-family.py` (needs numpy and Pillow).
3. `system/deploy.sh`.

They are written to `apps/tv-ui/ui/img/family` and `faces`, which Git ignores. A picture for a circle of Family Voice is a square file of 640 pixels, `apps/tv-ui/ui/img/circles/<name>.jpg`.

## 6. Your country

HomeCore works in any country. It was built on a home network in mainland China. So two things depend on where you live: whether the streaming services need a proxy, and a few addresses that were chosen for China.

### In mainland China, or wherever the services need a proxy

YouTube, Netflix, Disney+, Prime Video, Apple TV and Spotify do not load directly there. The Pi runs no VPN itself. It uses the HTTP proxy of another computer at home, which runs your proxy program with your own subscription. This is the setup HomeCore is used with every day.

1. **The proxy's computer.** A computer at home that stays on, with ClashX, Clash Verge, v2rayN or another program that offers an HTTP proxy. In the program switch on the connections from the home network ("Allow LAN", in ClashX "Allow connect from Lan") and note its HTTP port, often 7890. Check it from the Pi:

   ```sh
   ssh <pi> "curl -s -m 8 -o /dev/null -w '%{http_code}\n' -x http://<computer>.local:7890 http://www.google.com/generate_204"
   ```

   It answers `204`.

2. **Tell HomeCore the computer's name.** Write `PROXY_HOST=<computer>.local` into `system/local.env` and run `system/deploy.sh`. A small service on the Pi (`homecore-mac`) then keeps that computer's address known, also when the router gives it a new one or the Wi-Fi does not pass its name on.

3. **Use the proxy on your Wi-Fi.** In `system/50-pitv-proxy` fill in `SSID` (the name of your Wi-Fi) and `PROXY` (`http://<computer>.local:7890`). Then:

   ```sh
   scp system/50-pitv-proxy <pi>:
   ssh <pi> sudo install -m 755 50-pitv-proxy /etc/NetworkManager/dispatcher.d/
   ssh <pi> sudo reboot
   ```

   While the Pi is on that Wi-Fi, the TV browser and the Pi's programs use the proxy. On any other network they do not. The script watches Wi-Fi only: with a network cable, change `wlan0` in it.

4. **A fast server for video.** Smooth 1080p needs about 5 Mbit/s. In your proxy program, send the streaming services through your fastest server. Their domains:

   ```text
   netflix.com netflix.net nflxext.com nflximg.com nflximg.net nflxso.net nflxvideo.net
   youtube.com youtu.be youtube-nocookie.com googlevideo.com ytimg.com ggpht.com youtubei.googleapis.com
   disneyplus.com disney-plus.net dssott.com bamgrid.com registerdisney.go.com
   primevideo.com amazonvideo.com aiv-cdn.net aiv-delivery.net pv-cdn.net media-amazon.com
   tv.apple.com hls.itunes.apple.com hls-amt.itunes.apple.com np-edge.itunes.apple.com play-edge.itunes.apple.com uts-api.itunes.apple.com
   spotify.com scdn.co spotifycdn.com pscdn.co
   speed.cloudflare.com
   ```

   The last one is HomeCore's own speed test, so it measures the same route: on the TV open Network, then Speed.

5. **What goes directly**, so it is faster and still works while the other computer sleeps: Apple Music (the list `BYPASS` in `50-pitv-proxy`), the update servers of Debian and Raspberry Pi, the addresses at home, and WeChat, whose box never uses the proxy.

Good to know:

- Everything foreign stops when the proxy's computer sleeps. Switch its sleep off.
- The Network tab measures instead of guessing, once a minute: the router, a domestic site, the proxy's port, a foreign site through it. It says the cause in one sentence: "The Mac does not answer", "ClashX is not running", "The VPN does not answer" or "Only domestic sites work". The words name a Mac and ClashX because HomeCore was built with those. With another computer or program they mean yours.
- The services show the catalogue of the country where your route ends.
- The ad filter for the home asks two DNS services in China, AliDNS and DNSPod, so nothing has to be changed for it. They do not give true addresses for foreign sites that are blocked, so a phone that uses the Pi as its DNS still needs its own route for those.
- Whether you may use such a proxy depends on the rules where you live. That is yours to check.

### In other countries

Leave `PROXY_HOST` empty and do not install `system/50-pitv-proxy`: the services load directly. The tests cover this path, but it was not tried on a real Pi yet. Four things were chosen for China:

| What | Where | What to do |
|---|---|---|
| The DNS services of the ad filter for the home | `server_names`, `bootstrap_resolvers`, `netprobe_address` and `[static]` in `system/ads/dnscrypt-proxy.toml` | Put in two services near you. [dnscrypt.info/public-servers](https://dnscrypt.info/public-servers) lists them with their stamps. Do this before a device uses the Pi as its DNS |
| The address of the Apple Music tile | `/cn/` in `apps/tv-ui/ui/apps.js` and in `MUSIC` in `apps/tv-ui/extension/background.js` | Your country's code, such as `/us/`. The music itself already comes from the store of your account |
| The sites the Network tab asks | `DOMESTIC` in `apps/api/network.py` | Optional: a site in your country that answers with status 204. "The internet works" shows as soon as Google answers |
| The cities for the weather | Settings, Home screen on the TV | Nothing in the code: search for your place. The 30 largest cities of China are only listed first |

The Network tab speaks of foreign sites, a VPN and a Mac. Without a proxy, what you see in practice is "The internet works", "No internet" or "No home network".

## 7. Update and remove

Update: `git pull`, then `system/deploy.sh`.

Remove: on the Pi stop and disable the services (`systemctl list-unit-files 'homecore*'` shows them, also with `--user`), delete `/opt/homecore`, the service files in `/etc/systemd/system` and `~/.config/systemd/user`, and `/etc/chromium/policies/managed/homecore.json`. Your media stays in `/srv/homecore`, the database in `/var/lib/homecore`.

## 8. When something does not work

| What you see | What to check |
|---|---|
| The TV stays black | The TV may not show the mode the Pi chose. `~/.config/kanshi/config` on the Pi sets 1080p at 60 Hz. Try the Pi's other HDMI port |
| The desktop shows, not HomeCore | `systemctl --user status homecore-ui` on the Pi. It waits for the backend: `systemctl status homecore-api` |
| No sound | Sound goes to the HDMI port with the cable. A port that was never used starts quiet: `wpctl set-volume @DEFAULT_AUDIO_SINK@ 0.7` |
| The TV's remote does nothing | HDMI-CEC is off in the TV's settings, or the TV does not pass arrows on. `systemctl status homecore-remote@cec0 homecore-remote@cec1`. A keyboard on the Pi works meanwhile: arrow keys, Enter, Escape. "The remote" in the README has the three ways |
| A film does not start, the service says the browser is not supported | Widevine is missing: `dpkg -l libwidevinecdm0` |
| A window asks for a keyring password | A Chromium was started without `--password-store=basic`. HomeCore's own browser has it |
| A streaming app shows the service's website instead of the TV screen | The service changed its site. The tests in `tests/` show which part broke |

Logs: `journalctl -u homecore-api`, and for the screen `journalctl --user -u homecore-ui`.
