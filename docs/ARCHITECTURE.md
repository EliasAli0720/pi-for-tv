# Architecture

HomeCore runs on one Raspberry Pi 4 that is always on: the server of the home and the player behind the TV, which is only a screen and a loudspeaker. The rules for changing code are in MODULE_GUIDE.md.

## Overview

- **Backend.** One process: FastAPI, SQLite and a WebSocket (`apps/api`, one Python file per module). `homecore.py` sends the state of all modules to every screen over `/api/events` after each change.
- **TV interface.** A web app in plain files (`apps/tv-ui/ui`), served by the backend and shown by Chromium in fullscreen.
- **Streaming.** The services run in the same browser, in their own players. An extension (`apps/tv-ui/extension`) draws a TV screen for the remote over the pages of Netflix, Apple TV, Prime Video, Disney+ and Apple Music, from the data those pages get themselves. YouTube opens in its own version for televisions. The extension also brings the Home key back to HomeCore and stops requests to ad hosts. No DRM is bypassed, see STREAMING_COMPATIBILITY.md.
- **Phones.** A phone at home opens `/phone/` on port 8000 and pairs with a code shown on the TV. Without pairing, the gate in `apps/api/devices.py` lets only that page and the pairing call answer.
- **Data.** `/var/lib/homecore/homecore.db`, with one copy a day in `backups` next to it. Media is in `/srv/homecore`.
- **Installation.** Native systemd services, no Docker. `system/install.sh` sets up a fresh Raspberry Pi OS once, `system/deploy.sh` installs or updates HomeCore. Both run on your computer and reach the Pi over SSH (`PI` in `system/local.env`). The user they sign in as becomes the user of the screen.

## System diagram

```mermaid
flowchart TB
  subgraph LR["Living room"]
    TV["TV<br/>screen only"]
    REM["Samsung remote"]
  end
  subgraph PI["Raspberry Pi 4, always on"]
    BT["homecore-bluetooth-remote"]
    CEC["homecore-remote@cec0, cec1"]
    UI["Chromium, fullscreen<br/>PiTV interface, streaming with the extension"]
    API["homecore-api<br/>FastAPI + WebSocket"]
    DB[("SQLite")]
    MED[("Media")]
    BOX["Boxes without network<br/>wacli, wx, speech engine, SILK decoder"]
    DNS["homecore-dns<br/>ad filtering DNS"]
  end
  PH["Paired phones"]
  DEV["Devices at home"]
  NET(("Internet"))
  REM -- Bluetooth --> BT
  BT -- "buttons, home network" --> TV
  TV -- "keys, HDMI-CEC" --> CEC --> UI
  PI -- HDMI --> TV
  BT -- voice --> API
  UI <--> API
  API --- DB
  API --- MED
  API <--> BOX
  PH <--> API
  DEV --> DNS --> NET
  UI --> NET
  API --> NET
```

## Services on the Pi

`system/deploy.sh` installs these unit files, and settings for the CEC keys, the desktop, Chromium, the sound, NetworkManager and BlueZ.

| Service | Runs as | What it does |
|---|---|---|
| `homecore-api` | Throwaway user (`DynamicUser`) | The backend on port 8000, on the home network for the phone page |
| `homecore-repair.path` | Root, no network | Restarts the screen or the Pi when the backend asks with a word in `/run/homecore/repair` |
| `homecore-dns` with `homecore-dns-switch.path` | Throwaway user (the switch: root) | dnscrypt-proxy from Debian on port 53, for devices at home set to use it: ad and tracker names blocked, no query log. It does not remove video ads inside YouTube or Netflix. The switch restarts it when the filter is turned on or off |
| `homecore-mac` | Root | Only with `PROXY_HOST` in `system/local.env`: keeps the address of the computer whose HTTP proxy the TV uses in `/etc/hosts` |
| `homecore-whatsapp`, `homecore-wechat` with `homecore-wechat-net`, `homecore-dictation`, `homecore-silk.socket` | Boxes | See "Outside programs". Each starts only if its program is installed |
| `homecore-power` | Root, once | Switches power saving off: Wi-Fi, USB, PCI and the processor |
| `homecore-bluetooth-remote` | Root | The Samsung remote over Bluetooth: buttons, TV volume, microphone. It reaches only the Pi and `192.168.0.0/16` (`IPAddressAllow` in its file) |
| `homecore-remote@cec0`, `homecore-remote@cec1` | Throwaway user | One for each HDMI port, see "The remote" |
| `homecore-ui` | The screen's user | Chromium in fullscreen with the extension, on `http://localhost:8000/` |
| `homecore-screen` | The screen's user | Sets 1080p at 60 Hz again after the TV was off. The Pi's own choice on a 4K TV, 4K at 30 Hz, is slow and hot |
| `homecore-pointer` | The screen's user | Keeps the mouse pointer hidden |

