# Module guide

How to add or change a HomeCore module. Each module is one Python file and one TV section file.

## Backend: `apps/api/<name>.py`

Python 3.13, FastAPI 0.115, SQLite. Only packages that exist in Debian 13, because the Pi installs no pip packages.

| In the file | Meaning |
|---|---|
| `router = APIRouter(prefix='/api/<name>')` | Required |
| `def state()` (may be async) | Required. What the screens need, sent after every change and every 10 s. Keep it small. `None` means "not set up" |
| `SCHEMA` | Optional. `CREATE TABLE IF NOT EXISTS ...` |
| `def setup()` | Optional. Runs once after the tables exist |
| `def tick()` | Optional. Runs every second, must be fast |
| `async def run()` | Optional. Long-running background task |

- Enter a new module in `MODULES` in `homecore.py`. Its router, its tables and its `setup`, `tick`, `run` and `state` are taken from there.
- `core.py` has `core.db`, `core.transaction()`, `core.setting()`, `core.save_setting()`, `core.now()`, `core.DATA` and `core.changed()` (call it after every change).
- There is one database connection, used only inside the event loop. Endpoints are `async def`. Slow work goes into `asyncio.to_thread` or a subprocess, without touching the database there.
- `request.scope['device']` is `None` for the TV, or `{'id', 'name', 'role'}` for a paired device. `role` is `home` (lives here) or `family` (a grandparent, voice messages only). `devices.py` decides which paths and state each role gets.
- Errors: `HTTPException(status, 'Short sentence a family member understands')`. The TV shows it in the selected line.
- Tests: `apps/api/test_<name>.py`. Fixtures in `conftest.py`: `api` (the TV, with a clock that moves by `api.wait(minutes)`), `phone`, `family_phone`. Use `api.run(f)` for direct calls.

## TV: `apps/tv-ui/ui/scenes/<name>.js`

Plain JavaScript modules, no build step, no libraries. A section is a function that returns what to show, called again on every change:

```js
import { line, send, state, ui } from '../core.js';
export default () => ({
  photo: 'network',                       // a file in ui/img, only shown if there are no family pictures
  title: 'Movies',                        // optional heading, or:
  figure: ['1 h 20 min', 'focused today'],// optional big number and the text under it
  ring: 0.4,                              // optional ring on the right, 0 to 1
  aside: '<img ...>',                     // optional HTML on the right, escape everything with esc()
  timer: { total_s, elapsed_s, running }, // optional countdown in the figure
  lines: [line('Text', 'Detail shown when selected', () => {/* OK */}, dx => {/* left, right */})],
});
```

- A line may carry more: `{ ...line(…), id: 'watch', sign: 'moon', aside: deck(pictures, words) }`. `id`: the selection stays on it when lines change places. `aside`: what stands on the right while the line is chosen, `deck()` in `core.js` makes it from pictures.
- `ui.show(fn)` opens a sub-screen, `ui.close()` or the Back button closes it. `ui.open('Focus')` changes the tab. `ui.render()` redraws.
- `ui.overlay(handler)` sends every key to `handler(key)` (Back arrives as `Escape`) until `ui.overlay(null)`. Use it for players. A second function is called when the backend sent something, since the page behind is not drawn then.
- `send(method, '/<name>/...', body)` calls the API and throws an Error with the message to show.
- Lists may be long, they scroll by themselves.
- A scene with a tab of its own is entered in `SCENES` in `ui/app.js` and gets its sign in `TABS` in `ui/signs.js`. Every other scene is opened from a line with `ui.show`.

## Phone: `apps/tv-ui/ui/phone/`

The page for phones, at `http://<the Pi's address>:8000/phone/` on the home network (Settings, Phones on the TV shows a code to scan). Backend: `phone.py`, and the gate in `devices.py`, which is all that stands between the home network and the family's data: a stranger gets the page, its font and the pairing call, a paired phone its role's paths, a caller from outside the home nothing.

A part is a file that exports `title`, `wants` (its key in the state: only phones that get this key see the part) and `mount(box)`, which fills its box once and returns `update(state)`. Do not redraw inputs while someone types. Everything from the TV goes onto the page as text, never as HTML. A new part for phones needs its file in `PARTS` in `phone.js`, its path in `devices.PATHS` and its key in `devices.STATE`. Only `POST`, `PUT` and `DELETE` are checked for the page they come from, so a `GET` must never change anything.

