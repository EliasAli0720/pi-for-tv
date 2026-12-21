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
git clone https://github.com/EliasAli0720/homecore-tv.git
cd homecore-tv
cp system/local.env.example system/local.env
```

`system/local.env` holds what belongs to your home. Git never commits it.

| Line | Meaning |
|---|---|
| `PI=pi@homecore.local` | How you reach the Pi with SSH: `user@host`, or a name from your `~/.ssh/config` |
| `PROXY_HOST=proxy.local` | Optional. The name of a computer at home whose HTTP proxy the TV uses, see "A proxy" below |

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

The filter asks the two DNS services named under `[static]` in `system/ads/dnscrypt-proxy.toml`. They were chosen for the network HomeCore was built in. Replace them with services near you. [dnscrypt.info/public-servers](https://dnscrypt.info/public-servers) lists them with their stamps.

### A proxy

Where some services only work through an HTTP proxy, the TV can use one that runs on another computer at home.

1. In `system/local.env` set `PROXY_HOST=` to that computer's name, for example `PROXY_HOST=mymac.local`. After the next `system/deploy.sh` a small service keeps its address known on the Pi, also when the router gives it a new one.
2. In `system/50-pitv-proxy` fill in the name of your Wi-Fi and the proxy's address and port. Copy it to the Pi and install it: `scp system/50-pitv-proxy <pi>:` and `ssh <pi> sudo install -m 755 50-pitv-proxy /etc/NetworkManager/dispatcher.d/`.
3. Restart the Pi. While it is on that Wi-Fi, the TV browser uses the proxy. The Network tab shows whether the route works.

### AirDrop from a Mac

```sh
system/airdrop-to-tv.sh install
```

From then on, pictures, music and videos that somebody AirDrops to the Mac also go to the Pi's media folders. macOS asks once whether "HomeCore AirDrop" may read Downloads. `system/airdrop-to-tv.sh uninstall` takes it away.

### Your family pictures

The home screen can show your own pictures behind the text, and Family Voice shows faces instead of names. The pictures are prepared on a Mac (the script finds faces with Apple's Vision framework):

1. Put pictures into `~/Desktop/pitv photo`.
2. `python3 apps/tv-ui/make-family.py` (needs numpy and Pillow).
3. `system/deploy.sh`.

They are written to `apps/tv-ui/ui/img/family` and `faces`, which Git ignores. A picture for a circle of Family Voice is a square file of 640 pixels, `apps/tv-ui/ui/img/circles/<name>.jpg`.

## 6. Update and remove

Update: `git pull`, then `system/deploy.sh`.

Remove: on the Pi stop and disable the services (`systemctl list-unit-files 'homecore*'` shows them, also with `--user`), delete `/opt/homecore`, the service files in `/etc/systemd/system` and `~/.config/systemd/user`, and `/etc/chromium/policies/managed/homecore.json`. Your media stays in `/srv/homecore`, the database in `/var/lib/homecore`.

## 7. When something does not work

| What you see | What to check |
|---|---|
| The TV stays black | The TV may not show the mode the Pi chose. `~/.config/kanshi/config` on the Pi sets 1080p at 60 Hz. Try the Pi's other HDMI port |
| The desktop shows, not HomeCore | `systemctl --user status homecore-ui` on the Pi. It waits for the backend: `systemctl status homecore-api` |
| No sound | Sound goes to the HDMI port with the cable. A port that was never used starts quiet: `wpctl set-volume @DEFAULT_AUDIO_SINK@ 0.7` |
| The TV's remote does nothing | HDMI-CEC is off in the TV's settings, or the TV does not pass arrows on. `systemctl status homecore-remote@cec0 homecore-remote@cec1` |
| A film does not start, the service says the browser is not supported | Widevine is missing: `dpkg -l libwidevinecdm0` |
| A window asks for a keyring password | A Chromium was started without `--password-store=basic`. HomeCore's own browser has it |
| A streaming app shows the service's website instead of the TV screen | The service changed its site. The tests in `tests/` show which part broke |

Logs: `journalctl -u homecore-api`, and for the screen `journalctl --user -u homecore-ui`.
