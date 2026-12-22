# Streaming compatibility

What each streaming service plays on a Raspberry Pi 4 in Chromium with Widevine, at which resolution, and why. Streaming runs on the Pi, the television is only the screen.

All numbers were measured on a Raspberry Pi 4 (8 GB) at 1080p in December 2026, in the Chromium of Raspberry Pi OS (packages `chromium` and `libwidevinecdm0`). A resolution is the size of the picture the Pi received.

| Service | What plays | Measured resolution | Why it stops there | Source |
|---|---|---|---|---|
| YouTube | Its TV version. An account stays signed in | 1080p at 25 fps | Decoding, not copy protection: the Pi 4 decodes only H.264 in hardware | Measured here |
| Netflix | Films and series, signed in | 540p for a licensed film, 720p for a Netflix series, never 1080p | Netflix's own cap for this browser and device, set per title | Measured here. Other reports: [480p](https://forum.radxa.com/t/guide-dragon-q6a-netflix-drm-widevine-real-hw-video-decode-venus-v4l2-and-jellyfin-client-setup/31212), [720p](https://raspberry.tips/en/raspi-media-center/raspberry-pi-smart-tv-netflix-streaming-live-tv) |
| Apple TV | Plays, signed in | 486p | Apple's 1080p and 4K variants require HDCP | Apple's stream list, read on the Pi |
| Disney+ | Plays, signed in | 480p | Disney's player keeps only its 360p and 480p variants when the output cannot report HDCP 1.4 | Disney's playlist and player, read on the Pi |
| Prime Video | Not tested signed in | Not measured | | |
| Apple Music | Music, through the player of Apple's own page | Sound only | | |
| Spotify | The start page opens, the arrow keys move between items. Playback is not tested | | | |

Netflix, Apple TV, Prime Video and Disney+ each have their own TV screen, drawn by the extension (`apps/tv-ui/extension/netflix.js`, `appletv.js`, `primevideo.js`, `disneyplus.js`), with one player bar (`player.css`). `docs/MODULE_GUIDE.md` says how they talk to HomeCore. On the Pi with an account, pause, both 10 s jumps, Audio, Subtitles and Speed were tried in Netflix, Apple TV and Disney+.

## Why the resolution is low

The limit is copy protection, and each service sets it.

- Widevine on the Pi is the basic software level (L3).
- The Raspberry Pi 4 has no HDCP, the protection of the HDMI connection. Asked for HDCP 1.0, 1.4 and 2.2 (`getStatusForPolicy`), the Pi's Widevine module answers `output-restricted` each time.
- Each service decides what it sends to such a device. Apple's and Disney's rules could be read on the Pi. Netflix's could not: it decides on its side, per title.

HomeCore does not bypass DRM, spoof a device or fake HDCP, and it will not. These are excluded, because they get around copy protection:

- Taking a Widevine module from another device.
- Giving a false answer about HDCP, to a service or to its player.
- Posing as a certified device or as another brand's television.

## Measurements

- **YouTube:** 1080p at 25 fps in H.264, no dropped frames, 6% CPU, 56 °C.
- **Netflix, a licensed film:** 960×540, H.264 High, 612 kbit/s, VMAF 85, 3 dropped frames a minute. It stayed at 540p with 5.5 to 7 Mbit/s available and 4 minutes buffered.
- **Netflix, a Netflix series:** 1280×720 (785 kbit/s, VMAF 86) after about 45 s, and it stayed there for the 2.5 minutes measured. Netflix lists 1080p for Chrome on Linux. It was never seen here.
- **Apple TV:** 486p (648×486 anamorphic), no dropped frames. Apple's stream list for the episode offers 1080p only with HDCP `TYPE-0` and 4K only with `TYPE-1`. Without HDCP it stops at 864×486.
- **Disney+:** 854×480, H.264, no dropped frames in 20 s, and still 480p after 13 minutes of a film. Disney's server would send this browser up to 1280×720: it is asked for `ctr-regular` with `resolution.max 1280x720`, and its playlist lists 720p at 4, 5 and 7 Mbit/s. Disney's player asks the browser for HDCP 1.4, gets `output-restricted`, and then keeps only the 360p and 480p variants.

## Tested and ruled out

- **The connection.** Netflix stayed at 540p with 5.5 to 7 Mbit/s available, and smooth 1080p needs about 5. The connection did not hold Disney+ back either. In a network where a service needs an HTTP proxy, the speed through the proxy is the one that counts.
- **Netflix's data usage setting.** The profile was on Auto.
- **VP9.** Allowing VP9 on Netflix changed nothing: still H.264 at 540p. The filter stays H.264 only, in Netflix, Disney+, Prime Video and YouTube, because the Pi 4 has no hardware decoder for VP9 or AV1.
- **Another browser.** Official Google Chrome 159 for ARM64 Linux, with the same Widevine 4.10.3112, gave identical results on Netflix. Changing browsers gains nothing.
- **Disney+: the size of the window and the browser's own smoothness record.** `decodingInfo` says smooth for 720p and 1080p.
- **Sharpening.** A sharpening filter over the Disney+ picture lost 309 of 600 frames and was dropped. Measured again in December 2026 with films of 24 pictures a second (frames lost of 240): no filter 0, a 3 by 3 filter 118 to 149, an unsharp mask about as many, a filter in one direction only 0 to 31, contrast and colour 0. Sharpening the small picture before it is enlarged costs the same, because Chromium filters at the size of the screen.
- **Letting the television enlarge the picture.** Calculated on 4K photos: sending 720p instead of 1080p over HDMI gains nothing for a 480p film and 0.35 dB for a 720p film, less than one sees, and the screen would go black for a moment whenever a film starts or ends. Not built.
- **Android TV inside Raspberry Pi OS (Waydroid).** It runs, but its build for this processor has no Widevine, see below.