## Design rules

Read `docs/DESIGN_SYSTEM.md`. In short: the photo is the colour, text is white, nothing else is decorated. Sentences instead of cards. Only arrows, OK and Back are available on the TV, no typing. Text at least 30 px at 1920 wide (`3rem`). Animate only `transform` and `opacity`.

- Plain words, sentence case. Say what is wrong and what to do. No arrows in text, no capitals for labels, no middle dots.
- **A sign on everything.** `ui/signs.js` has the drawings (24 by 24, lines of one weight, no fill but `class="f"`). Every tab has one (`TABS`), and every line: `app.js` takes `line.sign`, else the first rule of `RULES` that fits the line's words, else the sign of the page or the tab. Give a new kind of line a rule or a `sign`. The streaming screens have the same drawings as masks in `extension/player.css` (`--hc-<name>`): a tab gets `className: tabSign(name)`, a button of a title's page `signs(label)`, a button of the bar its `aria-label`. A secondary button is a sign alone until it is chosen. No new button with words only. See "Signs" in `docs/DESIGN_SYSTEM.md`.
- **Never use `backdrop-filter`.** With it Chromium draws about 20 pictures a second on a Raspberry Pi 4. Glass comes from `ui/glass.js`: an element with the class `glass` gets a canvas that is computed once for each background picture.
- **Never show invented data as real.** Not set up, offline and empty each get their own honest sentence. Invented data only when `sample` is true.

## Run and test on your computer

```
python dev.py 8101          # in apps/api, throwaway database, open http://localhost:8101
pytest apps/api
```

`dev.py` needs fastapi, uvicorn with websockets, and segno. The tests need fastapi, httpx, segno and pytest. With python-dateutil, pillow and cryptography no test is skipped. `http://localhost:8101/?sample` shows invented data and says so on the screen.

The scripts in `tests/` drive a browser. The first lines of each file say how to call it and what it needs.

- `node tests/search-words.mjs`: what a spoken sentence means (`parse()` in `ui/scenes/search.js`). Needs no browser.
- `ssh <your Pi> "sudo python3 - alone" < tests/remote-times.py`: how long a button takes from the Bluetooth remote to HomeCore, with a stand-in remote and the real program. Without `alone` through the television too, which must be on and show HomeCore.
- `node tests/home-screen.mjs`: HomeCore's own page with the remote's keys, on the real backend with a throwaway database: coming back from an app, a restart, Continue, long lists, TV time, the parents' code. About 2 minutes, needs ffmpeg and port 8113.
- `node tests/netflix-screen.mjs`, `node tests/primevideo-screen.mjs`, `node tests/disneyplus-screen.mjs`: one streaming screen each, on a local site shaped like the service's, with sample titles and without an account.
- `node tests/extension-plumbing.mjs`: the wiring between websites and HomeCore in the extension. About 4 minutes, needs openssl and the ports 8000 and 9417.
- These five start Playwright's Chrome for Testing themselves, from the path in `CHROME` at the top of the file. It is the path on a Mac: change it on another system.
- `tests/appletv.mjs` and `tests/music.mjs` run `appletv.js` and `music.js` on the real sites as a guest, in a browser that you start first with a debug port.
- `node tests/keys.mjs <debug port> <url> <screenshot prefix> Down Down Enter shot:name` presses keys on any running copy of HomeCore's page and reports what is selected.

## On the Pi

```
cp system/local.env.example system/local.env    # write PI= into it: how you reach your Pi with ssh. The file is never committed
system/install.sh           # once, for a fresh Raspberry Pi OS (64-bit, with desktop): Debian packages, the desktop, then deploy.sh
system/deploy.sh            # after every change: copies the code to /opt/homecore, restarts the services and the screen, checks that HomeCore answers
```

`docs/INSTALL.md` has the whole install. The scripts in `system/` that reach the Pi read `PI` from `system/local.env`. In the commands below `<pi>` stands for that name. The Pi's user has no fixed name: it is the one `deploy.sh` signs in as, and the services that run as root find it as the owner of `/srv/homecore`. `deploy.sh` copies and installs the files of `system/` by name, so a new service or system file must be entered there.

