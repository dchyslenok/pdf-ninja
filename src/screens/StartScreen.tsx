import { useEffect, useRef, useState, useCallback } from "react";
import type {
  ReactNode,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAppStore } from "../store/useAppStore";
import { AmbientScene } from "../pixi/AmbientScene";
import { buildAudio } from "../lib/audio";
import type { AmbientAudio } from "../lib/audio";
import { enterScene, unlockAudio, lobbyWindOn } from "../audio/soundtrack";
import AuthModal from "../components/AuthModal";
import type { Identity } from "../components/AuthModal";
import {
  SoundIcon,
  ShurikenIcon,
  LeaderboardIcon,
  AchievementsIcon,
  SettingsIcon,
  AboutIcon,
} from "../components/icons";

const rand = (a: number, b: number) => a + Math.random() * (b - a);

const NAV = [
  { to: "/leaderboard", label: "Leaderboard", Icon: LeaderboardIcon },
  { to: "/achievements", label: "Achievements", Icon: AchievementsIcon },
  { to: "/settings", label: "Settings", Icon: SettingsIcon },
  { to: "/about", label: "About", Icon: AboutIcon },
];

interface ToastState {
  node: ReactNode;
  visible: boolean;
}

export default function StartScreen() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // The lobby sound button is a master mute (music + wind together), the same
  // `muted` flag the in-game HUD uses. Music (Drive tracks / koto theme) and
  // the wind ambience are chosen by their own Dojo prefs; see enterScene.
  const muted = useAppStore((s) => s.settings.sound.muted);
  const music = useAppStore((s) => s.settings.sound.music);
  const musicMode = useAppStore((s) => s.settings.sound.musicMode);
  const setMuted = useAppStore((s) => s.setMuted);
  const soundOn = !muted;
  const mode = useAppStore((s) => s.settings.mode);
  const profile = useAppStore((s) => s.profile);
  const createGuest = useAppStore((s) => s.createGuest);
  const signOutGuest = useAppStore((s) => s.signOutGuest);
  const authOpen = useAppStore((s) => s.ui.authOpen);
  const openAuth = useAppStore((s) => s.openAuth);
  const closeAuth = useAppStore((s) => s.closeAuth);

  // The player identity is a local guest nickname (this browser only) — there
  // is no account system. Null until a name is chosen.
  const identity: Identity | null = profile
    ? { kind: "guest", name: profile.nick, tag: "this browser only" }
    : null;

  const fxRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<AmbientScene | null>(null);
  const bgRef = useRef<HTMLDivElement>(null);
  const fogARef = useRef<HTMLDivElement>(null);
  const fogBRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const slashRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<AmbientAudio | null>(null);
  const startingRef = useRef(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined
  );

  const [toast, setToast] = useState<ToastState>({
    node: null,
    visible: false,
  });

  const burst = useCallback(
    (x: number, y: number, n: number) => sceneRef.current?.burst(x, y, n),
    []
  );

  const showToast = useCallback((node: ReactNode) => {
    setToast({ node, visible: true });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(
      () => setToast((t) => ({ ...t, visible: false })),
      2200
    );
  }, []);

  // ---- Pixi ambient scene + DOM-layer parallax ----
  useEffect(() => {
    const scene = new AmbientScene();
    sceneRef.current = scene;
    scene.init(fxRef.current!, {
      onParallax: (px: number, py: number) => {
        const set = (el: HTMLElement | null, depth: number) => {
          if (el)
            el.style.transform = `translate3d(${(px * depth).toFixed(2)}px, ${(
              py * depth * 0.7
            ).toFixed(2)}px, 0)`;
        };
        set(bgRef.current, 9);
        set(fogARef.current, 17);
        set(fogBRef.current, 25);
      },
    });
    return () => {
      scene.destroy();
      sceneRef.current = null;
    };
  }, []);

  // ---- lobby audio: the shared soundtrack + the music-off wind bed ----
  // Music (Drive playlist / koto theme) plays through the app-wide engine and
  // continues into the game; the synth wind only sings when music is off.
  const applyLobbyAudio = useCallback(() => {
    enterScene("menu");
    const sound = useAppStore.getState().settings.sound;
    const windShould = lobbyWindOn(sound);
    if (windShould && !audioRef.current) {
      audioRef.current = buildAudio(
        () => useAppStore.getState().settings.sound.volume / 100
      );
    }
    audioRef.current?.setOn(windShould);
  }, []);

  // Arm on the first gesture (browsers block autoplay); also apply right away so
  // a return from the game — where the context is already unlocked — sings at
  // once and rolls to a fresh track.
  useEffect(() => {
    const arm = () => {
      window.removeEventListener("pointerdown", arm);
      unlockAudio();
      applyLobbyAudio();
    };
    window.addEventListener("pointerdown", arm);
    applyLobbyAudio();
    return () => window.removeEventListener("pointerdown", arm);
  }, [applyLobbyAudio]);

  useEffect(
    () => () => {
      clearTimeout(toastTimer.current);
      // Stop the wind on leave; the shared music keeps playing into the game.
      audioRef.current?.destroy();
      audioRef.current = null;
    },
    []
  );

  // ---- deep link: leaderboard's "Carve my name" / "Sign in" ----
  useEffect(() => {
    if (searchParams.get("auth") === "1") {
      openAuth();
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [searchParams, openAuth]);

  const toggleSound = (e: ReactMouseEvent<HTMLButtonElement>) => {
    // Master mute for the whole lobby mix (music + wind).
    setMuted(soundOn); // currently on → mute
    unlockAudio();
    applyLobbyAudio();
    const r = e.currentTarget.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, 6);
  };

  const onStart = (e: ReactMouseEvent<HTMLButtonElement>) => {
    if (startingRef.current) return;
    startingRef.current = true;
    const r = e.currentTarget.getBoundingClientRect();
    burst(r.left + r.width * 0.5, r.top + r.height * 0.5, 26);
    startRef.current?.classList.add("is-cutting");

    setTimeout(() => {
      slashRef.current?.classList.add("is-active");
      burst(window.innerWidth * 0.5, window.innerHeight * 0.45, 30);
    }, 180);
    setTimeout(() => veilRef.current?.classList.add("is-active"), 620);
    const url = mode === "mouse" ? "/game" : "/game?mode=cam";
    setTimeout(() => navigate(url), 1500);
  };

  const onStartHover = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    burst(rand(r.left, r.right), r.top + r.height / 2, 8);
  };

  const onNav = (e: ReactMouseEvent<HTMLButtonElement>, to: string) => {
    const r = e.currentTarget.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, 7);
    navigate(to);
  };

  // The name is stored locally (this browser only). No network, so it always
  // succeeds — the async signature matches the modal's contract.
  const handleCreateGuest = async (nick: string): Promise<string | null> => {
    createGuest(nick);
    closeAuth();
    burst(window.innerWidth - 90, 40, 14);
    showToast(
      <>
        Welcome, <em>{nick}</em>
      </>
    );
    return null;
  };

  const handleSignOut = () => {
    signOutGuest(); // clear the local guest profile (no-op if none)
    showToast("Your name is forgotten — the shadow leaves no trace");
  };

  return (
    <>
      <h1 className="sr-only">PDF Ninja</h1>

      {/* Parallax scene */}
      <div className="scene" aria-hidden="true">
        <div className="layer layer--bg" ref={bgRef} />
        <div className="layer layer--fog layer--fog-a" ref={fogARef} />
        <div className="layer layer--fog layer--fog-b" ref={fogBRef} />
        <div className="layer layer--fx" ref={fxRef} />
        <div className="layer layer--vignette" />
      </div>

      {/* Required attribution while the koto menu theme (Classic mode) plays.
          Kevin MacLeod, CC BY 4.0 — see public/audio/menu/CREDITS.md. */}
      {music && !muted && musicMode === "classic" && (
        <aside className="music-credit" role="note" aria-label="Music credit">
          <span className="music-credit__note">
            ♪ Kevin MacLeod · incompetech.com
          </span>
        </aside>
      )}

      {/* HUD: top-right */}
      <header className="hud-top">
        <div className="hud-top__group">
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

          {!identity ? (
            <button
              className="btn-hud btn-hud--solid"
              type="button"
              onClick={openAuth}
            >
              <span>Set name</span>
            </button>
          ) : (
            <button
              className="btn-hud btn-hud--solid hud-profile"
              type="button"
              onClick={openAuth}
            >
              <span className="hud-profile__avatar" aria-hidden="true">
                {identity.name[0].toUpperCase()}
              </span>
              <span className="hud-profile__nick">{identity.name}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main menu */}
      <main className="menu">
        <button
          className="btn-start"
          type="button"
          ref={startRef}
          onClick={onStart}
          onPointerEnter={onStartHover}
        >
          <span className="sr-only">Start game</span>
          <span className="btn-start__half btn-start__half--top" aria-hidden="true">
            <i>
              <b>S</b><b>t</b><b>a</b><b>r</b><b>t</b>
            </i>
          </span>
          <span className="btn-start__half btn-start__half--bottom" aria-hidden="true">
            <i>
              <b>S</b><b>t</b><b>a</b><b>r</b><b>t</b>
            </i>
          </span>
          <span className="btn-start__cutline" aria-hidden="true" />
          <span className="btn-start__slash" aria-hidden="true" />
        </button>

        <nav className="menu-nav" aria-label="Game menu">
          {NAV.map(({ to, label, Icon }, i) => (
            <span key={to} style={{ display: "contents" }}>
              {i > 0 && (
                <span className="menu-nav__sep" aria-hidden="true">
                  ✦
                </span>
              )}
              <button
                className="btn-nav"
                type="button"
                onClick={(e) => onNav(e, to)}
              >
                <Icon />
                <span>{label}</span>
              </button>
            </span>
          ))}
        </nav>
      </main>

      {/* Screen slash + loading veil (signature transition) */}
      <div className="slash-fx" ref={slashRef} aria-hidden="true">
        <span className="slash-fx__trail" />
        <span className="slash-fx__flash" />
      </div>
      <div className="veil" ref={veilRef} aria-hidden="true">
        <ShurikenIcon />
        <span className="veil__label">Loading</span>
      </div>

      <AuthModal
        open={authOpen}
        identity={identity}
        onClose={closeAuth}
        onCreateGuest={handleCreateGuest}
        onSignOut={handleSignOut}
      />

      <div
        className={`toast${toast.visible ? " is-visible" : ""}`}
        role="status"
        aria-live="polite"
      >
        {toast.node}
      </div>
    </>
  );
}
