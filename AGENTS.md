# Pi for TV (HomeCore): notes for coding agents

Pi for TV turns a Raspberry Pi 4 into a family TV box. The software is called HomeCore, and PiTV is its television interface. It is a custom build: not Kodi, Android TV or a fork of another project, only HomeCore's own code on a stock Raspberry Pi OS. The Pi runs a small backend and shows a web interface in fullscreen Chromium. Streaming services run in the same browser, and an extension draws a TV screen over each service's own page so that a remote is enough.

Read `README.md` for what it does, `docs/INSTALL.md` for the install and `docs/MODULE_GUIDE.md` before you change code.

| Module | Purpose | Status |
|---|---|---|
| PiTV | TV home screen, streaming apps, local media | Built |
| Family Voice | A child at the TV exchanges voice messages with family chat groups | Built, needs outside programs |
| Focus | Focus sessions, tasks, habits | Built |
| Network | Ad and tracker filtering, proxy route, network status | Built |
| Family Dashboard | What the home screen shows together | Built |
| System Management | Health, backups, repair | Built |
| Smart Home | Rooms, devices, scenes | Not built |

## Installing it for somebody

1. Ask the person for what only they can do: put Raspberry Pi OS on the card, plug in cables, press buttons on the remote, type passwords and sign in to services.
2. Write the SSH name of their Pi into `system/local.env` (copy `system/local.env.example`). That file is never committed. Ask which country they are in: where the streaming services need a proxy, as in mainland China, follow "Your country" in `docs/INSTALL.md`, and elsewhere change the four places it lists.
3. Run `system/install.sh` from their computer. It installs Debian packages, sets up the desktop and runs `system/deploy.sh`.
4. Check: `ssh <pi> 'curl -s localhost:8000/api/system; systemctl is-active homecore-api; systemctl --user is-active homecore-ui'`.
5. Say plainly what you tested, what you only installed, and what is left for the person.

Do the work over SSH yourself. Ask before anything that cannot be undone.

## Rules

- **Never erase or overwrite a disk or SD card, and never change the boot configuration, without the person's explicit yes.** Test a boot change through tryboot, never straight in `config.txt`: write `/boot/firmware/tryboot.txt` and run `sudo reboot '0 tryboot'`. `system/pitv-tryboot-guard.sh` with its service goes back to the old configuration after 5 minutes unless `/run/pitv-tryboot-ok` exists. The install scripts do not install the guard: copy it to `/usr/local/sbin/pitv-tryboot-guard` and enable the service first.
- Never report a feature as working until it was tested. Installing a dependency does not complete a feature. Say what was not tested.
- Never show invented data as real. Sample data is labelled on the screen. A part that is not connected says so.
- Do not bypass DRM, spoof device certification or overstate the playback resolution. The limits are in `docs/STREAMING_COMPATIBILITY.md`.
- Do not claim that DNS filtering removes the video ads of YouTube or Netflix. They come from the same addresses as the films.
- No passwords, keys or tokens in code, documents or command lines. What belongs to one home (the Pi's SSH name, a proxy host) goes into `system/local.env`. Family pictures are never committed.
- Chat apps: only accounts made for the TV, never somebody's personal account. Programs that are not from Debian or Raspberry Pi run only in a box: their own service, no network, an empty root folder. Never start them from HomeCore itself or as the user of the screen. See "Outside programs" in `docs/ARCHITECTURE.md`.
- Focus never collects keystrokes, document contents, messages or browsing details.
- The gate in `apps/api/devices.py` gives a stranger on the home network only the phone page and the pairing call. Never weaken it, and never open port 8000 to the internet.
- On the Pi use Debian packages, not pip.

## Rules for the screens

- One Python file and one TV file per module.
- Never use `backdrop-filter`: the Pi then draws about 20 pictures a second. Glass comes from `ui/glass.js`.
- Every tab, line and button has a sign: `ui/signs.js` for HomeCore's page, the same drawings in `extension/player.css` for the streaming screens. No new button with words only.
- Never find a service's button or track by an English word. Accounts can be in any language. Use ids, element names, marks or the player's own object.
- Scripts that run in a page's own world are wrapped in `(() => { … })()`. A top-level `function open` replaces `window.open`.
- To play something silently in a test, mute the tab, never a service's video element or player. Netflix remembers a muted player, and the next film is silent.
- Somebody may be watching. Before a deploy, a restart of `homecore-ui` or a test that opens a tab on the TV, check what plays: `grep -h state /proc/asound/card*/pcm*p/sub*/status` says `RUNNING` while sound plays (`pactl` does not see the browser's sound).
- A test Chromium on the Pi needs `--password-store=basic`, or a keyring window asks for a password on the TV.

## Running and testing

- Try it on a computer: `python dev.py 8101` in `apps/api`, then open `http://localhost:8101/?sample`.
- Backend tests: `pytest apps/api` (needs fastapi, httpx, pytest, segno and python-dateutil; with pillow and cryptography nothing is skipped).
- Streaming screens without accounts: `node tests/netflix-screen.mjs`, `tests/primevideo-screen.mjs`, `tests/disneyplus-screen.mjs`, `tests/extension-plumbing.mjs`. `tests/appletv.mjs` and `tests/music.mjs` use the live sites as a guest.
- Install or update a Pi: `system/deploy.sh`. It copies the code to `/opt/homecore` and restarts the services, also the screen.

## Folders

`apps/api/` backend, `apps/tv-ui/ui/` TV interface and phone page, `apps/tv-ui/extension/` the browser extension with the streaming screens, `system/` what is installed on the Pi and the scripts that do it, `tests/` scripts that drive the screens, `parked/` postponed work, `docs/` documents.
