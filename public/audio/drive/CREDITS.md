# Drive-mode soundtrack — bring your own tracks

**No music ships in this folder.** PDF Ninja's default soundtrack is **Classic**
(a fully self-contained mix: a synthesized in-game bed + the CC-BY koto menu
themes in `../menu/`), so the game has music out of the box with nothing to add.

**Drive** mode is an optional, high-energy playlist you assemble yourself from
**free / open-license** music. Until you add tracks, selecting Drive simply
falls back to the synth bed — the game is never silent.

## How to add tracks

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
