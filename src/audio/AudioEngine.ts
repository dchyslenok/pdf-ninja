/**
 * All game audio, synthesized with the Web Audio API so there are no binary
 * assets to ship and everything works offline.
 *
 * Graph: musicGain + sfxGain -> master -> destination. Muting ramps `master`
 * to zero (the music scheduler keeps running silently, so unmuting is seamless).
 *
 * Browsers block audio until a user gesture, so `unlock()` must be called from
 * a click/tap handler (App does this when starting a game or toggling sound).
 */

// C major pentatonic — always consonant, so the random-ish loop never clashes.
const SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25];
const STEP_DUR = 0.22; // seconds per arpeggio step
const LOOKAHEAD = 0.2; // schedule notes this far ahead

/**
 * Music modes. "classic" (the default) is the fully self-contained soundtrack:
 * the synthesized pentatonic bed in-game + the looped koto menu themes. "drive"
 * plays high-energy tracks you drop into `public/audio/drive/` yourself (none
 * ship with the repo — see that folder's CREDITS.md for free sources), routed
 * through the same master chain so muting and the bullet-time low-pass apply,
 * and bullet time additionally slows the track like a tape
 * (`preservesPitch = false`). If the drive folder is empty, "drive" gracefully
 * falls back to the synthesized bed so the game is never silent.
 */
export type MusicMode = "classic" | "drive";
// The drive playlist is an explicit manifest (files keep their track names):
// add a track = drop the file into public/audio/drive/ and add a line here.
// The shuffle-bag deals the whole list before repeats. NO tracks ship with the
// repo (they must be free/open-license) — see public/audio/drive/CREDITS.md for
// a curated list of free sources and a ready-to-paste manifest. Empty ⇒ "drive"
// mode uses the synth bed.
const DRIVE_TRACKS: string[] = [
  // Free high-energy tracks from Pixabay (Pixabay Content License, no
  // attribution required). Filenames keep the Pixabay author + id. See
  // public/audio/drive/CREDITS.md. Add a track = drop the file + add a line.
  "audiodollar-drum-and-bass-drum-amp-bass-549621",
  "monume-drum-amp-bass-dnb-music-dampb-drum-and-bass-519203",
  "the_mountain-drum-and-bass-133276",
  "the_mountain-drum-and-bass-155574",
  "alexgrohl-outta-line-driving-happy-pop-punk-457384",
  "alexgrohl-punk-rock-478794",
  "audiogreen-punk-rock-287442",
  "kulakovka-rock-punk-274976",
  "lnplusmusic-pop-punk-rock-music-469456",
  "octosound-punk-rock-374044",
  "vibemode-punk-rock-heatwave-545931",
].map((name) => `${import.meta.env.BASE_URL}audio/drive/${name}.mp3`);
const CLASSIC_GAIN = 0.08; // quiet synth bed
const DRIVE_GAIN = 0.5; // real tracks carry the mix
const SFX_GAIN = 0.55; // gameplay sfx must cut through the music
const MUSIC_FADE_IN = 2.2; // s — the game music RISES in, no hard cut
const MUSIC_FADE_OUT = 0.25; // s — and steps aside quickly when leaving

/**
 * The menu atmosphere: eastern koto/flute pieces looped behind the menu (the
 * ninja setting deserves it), faded in and out. The lobby cycles them on each
 * menu↔game return. Kevin MacLeod, CC BY 4.0 — the lobby shows the required
 * credit line while one plays; keep it. See `public/audio/menu/CREDITS.md`.
 */
const MENU_THEMES = [
  "menu-1.mp3",
  "menu-2.mp3",
  "menu-3.mp3",
].map((name) => `${import.meta.env.BASE_URL}audio/menu/${name}`);
const MENU_GAIN = 0.32;