Somebody may be watching the TV while you work:

- Before a deploy, a restart of `homecore-ui` or a test that opens a tab on the TV, check what plays, as a step of its own, and read the answer before you go on: `ssh <pi> 'grep -h state /proc/asound/card*/pcm*p/sub*/status'` says `RUNNING` while sound plays. `pactl` does not see the browser's sound. It also says `RUNNING` for about half a minute after a key press on the TV: the key sounds keep the sound card open.
- Before a test presses keys on the real TV, check that it is off or that nobody minds: OK on the small player starts music.
- To play something silently in a test, mute the tab (the browser's own mute), never a service's video element or player. Netflix remembers a muted player, and the family's next film is silent. `netflix.js` puts a film back to full sound for that reason (`loud()`).
- A test Chromium on the Pi needs `--password-store=basic`. Without it GNOME Keyring asks on the TV for a password for a new keyring.

Tests for the Pi: `tests/remote.py` presses the remote's buttons where they arrive from the TV and takes pictures (`ssh <pi> "sudo python3 - <prefix> up down ok back shot:name" < tests/remote.py`). `tests/tv-*.mjs` and `tests/youtube-*.mjs` drive the TV's Chromium through its debug port: put `HOMECORE_UI_ARGS=--remote-debugging-port=9222` into a temporary drop-in for `homecore-ui.service`, and remove it afterwards. The port is open on the Pi's `127.0.0.1` only, so forward it to your computer with `ssh -L`.

## The remote's microphone

`system/homecore-bluetooth-remote.py` reads the remote, turns its buttons into normal keys and opens the microphone while the button is held. It tells the backend with `POST /api/voice/remote` (`start`, then `level`) and sends the finished sound to `/api/voice/remote/sound`. The backend passes `start` and `level` to the TV as a `talk` message, `ui/scenes/voice.js` shows the circle and answers with `PUT /api/voice/to`: who the message is for. The commands and the sound format (mSBC, 16 kHz) come from [ngxson/samsung-tv-root](https://github.com/ngxson/samsung-tv-root/blob/HEAD/samsung-remote/REMOTE_PROTO.md). The remote keeps one pairing: the Pi or the TV. Never write to its two firmware channels (`d1ff…`, `9e5d1e47…`).

A press under 1 second (`SHORT`) is not a recording. HomeCore gets `level: null` as soon as the button comes up, and the TV plays what is new (`short()` in `voice.js`), or says "Hold longer" if nothing is. The recording circle appears only after 0.4 seconds (`HELD`), but the sound is recorded from the beginning.

Dictation: while Apple Music or a streaming screen is in front, the extension gets the `talk` messages (its connection to `/api/events` says `hears`, otherwise `deaf`) and asks for a search with `PUT /api/voice/to` without a person. `apps/api/dictation.py` turns the sound into text on the Pi, and the TV gets `{"talk": {"text"}}` or `{"talk": {"problem"}}`. The engine and its model are in `/opt/homecore/dictation`, installed by `system/dictation.sh`, and run in their own box without network, `system/homecore-dictation.py`. Loading takes 4 to 5 seconds, so it starts when the button is pressed (`warm`). The engine can also take a list of expected words (`hotwords_file`). In a test a list of 50 children's songs made it worse at every strength, so there is none. Without the engine and its model it is PocketSphinx from Debian (`pocketsphinx`, `pocketsphinx-en-us`), which often gets words wrong.

## Circles

`CIRCLES` in `apps/api/voice.py` has one line per circle that is on the home screen from the start, with the app that family uses. The three in the code are examples: put your own there. More circles are added on the TV in Settings.

The picture of a circle from `CIRCLES` is `apps/tv-ui/ui/img/circles/<name>.jpg`, square, 640 pixels, the people inside the round part. The file has the circle's name in small letters, without apostrophes and with hyphens for spaces: `moms-side.jpg` for "Mom's side". A circle without a picture file of its own shows `img/circles/someone.jpg`, and so does every circle that was added on the TV. The TV shows no names. "Their picture" behind the gear puts another face there, the first one in the list is this original. "Your child's picture" is the one next to the child's own messages in all circles (`me`). The faces to choose from are in `ui/img/faces`.

A family's own pictures are not part of the repository, and the screens work without them: of `ui/img/circles` only `someone.jpg` is there. `apps/tv-ui/make-family.py` makes the pictures behind the text (`ui/img/family`) and the faces (`ui/img/faces`) from a folder of your own pictures, see "Changing the family pictures" in `docs/DESIGN_SYSTEM.md`. A circle's own file is one that you put into `ui/img/circles` yourself. These pictures are private: never commit or upload them.

Over other apps `extension/notice.js` shows the same picture. The extension fetches it and draws it on a canvas, because websites forbid foreign images and must not get the family's pictures.

## WeChat and WhatsApp

The TV is a member of one group per circle, with an account of its own in each app. In WeChat it can also be the chat with one person, the code calls both `group`. The circles of `voice.CIRCLES` are always there, the ones added in Settings are in the table `voice_circles`. A removed one is only hidden (`shown`). `apps/api/chats.py` connects circles to groups, stores what comes in with `voice.save` and sends what waits. One file per circle in `/var/lib/homecore/chats`, readable only by the service, never in the backups.

- `wechat.py` and `whatsapp.py` offer the same: `installed`, `signed_in`, `ready`, `link`, `groups`, `voices`, `fetch`, `photos`, `photo`, `send`. They only talk to their box. `chats.APPS` is the list.
- Connecting: code for the TV's phone if the app is signed out, then the list of groups, then done. A group shows up after somebody wrote there. Only what comes to the chosen group after that moment reaches the TV: voice messages, and pictures (JPEG and PNG), which go to `Photos/Family/<circle>`. Nothing but the child's voice goes to the group.
- Sending tries again by itself. Only if WeChat does not say whether a message arrived, it is not sent again, so that nobody gets it twice. The log says so.
- **This is against the rules of both apps, and they can block the account.** So it is an account only for the TV, without a bank card, never one of somebody in the family.

WeChat: `wx` from [agent-wechat](https://github.com/thisnick/agent-wechat), installed by `system/wx.sh`. `system/homecore-wechat.py` runs it in its box, plays its DNS server, passes ports 80 and 443 to `apps/api/door.py` and offers ten commands (`ASK`).

- `homecore-wechat-net.service` makes the empty network of the box. It has the Pi's own address on an interface that leads nowhere, because WeChat may ask the phone to find the computer on the home network while signing in. During that time only, HomeCore listens on port 8050 and passes the phone in.
- Voice messages come in pieces or late: `fetch` in the box waits up to a minute.
- `wx` hands out WAV, and `wechat.py` makes the smaller Ogg from it. It takes the WebM of the remote as it is and makes SILK from both with the `ffmpeg` of the Pi. `ffmpeg` needs `/etc/alternatives` in the box.
- `/var/lib/homecore-wechat` holds the sign-in and messages of the TV's account. Only the box can read it. Whoever has this folder has the account.
- A new group comes as a bare number. `groups` in the box asks WeChat once for its name and its members, a moment later they are there.
- `wx` keeps to the account that signed in first and refuses another one (`account_identity_mismatch`). To change it: sign out, stop `homecore-wechat`, delete `/var/lib/private/homecore-wechat`, start it again.
- WeChat allows one computer at a time. Signing in to WeChat on a computer with the TV's account signs the TV out.
- `test_wechat.py` runs the real box with a pretend `wx`. A new version needs a new test with a real phone.

WhatsApp: [`wacli`](https://wacli.sh) links to a phone with a spare number like WhatsApp Web does. `system/wacli.sh` installs it, `system/homecore-whatsapp.py` is its box. `whatsapp.py` asks the box to start it and to read its database (read only, its documentation allows that).

- WhatsApp ends the link if the spare phone is [unused for over 14 days](https://faq.whatsapp.com/1317564962315842). The TV then says that it is signed out, and OK connects it again.
- `/var/lib/homecore-whatsapp` holds the sign-in and all messages of that number. Only the box can read it, and it is not in the backups.
- If the number gets blocked: `parked/whatsapp-official` has a client for Meta's official way. It was tested only against a stand-in for Meta's servers, never with the real ones.

`door.py` is the only way out for both. If a new version needs another address, the log of `homecore-api` says who wanted to reach what and was refused.

`wechat_bot.py` is Tencent's official way for bots, with one phone per circle. It knows no groups, so no new phone is connected this way. It only keeps a phone working that an older version connected, until its circle gets a group (`follow_bot` in `chats.py`). Only its sound needs `homecore-silk` (`system/silk.sh`). Where no such phone is left, it can be deleted together with `test_wechat_bot.py`, `follow_bot` in `chats.py` and the `silk` files. `parked/wechat-official` has a complete copy.

## Small things for the family

`apps/api/family.py` keeps the special days and bedtime. The TV computes the days itself, because Chromium knows the calendars of the moon. `homecore-bluetooth-remote.py` asks for bedtime every two seconds, because only it can turn the TV off: over HDMI first, and with the power button only if the TV is still on. Notices over other websites come from `extension/background.js` and `notice.js`.

## The remote and the TV

`system/homecore-bluetooth-remote.py` sends the buttons to the TV over the network (port 8002), each press and release as it happens, so holding a button works as Samsung's manual says. The TV decides: its own screens and menus keep a button, and if HomeCore fills the screen the TV hands it to the Pi over HDMI (`homecore-remote@.service`). So do not try to follow which menu is open. All of this was found with one Samsung TV. Other models may differ.

- For HomeCore one press is one step. A TV that keeps a button down says it again over HDMI every few tenths of a second, and the kernel makes a second press of that. So when the TV hands an arrow, OK or Back to the Pi (`handed_over()`), the service lets the button go on the TV at once. A held arrow goes on from the Pi's own keyboard, one step with each report of the remote (about 9 a second) after 450 ms. A button that the TV keeps for a menu is never handed over and stays down as long as the finger.
- The journal gets one line for every 20 buttons: how long they took from the remote to the hand-over, the slowest, and how many the TV said twice. Never which buttons. `apps/api/test_remote_buttons.py` runs the service's `main()` with a stand-in remote and TV.
- The screen repeats a key that stays down 12 times a second after 450 ms (`system/labwc.xml`).
- Home is the exception, because the TV always keeps it. On the Pi's input the service first sends Exit. If the TV hands that to the Pi, HomeCore is in front and gets Home. Otherwise the TV gets it.
- Over HDMI the TV tells what it shows: `0.0.0.0` is its own screen, and the Pi has the address of its input, `3.0.0.0` on HDMI 3. The TV also says the Pi's address for the small preview in Connected Devices.
- Never send `KEY_HDMI`: it goes through all inputs and turns on what is connected to them, a game console for example. A key for one input, such as `KEY_HDMI3`, does nothing. The TV also ignores "show me" over HDMI while it shows its own screen. The only way to HomeCore is Connected Devices, or a TV that starts with its last input.
- When the TV shows something else than the Pi, `pause()` uses Chromium's pause button on the session bus of the user the screen runs as (MPRIS), which covers every page. It does not cover sounds under 5 seconds, so HomeCore's page gets `{"away": true}` too and stops a voice message (`hush` in `voice.js`). A new player on that page with short sounds needs the same.
- If the TV does not answer on the network, the buttons go straight to HomeCore.
- The address of the TV is in `/var/lib/homecore-tv/address`. No program writes it: the installer does (`docs/INSTALL.md`), and again if the router gives the TV another one.
- The TV shows a pop-up for every new connection unless its Access Notification is on "First Time Only" (Settings, General & Privacy, External Device Manager, Device Connection Manager). Set it so. The service keeps one connection open.
- `websockets.sync` hangs with TLS on the Pi (33 of 120 connections in a test). `websockets.asyncio` does not (0 of 120).

## Music behind the home screen

Apple Music and Spotify stay open in their own hidden browser tab. `ui/music.js` draws the bar, `extension/home.js` and `content.js` carry messages, `background.js` finds the tabs, and `music.js` or `spotify.js` controls the page. To add a service: its address in `MUSIC` in `background.js`, and a script, entered in `manifest.json`, that answers `homecore-do` and sends `homecore-state`.

## Home screen and Settings

`scenes/home.js` joins the lines of `tvtime.js`, `weather.js`, `agenda.js`, `watch.js`, `family.js` and `memories.js` (each exports `lines()`, `family.js` exports `summary()`), and puts `face()` of `watch.js` before the circles. Only two or three lines fit above the circles, so a module gives at most one line to Home, and the order decides what is seen without scrolling. `scenes/settings.js` opens `family` of `voice.js`, `settings` of `tvtime.js`, `children` and `streaming` of `watch.js`, `phones` of `phone.js`, `arrange` of `ui/apps.js`, `system` of `repair.js`, and "Home screen", which joins `settings()` of `weather.js`, `agenda.js` and `ambient.js`.

A scene may have `grid: [{ html: '<button>…</button>', ok() }]` and `columns` (4 if missing): pictures in rows, the arrows move in both directions. Its box is `#grid`. `ui.zone()` says where the selection is, `ui.launch({ name, url })` opens a website like an app tile. `play(name)` of `ui/sound.js` plays a sound: `move`, `select`, `back`, `edge`, `listen`, `heard`, `notice`.

## What a streaming screen tells HomeCore

### The app behind HomeCore

`background.js` keeps two pages ready. While an app is on the screen, HomeCore's page loads behind it after 8 seconds (`BEHIND`): the way back is only a change of tabs, about 0.1 s on the Pi. And the app that was left last stays loaded behind HomeCore, muted, for up to three hours (`KEEP`): its tile brings it back as it was, also in about 0.1 s instead of 5 to 12. If it was playing, it goes back to its first page after 5 seconds (`REST`). TV time and the nightly check close it for good, and another app takes its place.

- HomeCore's page finds the name of the waiting app in `document.documentElement.dataset.ready`. `launch()` in `ui/app.js` then says `open` instead of loading the address. An address with more in it (a title, a search) is always loaded.
- **HomeCore's page can be hidden for hours.** Then it hears the news and draws nothing. What must not happen behind an app has to ask `document.hidden`, for example the message that the children's time is over (`scenes/watch.js`).
- Without the page behind it (in the first 8 seconds, or if it did not load) the app's own tab becomes HomeCore, as before.

### The quick menu

`quick.js` opens over every page when Play/Pause is held on the Bluetooth remote, or with F9: the timer of TV time, bedtime, the sounds of the remote, and Home. While it is open the page gets no keys. `sound.js` listens before every screen, so it hands them over (`homecore-quick`). What the menu may change is the list `QUICK` in `background.js`. With a parents' code a running timer cannot be made longer there.

The screens of Netflix, Apple TV, Prime Video and Disney+ are `netflix.js`, `appletv.js`, `primevideo.js` and `disneyplus.js` in `extension/`, each with a stylesheet of the same name. Each draws a TV screen over the service's own page. YouTube has its own version for televisions (`youtube.com/tv`) and opens it only for smart TVs, so `youtube.js` adds "SmartTV; HomeCore" to the browser's name there. All five scripts run in the page's own world. `keys.js` is the keyboard on the screen for signing in, in every frame of Netflix, Apple, Amazon and Disney+. The screens talk to HomeCore through events on `window`, the `detail` is a JSON string. `content.js` passes them to `background.js`, which calls HomeCore.

| Event, from the screen | `detail` | HomeCore |
|---|---|---|
| `homecore-watch` | `{ app, title, detail, picture, url, position_s, duration_s, playing }`. Every 15 s while something plays, and once when it pauses or ends. `title`: the film or the series. `detail`: "Season 2, episode 4" or `''`. `picture`: a wide picture, an https address. `url`: see below | `POST /api/watch/now` |
| `homecore-pin` | `{ app, title, picture, url }`. Puts it on the shelf, or takes it off if it is there | `PUT /api/watch/shelf` |
| `homecore-sleep` | `{ minutes }`, 0 is off. "When this ends" sends `{ minutes: 1 }` at the end, and does not start the next episode | `PUT /api/family/bedtime` |
| `homecore-health` | `{ app, ok, signed_in, reason }`. Once after the screen has drawn its first page, or has given up. `reason`: a sentence for the family, `''` if all is well | `POST /api/watch/health` |

| Event, to the screen | `detail` |
|---|---|
| `homecore-prefs` | `{ audio, subtitles, skip_intro, sounds, shelf, over }`. `audio`: a language such as `en`, or `''` for what the service chooses. `subtitles`: a language, `off`, or `''`. `shelf`: the `url` of every pin, for the name of the pin button. `over`: TV time is over, the timer ran out or the time of today is used up. Sent at the start and after every change. The last one is also in `document.documentElement.dataset.homecorePrefs` |
| `homecore-talk` | `{ start }`, `{ level }`, `{ text }`, `{ problem }`: the microphone, see "The remote's microphone" |
| `homecore-typed` | `{ text, enter }`: words from a phone. A screen searches for them like for spoken words. On a sign-in page `keys.js` puts them into the box that has the focus, never into a password box |

- `url` opens the same thing again. With `#homecore-watch` at its end the screen starts playing at once, where it was left: no other key is needed. For a series it is the address of the series, so that the next episode comes. YouTube has its own `#`, there the address alone is enough.
- An address with `#homecore-search=<words, encoded>` opens the search of the screen with these words.
- The players of Netflix, Apple TV, Prime Video and Disney+ show the same bar on Up or Down, with one stylesheet, `player.css`. It ends with **More**, which opens: Speed, Sleep timer (Off, When this ends, 15, 30, 45, 60, 90 minutes), and "Put on the shelf" or "Take off the shelf".
- If `skip_intro` is true, the screen presses the service's own "Skip intro" and "Skip recap" as soon as they show. It never skips anything else.
- When a title starts, the screen chooses the sound and subtitles of `audio` and `subtitles` if the title has them, once, and leaves later choices of the family alone.
- Never find a button or a track by an English word: an account can be in any language. Use ids, element names, marks, or the player's own object. Disney+: `document.querySelector('disney-web-player').mediaPlayer`, its jumps are in milliseconds, and `setTrack` takes the track object.
- A script in the page's own world is wrapped in `(() => { … })()`. A top-level `function open` would replace `window.open`.
- A film plays in the service's own player, with the browser's own Widevine. A screen may leave video formats out of what the browser offers: the Pi plays H.264 in hardware, and others would stutter. No screen poses as another brand or as a certified device, and none touches the content protection (DRM).
- A title that was started by `#homecore-watch` came from HomeCore: Back in its player returns to HomeCore (the event `homecore-home`), not to the service's own pages.
- An address with `#homecore-check` is the nightly check in a hidden, muted tab: draw the first page from the data, send `homecore-health`, and never start a film, a preview or a sound.
- The tabs at the top open when the selection rests on them for a moment, in every screen. OK is not needed.

## Messages from the backend to the TV

`await core.tell(message, everyone=True)` reaches HomeCore's page and the extension. `{ "typed": { "text", "enter" } }` comes from `phone.py`. The extension sends `beat` on its connection every 15 seconds while the page in front answers, `system.beat()` gets it.

## State for other parts

- `state.watch`: `{ recent: [{ app, title, detail, picture, url, left_s, at }], shelf: [{ id, app, title, picture, url }], today_s, session: { shelf }, prefs: { audio, subtitles, skip_intro }, health: { <app>: { ok, signed_in, reason, at } }, checked }`
- `state.tvtime`: `{ limit: { minutes, scope, used_s, extra_min, free, left_s, over }, timer: { end, left_s, over }, stop, left_s, today_s }`. `stop` is `null`, `'timer'` or `'limit'`: the streaming apps close now, and why. `left_s` is how long until then, `null` without an end. The backend is `apps/api/tvtime.py`, a timer and a time for each day. `ui/scenes/tvtime.js` has `tvtime()`, `stopped(app)` and the lines for Home, `ui/phone/tvtime.js` is the part for phones, and the extension's `background.js` closes the streaming app in front and shows the notices.
- `state.weather`: `null` without a place, else `{ place, now: { temp_c, text, day }, today: { high_c, low_c, text }, tomorrow: { high_c, low_c, text }, updated, problem }`. `GET /api/weather/places?q=` lists `[{ name, region, country, lat, lon }]`, `PUT /api/weather/place` takes one of them.
- `state.agenda`: `null` without a calendar, else `{ events: [{ title, start, end, all_day }], updated, problem }`. `PUT /api/agenda/link` takes `{ url }`, the public address of a shared calendar, `''` removes it.
- `state.memories`: `{ new: { count, since, path }, on_this_day: { years, count, paths } }`, each part `null` if there is nothing. `GET /api/memories/random?n=30` answers paths below `Photos` for `/api/media/file`, pictures the TV can show.
- `state.dashboard` also has `sounds` (true if missing) and `ambient_min` (5 if missing, 0 is off).
