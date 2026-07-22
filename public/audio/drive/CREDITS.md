# Drive-mode soundtrack

**Drive** is the default soundtrack: a high-energy playlist (drum & bass +
punk/rock) that plays in the lobby and in-game. The tracks below are free music
from [Pixabay](https://pixabay.com/music/), used under the
[Pixabay Content License](https://pixabay.com/service/license-summary/) — free
for commercial use, **no attribution required**. Each filename keeps its Pixabay
author and id. (If the folder is ever emptied, Drive gracefully falls back to the
synthesized bed, so the game is never silent.)

## Bundled tracks (Pixabay)

| # | Author | File |
| --- | --- | --- |
| 1 | audiodollar | `audiodollar-drum-and-bass-drum-amp-bass-549621.mp3` |
| 2 | monume | `monume-drum-amp-bass-dnb-music-dampb-drum-and-bass-519203.mp3` |
| 3 | the_mountain | `the_mountain-drum-and-bass-133276.mp3` |
| 4 | the_mountain | `the_mountain-drum-and-bass-155574.mp3` |
| 5 | alexgrohl | `alexgrohl-outta-line-driving-happy-pop-punk-457384.mp3` |
| 6 | alexgrohl | `alexgrohl-punk-rock-478794.mp3` |
| 7 | audiogreen | `audiogreen-punk-rock-287442.mp3` |
| 8 | kulakovka | `kulakovka-rock-punk-274976.mp3` |
| 9 | lnplusmusic | `lnplusmusic-pop-punk-rock-music-469456.mp3` |
| 10 | octosound | `octosound-punk-rock-374044.mp3` |
| 11 | vibemode | `vibemode-punk-rock-heatwave-545931.mp3` |

## How to add / swap tracks

1. Download some tracks you're allowed to redistribute (see sources below).
2. Convert to `.mp3` if needed and drop the files in **this folder**
   (`public/audio/drive/`). Short, energetic, loopable tracks work best.
3. List each filename (without `.mp3`) in the `DRIVE_TRACKS` array in
   [`src/audio/AudioEngine.ts`](../../../src/audio/AudioEngine.ts). Example:

   ```ts
   const DRIVE_TRACKS: string[] = [
     "energetic-drums",
     "neon-runner",
     "night-drive",
   ].map((name) => `/audio/drive/${name}.mp3`);
   ```

4. In the Dojo (Settings → Sound → Soundtrack) pick **Drive**. Tracks play in a
   shuffle-bag; bullet time slows them like a tape.

## Free / open-license sources

Pick sources whose license permits redistribution in an open-source repo. The
first three need **no attribution**; the rest are free **with credit** — if you
use any of those, add the required credit to the root `CREDITS.md` / `NOTICE`.

| Source | License | Attribution | Notes |
| --- | --- | --- | --- |
| [FreePD](https://freepd.com/) | CC0 / Public Domain | **No** | Simplest, safest. "Upbeat", "Rock", "Epic" categories fit the vibe. Direct MP3 downloads. |
| [Pixabay Music](https://pixabay.com/music/) | Pixabay Content License | **No** | Huge library. Search "drum and bass", "energetic rock", "sport". |
| [Mixkit — Free Stock Music](https://mixkit.co/free-stock-music/) | [Mixkit Free License](https://mixkit.co/license/#musicFree) | **No** | Free for commercial use, no attribution. "Sport & workout" / "Electronica". |
| [Incompetech (Kevin MacLeod)](https://incompetech.com/music/royalty-free/music.html) | CC BY 4.0 | **Yes** | Same author as our menu themes; energetic tracks available. Credit "Kevin MacLeod (incompetech.com)". |
| [Free Music Archive](https://freemusicarchive.org/) | per-track (many CC BY / CC0) | **check each** | Filter by license; verify the specific track. |
| [ccMixter — dig.ccMixter](https://dig.ccmixter.org/) | per-track CC | **check each** | Community remixes; many CC BY. |

> ⚠️ Do **not** add commercial recordings you don't have redistribution rights
> to. This folder is public in an open-source repo — everything in it is shipped
> and served to anyone who plays the game.
