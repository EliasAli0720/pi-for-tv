# Pi for TV

Pi for TV turns a Raspberry Pi 4 into a TV box for a family. You plug the Pi into the TV, and the TV shows one home screen that works with a normal remote: Netflix, YouTube, Disney+, Prime Video, Apple TV and Apple Music, your own films and photos, voice messages between a child and the grandparents, a timer for TV time, and an ad filter for the home.

The software itself is called **HomeCore**. That is the name on the TV, in the commands and in the files. Pi for TV, or PiTV, is HomeCore on a Raspberry Pi behind your television.

**It is a custom build.** HomeCore was written from scratch for this. It is not Kodi, LibreELEC or Android TV, not a skin or add-on for one of them, and not a fork of another project. Under it there is only a stock Raspberry Pi OS with its Chromium browser and a few Debian packages. Everything you see on the TV is HomeCore's own code in this repository: the home screen, the streaming screens, the player bar, the keyboard on the screen and the page for phones.

It was built for one family's living room and is shared as it is. It is not a product with support. It works in any country, also in mainland China, see "In any country" below. Read "Good to know" before you start.

## Features

**Home screen**

- Six tabs: Home, Entertainment, HomeCore, Focus, Network and Settings.
- Arrows, OK and Back are enough for everything. Every tab, line and button has a sign, so a child who cannot read yet finds the way.
- Tiles for the apps. You choose their order and which ones show.
- Weather next to the clock, for the place you choose.
- The family calendar, from a calendar link.
- How many sleeps until a festival or a birthday.
- Continue watching, across the streaming apps and your own films, with the picture of each title and how far it was watched.
- The app you left last stays ready: its tile brings it back in a moment, as you left it.
- A shelf of pictures for the children: one press starts their favourite.
- Photos while nobody uses the TV.
- One search for all apps and your own media, by letters or by voice.
- Evening light: from 21:00 to 6:00 a darker picture and quieter sounds.
- Family mode hides Focus and Network.

**Streaming**

- Netflix, Apple TV, Prime Video and Disney+ each get a TV screen that HomeCore draws over the service's website: profiles, rows, a page for each title with seasons and episodes, and search.
- One player bar with the same buttons in all four: pause, 10 seconds back and forward, start over, next episode, episodes, audio, subtitles, speed. It shows the resolution that really arrives.
- Your languages for sound and subtitles, chosen once for all four. Skipping intros, as a setting.
- YouTube in its own TV layout, up to 1080p.
- Apple Music with a TV screen of its own, and a small player on the home screen. Spotify with its web player.
- A keyboard on the screen for signing in. You use your own accounts, and HomeCore keeps no passwords.

**Ad filtering**

- In the TV browser: requests to 90,634 ad and tracker addresses are stopped on the websites the TV opens.
- For the whole home: the same list as a DNS filter on the Pi. A phone or computer that you set to use the Pi as its DNS gets it too. Its lookups leave the home encrypted.
- One switch on the TV (Network, Ad filtering), to turn it off if a website does not work.
- It counts what was stopped today, on the TV and at home.
- No list of visited addresses is kept, only the number per day.
- On YouTube, Skip is pressed as soon as the button appears.
- The list is made from EasyList and EasyPrivacy, and `system/make-adlist.py` makes it again.
- Its limit: ads inside the videos of YouTube and Netflix stay. They come from the same addresses as the videos.

**Your own media**

- Films, music, photos and family videos from a folder on the Pi. A film continues where you stopped. Films show a cover: a picture next to the file with the same name, or one out of the film.
- Photos of this day in other years show up by themselves.
- AirDrop to a Mac at home can pass pictures, music and videos on to the TV.

**Family Voice**

- A child holds the microphone button and talks. The message goes to a family chat group in WeChat or WhatsApp, and the answers play on the TV.
- The pages have faces, bubbles and signs, no text.
- Pictures sent to the group show up in the TV's photos.
- The TV is a member of the group with an account of its own.

**Phones**

- Scan a code on the TV, and your phone gets a page from the Pi, in the home network only.
- Send photos and videos to the TV, pictures for the circles of your contacts, type words for the TV, add tasks, set TV time.

**TV time**

- A timer ("30 more minutes") and a time for each day.
- When it runs out, the streaming app or your own film closes and the TV says why.
- A parents' code of four arrows, if you want one, so that only you give more time. A paired phone can take it away if you forget it.
- Bedtime turns the TV off after some minutes (with the Samsung remote set up).

**Focus**

- Focus sessions with breaks, tasks, and habits with their streaks.

**Network and system**

- The Network tab measures the connection and says in one sentence what works and what to do. It has a speed test and a list of outages.
- A daily backup of the database. With the helper on a Mac, a copy of everything that only the Pi has goes there once a day.
- A watchdog that restarts a screen that stopped answering, and a page in Settings with the Pi's temperature, memory and storage, where you can restart the screen or the Pi.

Not every feature was tried on a real TV yet, see "Good to know".

## Good to know