## The remote

Keys reach Chromium in two ways.

**HDMI-CEC, from the TV's own remote.** `homecore-remote@cec0` and `homecore-remote@cec1` make the Pi a player on the TV. The TV then sends the keys of its remote over the HDMI cable, and `system/homecore-remote.hwdb` changes OK and Back into keys that browsers know. With a Samsung TV the arrows, OK and Back arrived (December 2026). Other models may pass other keys.

**Bluetooth, with a Samsung remote paired with the Pi instead of the TV.** `system/homecore-bluetooth-remote.py` reads the remote:

1. Arrows, OK, Back, Home, settings and channel buttons go to the Samsung TV over the home network (port 8002, the TV asks on its screen whether it may), as if the remote were paired with it.
2. The TV decides: its own screens and menus keep a button, and if HomeCore fills the screen the TV hands it to the Pi over HDMI-CEC. So the TV's menus work as before. That way takes about a tenth of a second. A button that came back proves that no menu is open, so the next ones go straight to HomeCore, in 0 to 2 ms (`straight()` in `system/homecore-bluetooth-remote.py`). The TV is asked again after 30 seconds without a button, after two minutes at the latest, after every button that opens one of its menus, and when it shows another picture.
3. If the TV does not answer, the buttons go straight to Chromium.
4. Volume goes to the TV over HDMI-CEC, power as infrared from the remote itself.
5. Only this way has the microphone, which opens only while its button is held and HomeCore is on the screen.

Never write to the remote's firmware channels. More: "The remote and the TV" in MODULE_GUIDE.md.

## Family Voice messaging

A child at the TV exchanges voice messages with relatives who use WeChat or WhatsApp. `apps/api/chats.py` connects each part of the family, a circle on the TV, to one group, in WeChat also to the chat with one person. The TV is a normal member of it with an account of its own. Voice messages and pictures in the group come to the TV, and nothing but the child's voice is ever sent.