## Not tested

- Prime Video with an account. Signed out, its screen says so and opens Amazon's sign-in with the keyboard on the screen.
- Playback in Spotify.
- Start over, Next episode, Episodes and Skip intro in the player bar, on the Pi.
- An Android TV build installed on the Pi itself: [LineageOS 24 Android TV](https://konstakang.com/devices/rpi4/LineageOS24-ATV/) with a [Google package](https://github.com/MindTheGapps/17.0.0-arm64-ATV/releases). Netflix may refuse uncertified devices. The build is free for personal use, not commercial use.
- [VacuumTube](https://flathub.org/apps/rocks.shy.VacuumTube) 2.1.1, an unofficial open source YouTube TV app for Linux on this processor.

## What helps

- The time line of the player bar shows the resolution the Pi receives, in Netflix, Apple TV, Prime Video and Disney+ (`quality()` in each script reads the size of the video element). Nobody is told a higher number.
- For HD or 4K, use a certified device, such as a streaming box or a games console, on another HDMI input of the television. On this hardware there is no other way.
- A Mac connected to the television by HDMI is such a device too, for some of the services: Netflix allows up to 2160p in Safari on a Mac and Apple up to 4K in its TV app, while Disney+ limits every computer browser to 720p (the services' own help pages, December 2026; not tried here).
- AirPlay does not help on a television whose AirPlay is a third-party receiver (it calls itself `AppleTV3,1`): such receivers cannot open Apple's protected films.

## YouTube

HomeCore opens `youtube.com/tv`, YouTube's interface for televisions. YouTube sends ordinary browsers away from it, so the browser calls itself "SmartTV; HomeCore" there. It does not pose as another brand or a certified device. YouTube can end this at any time, then `apps/tv-ui/ui/apps.js` gets the normal address back. All of it is in `apps/tv-ui/extension/youtube.js`, and `background.js` sends the same name with the requests:

- **H.264 only.** YouTube chooses AV1 if it may, and the Pi has no hardware decoder for it. With AV1, 1080p at 60 fps lost 32.5% of its frames. Cost: one 60 fps film was offered only in 720p at 30 fps.
- **1080p from the start.** YouTube chose 720p by itself. After three interruptions YouTube chooses again (this fallback is untested).
- **Ads.** OK is pressed on Skip as soon as the button exists, 0.6 s in the test. Ads without the button play to the end.
- **Back** goes one step back and leaves YouTube at the end.

After several automatic tests YouTube asked a guest window to sign in "to confirm that you're not a bot". Keep tests rare and in a private window (`tests/youtube-tv.mjs`), never in a personal account.

## Apple Music

Apple has no TV version for this device, and its page is made for a mouse. `apps/tv-ui/extension/music.js` hides that page and draws a light screen over it. Playing, search and the personal lists go through the player of Apple's page (MusicKit) and the account signed in there, so HomeCore keeps no password or key. If nobody is signed in, Apple's page shows, to sign in. If Apple changes the page, the screen says that Apple Music does not answer.

## Local files

- **H.264, 1080p, 24 fps plays in hardware:** 296 frames in 12 s, none dropped. After a jump 2 of 376 were dropped. 16% CPU, 58 °C.
- **HEVC does not play**, and the screen says so. The chip could decode it, this Chromium does not.
- **MP3 and JPEG** play and show. The sound was not heard in that test: the monitor had no speakers.

## Android TV in Waydroid

[WayDroid-ATV](https://github.com/WayDroid-ATV/waydroid-androidtv-builds) `lineage-20.0-20260106-GAPPS-waydroid_tv_arm64` (Android 13) with Waydroid 1.6.3 was tried and ruled out. Nothing of it is part of HomeCore.

- It boots on the Pi in about 35 s, and the Android TV home screen draws on the GPU.
- It needs `psi=1` on the kernel line: without memory pressure reporting `lmkd` exits and Android restarts in a loop. The Pi kernel also has `cgroup_disable=memory`.
- It needs its network script on nftables (the Pi kernel has no legacy iptables) and dnsmasq without DNS, because HomeCore's ad filter has port 53.
- **No Widevine in the arm64 build** (its README: Widevine L3 "only for x86-64"). Netflix and Apple TV cannot play without it. Taking Widevine from another device would circumvent DRM, so this route ends here.
- Waydroid makes `/dev/video*`, `/dev/dri/renderD128`, `/dev/dma_heap/*` and `/dev/fb0` writable for everybody. Set them back to 660 when you remove it.
