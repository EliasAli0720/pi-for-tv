# Design system

Code: `apps/tv-ui/ui/`. Real data by default. `http://localhost:8000/?sample` shows invented data with a permanent "Sample data" label.

## Idea

**The photo is the colour.** The whole screen is one family picture. On top is white text, and glass that shows the picture behind it. There is no accent colour and no decoration. The one exception is the red number for new messages (`#ff3b30`), because it has to be seen from the sofa.

- A new picture fades in every minute, in random order. Each one comes once before any comes again. Changing the section does not change the picture.
- Faces are on the right, text is on the left. The rest of the screen continues the picture as a soft blur, so there are no edges and nobody is stretched.
- Home and Entertainment show the picture bright. On all other screens it steps back to 60%, because there is more to read.
- The picture keeps changing while music plays. It waits behind films and photos.
- Status is written as large sentences ("16 sleeps until New Year"), not as cards.
- People are circles, everything else is a rounded rectangle. A person's picture needs no name next to it.
- Pages for a child who cannot read yet have no words. The page of a circle uses bubbles, faces and signs (`ui/scenes/voice.js`, `ICON`). Every bubble carries its words for screen readers in `aria-label`. What only parents need is behind the gear, and that may have text.
- Messages stand from far to close, each one 87% of the one in front of it, ten at most. Far is old, close is new, so nobody has to read a date. One that is selected far away comes closer.
- Green is an unheard message, glass is everything else. Because colour means "new" here, the selection is a white ring and not a white fill.
- `ui/glass.js` draws every corner with its own radius, so a bubble can have its pointed corner.
- A bubble's length is the length of the message. Its bars are a drawing and the same for everybody, not the real sound.
- A new message makes the circle jump twice, 3.2 rem high. Nothing else on the screen jumps.
- A line that is about a film or photos shows their pictures on the right while it is chosen (`line.aside`, `deck()` in `ui/core.js`): the one it opens in front, up to two more behind it. So the line needs fewer words.
- From 21:00 to 6:00 the picture is darker and the sounds of the remote are quieter ("Evening light", Settings, Home screen).
- The corner at the top right has room for one thing next to the clock: what is wrong, if anything, else the weather.
- Focus draws its progress as a ring on the right, around the people in the picture. This is the one special element.

The family pictures are a family's own and are not part of the repository. Without them every section shows its tab background, made from NASA photographs of Earth with `apps/tv-ui/make-photos.py`. Home then follows the real time: dawn 5 to 8, day 8 to 17, dusk 17 to 20, night otherwise.

| Section | Earth photo |
|---|---|
| Home | Orbital sunrise, Moon over a blue horizon, first light, stars over city lights |
| Entertainment | Aurora over Canada |
| HomeCore | City lights, US East Coast |
| Focus | Bassas da India atoll |
| Network | Seoul at night |
| Settings | Edge of the atmosphere |

## Rules

Based on Apple's tvOS guidance.

| Rule | Here |
|---|---|
| Selection is obvious without colour | Selected line grows from 72% to 100% and its detail appears. Selected app and tab turn solid white, the app also grows 10%, and the white shape slides from tab to tab |
| Readable from the sofa | Lines 64 px, details 32, everything else 30. Only the sample label is smaller. Weight 500 or more |
| Contrast | Photos are darkened behind text, each one only as much as it needs. Lowest measured: 4.8 to 1 for dimmed lines, 4.7 for section and app names (minimum for normal text is 4.5). Only the detail of a selected line can reach the bright side. It has a soft shadow, and the lowest value there is 3.0 in a few spots |
| Safe area | 96 px at the sides, 52 px or more at the top, 60 px at the bottom |
| Depth | The photo moves a few pixels against the selection. It is larger than the screen, so no edge shows |
| Focus memory | Each tab remembers its last item. The last tab survives a restart |
| Back | Content, then tabs, then Home |
| No pop-up messages | Results appear in the line itself |

## Movement

