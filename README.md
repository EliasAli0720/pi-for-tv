# Pi for TV

Pi for TV turns a Raspberry Pi 4 into a TV box for a family. You plug the Pi into the TV, and the TV shows one home screen that works with a normal remote: Netflix, YouTube, Disney+, Prime Video, Apple TV and Apple Music, your own films and photos, voice messages between a child and the grandparents, a timer for TV time, and an ad filter for the home.

The software itself is called **HomeCore**. That is the name on the TV, in the commands and in the files. Pi for TV, or PiTV, is HomeCore on a Raspberry Pi behind your television.

It was built for one family's living room and is shared as it is. It is not a product with support. It works in any country, also in mainland China, see "In any country" below. Read "Good to know" before you start.

## What it does

**A home screen for the remote.** Six tabs: Home, Entertainment, HomeCore, Focus, Network and Settings. Arrows, OK and Back are enough for everything. Every tab, line and button has a sign, so a child who cannot read yet finds the way.

**Streaming with a TV screen instead of a website.**

| Service | What you get |
|---|---|
| Netflix, Apple TV, Prime Video, Disney+ | HomeCore draws its own TV screen over the service's page: profiles, rows, a page for each title with seasons and episodes, search by letters or by voice, and one player bar with the same buttons in all four (pause, jump 10 seconds, start over, next episode, episodes, audio, subtitles, speed) |
| Apple Music | The same idea for music, and a small player on the home screen |
| YouTube | YouTube's own TV layout, which is made for remotes |
| Spotify | Its web player, with the small player on the home screen |

You sign in with your own accounts, on the TV, with a keyboard on the screen. HomeCore keeps no passwords.

**Your own media.** Films, music, photos and family videos from a folder on the Pi. Photos of this day in other years show up by themselves.

**Family Voice.** A child holds the microphone button, talks, and the message goes to a family chat group in WeChat or WhatsApp. The answers play on the TV. The pages have faces and signs, no text. The TV is a member of the group with an account of its own.

**A page for phones.** Scan a code on the TV, and your phone gets a page from the Pi, in the home network only: send photos and videos to the TV, type for the TV, set TV time.

**TV time.** A timer ("30 more minutes") and a time for each day. When it runs out, the streaming app closes and the TV says why.

**Small things on the home screen.** Weather, the family calendar, how many sleeps until a special day, "continue watching", a shelf of pictures for the children, photos while nobody uses the TV.

**Focus.** Focus sessions and breaks, tasks and habits.

**Network.** An ad and tracker filter in the TV browser, and the same list as a DNS filter that other devices at home can use. The Network tab says in plain words what works and what does not.

**It looks after itself.** A daily backup of its database, a watchdog that restarts a stuck screen, and a page in Settings that shows the Pi's health.

## Good to know

- **Picture quality is limited, and HomeCore does not get around that.** The streaming services decide what a browser on a Raspberry Pi gets. Measured: Netflix 540p to 720p, Apple TV 486p, Disney+ 480p. Prime Video was not measured. The reason is copy protection: the Pi has no HDCP. HomeCore bypasses no DRM and fakes no device. The resolution is shown in the player. The measurements and sources are in [docs/STREAMING_COMPATIBILITY.md](docs/STREAMING_COMPATIBILITY.md). For HD or 4K you need a certified streaming box.
- **The streaming screens are built on the services' websites.** When a service changes its site, a screen can break until somebody fixes it. Then the service's own page shows instead.
- **It was installed and used on one Pi.** The first-time install script was written from that Pi and has not been run on a fresh card yet. Expect to fix small things, or let a coding agent do it (see below).
- **Family Voice uses unofficial programs** for WeChat (`wx`) and WhatsApp (`wacli`). They sign in like the desktop apps do. That is against the terms of both services, and an account can be blocked. Use an account made only for the TV, never your own. They run locked in, without network, see "Outside programs" in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- **Keep it inside your home network.** The backend listens on port 8000 for the phone page. A stranger in your Wi-Fi gets only that page and the pairing call. Do not open the port to the internet.
- **The ad filter does not remove the video ads of YouTube or Netflix.** Those come from the same addresses as the films.
- Not built: smart home, ESP32 devices.

## In any country, also in mainland China

HomeCore works wherever you live. It was built on a home network in mainland China, where YouTube, Netflix, Disney+, Prime Video, Apple TV and Spotify load only through a proxy. That setup is the one in daily use.

