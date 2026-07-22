import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAppStore } from "../store/useAppStore";
import { Game } from "../game/Game";
import { Lesson, type LessonView, type LessonStep } from "../game/lesson";
import type { GameState } from "../game/types";
import { PixiRenderer } from "../render/PixiRenderer";
import type { Renderer } from "../render/Renderer";
import { MousePointer } from "../tracking/MousePointer";
import { HandTracker } from "../tracking/HandTracker";
import type { PointerSource } from "../tracking/PointerSource";
import type { AudioEngine } from "../audio/AudioEngine";
import { audioEngine, enterScene, unlockAudio } from "../audio/soundtrack";
import { SoundIcon } from "../components/icons";
import { recordRun, loadTrialDone, type Discipline } from "../lib/storage";
import { achievements } from "../achievements/engine";
import { Badge } from "../achievements/Badge";
import "../styles/achievements.css";
import "../styles/game.css";
import fieldBg from "../assets/art/bg-game.png";

// The night-village artwork drawn under the world in mouse mode. In hand mode
// (PR D) the canvas stays transparent so the mirrored camera shows through.
// Imported so Vite hashes it and rewrites the URL for any deploy base path.
const FIELD_BG = fieldBg;

// Focus (super-strike) is "ready" at ~full — the punch spends the whole meter.
const KI_READY = 0.9;

// First Lesson chrome: the roman numeral per phase and the copy per phase,
// switching between hand (gesture) and mouse (keyboard) instructions.
const LESSON_ROMAN: Record<LessonStep, string> = {
  0: "",
  1: "I",
  2: "II",
  3: "III",
  4: "✦",
};

// A gesture glyph shown inline before the hand-mode instruction, so the player
// sees the exact hand shape to make (open palm, pointing finger, fist).
const Gesture = ({ emoji, label }: { emoji: string; label: string }) => (
  <span className="lesson__gesture" role="img" aria-label={label}>
    {emoji}
  </span>
);

function LessonLine({ step, isHand }: { step: LessonStep; isHand: boolean }) {
  switch (step) {
    case 1:
      return isHand ? (
        <>
          <Gesture emoji="👆" label="pointing finger" />
          <b>Point your finger</b> at the file and swing your hand to slice it.
        </>
      ) : (
        <>
          <b>Hold the mouse</b> and slash through the cursed file.
        </>
      );
    case 2:
      return isHand ? (
        <>
          <Gesture emoji="✋" label="open palm" />
          <b>Open your hand flat</b> to slow time, then slash the file.
        </>
      ) : (
        <>
          This one is quick. Hold <b>Shift</b> — time slows while KI burns. Cut
          it slowed.
        </>
      );
    case 3:
      return isHand ? (
        <>
          <Gesture emoji="👊" label="fist" />
          <b>Punch toward the camera</b> to unleash the super strike.
        </>
      ) : (
        <>
          Your KI is full. Press <b>Space</b> — the super strike cuts everything.
        </>
      );
    case 4:
      return (
        <>
          The lesson is carved — <b>the night is yours</b>.
        </>
      );
    default:
      return null;
  }
}

const HeartIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path
      fill="currentColor"
      d="M12 20.3l-1.45-1.32C5.4 14.36 2 11.28 2 7.5 2 4.42 4.42 2 7.5 2c1.74 0 3.41.81 4.5 2.09A6.04 6.04 0 0 1 16.5 2C19.58 2 22 4.42 22 7.5c0 3.78-3.4 6.86-8.55 11.54L12 20.3z"
    />
  </svg>
);

const CamIcon = () => (
  <svg
    viewBox="0 0 24 24"
    width="20"
    height="20"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinejoin="round"
  >
    <rect x="2.5" y="6.5" width="13" height="11" rx="2" />
    <path d="M15.5 10.5l6-3.2v9.4l-6-3.2z" />
  </svg>
);

const ExitIcon = () => (
  <svg
    viewBox="0 0 24 24"
    width="20"
    height="20"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M13.5 4.5H6.8A1.8 1.8 0 0 0 5 6.3v11.4a1.8 1.8 0 0 0 1.8 1.8h6.7" />
    <path d="M10.5 12h9.5M16.8 8.8L20 12l-3.2 3.2" />
  </svg>
);