- Quick for the selection (0.18 to 0.22 s), 0.32 s for a new screen, 0.6 s for a new photo, one easing (`--ease`). Only `transform`, `translate` and `opacity` move.
- **Nothing is drawn again that did not change.** The backend sends its state every 10 seconds. `draw()` and `fill()` in `ui/app.js` compare first: a tile, circle or line that says the same keeps its element, and with it its glass, its picture and a movement that is under way.
- A list longer than its place glides (`glide()`). A held key adds its steps up, so the movement does not stop in between.
- The tab bar has a fixed width: the bold text of the open tab has its room all the time. Its glass is computed once.
- **An app opens without a seam.** HomeCore's page says "Opening Netflix…" with the service's sign while its photo fades to black. The first moment of the app's own screen is the same sign and words in the same place (`.message.opening` in `extension/player.css`). Change both together.
- **Coming back is complete at once.** The page keeps what it showed when it was left (`localStorage.kept`, 12 hours at most) and starts with it, with the same photo. The backend's answer changes only what is new. "HomeCore is off" is said after six seconds without an answer, not before.

## Glass

Apps, sections, circles and the small player are glass: the picture behind them is softened, bent along the rim and lit from above. Give an element the class `glass`, or `glass dark` for bars with much text.

- Never use `backdrop-filter`. Measured on a Raspberry Pi 4: 20 pictures a second with it, 60 without it. `ui/glass.js` computes the glass once for each background picture and place, one piece per frame, and draws it on a canvas under the element.
- The glass gets darker by itself where the picture behind it is bright, so white text stays readable.
- A selected piece is solid white, like everywhere.
- Apple Music is another website and cannot use `glass.js`. Its background is already soft, so light edges are enough there.

## Type

Mona Sans (open font licence), one file with variable width. Wide and semibold for lines and numbers, normal for the rest. Chinese, Japanese and Korean text uses Noto Sans CJK, which `system/install.sh` installs on the Pi.

## Signs

Every tab, line and button has a sign: the six tabs, every line, the tabs and buttons of the streaming screens. The screens stay short on words, and no new button has words only.

- One set, drawn here: white lines of one weight on a 24 by 24 grid, round ends, no fill, no colour. `ui/signs.js` for HomeCore's page, the same drawings as masks in `extension/player.css` for Netflix, Apple TV, Prime Video and Disney+.
- A sign stands for a kind of thing, not for one sentence: a clock for times, a shield for filters, a phone for phones. The words stay, the sign leads the eye to the right line.
- In a player's bar and next to a title's main button the sign stands alone, round, and shows its name only while it is chosen. The main button keeps sign and words.
- The weather is a sign for the sky and the temperature, next to the clock.
- No logos of other companies are drawn here. A tile without a logo file shows the name.

## Changing the family pictures

Put JPEG or PNG files into the folder `pitv photo` on the desktop of a Mac (`SOURCE` in the script) or into folders in it, run `apps/tv-ui/make-family.py` (needs macOS for `faces.swift`, numpy and Pillow) and install with `system/deploy.sh`. The script finds the faces offline, chooses the crop, removes location and camera data, darkens and prints the contrast for every picture. It never changes the originals. An empty folder brings the Earth photos back.

The script writes to `ui/img/family` and cuts the faces for the circles into `ui/img/faces`. Pictures that are only for a circle's face go into `apps/tv-ui/portraits`. None of these folders is in the repository, and the screens work without them.

The pictures are private. They stay on your computer and the Pi and are never uploaded.

## Changing the Earth photos

Edit the table in `apps/tv-ui/make-photos.py` and run it (needs numpy and Pillow). The finished pictures are in `ui/img`. The NASA originals are not in the repository: the script reads each one from `apps/tv-ui/photos-src/<NASA image id>.jpg` and needs all that are in its table. Cropping and darkening are baked in, so the Pi draws no extra layers. The script prints the contrast for every photo.

NASA photos are generally free to use. NASA's name must not suggest endorsement. App logos belong to their owners and come from Simple Icons. Check the rules for both before any commercial use.

## Not built

- Themes, and reordering or hiding single sections. Family mode hides Focus and Network together.