- **Picture quality is limited, and HomeCore does not get around that.** The streaming services decide what a browser on a Raspberry Pi gets. Measured: Netflix 540p to 720p, Apple TV 486p, Disney+ 480p. Prime Video was not measured. The reason is copy protection: the Pi has no HDCP. HomeCore bypasses no DRM and fakes no device. The resolution is shown in the player. The measurements and sources are in [docs/STREAMING_COMPATIBILITY.md](docs/STREAMING_COMPATIBILITY.md). For HD or 4K you need a certified streaming box.
- **The streaming screens are built on the services' websites.** When a service changes its site, a screen can break until somebody fixes it. Then the service's own page shows instead.
- **It was installed and used on one Pi.** The first-time install script was written from that Pi and has not been run on a fresh card yet. Expect to fix small things, or let a coding agent do it (see below).
- **Family Voice uses unofficial programs** for WeChat (`wx`) and WhatsApp (`wacli`). They sign in like the desktop apps do. That is against the terms of both services, and an account can be blocked. Use an account made only for the TV, never your own. They run locked in, without network, see "Outside programs" in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- **Keep it inside your home network.** The backend listens on port 8000 for the phone page. A stranger in your Wi-Fi gets only that page and the pairing call. Do not open the port to the internet.
- **The ad filter does not remove the video ads of YouTube or Netflix.** Those come from the same addresses as the films.
- **Built and tested on a computer or on the Pi, but not yet seen on a real TV:** the quick menu, the app that stays ready, covers of own films, the parents' code, evening light, the watchdog, the phone page with a real phone, pictures from the family groups, voice commands from the home screen, the children's shelf, photos while nobody uses the TV, TV time closing an app, Prime Video with an account, playback in Spotify, and a few buttons of the player bar (start over, next episode, episodes, skip intro).
- Not built: smart home, ESP32 devices.

## The remote

There is no mouse and no keyboard on the sofa. Everything works with six buttons, and there are three ways to press them.

| Way | What you do | What works |
|---|---|---|
| **The TV's own remote** | Nothing to pair. Switch on HDMI-CEC in the TV's settings (Samsung: Anynet+, LG: Simplink, Sony: Bravia Sync). The TV then passes its remote's buttons to the Pi over the HDMI cable | Arrows, OK and Back, with a Samsung TV. Other TVs may pass more or fewer buttons. The Home button stays with the TV, so hold Back for a second to return to HomeCore from an app |
| **A Samsung Smart Remote paired with the Pi** | Pair the remote with the Pi over Bluetooth instead of with the TV, see [docs/INSTALL.md](docs/INSTALL.md#samsung-smart-remote-over-bluetooth) | All of the above, and Home, Play/Pause, the TV's volume, and the **microphone**: hold its button to search by voice or to record a voice message. The TV's own menus keep working with the same remote |
| **Anything that types like a keyboard** | Plug in or pair a keyboard, or a remote that acts as one | The screens listen to normal keys: the arrow keys, Enter for OK, Escape for Back, Home, and the media keys. The tests press exactly these keys. No particular USB remote was tried |

| Button | What it does |
|---|---|
| Arrows | Move. Holding one keeps moving |
| OK | Open, choose, play or pause |
| Back | One step back. In a streaming app, holding it for a second returns to HomeCore |
| Home | Back to HomeCore's home screen from anywhere |
| Play/Pause | Pauses and continues music and films. Held, it opens the quick menu over any app: TV timer, bedtime, sounds of the remote, Home |
| Microphone (Samsung remote) | Hold and talk: a search in a streaming app, a voice message on a family circle's page |

To type, a keyboard comes up on the screen wherever a service asks for an email, a password or a search. A paired phone can type for the TV too. Volume and power stay with the TV.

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
| A TV with HDMI | 1080p at 60 Hz. With HDMI-CEC switched on, the TV's own remote controls HomeCore, see "The remote" |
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

A custom build on a stock system. Underneath: Raspberry Pi OS (64-bit, with desktop), its Chromium with Widevine, and Debian packages such as FastAPI, SQLite, ffmpeg and dnscrypt-proxy. No media center, no Android, no Docker. On top of that, all of this is HomeCore's own code:

- `apps/api/`: the backend. FastAPI and SQLite, one Python file per module, one process.
- `apps/tv-ui/ui/`: the TV interface and the phone page. Plain JavaScript, no build step.
- `apps/tv-ui/extension/`: the browser extension with the streaming screens and the ad filter.
- `system/`: the services that run on the Pi and the scripts that install them.
- `tests/`: scripts that drive the screens, most of them without an account.

Only three optional parts use programs from others, and each runs locked in without network: `wx` for WeChat, `wacli` for WhatsApp and the speech engine sherpa-onnx for voice search.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the parts fit together, [docs/MODULE_GUIDE.md](docs/MODULE_GUIDE.md) is what to read before changing code, [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) has the rules for the screens, and [docs/API_SPECIFICATION.md](docs/API_SPECIFICATION.md) the backend's calls. [AGENTS.md](AGENTS.md) has the rules for coding agents.

## Licence

MIT, see [LICENSE](LICENSE). [NOTICE.md](NOTICE.md) lists what comes from others and keeps its own terms: the font Mona Sans, the NASA photographs behind the tabs, the ad lists made from EasyList and EasyPrivacy, and the logos of the services, which are trademarks of their owners.

HomeCore is not affiliated with Netflix, Google, Apple, Amazon, Disney, Spotify, Samsung, Tencent, Meta or Raspberry Pi.