// The game surface (/game). React owns the discrete HUD/overlays; the engine
// runs its own rAF loop and pushes a GameState snapshot via onState, mapped
// into the store (ADR 0003/0004/0006). Chrome (HUD, countdown, game-over)
// follows the defined design (art-tmp/game.html). Input is the mouse by
// default; the webcam hand tracker is opt-in via the camera "rite" overlay
// (?mode=cam pre-opens it) and can be toggled live with the HUD camera button.
export default function GameScreen() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const wantedCam = searchParams.get("mode") === "cam";

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const rendererRef = useRef<Renderer | null>(null);
  const pointerRef = useRef<PointerSource | null>(null);
  const gameRef = useRef<Game | null>(null);
  // The soundtrack engine is shared app-wide (music continues from the lobby
  // and rolls to a fresh track when the game starts) — not owned by this screen.
  const audioRef = useRef<AudioEngine | null>(null);
  if (!audioRef.current) audioRef.current = audioEngine;
  // Set synchronously and never reset: under StrictMode the init effect runs
  // twice, and two racing init()s on the one canvas wreck the WebGL context.
  const initStartedRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const scoreRef = useRef<HTMLSpanElement>(null);
  // Whether play has begun (lesson OR first countdown). Dismissing the camera
  // rite begins play the first time, but only resumes it on later toggles.
  const playBegunRef = useRef(false);
  // Guards against overlapping enable/disable-camera swaps (double clicks).
  const camSwapRef = useRef(false);
  // The First Lesson controller while it runs (null otherwise).
  const lessonRef = useRef<Lesson | null>(null);

  // Camera-input UI state. `camActive` = the hand tracker is currently driving
  // the blade; `camOverlay` = the permission "rite" is up; `camBusy` = a
  // start()/getUserMedia is in flight (buttons disabled).
  const [camActive, setCamActive] = useState(false);
  const [camOverlay, setCamOverlay] = useState(false);
  const [camBusy, setCamBusy] = useState(false);
  // The guided First Lesson overlay (null while not training).
  const [lessonView, setLessonView] = useState<LessonView | null>(null);

  // Discrete HUD state (never per-frame).
  const status = useAppStore((s) => s.session.status);
  const score = useAppStore((s) => s.score.score);
  const lives = useAppStore((s) => s.score.lives);
  const level = useAppStore((s) => s.score.level);
  const focus = useAppStore((s) => s.score.focus);
  const filesSliced = useAppStore((s) => s.score.filesSliced);
  const bestCombo = useAppStore((s) => s.score.bestCombo);

  const [bestScore, setBestScore] = useState(0); // all-time best (this browser)
  const [count, setCount] = useState<string | null>(null); // 3·2·1·Go
  const [focusOn, setFocusOn] = useState(false); // slow-time veil
  // The HUD button is a master mute for all game audio; its state is persisted
  // (settings.sound.muted) so a reload honours it, independent of the per-bus
  // Strikes/Music prefs.
  const [soundOn, setSoundOn] = useState(
    () => !useAppStore.getState().settings.sound.muted
  );
  const [toast, setToast] = useState("");

  const clearTimers = () => {
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current = [];
  };

  // Guards a single best-score record per attempt (StrictMode double-invokes
  // the game-over effect in dev).
  const recordedRef = useRef(false);

  // Resume WebAudio and start the chosen soundtrack. The HUD button is a master
  // mute; under it Strikes (sfx) and Music are independent buses driven by their
  // settings toggles. Idempotent: startMusic() no-ops once the track is playing.
  const armAudio = useCallback(() => {
    // Unlock the context and enter the game's soundtrack scene: mute + strikes
    // are applied from the store, and (for drive) the track rolls to a fresh
    // one as we arrive from the menu. Idempotent within the scene.
    unlockAudio();
    enterScene("game");
  }, []);

  // 3 · 2 · 1 · GO, then start the run. Input is gated until GO simply because
  // the engine loop isn't started until then. The soundtrack rises in with the
  // countdown (autoplay is already unlocked by the click that opened /game; the
  // gesture listener below is a fallback for stricter browsers).
  const runCountdown = () => {
    clearTimers();
    armAudio();
    ["3", "2", "1"].forEach((n, i) =>
      timersRef.current.push(window.setTimeout(() => setCount(n), i * 700))
    );
    timersRef.current.push(
      window.setTimeout(() => {
        setCount("Go");
        gameRef.current?.start("classic");
        recordedRef.current = false; // fresh attempt — allow one record on death
      }, 2100)
    );
    timersRef.current.push(window.setTimeout(() => setCount(null), 2850));
  };

  // Run the guided First Lesson (see game/lesson.ts): the engine enters training
  // and the controller drives three phases off slice/bulletTime/punch events.
  // On finish it hands off to the real countdown.
  const startLesson = () => {
    const game = gameRef.current;
    if (!game) return;
    clearTimers();
    armAudio(); // the soundtrack rises with the lesson, as it does the countdown
    const lesson = new Lesson(game, {
      onView: setLessonView,
      onToast: showToast,
      onFinish: () => {
        lessonRef.current = null;
        setLessonView(null);
        runCountdown();
      },
    });
    lessonRef.current = lesson;
    lesson.start();
  };

  // First entry into play: the First Lesson if it's due, else straight to the
  // countdown. `?trial=1` forces the lesson, `?trial=0` suppresses it; otherwise
  // it runs once per browser (localStorage) and is skipped when the player
  // prefers reduced motion. Runs exactly once — later camera toggles resume.
  const beginPlay = () => {
    if (playBegunRef.current) return;
    playBegunRef.current = true;
    const trialParam = searchParams.get("trial");
    const reduced =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const trialDue =
      trialParam !== "0" &&
      !reduced &&
      (trialParam === "1" || !loadTrialDone());
    if (trialDue) startLesson();
    else runCountdown();
  };

  // Swap the live blade to the webcam hand tracker. Pops the browser's own
  // camera prompt (behind the rite the player already accepted), then hot-swaps
  // the pointer into the running game — the mouse blade keeps playing until this
  // resolves. Returns whether the camera came up; on failure we stay on mouse.
  const enableCam = useCallback(async () => {
    const game = gameRef.current;
    const renderer = rendererRef.current;
    const video = videoRef.current;
    if (!game || !renderer || !video || camSwapRef.current) return false;
    camSwapRef.current = true;
    setCamBusy(true);
    try {
      // Two-swords mode (Dojo setting) tracks both hands → the game builds a
      // blade per pointer slot. One hand otherwise.
      const twoSwords = useAppStore.getState().settings.hand.twoSwords;
      const tracker = new HandTracker(video, twoSwords ? 2 : 1);
      await tracker.start();
      const old = pointerRef.current;
      pointerRef.current = tracker;
      game.setPointer(tracker);
      old?.stop();
      video.style.display = "block"; // show the mirrored preview
      renderer.setBackground?.(null); // transparent → camera shows through
      setCamActive(true);
      achievements.setCamMode(true); // cam-only gesture secrets are reachable now (§F)
      return true;
    } catch (err) {
      console.error("Hand tracking unavailable, staying on the mouse", err);
      showToast("Camera unavailable — fighting with The Blade");
      return false;
    } finally {
      setCamBusy(false);
      camSwapRef.current = false;
    }
  }, []);

  // Swap back to the mouse blade and release the camera stream/model.
  const disableCam = useCallback(async () => {
    const game = gameRef.current;
    const renderer = rendererRef.current;
    const stage = stageRef.current;
    const video = videoRef.current;
    if (!game || !renderer || !stage || camSwapRef.current) return;
    camSwapRef.current = true;
    try {
      const mouse = new MousePointer(stage);
      await mouse.start();
      const old = pointerRef.current;
      pointerRef.current = mouse;
      game.setPointer(mouse);
      old?.stop(); // stops the tracker → releases the camera
      if (video) video.style.display = "none";
      renderer.setBackground?.(FIELD_BG);
      setCamActive(false);
      achievements.setCamMode(false);
    } finally {
      camSwapRef.current = false;
    }
  }, []);

  // Open the camera rite. Pauses any run in progress so the player never loses
  // lives behind the overlay (a no-op before the first countdown).
  const openCamOverlay = useCallback(() => {
    gameRef.current?.pause();
    setCamOverlay(true);
  }, []);

  // Close the rite and get back to playing: start the very first run here, or
  // resume the one we paused when opening it.
  const dismissCamOverlay = useCallback(() => {
    setCamOverlay(false);
    if (!playBegunRef.current) beginPlay();
    else gameRef.current?.resume();
  }, []);

  // Rite "Allow": bring up the camera (toast + mouse fallback on failure),
  // then get on with the game either way.
  const allowCam = useCallback(async () => {
    await enableCam();
    dismissCamOverlay();
  }, [enableCam, dismissCamOverlay]);

  // Whether the browser already holds a camera grant, so getUserMedia won't
  // prompt. Permissions API is best-effort (unsupported/errors → assume not).
  const camAlreadyGranted = useCallback(async () => {
    try {
      const status = await navigator.permissions?.query({
        name: "camera" as PermissionName,
      });
      return status?.state === "granted";
    } catch {
      return false;
    }
  }, []);

  // Enter hand mode. When the camera is already granted there's nothing to
  // explain — swap the tracker in straight away and skip the rite. Otherwise
  // show the overlay so the first-ever getUserMedia prompt is expected.
  const requestCam = useCallback(async () => {
    if (await camAlreadyGranted()) {
      const ok = await enableCam();
      if (!ok) openCamOverlay(); // grant vanished mid-flight — explain + retry
      else if (!playBegunRef.current) beginPlay();
      return;
    }
    openCamOverlay();
  }, [camAlreadyGranted, enableCam, openCamOverlay]);

  // ---- boot: renderer → pointer → game → countdown (once per mount) ----
  useEffect(() => {
    if (initStartedRef.current) return;
    initStartedRef.current = true;

    (async () => {
      const canvas = canvasRef.current!;
      const stage = stageRef.current!;
      const renderer = new PixiRenderer(canvas);
      try {
        await renderer.init();
      } catch (err) {
        console.error("Renderer init failed", err);
        return;
      }
      rendererRef.current = renderer;
      renderer.resize(canvas.clientWidth, canvas.clientHeight);

      // Always boot on the mouse: it needs no permission, so there is always a
      // playable blade behind the camera rite. The webcam tracker is opt-in and
      // swapped in live (enableCam) once the player grants the camera — never
      // popping getUserMedia without the explaining overlay in front of it.
      const mouse = new MousePointer(stage);
      await mouse.start();
      pointerRef.current = mouse;
      renderer.setBackground?.(FIELD_BG);

      const onState = (s: GameState) => useAppStore.getState().setGameState(s);
      // Achievements: the engine needs the live level (for the "no-damage"
      // mastery seal); cam-only secrets are gated by setCamMode, toggled on the
      // live camera swap (enableCam/disableCam). See DESIGN_DECISIONS §A1.
      achievements.setLevelGetter(() => useAppStore.getState().score.level);
      // One decoupled GameEvents sink fans out to both consumers: the lesson
      // controller (while one is running) and the achievements engine. The game
      // core never imports either. Achievements are suppressed during the First
      // Lesson — it's a training sandbox (no runStart/runEnd), so a tutorial cut
      // or focus-drain must not hand out seals (e.g. first-cut, iaijutsu).
      const game = new Game(mouse, onState, renderer, audioRef.current!, {
        emit: (e) => {
          if (lessonRef.current) lessonRef.current.onEvent(e);
          else achievements.emit(e);
        },
      });
      gameRef.current = game;
      game.resize(canvas.clientWidth, canvas.clientHeight);

      // DEV-only: keys 1–5 force-spawn a legend of each effect (golden / violet
      // / confetti / fireworks / joker) so the explosions can be previewed on
      // demand — legends are otherwise rare. Stripped from production builds.
      if (import.meta.env.DEV) {
        const effects = [
          "golden",
          "violet",
          "confetti",
          "fireworks",
          "joker",
        ] as const;
        window.addEventListener("keydown", (e) => {
          const i = "12345".indexOf(e.key);
          if (i >= 0) gameRef.current?.forceSpawnLegend(effects[i]);
        });
      }

      // ?mode=cam enters hand mode: skip straight to the tracker if the camera
      // is already granted, else pre-open the rite (nothing has started yet, so
      // pause() is a no-op). Otherwise begin play — First Lesson if due, else
      // the countdown.
      if (wantedCam) void requestCam();
      else beginPlay();
    })();
  }, []);

  // ---- teardown on real unmount (route away) ----
  useEffect(() => {
    const audio = audioRef.current!;
    return () => {
      clearTimers();
      lessonRef.current?.stop();
      gameRef.current?.stop();
      pointerRef.current?.stop();
      rendererRef.current?.destroy();
      gameRef.current = null;
      pointerRef.current = null;
      rendererRef.current = null;
      // The engine is shared and keeps playing into the lobby — don't dispose
      // it. Just lift the bullet-time low-pass/tempo in case we left mid-slow-mo.
      audio.bulletTime(false);
    };
  }, []);

  // ---- Escape skips the First Lesson (no-op when none is running) ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") lessonRef.current?.skip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- fallback: arm audio on the first in-game gesture ----
  // The countdown already arms the soundtrack; this only matters if a stricter
  // browser left the AudioContext suspended until a gesture on this page.
  useEffect(() => {
    window.addEventListener("pointerdown", armAudio, { once: true });
    window.addEventListener("keydown", armAudio, { once: true });
    return () => {
      window.removeEventListener("pointerdown", armAudio);
      window.removeEventListener("keydown", armAudio);
    };
  }, [armAudio]);

  // ---- keep the engine sized to the displayed canvas ----
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => {
      gameRef.current?.resize(canvas.clientWidth, canvas.clientHeight);
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  // ---- focus veil: track Shift held (the slow-time gesture in mouse mode) ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Shift") setFocusOn(e.type === "keydown");
    };
    const onBlur = () => setFocusOn(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // ---- score pop on change ----
  useEffect(() => {
    const el = scoreRef.current;
    if (!el) return;
    el.classList.remove("is-pop");
    void el.offsetWidth; // reflow to restart the animation
    el.classList.add("is-pop");
  }, [score]);

  // ---- on death: bank the run into the local records (this browser) ----
  // The engine sets the final score and the gameover phase in one snapshot, so
  // `score` here is final. `recordedRef` makes the record fire once (StrictMode
  // double-invokes this effect in dev).
  useEffect(() => {
    if (status !== "gameover") return;
    if (recordedRef.current) return;
    recordedRef.current = true;
    const discipline: Discipline =
      pointerRef.current?.kind === "hand" ? "hand" : "blade";
    setBestScore(recordRun(score, discipline));
  }, [status, score]);

  // ---- "Professional Optimism": a thumbs-up right after losing (cam mode) ----
  // The game loop stops reading the pointer at game over (killcam uses a separate
  // branch, Game.ts), so the overlay can own the read with no double-read.
  // Recognition stays on-device; only the unlocked id ever leaves (privacy §3).
  useEffect(() => {
    if (status !== "gameover" || !camActive) return;
    let raf = 0;
    const tick = () => {
      const pts = pointerRef.current?.read();
      if (pts) {
        for (const p of pts) {
          if (p.gesture) achievements.emit({ type: "gesture", id: p.gesture });
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [status, camActive]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(""), 2200);
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    const audio = audioRef.current;
    if (audio) {
      audio.unlock();
      audio.setMuted(!next); // master mute: silences music + strikes together
    }
    // Persist the master-mute state; the per-bus Strikes/Music prefs are left
    // untouched (they keep playing under the mute and return on unmute).
    useAppStore.getState().setMuted(!next);
  };

  const playAgain = () => runCountdown();
  const toMenu = () => navigate("/");
  // Camera button: leave hand mode straight away, or enter it (rite only when
  // the camera isn't already granted).
  const onCam = () => (camActive ? void disableCam() : void requestCam());

  const kiPct = Math.round(focus * 100);
  const kiReady = focus >= KI_READY;
  const showVeil = focusOn && status === "playing" && focus > 0;

  // Achievements on the results card: seals earned this run + the next goal — the
  // "unfinished business" hook (DESIGN_DECISIONS §D2). Read at render; the engine
  // has already processed runEnd synchronously by the time status flips.
  const earned = status === "gameover" ? achievements.runUnlocksSnapshot() : [];
  const nextGoal = status === "gameover" ? achievements.nextGoal() : null;

  return (
    <div className={`game-stage${showVeil ? " is-focus" : ""}`} ref={stageRef}>
      {/* Scene: art backdrop (Pixi canvas) + reserved webcam (PR D) */}
      <video ref={videoRef} className="game-camera" playsInline muted />
      {/* Dims the busy camera feed so it doesn't fight the game — a vignette
          keeps the centre (where the hand plays) readable. Below the canvas,
          so the blade and files stay full-strength. */}
      {camActive && <div className="game-cam-scrim" aria-hidden="true" />}
      <canvas ref={canvasRef} className="game-canvas" />
      {showVeil && <div className="game-veil" aria-hidden="true" />}

      {/* HUD */}
      {status !== "gameover" && (
        <header className="hud">
          <div className="hud__left">
            <div className="stat">
              <span className="stat__label">Level</span>
              <span className="stat__value">{level}</span>
            </div>
            <div className="stat">
              <span className="stat__label">Score</span>
              <span
                className="stat__value stat__value--score"
                ref={scoreRef}
              >
                {score}
              </span>
            </div>
          </div>

          <div className="hud__center">
            <div
              className={`ki${kiReady ? " is-ready" : ""}`}
              role="progressbar"
              aria-label="Focus / super strike energy"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={kiPct}
              title="Focus — hold Shift · Super — Space when full"
            >
              <span className="ki__label">KI</span>
              <span className="ki__track">
                <i className="ki__fill" style={{ width: `${kiPct}%` }} />
              </span>
              <span className="ki__ready" aria-hidden="true">
                Ready
              </span>
            </div>
          </div>

          <div className="hud__right">
            <div className="lives" aria-label={`${lives} lives`}>
              {Array.from({ length: Math.max(0, lives) }).map((_, i) => (
                <span className="life" key={i}>
                  <HeartIcon />
                </span>
              ))}
            </div>
            <span className="hud__sep" aria-hidden="true" />
            <button
              className="btn-icon"
              type="button"
              aria-label={soundOn ? "Turn sound off" : "Turn sound on"}
              aria-pressed={soundOn}
              title="Sound"
              onClick={toggleSound}
            >
              <SoundIcon />
            </button>
            <button
              className={`btn-icon${camActive ? " is-active" : ""}`}
              type="button"
              aria-label={camActive ? "Switch to the mouse blade" : "Play with the camera"}
              aria-pressed={camActive}
              title={camActive ? "Hand tracking on" : "Camera mode"}
              onClick={onCam}
              disabled={camBusy}
            >
              <CamIcon />
            </button>
            <button
              className="btn-icon"
              type="button"
              aria-label="Back to the menu"
              title="Menu"
              onClick={toMenu}
            >
              <ExitIcon />
            </button>
          </div>
        </header>
      )}

      <p className="hint">
        {camActive ? (
          <>
            Slash with your index finger · <b>open palm</b> — focus, time slows ·{" "}
            <b>punch</b> the camera — super strike when KI is full
          </>
        ) : (
          <>
            Hold the mouse and slash · <b>Shift</b> — focus, time slows ·{" "}
            <b>Space</b> — super strike when KI is full
          </>
        )}
      </p>

      {/* Camera "rite": explains the webcam use and pops the browser prompt only
          after the player opts in. Pre-opened by ?mode=cam and by the HUD camera
          button; the mouse blade keeps the run playable underneath. */}
      {camOverlay && (
        <div
          className="cam-rite is-open"
          role="dialog"
          aria-modal="true"
          aria-labelledby="camRiteTitle"
        >
          <div className="cam-rite__panel">
            <div className="cam-rite__icon" aria-hidden="true">
              <CamIcon />
            </div>
            <h2 className="cam-rite__title" id="camRiteTitle">
              Fight with your hand
            </h2>
            <p className="cam-rite__body">
              Grant the camera and your index finger becomes the blade. Video is
              processed on your device only — nothing is recorded or uploaded.
            </p>
            <ul className="cam-rite__gestures">
              <li>
                <Gesture emoji="👆" label="pointing finger" />
                <b>Point your finger</b> and swing to slice — your fingertip is
                the blade
              </li>
              <li>
                <Gesture emoji="✋" label="open palm" />
                <b>Open your hand flat</b> to slow time
              </li>
              <li>
                <Gesture emoji="👊" label="fist" />
                <b>Punch toward the camera</b> for the super strike when KI is
                full
              </li>
            </ul>
            <div className="cam-rite__actions">
              <button
                className="btn-provider"
                type="button"
                onClick={allowCam}
                disabled={camBusy}
              >
                <span>{camBusy ? "Starting camera…" : "Allow camera"}</span>
              </button>
              <button
                className="btn-provider"
                type="button"
                onClick={dismissCamOverlay}
                disabled={camBusy}
              >
                <span>Not now — use the mouse</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* First Lesson — the one-time guided trial (slash · focus · super) */}
      {lessonView?.visible && (
        <div className="lesson is-open" role="status" aria-live="polite">
          <div className="lesson__seals" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <i key={i} className={i < lessonView.seals ? "is-lit" : ""} />
            ))}
          </div>
          <p className="lesson__line" key={lessonView.step}>
            <b className="lesson__num">{LESSON_ROMAN[lessonView.step]}</b>
            <span className="lesson__text">
              <LessonLine step={lessonView.step} isHand={camActive} />
            </span>
          </p>
          {lessonView.showSkip && (
            <button
              className="lesson__skip"
              type="button"
              onClick={() => lessonRef.current?.skip()}
            >
              Skip the lesson
            </button>
          )}
        </div>
      )}

      {/* Countdown — 3 · 2 · 1 · GO before every battle */}
      {count !== null && (
        <div className="countdown" aria-hidden="true">
          <span
            key={count}
            className={`countdown__num is-beat${count === "Go" ? " is-go" : ""}`}
          >
            {count}
          </span>
        </div>
      )}

      {/* Game over — hidden once "Play again" starts the countdown (status only
          flips to playing at "Go", so gate on the countdown to reveal 3·2·1). */}
      {status === "gameover" && count === null && (
        <div className="gameover is-open" role="dialog" aria-modal="true" aria-labelledby="goTitle">
          <div className="gameover__panel">
            <h2 className="gameover__title" id="goTitle">
              Game Over
            </h2>
            <p className="gameover__score">{score}</p>
            <dl className="gameover__stats">
              <div className="gostat">
                <dt>Sliced</dt>
                <dd>{filesSliced}</dd>
              </div>
              <div className="gostat">
                <dt>Best combo</dt>
                <dd>×{bestCombo}</dd>
              </div>
              <div className="gostat">
                <dt>All-time best</dt>
                <dd>{bestScore}</dd>
              </div>
            </dl>
            {score > 0 && score >= bestScore && (
              <p className="gameover__record">New personal best</p>
            )}

            {earned.length > 0 && (
              <div className="ach-earned">
                <span className="ach-earned__label">
                  {earned.length === 1 ? "Seal claimed" : `${earned.length} seals claimed`}
                </span>
                <div className="ach-earned__row">
                  {earned.map((a) => (
                    <span className="ach-chip" key={a.id}>
                      <Badge ach={a} size={30} />
                      {a.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {nextGoal && (
              <div className="next-goal">
                <Badge ach={nextGoal.ach} size={38} locked />
                <div className="next-goal__body">
                  <span className="next-goal__label">Next goal</span>
                  <span className="next-goal__name">{nextGoal.ach.name}</span>
                  <span className="ach-progress">
                    <span className="ach-progress__track">
                      <span
                        className="ach-progress__fill"
                        style={{ width: `${Math.round(nextGoal.ratio * 100)}%` }}
                      />
                    </span>
                    <span className="ach-progress__num">
                      {nextGoal.value} / {nextGoal.ach.target}
                    </span>
                  </span>
                </div>
              </div>
            )}

            <div className="gameover__actions">
              <button className="btn-provider" type="button" onClick={playAgain}>
                <span>Play again</span>
              </button>
              <button
                className="btn-provider"
                type="button"
                onClick={() => navigate("/leaderboard")}
              >
                <span>The board</span>
              </button>
              <button className="btn-provider" type="button" onClick={toMenu}>
                <span>Menu</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={`toast${toast ? " is-visible" : ""}`} role="status" aria-live="polite">
        {toast}
      </div>
    </div>
  );
}