| Route | Finding |
|---|---|
| WeChat through Tencent's channel for bots (iLink) | Built (`apps/api/wechat_bot.py`), stays only for a chat that was connected this way before. Official, with a [published protocol](https://github.com/Tencent/openclaw-weixin/blob/main/docs/protocol.md). [No groups](https://github.com/Tencent/openclaw-weixin/issues/327) and [no voice messages to the phone](https://github.com/Tencent/openclaw-weixin/issues/215), only sound files, and only within 24 hours after the person wrote |
| `wx`, a command line program that signs in to WeChat like a computer | **Built, in use.** [agent-wechat](https://github.com/thisnick/agent-wechat), groups and real voice messages both ways. It signs in like the official program for Linux, against WeChat's terms, so WeChat can block the account |
| WhatsApp Business Platform | Built, parked in `parked/whatsapp-official`. Official, sends and receives [real voice messages](https://developers.facebook.com/docs/whatsapp/cloud-api/messages/audio-messages). Needs a Meta developer account and an address that Meta can reach from the internet |
| `wacli`, a command line tool that joins WhatsApp like WhatsApp Web | **Built, in use.** [One program](https://github.com/openclaw/wacli), works at home without a server, real voice messages both ways. Against [WhatsApp's terms](https://faq.whatsapp.com/1217634902127718), the number can be banned |

HomeCore uses `wx` and `wacli` with accounts made only for the TV: a WeChat account without a bank card and a spare phone number. Never sign in a personal account.

## Outside programs

Three programs on the Pi come neither from Debian nor from Raspberry Pi: `wacli` 0.28.0, `wx` 4.8.0 (agent-wechat) and the speech engine sherpa-onnx 2.0.4 with its model. All have a fixed version and checksum (`system/wacli.sh`, `wx.sh`, `dictation.sh`). Checked in December 2026:

| | `wacli` | `wx` | Speech engine |
|---|---|---|---|
| Known holes ([osv.dev](https://osv.dev)) | None in itself. Two in a library (`GO-2026-7051`, `GO-2026-7052`), both can only slow it down | None in itself. 11 of its 409 packages have some, 24 in all. Most can crash it or slow it down, a few could do more. Not checked which of them `wx` really uses | None |
| Reports of stolen data | None found. [Another WhatsApp package did steal messages](https://www.theregister.com/2025/12/22/whatsapp_npm_package_message_steal/) in 2025, it is not used here | None found. Its own code was read and sends nothing to anybody but WeChat. Its packages were not read | None found |
| Proof that the file was built from the public code | No | Yes, signed by GitHub, for the commit that was read | No |

So none is trusted. Each runs in a box: its own service with its own user, without network, in an empty root folder (`RootDirectory`) that gets only what its service file lists. Never start such a program from HomeCore itself or as the screen's user.

| | `homecore-whatsapp` | `homecore-wechat` | `homecore-dictation` |
|---|---|---|---|
| Sees | Its own folder with the sign-in and messages of the TV's number | Its own folder with the sign-in and messages of the TV's account | The engine and its model |
| Network | None. One door, `/run/homecore/whatsapp/door`, which HomeCore opens only to `whatsapp.com` and `whatsapp.net` on port 443, through the Pi's HTTP proxy if it has one | An empty one of its own. One door, `/run/homecore/wechat/door`, only to `weixin.qq.com` and `wechat.com` on ports 80 and 443, always directly | None |
| Gets from HomeCore | The child's message for a WhatsApp group | The child's message for a WeChat group | The sound of a spoken search |

`wx` could also post, pay or read contacts. So HomeCore never talks to it: `system/homecore-wechat.py` sits in the box between them, offers ten commands and sends only to groups and to people there is a chat with, never to public accounts. The key to `wx` never leaves the box. Only while the TV's account signs in, HomeCore listens on port 8050 and passes the phone into the box, because WeChat can ask for that.

What remains: `wacli` has to read the messages of the TV's number to do its work, and a bad version could pass those on inside WhatsApp. The same is true for `wx` and the TV's WeChat account. They cannot reach each other, the other recordings, the pictures, the sign-ins, the TV or the home network.

The official WeChat route can deliver sound in the SILK format, which needs a converter. Its decoder is from 2010, printed in an [internet draft](https://www.ietf.org/archive/id/draft-vos-silk-02.txt), and reads past its tables when a file is damaged. So it also runs in a box: `homecore-silk`, one new process for each message, without network.

## Not built

Planned once, not in the code:

- MQTT, and ESP32 devices for Family Voice and Focus.
- Smart home with Home Assistant.
- A voice page of HomeCore's own for relatives outside the home, and a Focus agent on a computer.
- A proxy or VPN client on the Pi itself. The Pi can use an HTTP proxy on another computer at home, see "Your country" in INSTALL.md.
- Android TV. HomeCore needs a computer that is always on and runs servers, and Android TV is built to show one app and stops background processes (the "phantom process killer" since Android 12). So the Pi runs Raspberry Pi OS. Android TV inside it (Waydroid) was tried in December 2026 and removed: the arm64 build has no Widevine, so Netflix and Apple TV cannot play. See STREAMING_COMPATIBILITY.md.

## Sources

[Phantom process killer](https://raw.githubusercontent.com/AidanPark/openclaw-android/main/docs/disable-phantom-process-killer.md), [CEC keys](https://forum.kodi.tv/printthread.php?tid=348267), [the Samsung remote's protocol](https://github.com/ngxson/samsung-tv-root/blob/HEAD/samsung-remote/REMOTE_PROTO.md). Several are community sources. Verify before building on them.