**Where the services load directly** (most countries): install as described above and leave `PROXY_HOST` empty. A few addresses were chosen for China, the DNS services of the ad filter above all. "In other countries" in [docs/INSTALL.md](docs/INSTALL.md#6-your-country) lists the four places. This path is covered by the tests, but was not tried on a real Pi yet.

**In mainland China:** the Pi runs no VPN itself. It uses the HTTP proxy of another computer at home.

1. On a computer at home that stays on, run your proxy program (ClashX, Clash Verge, v2rayN or another, with your own subscription) and allow connections from the home network ("Allow LAN").
2. Write that computer's name into `system/local.env` as `PROXY_HOST=`, and run `system/deploy.sh`.
3. Put the name of your Wi-Fi and the proxy's address into `system/50-pitv-proxy`, install it on the Pi and restart the Pi.
4. In the proxy program, send the streaming services through your fastest server. 1080p needs about 5 Mbit/s, and the Network tab on the TV measures it.

Apple Music, WeChat and the Pi's updates go directly. When the other computer sleeps or the proxy program is closed, the Network tab says so in one sentence. The commands, the list of domains and the details are in ["In mainland China"](docs/INSTALL.md#6-your-country) of the install guide. Whether you may use such a proxy depends on the rules where you live.

## What you need

| | |
|---|---|
| Raspberry Pi 4 Model B | Used with 8 GB. 4 GB is probably enough, but was not tried |
| Cooling | A small fan. Without one the Pi reached 83 °C under load, with one 58 °C |
| microSD card | 32 GB or more, a good brand, or a USB SSD |
| Power supply and micro-HDMI cable | The official 5 V 3 A supply. The TV on either HDMI port |
| A TV with HDMI | 1080p at 60 Hz. With HDMI-CEC switched on (Samsung calls it Anynet+), the TV's own remote controls HomeCore |
| A computer for the install | macOS or Linux with `ssh`, `rsync` and `git`. Windows with WSL should work, but was not tried |
| Your home network | Wi-Fi or cable. In mainland China also a computer at home that runs your proxy program, see "In any country" |
| Optional: a Samsung Smart Remote | Paired with the Pi over Bluetooth it also gives the microphone for voice search and voice messages |

## Install

1. **Put Raspberry Pi OS on the card.** Use [Raspberry Pi Imager](https://www.raspberrypi.com/software/) and choose "Raspberry Pi OS (64-bit)", the one with the desktop, based on Debian 13. In the Imager's settings give the Pi a name and a user, your Wi-Fi, and switch on SSH with your public key. Start the Pi and connect it to the TV.

2. **Get HomeCore on your computer.**

   ```sh
   git clone https://github.com/EliasAli0720/pi-for-tv.git
   cd pi-for-tv
   cp system/local.env.example system/local.env
   ```

   Open `system/local.env` and set `PI=` to how you reach the Pi, for example `PI=pi@raspberrypi.local`. Check it: `ssh pi@raspberrypi.local hostname`.

3. **Install.**

   ```sh
   system/install.sh
   ```

   It installs the packages HomeCore needs from Debian, makes the desktop start by itself, copies HomeCore to the Pi and starts it. It takes about ten minutes.

4. **Restart the Pi once**: `ssh pi@raspberrypi.local sudo reboot`. The TV shows HomeCore. Open a streaming app and sign in with the remote.

Later, to update: `git pull`, then `system/deploy.sh`. It restarts the screen, so do it when nobody is watching.

The details, the optional parts (Samsung remote, Family Voice, voice search, ad filter for the whole home, AirDrop from a Mac, your family pictures), the setup for your country and what to do when something does not work are in [docs/INSTALL.md](docs/INSTALL.md).

### Try it without a Pi

```sh
cd apps/api
pip install fastapi uvicorn websockets segno python-dateutil pillow
python dev.py 8101
```

Open `http://localhost:8101/?sample` in Chrome. The arrow keys are the remote, Enter is OK, Escape is Back. `?sample` fills the screens with sample data, which is labelled as such.

## Let Claude or Codex install it

If you use a coding agent such as Claude Code or Codex, clone this repository, start the agent in its folder and paste this. Fill in the lines at the top first.

```text
Install Pi for TV (HomeCore, this repository) on my Raspberry Pi 4 and get it running on my TV.

My setup:
- Raspberry Pi OS (64-bit, with desktop) is already on the Pi's card: yes / no
- How to reach the Pi with ssh (user@host): 
- My TV's brand, and the remote I want to use (the TV's own remote, or a Samsung Smart Remote paired with the Pi): 
- My country, and whether Netflix and YouTube load directly there or need a proxy (if a proxy: the computer at home that runs it, and its port): 
- Optional parts I want (ad filter for the whole home, Family Voice with WeChat or WhatsApp, voice search, my family pictures): 

Read README.md, docs/INSTALL.md (also "Your country") and AGENTS.md first. Then install step by step and check each step before the next one.

Rules:
- Do the work yourself over ssh. Ask me only for things I must do with my hands (putting the system on the card, cables, buttons on the remote), for passwords and sign-ins, and before anything that cannot be undone.
- Never erase or overwrite a disk or card, and never change the Pi's boot configuration, without my explicit yes.
- Never put passwords, keys or tokens into files or commands. I sign in to the streaming services myself on the TV.
- On the Pi use Debian packages, not pip. Programs that are not from Debian or Raspberry Pi run only in their boxes, as AGENTS.md says.
- If a step fails, show me the error and what you think the cause is before you try something else.
- At the end tell me plainly what works and was tested, what was installed but not tested, and what I still have to do.
```

## How it is built

- `apps/api/`: the backend. FastAPI and SQLite, one Python file per module, one process.
- `apps/tv-ui/ui/`: the TV interface and the phone page. Plain JavaScript, no build step.
- `apps/tv-ui/extension/`: the browser extension with the streaming screens and the ad filter.
- `system/`: the services that run on the Pi and the scripts that install them.
- `tests/`: scripts that drive the screens, most of them without an account.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the parts fit together, [docs/MODULE_GUIDE.md](docs/MODULE_GUIDE.md) is what to read before changing code, [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) has the rules for the screens, and [docs/API_SPECIFICATION.md](docs/API_SPECIFICATION.md) the backend's calls. [AGENTS.md](AGENTS.md) has the rules for coding agents.

## Licence

MIT, see [LICENSE](LICENSE). [NOTICE.md](NOTICE.md) lists what comes from others and keeps its own terms: the font Mona Sans, the NASA photographs behind the tabs, the ad lists made from EasyList and EasyPrivacy, and the logos of the services, which are trademarks of their owners.

HomeCore is not affiliated with Netflix, Google, Apple, Amazon, Disney, Spotify, Samsung, Tencent, Meta or Raspberry Pi.