// Bullet time: the whole mix ducks behind a low-pass (the classic "underwater"
// slow-mo treatment) and the music scheduler stretches its step, so the loop
// literally plays at half tempo while time is slowed.
const BULLET_LOWPASS_HZ = 620;
const OPEN_LOWPASS_HZ = 18000; // effectively transparent
const BULLET_TEMPO = 0.55;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private lowpass: BiquadFilterNode | null = null;
  private musicGain: GainNode | null = null;
  private duckGain: GainNode | null = null; // sidechain: sfx dip the music
  private sfxGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  private muted = false;
  private musicOn = false;
  private musicKind: "drive" | "synth" | null = null; // what musicGain is playing
  private schedulerId: number | null = null;
  private step = 0;
  private nextNoteTime = 0;
  private tempo = 1;
  // Mirrors the app-level default (App reads/persists the preference and
  // pushes it in before music starts); drive (the high-energy playlist) is the
  // default, falling back to the synth bed if the drive folder is ever empty.
  private musicMode: MusicMode = "drive";
  private track: HTMLAudioElement | null = null;
  private trackSrc: MediaElementAudioSourceNode | null = null;
  private bag: number[] = []; // shuffle-bag of drive track indices
  private driveFailures = 0; // consecutive track load failures (missing files)
  private menuTrack: HTMLAudioElement | null = null;
  private menuGain: GainNode | null = null;
  private menuThemeOn = false;
  private menuIdx = 0; // which koto theme is loaded
  private scene: "menu" | "game" | null = null;

  /** Create/resume the context. Must run inside a user gesture. */
  unlock(): void {
    if (!this.ctx) this.init();
    void this.ctx!.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.master || !this.ctx) return;
    const target = muted ? 0 : 1;
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.05);
  }

  /**
   * Enable/disable gameplay SFX on their own bus — independent of the music,
   * so the "Strikes" and "Music" settings toggle separately (music lives on
   * musicGain via start/stopMusic; this only gates sfxGain).
   */
  setSfxEnabled(on: boolean): void {
    if (!this.sfxGain || !this.ctx) return;
    this.sfxGain.gain.setTargetAtTime(on ? SFX_GAIN : 0, this.ctx.currentTime, 0.05);
  }

  /**
   * Apply the soundtrack for a screen. Music is *continuous* across screens —
   * a menu↔game change rolls the drive playlist to a fresh track (or the koto
   * theme to a new one) instead of restarting from silence. `plan` picks the
   * source: "drive" real tracks · "synth" the in-game pentatonic bed · "koto"
   * the looped menu theme · "none" music off. Safe to call before {@link
   * unlock}: it records the scene and re-applies once the context exists.
   */
  playScene(scene: "menu" | "game", plan: "drive" | "synth" | "koto" | "none"): void {
    const changed = this.scene !== null && this.scene !== scene;
    this.scene = scene;
    if (!this.ctx) return; // armed later, from a user gesture
    if (plan === "none") {
      this.stopMusic();
      this.stopMenuTheme();
      return;
    }
    if (plan === "koto") {
      this.stopMusic();
      if (this.menuThemeOn) {
        if (changed) this.cycleMenuTheme();
      } else {
        this.playMenuTheme();
      }
      return;
    }
    // drive | synth both live on the musicGain path. With no drive tracks
    // dropped in, "drive" gracefully degrades to the synth bed (never silent).
    const effPlan =
      plan === "drive" && DRIVE_TRACKS.length === 0 ? "synth" : plan;
    this.stopMenuTheme();
    this.musicMode = effPlan === "drive" ? "drive" : "classic";
    const kind = effPlan === "drive" ? "drive" : "synth";
    if (this.musicOn && this.musicKind === kind) {
      // Same source already rolling — just roll to a new track on a scene move.
      if (changed && effPlan === "drive") this.nextTrack();
    } else {
      if (this.musicOn) this.stopMusic();
      this.startMusic();
    }
  }

  /**
   * Roll the drive playlist to the next track with a quick crossfade. No-op
   * unless a drive track is currently playing (koto/synth don't "skip").
   */
  nextTrack(): void {
    if (!this.ctx || !this.musicOn || this.musicMode !== "drive" || !this.track) return;
    const g = this.musicGain!.gain;
    const t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0.0001, t, 0.05);
    window.setTimeout(() => {
      if (!this.musicOn || this.musicMode !== "drive" || !this.ctx) return;
      this.playNextDriveTrack();
      this.musicGain!.gain.setTargetAtTime(DRIVE_GAIN, this.ctx.currentTime, 0.25);
    }, 120);
  }

  startMusic(): void {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    // "drive" only when tracks are actually present; otherwise the synth bed.
    const useDrive = this.musicMode === "drive" && DRIVE_TRACKS.length > 0;
    this.musicKind = useDrive ? "drive" : "synth";
    // The game music RISES in over a couple of seconds instead of slamming on
    // — together with the menu theme's fade-out this makes a real crossfade.
    const target = useDrive ? DRIVE_GAIN : CLASSIC_GAIN;
    const t = this.ctx.currentTime;
    const g = this.musicGain!.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.0001, t);
    g.exponentialRampToValueAtTime(target, t + MUSIC_FADE_IN);
    if (useDrive) {
      this.playNextDriveTrack();
    } else {
      this.nextNoteTime = this.ctx.currentTime + 0.1;
      this.schedulerId = window.setInterval(this.schedule, 25);
    }
  }

  stopMusic(): void {
    this.musicOn = false;
    this.musicKind = null;
    if (this.schedulerId !== null) {
      clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
    if (this.ctx) {
      // Fade out, then pause the track once inaudible (scheduled synth notes
      // simply fade under the same gain).
      const t = this.ctx.currentTime;
      const g = this.musicGain!.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(0.0001, t, MUSIC_FADE_OUT / 3);
    }
    const track = this.track;
    if (track) {
      window.setTimeout(() => {
        // The music may have been (re)started meanwhile (mode hot-swap).
        if (!this.musicOn) track.pause();
      }, MUSIC_FADE_OUT * 1200);
    }
  }

  /**
   * Sidechain duck: gameplay sfx briefly dip the music so they always cut
   * through the mix. `amount` is the dip depth (0..1), `release` the recovery
   * time constant in seconds.
   */
  private duck(amount: number, release = 0.22): void {
    if (!this.ctx || !this.duckGain) return;
    const t = this.ctx.currentTime;
    const g = this.duckGain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(Math.min(g.value, 1 - amount), t);
    g.setTargetAtTime(1, t + 0.04, release);
  }

  dispose(): void {
    this.stopMusic();
    if (this.track) {
      this.track.src = "";
      this.track = null;
    }
    if (this.menuTrack) {
      this.menuTrack.pause();
      this.menuTrack.src = "";
      this.menuTrack = null;
    }
    void this.ctx?.close();
    this.ctx = null;
  }

  /**
   * Fade the looped menu theme in. Safe to call repeatedly; the play() promise
   * is swallowed because the first attempt may race the browser's autoplay
   * gate — App retries on the first user gesture.
   */
  playMenuTheme(): void {
    if (!this.ctx || !this.master) return;
    if (!this.menuTrack) {
      this.menuTrack = new Audio(MENU_THEMES[this.menuIdx]);
      this.menuTrack.loop = true;
      this.menuGain = this.ctx.createGain();
      this.menuGain.gain.value = 0;
      this.ctx
        .createMediaElementSource(this.menuTrack)
        .connect(this.menuGain)
        .connect(this.master);
    }
    this.menuThemeOn = true;
    const t = this.ctx.currentTime;
    this.menuGain!.gain.cancelScheduledValues(t);
    this.menuGain!.gain.setTargetAtTime(MENU_GAIN, t, 0.4);
    this.menuTrack.play().catch(() => {});
  }

  /** Swap the koto theme for the next one in the set (keeps the fade level). */
  private cycleMenuTheme(): void {
    if (!this.menuTrack) return;
    this.menuIdx = (this.menuIdx + 1) % MENU_THEMES.length;
    this.menuTrack.src = MENU_THEMES[this.menuIdx];
    this.menuTrack.play().catch(() => {});
  }

  /** Fade the menu theme out and pause it once inaudible. */
  stopMenuTheme(): void {
    if (!this.ctx || !this.menuTrack || !this.menuGain) return;
    this.menuThemeOn = false;
    const t = this.ctx.currentTime;
    this.menuGain.gain.cancelScheduledValues(t);
    this.menuGain.gain.setTargetAtTime(0, t, 0.12);
    const track = this.menuTrack;
    window.setTimeout(() => {
      if (!this.menuThemeOn) track.pause();
    }, 500);
  }

  /**
   * Play the next drive track. A shuffle-bag deals every track once in random
   * order before any repeats; `ended` chains into the next one.
   */
  private playNextDriveTrack(): void {
    if (!this.ctx || !this.musicGain) return;
    if (DRIVE_TRACKS.length === 0) return this.fallbackToSynthBed();
    if (!this.track) {
      this.track = new Audio();
      // Tape-style slowdown in bullet time: drop the pitch with the rate.
      this.track.preservesPitch = false;
      this.track.addEventListener("ended", () => {
        if (this.musicOn && this.musicMode === "drive") {
          this.driveFailures = 0;
          this.playNextDriveTrack();
        }
      });
      // A file that 404s / won't decode (e.g. a track named in the manifest but
      // not dropped in): skip to the next; if the whole list fails, degrade to
      // the synth bed so the game is never left silent.
      this.track.addEventListener("error", () => {
        if (!this.musicOn || this.musicMode !== "drive") return;
        this.driveFailures += 1;
        if (this.driveFailures > DRIVE_TRACKS.length) {
          this.driveFailures = 0;
          this.fallbackToSynthBed();
        } else {
          this.playNextDriveTrack();
        }
      });
      this.track.addEventListener("playing", () => {
        this.driveFailures = 0;
      });
      // Route through the master chain so mute + bullet-time low-pass apply.
      this.trackSrc = this.ctx.createMediaElementSource(this.track);
      this.trackSrc.connect(this.musicGain);
    }
    if (!this.bag.length) {
      this.bag = DRIVE_TRACKS.map((_, i) => i).sort(() => Math.random() - 0.5);
    }
    this.track.src = DRIVE_TRACKS[this.bag.pop()!];
    this.track.playbackRate = this.tempo;
    void this.track.play().catch(() => {
      /* autoplay/decoding races surface via the error listener above */
    });
  }

  /**
   * Drop from drive to the synthesized bed mid-stream (all drive tracks are
   * missing/failed). Keeps music playing seamlessly under the same gain node.
   */
  private fallbackToSynthBed(): void {
    if (!this.ctx || !this.musicGain) return;
    this.track?.pause();
    this.musicKind = "synth";
    this.musicGain.gain.setTargetAtTime(CLASSIC_GAIN, this.ctx.currentTime, 0.2);
    if (this.schedulerId === null) {
      this.nextNoteTime = this.ctx.currentTime + 0.1;
      this.schedulerId = window.setInterval(this.schedule, 25);
    }
  }

  // --- Sound effects ---------------------------------------------------------

  /**
   * A quick blade "swish": band-passed noise sweeping down, fast decay.
   * `intensity` (~1 nominal) is the swipe's power — harder swings start
   * brighter and hit louder — plus a little random detune so back-to-back
   * slices never sound like the same sample.
   */
  slice(intensity = 1): void {
    if (!this.ctx || !this.sfxGain || !this.noise) return;
    this.duck(0.3, 0.12); // a quick dip so the swish reads over the music
    const t = this.ctx.currentTime;
    const v = Math.min(1.6, Math.max(0.6, intensity));
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.4;
    const f0 = 1900 * (0.9 + Math.random() * 0.25) * (0.8 + 0.25 * v);
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f0 * 0.29, t + 0.13);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3 + 0.2 * v, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    src.connect(bp).connect(g).connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.18);
  }

  /**
   * Bullet time engaged/released: sweep the master low-pass down (muffled,
   * underwater) or back open, stretch the music tempo, and play a whoosh.
   */
  bulletTime(active: boolean): void {
    this.tempo = active ? BULLET_TEMPO : 1;
    // Drive tracks slow down like a tape (preservesPitch is off).
    if (this.track) this.track.playbackRate = this.tempo;
    if (!this.ctx || !this.lowpass) return;
    const t = this.ctx.currentTime;
    this.lowpass.frequency.cancelScheduledValues(t);
    this.lowpass.frequency.setTargetAtTime(
      active ? BULLET_LOWPASS_HZ : OPEN_LOWPASS_HZ,
      t,
      active ? 0.08 : 0.15,
    );
    this.whoosh(active);
  }

  /** A soft noise sweep marking the bullet-time transition (down = engage). */
  private whoosh(down: boolean): void {
    if (!this.ctx || !this.sfxGain || !this.noise) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(down ? 1400 : 260, t);
    bp.frequency.exponentialRampToValueAtTime(down ? 260 : 1400, t + 0.3);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    src.connect(bp).connect(g).connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.4);
  }

  /**
   * The punch blast: a heavy sub-bass "thoom" (deeper and rounder than the
   * bomb) plus a bright noise crack on top.
   */
  punch(): void {
    if (!this.ctx || !this.sfxGain || !this.noise) return;
    this.duck(0.7, 0.45); // the smash owns the mix for a beat
    const t = this.ctx.currentTime;

    // Sub impact: a big sine dropping into the floor.
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.45);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.9, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    osc.connect(og).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.52);

    // The crack: a short bright noise snap that sells the hit.
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.setValueAtTime(900, t);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.5, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    src.connect(hp).connect(ng).connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.14);
  }

  /**
   * UI tick for buttons/toggles: a crisp short pip with a click transient —
   * enough to make every press feel acknowledged.
   */
  uiClick(): void {
    if (!this.ctx || !this.sfxGain || !this.noise) return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(620, t + 0.06);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.28, t + 0.008);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    osc.connect(og).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.08);

    // The tactile "click" itself: a 15ms high-passed noise transient.
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 2500;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.18, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.02);
    src.connect(hp).connect(ng).connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.025);
  }

  /**
   * Menu proximity whisper: the blade tip came NEAR a target. Much quieter
   * than uiClick — it fires while roaming and must never nag.
   */
  uiHover(): void {
    if (!this.ctx || !this.sfxGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1250, t);
    osc.frequency.exponentialRampToValueAtTime(1150, t + 0.035);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.05);
  }

  /**
   * Menu contact tick: the tip ENTERED a target — a soft cousin of uiClick
   * (same pip + click-transient recipe at half strength).
   */
  uiContact(): void {
    if (!this.ctx || !this.sfxGain || !this.noise) return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(740, t);
    osc.frequency.exponentialRampToValueAtTime(660, t + 0.05);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.14, t + 0.008);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    osc.connect(og).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.07);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 2500;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.09, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.02);
    src.connect(hp).connect(ng).connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.025);
  }

  /**
   * Dwell progress tick: pitch climbs an octave across the fill (440→880Hz),
   * so holding a target *sounds* like winding up to a confirm.
   */
  uiDwellTick(progress: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 440 * Math.pow(2, Math.max(0, Math.min(1, progress)));
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.045);
  }

  /**
   * UI confirm for starting a game: a quick rising two-tone "go!" — a clearly
   * bigger transition cue than the plain tick.
   */
  uiConfirm(): void {
    if (!this.ctx || !this.sfxGain) return;
    const t = this.ctx.currentTime;
    const sweep = (from: number, to: number, at: number, dur: number) => {
      const osc = this.ctx!.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(from, at);
      osc.frequency.exponentialRampToValueAtTime(to, at + dur);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.32, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur + 0.05);
      osc.connect(g).connect(this.sfxGain!);
      osc.start(at);
      osc.stop(at + dur + 0.08);
    };
    sweep(440, 880, t, 0.12);
    sweep(660, 1320, t + 0.07, 0.12);
  }

  /** Gained a life: a quick bright two-note rise. */
  lifeUp(): void {
    if (!this.ctx || !this.sfxGain) return;
    this.duck(0.35, 0.2);
    const t = this.ctx.currentTime;
    const note = (freq: number, at: number) => {
      const osc = this.ctx!.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = freq;
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
      osc.connect(g).connect(this.sfxGain!);
      osc.start(at);
      osc.stop(at + 0.25);
    };
    note(659.26, t); // E5
    note(987.77, t + 0.09); // B5
  }

  /** Lost a life: a short dull thud, softer than the bomb. */
  hurt(): void {
    if (!this.ctx || !this.sfxGain || !this.noise) return;
    this.duck(0.5, 0.3);
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.22);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.45, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
    osc.connect(og).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.28);
  }

  /** A bomb: noise burst plus a low sine drop. */
  bomb(): void {
    if (!this.ctx || !this.sfxGain || !this.noise) return;
    this.duck(0.65, 0.4); // the detonation clears the mix
    const t = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1200, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 0.35);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.7, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    src.connect(lp).connect(ng).connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.42);

    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.35);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.6, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    osc.connect(og).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.42);
  }

  // --- Internals -------------------------------------------------------------

  private init(): void {
    const ctx = new AudioContext();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    // Master runs through an (open by default) low-pass; bullet time sweeps
    // it down for the muffled slow-motion mix.
    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = "lowpass";
    this.lowpass.frequency.value = OPEN_LOWPASS_HZ;
    this.lowpass.Q.value = 0.7;
    this.master.connect(this.lowpass).connect(ctx.destination);

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = CLASSIC_GAIN;
    // The duck node sits after the music gain so sidechain dips never fight
    // the fade-in/out ramps scheduled on musicGain itself.
    this.duckGain = ctx.createGain();
    this.musicGain.connect(this.duckGain).connect(this.master);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = SFX_GAIN;
    this.sfxGain.connect(this.master);

    // One short white-noise buffer reused by every sfx.
    const len = Math.floor(ctx.sampleRate * 0.4);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buf;
  }

  /** Look-ahead scheduler: queue any notes due within the lookahead window. */
  private schedule = () => {
    if (!this.ctx || !this.musicOn) return;
    while (this.nextNoteTime < this.ctx.currentTime + LOOKAHEAD) {
      this.playStep(this.nextNoteTime);
      this.nextNoteTime += STEP_DUR / this.tempo;
      this.step += 1;
    }
  };

  private playStep(time: number): void {
    // Wandering arpeggio over the scale, with a soft bass note every 4 steps.
    const note = SCALE[(this.step * 2) % SCALE.length];
    this.note(time, note, 0.18, 0.9, "triangle");
    if (this.step % 4 === 0) {
      this.note(time, note / 2, 0.4, 0.7, "sine");
    }
  }

  private note(
    time: number,
    freq: number,
    dur: number,
    gain: number,
    type: OscillatorType,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(g).connect(this.musicGain!);
    osc.start(time);
    osc.stop(time + dur + 0.05);
  }
}
