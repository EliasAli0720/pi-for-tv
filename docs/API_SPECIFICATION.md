# API specification

One FastAPI process on the Pi (`apps/api/homecore.py`), with one Python file per module in `apps/api/`, see MODULE_GUIDE.md. REST under `/api`, live updates on `/api/events` (WebSocket). The same process serves the TV interface at `/` and the phone page at `/phone/`.

It listens on port 8000 of the home network, for the phone page. The TV calls `http://localhost:8000`, a phone calls `http://<pi>:8000`. It is plain HTTP. Bodies and answers are JSON unless a row says otherwise. Times are seconds since 1970, days are dates like `2026-12-15` in the Pi's time zone.

## Who may call what

`devices.py` is the gate in front of every module (`Gate`), for HTTP and WebSocket. It is all that stands between the home network and the family's data, so never weaken it. `apps/api/test_devices.py` tests it.

| Caller | Gets |
|---|---|
| The TV: a request from the Pi itself under the name `localhost` | Everything |
| Anybody else on the home network | The phone page (`/phone/`), its font (`/fonts/`) and the pairing call (`POST /api/devices/pair`), nothing else (401) |
| A paired phone, role `home` | The same, `/api/state` and `/api/events` with the parts `focus`, `voice`, `weather`, `agenda`, `phone` and `tvtime`, and the calls under `/api/focus`, `/api/phone`, `/api/weather`, `/api/agenda` and `/api/tvtime`. Everything else answers 403, also the TV interface and the media files |
| A paired device, role `family` | The open paths, `/api/state` and `/api/events` with the part `voice` |
| An address outside private networks | Nothing (403) |

- Pairing: the TV shows a code (Settings, Phones), the phone page sends it and gets a token. Browsers keep it in the cookie `homecore`, which scripts and other sites cannot use. A device without cookies sends `Authorization: Bearer <token>`. The Pi keeps only a hash of the token.
- A phone that was removed on the TV gets 401 again, and its open WebSocket is closed. A refused WebSocket is closed with code 1008.
- A request to the open paths may carry 2000 bytes and must say its length, otherwise it gets 413. A path with `..` gets 404 from everybody.
- A website cannot act in the name of the TV or of a paired phone. A WebSocket, and every request that is not `GET` or `HEAD`, gets 403 when it carries an `Origin` that is not HomeCore's own address. The origin of a browser extension passes only on the TV. A request to show HomeCore in a frame of another site gets 403.
- The `Host` header alone never makes a caller the TV, and the service runs with `--no-proxy-headers`, so `X-Forwarded-For` is not read.
- All calls under `/api/voice` are for the TV only for now. They answer 403 to every paired device.

The gate is tested with `pytest` and was checked from a second computer on the home network. Pairing and the phone page are not yet tried with a real phone.

## Calls

Most calls that change something answer with the new state of their module. A few answer with nothing (204) or with what their row names.

### State and system

| Call | Result |
|---|---|
| `GET /api/state` | State of all modules together, one key per module: `system`, `devices`, `dashboard`, `family`, `focus`, `media`, `voice`, `chats`, `network`, `ads`, `watch`, `tvtime`, `weather`, `agenda`, `memories`, `phone`. `null` means not set up |
| `WS /api/events` | The same after every change and every 10 seconds. The TV also gets short messages that are not state: `talk` (the remote's microphone), `away` and `typed` (words from a phone). The TV's extension sends the text `beat` every 15 seconds while the page in front answers, for the watchdog in `system.py`, and `deaf` or `hears` to say whether that page takes spoken words |
| `GET /api/system` | Temperature, memory, free storage, uptime, the last restart (`repair`) and whether the watchdog gave up (`gave_up`) |
| `POST /api/system/restart` `{what}` | `screen` or `pi`. The backend only writes the wish to `/run/homecore/repair`; `homecore-repair.path` and a root one-shot do it. 503 where that folder is missing, as on a development computer |

### Phones

| Call | Result |
|---|---|
| `POST /api/devices/code` `{role}` | The code the TV shows: `{code, expires, url, qr}`. Six digits, valid for five minutes, one device and five tries. `role` is `home` or `family`; the TV's page asks for `home` |
| `POST /api/devices/pair` `{code, name}` | Sent by the phone page: `{token}` and the cookie. 403 for a wrong code, 410 when no code is valid |
| `DELETE /api/devices/{id}` | Removes a paired device |
| `GET`, `PUT /api/phone/upload?name=` | A photo or video from a paired phone, into `Photos/Phone` or `Family videos/Phone`. The body of `PUT` is the file, the answer `{folder, name}`. `GET` (with `size`) asks first whether name and size are accepted. At most 4 GB a file, and 2 GB of the card stay free. HEIC becomes JPEG |
| `GET`, `PUT /api/phone/upload?name=&contact=true` | The same for a picture of a contact, into the folder `Contacts`. It is no photo of the family's: only the choice of a circle's picture offers it |
| `GET /api/voice/contacts` | The pictures sent for contacts, the newest first, as names for `PUT /api/voice/picture`. Each is served as `/img/faces/<name>.jpg`, 440 by 440. Only the TV |
| `POST /api/phone/type` `{text, enter?}` | Words from a paired phone for the search or the text box open on the TV: `{reached}`. Passed on, kept nowhere. The keyboard on the TV (`extension/keys.js`) never puts them into a password box |

### Home screen and family

| Call | Result |
|---|---|
| `PUT /api/dashboard` `{apps?, family_mode?, sounds?, evening?, ambient_min?}` | App order and hidden apps (`apps`: `[{name, hidden}]`), family mode, the key sounds, the darker picture from 21:00 to 6:00 (`evening`), and the minutes without a key until the photos come: 0 (never), 5, 10 or 20 |
| `PUT /api/family/days` `[{name, shown, month?, day?}]` | The special days for the countdown. Only birthdays carry a date, the screen knows the festivals |
| `PUT /api/family/bedtime` `{minutes}` | The TV turns off in up to 180 minutes, 0 takes that back |
| `GET /api/family/bedtime` | `{over}`. Asked every two seconds by `system/homecore-bluetooth-remote.py`, which alone can turn the TV off |
| `GET /api/weather/places?q=`, `PUT /api/weather/place` `{name, region?, country?, lat, lon}`, `DELETE /api/weather/place` | The place for the weather line. Open-Meteo gets the typed name for the search, and afterwards only the coordinates, rounded to about a kilometre |
| `PUT /api/agenda/link` `{url}` | A public calendar link (iCalendar). It must answer before it is kept: 400 for a link that is refused, 502 for one that does not answer. Only public `https` addresses are fetched. An empty `url` takes the calendar away |

### Focus

| Call | Result |
|---|---|
| `POST /api/focus/sessions` `{id?, category, planned_min, task_id?}` | Starts. 409 if one is open. The same `id` twice is harmless |
| `GET /api/focus/sessions?limit=20` | Completed sessions, newest first |
| `PATCH /api/focus/sessions/{id}` `{action}` | `pause`, `resume`, `complete`, `cancel` |
| `POST`, `DELETE /api/focus/break` | Start or end a break. 409 if none is offered |
| `GET /api/focus/summary?days=7` | Per day: minutes per category, sessions, tasks |
| `PUT /api/focus/settings` `{goal_min}`, `PUT /api/focus/categories` `{names}` | Daily goal, category list |
| `POST /api/focus/tasks` `{title, category?}`, `PATCH /api/focus/tasks/{id}` `{done?, current?}`, `DELETE /api/focus/tasks/{id}` | Tasks |
| `POST /api/focus/habits` `{name, days}`, `DELETE /api/focus/habits/{id}` | Habits, day 0 is Monday |
| `PUT`, `DELETE /api/focus/habits/{id}/days/{date}` | Tick or untick a day |

A session ends by itself at its planned time, even if the Pi was off. Cancelled sessions do not count. Days follow the Pi's time zone.

### Media and photos

| Call | Result |
|---|---|
| `GET /api/media/list?path=Movies` | Folders and files, with the position of videos. The top folders are `Movies`, `Music`, `Photos` and `Family videos` |
| `GET /api/media/search?q=` | Folders and files below them whose name has all the words, 20 at most: `[{path, folder}]` |
| `GET /api/media/file?path=` | The file, in parts if asked |
| `GET /api/media/cover?path=` | A picture for a video: the file next to it with the same name (`.jpg`, `.jpeg`, `.png`, `.webp`), otherwise one out of the video, made once. 404 if there is none |
| `PUT /api/media/position` `{path, position_s, duration_s}` | Remembers where a video stopped. `media.recent` in the state has the last six that are not finished |
| `GET /api/memories/random?n=30`, `GET /api/memories/new`, `PUT /api/memories/seen` | Paths of photos below `Photos`: in no order for ambient mode, the new ones, and that they were seen |

### Streaming and TV time

| Call | Result |
|---|---|
| `POST /api/watch/now` `{app, title, detail, picture, url, position_s, duration_s, playing}` | What a streaming screen plays, every 15 s. Feeds Continue watching, the watch time of today and TV time. `app` is `Netflix`, `YouTube`, `Disney+`, `Prime Video` or `Apple TV`, and `url` must be on that service's own host |
| `PUT /api/watch/shelf` `{app, title, picture, url}`, `DELETE /api/watch/shelf/{id}`, `PUT /api/watch/shelf/{id}/move` `{dx}` | The child's shelf of pictures, 8 at most. `PUT` puts a title on, or takes it off if it is there |
| `PUT /api/watch/session` `{shelf}` | Whether the title in front was opened from the shelf |
| `PUT /api/watch/prefs` `{audio?, subtitles?, skip_intro?}` | One choice of languages and skipping intros for all streaming screens |
| `POST /api/watch/health` `{app, ok, signed_in, reason}`, `POST /api/watch/checked` | What a streaming screen says about itself, and that the nightly check ran |
| `PUT /api/tvtime/limit` `{minutes?, scope?}` | The time for each day: 0 (off), 15, 30, 45, 60, 90, 120 or 180 minutes; `scope` `all` (everything in the streaming apps) or `shelf` (only what was opened from the children's shelf). From the TV or a paired phone of the role `home` |
| `PUT /api/tvtime/timer` `{minutes}` | The streaming apps close in 10 to 120 minutes, 0 takes the timer away. Forgotten the next day |
| `PUT /api/tvtime/more` `{minutes}` | More time today: 15, 30 or 60 minutes on top of the day's time and from now on the timer; 0 means no limit for the rest of today |
| `PUT /api/tvtime/code` `{code}` | The parents' code, four of `U`, `D`, `L`, `R` (arrows), `''` takes it away. The state only says that there is one (`locked`). The TV asks for the old one before it calls this, a paired phone does not: that is the way back for who forgot it |
| `POST /api/tvtime/open` `{code}` | 200 for the right code, 403 for a wrong one, 429 for a minute after five wrong ones |

A day of watching ends at 04:00.

### Network

| Call | Result |
|---|---|
| `POST /api/network/speed` | Speed test, at most 10 seconds and 8 MB, through the HTTP proxy if the Pi uses one. Answers when it is finished. 409 if one is running, or if the last connection check failed |
| `GET`, `PUT /api/ads` `{on}` | Ad filter state and switch |
| `POST /api/ads/blocked` `{count}` | Used by the browser extension: how many requests it stopped, never which site was open |

### Family Voice

Only the TV for now.

| Call | Result |
|---|---|
| `PUT /api/voice/picture` `{person, picture}` | The picture in someone's circle, or the child's (`person`: `me`). `picture`: null brings the original back |
| `GET /api/voice/messages?person=` | The last 50 messages and all that were kept |
| `POST /api/voice/messages?person=&seconds=` | A message spoken at the TV: `{id}`. The body is the sound (WebM), 5 MB at most |
| `GET /api/voice/messages/{id}/sound`, `PUT /api/voice/messages/{id}/heard` | The sound of a message, and that it was heard |
| `PUT`, `DELETE /api/voice/messages/{id}/kept` | Puts a message into Stories or takes it out |
| `POST /api/voice/remote` `{start?, level?}`, `POST /api/voice/remote/sound?seconds=` | The microphone of the remote, called by `system/homecore-bluetooth-remote.py`, see MODULE_GUIDE |
| `PUT /api/voice/to?person=` | The TV says who the child is talking to. Without a person the words are for a search |
| `POST /api/voice/remote/away` | The TV shows something else than HomeCore. The TV page gets `{"away": true}` and pauses a voice message |
| `POST`, `GET`, `PUT`, `DELETE /api/voice/chats/code` | Connecting a circle (`person`) with its group: start, status (`wait`, `scanned`, `groups`, `done`, `expired`, `failed`) with the code or the list of groups, choose one (`group`), stop. In WeChat the list has people too (`kind`: `group` or `person`), the latest first |
| `DELETE /api/voice/chats?person=` | Disconnects a circle |
| `DELETE /api/voice/chats/circle?person=` | Removes a circle that was added on the TV. To add one, start `/api/voice/chats/code` with `app` instead of `person`, it exists as soon as its chat is chosen. Six circles at most |

## Focus session

As `session` in the state of `focus`:

```json
{"id": "uuid", "category": "Reading", "planned_min": 50, "state": "running",
 "task_id": null, "task": null, "elapsed_s": 312.4}
```

States: `running`, `paused`, `completed`, `cancelled`. Each pause closes a segment, so the time worked is the sum of the segments. Only one session is open at a time.

## Not built

- MQTT for ESP32 devices, and pairing them. Only phones pair, with the roles `home` and `family`.
- Calls for smart home rooms and scenes.
- Calls that switch the network route or a filter profile. The measured connection is in the state of `network`.
- Voice messages for paired devices. The gate has the path, the calls refuse them.
- Section order and themes in `/api/dashboard`.
- `GET /api/devices`, `GET /api/dashboard` and `GET /api/network/status`. The screens read these parts from `/api/state`.
