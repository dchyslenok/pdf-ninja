import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { useAppStore } from "../store/useAppStore";
import type { LeadingHand } from "../store/useAppStore";
import type { MusicMode } from "../audio/AudioEngine";
import { AmbientScene } from "../pixi/AmbientScene";
import { BackIcon } from "../components/icons";
import "../styles/settings.css";

// The Dojo — settings. Ready your stance before the duel. The hero choice is
// the WEAPON (control mode), which is also the discipline you're ranked on.
// Ported 1:1 from the design prototype (art-tmp/settings.html); the mock
// localStorage store is replaced by the shared Zustand settings + auth state.
export default function SettingsScreen() {
  const navigate = useNavigate();
  const fxRef = useRef<HTMLDivElement>(null);

  const mode = useAppStore((s) => s.settings.mode);
  const setMode = useAppStore((s) => s.setMode);
  const sound = useAppStore((s) => s.settings.sound);
  const setAmbience = useAppStore((s) => s.setAmbience);
  const setSfx = useAppStore((s) => s.setSfx);
  const setVolume = useAppStore((s) => s.setVolume);
  const setMusic = useAppStore((s) => s.setMusic);
  const setMusicMode = useAppStore((s) => s.setMusicMode);
  const hand = useAppStore((s) => s.settings.hand);
  const setHandSensitivity = useAppStore((s) => s.setHandSensitivity);
  const setLeadingHand = useAppStore((s) => s.setLeadingHand);
  const setTwoSwords = useAppStore((s) => s.setTwoSwords);
  const profile = useAppStore((s) => s.profile);
  const signOutGuest = useAppStore((s) => s.signOutGuest);

  // ---- camera preview (hand stance) ----
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camLive, setCamLive] = useState(false);
  const [camErr, setCamErr] = useState<string | null>(null);

  const stopCam = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamLive(false);
  }, []);

  const enableCam = useCallback(async () => {
    setCamErr(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCamLive(true);
    } catch {
      setCamErr("Camera blocked — allow access in the browser, then try again.");
    }
  }, []);

  // Free the camera when leaving hand mode, when the tab hides, and on unmount.
  useEffect(() => {
    if (mode !== "hand") stopCam();
  }, [mode, stopCam]);

  useEffect(() => {
    const onHide = () => stopCam();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      stopCam();
    };
  }, [stopCam]);

  // ---- scene + nav ----
  useEffect(() => {
    const scene = new AmbientScene();
    scene.init(fxRef.current!, { ash: true, embers: false });
    return () => scene.destroy();
  }, []);

  const leave = useCallback(() => {
    stopCam();
    navigate("/");
  }, [stopCam, navigate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") leave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leave]);

  const isMouse = mode === "mouse";
  const soundOff = !sound.ambience && !sound.sfx && !sound.music;

  const repeatLesson = () =>
    navigate(isMouse ? "/game?trial=1" : "/game?mode=cam&trial=1");

  return (
    <>
      <h1 className="sr-only">PDF Ninja — settings, the dojo</h1>

      <div className="scene" aria-hidden="true">
        <div className="layer dojo-bg" />
        <div className="layer layer--vignette" />
        <div className="layer layer--fx" ref={fxRef} />
      </div>

      <main className="dojo" tabIndex={0} role="region" aria-label="Settings">
        <div className="dojo__inner">
          <div className="dojo__head">
            <button
              className="btn-icon"
              type="button"
              aria-label="Back to the menu"
              title="Menu"
              onClick={leave}
            >
              <BackIcon />
            </button>
            <h2 className="dojo__title">The Dojo</h2>
          </div>
          <p className="dojo__sub">Ready your stance before the duel.</p>

          {/* ===== WEAPON — the hero choice ===== */}
          <section className="sect">
            <h3 className="sect__sign">
              Choose your weapon
              <span className="sect__hint">
                The path you train is the ladder you climb
              </span>
            </h3>

            <div className="weapon" role="radiogroup" aria-label="Control mode">
              <button
                className={`weapon__card${
                  !isMouse && !hand.twoSwords ? " is-chosen" : ""
                }`}
                role="radio"
                aria-checked={!isMouse && !hand.twoSwords}
                type="button"
                onClick={() => {
                  setMode("hand");
                  setTwoSwords(false);
                }}
              >
                <span className="weapon__seal" aria-hidden="true">
                  <CheckIcon />
                </span>
                <HandGlyph className="weapon__ic" />
                <span className="weapon__txt">
                  <span className="weapon__name">Empty Hand</span>
                  <span className="weapon__mode">Camera · gesture</span>
                  <span className="weapon__desc">
                    Your bare hand is the blade. Needs a webcam.
                  </span>
                </span>
              </button>

              <button
                className={`weapon__card${isMouse ? " is-chosen" : ""}`}
                role="radio"
                aria-checked={isMouse}
                type="button"
                onClick={() => setMode("mouse")}
              >
                <span className="weapon__seal" aria-hidden="true">
                  <CheckIcon />
                </span>
                <BladeGlyph className="weapon__ic" />
                <span className="weapon__txt">
                  <span className="weapon__name">The Blade</span>
                  <span className="weapon__mode">Cursor · mouse</span>
                  <span className="weapon__desc">
                    Guide the katana with your pointer. Nothing to set up.
                  </span>
                </span>
              </button>

              <button
                className={`weapon__card${
                  !isMouse && hand.twoSwords ? " is-chosen" : ""
                }`}
                role="radio"
                aria-checked={!isMouse && hand.twoSwords}
                type="button"
                onClick={() => {
                  setMode("hand");
                  setTwoSwords(true);
                }}
              >
                <span className="weapon__seal" aria-hidden="true">
                  <CheckIcon />
                </span>
                <SwordsGlyph className="weapon__ic" />
                <span className="weapon__txt">
                  <span className="weapon__name">Two Swords</span>
                  <span className="weapon__mode">Camera · both hands</span>
                  <span className="weapon__desc">
                    A blade in each hand. Needs a webcam and room in frame.
                  </span>
                </span>
              </button>
            </div>

            {/* stance — contextual panel below the cards */}
            <div className="stance">
              {isMouse ? (
                <div className="stance__calm">
                  <BladeGlyph />
                  <span>
                    Hold the mouse and the katana follows your cursor. No
                    calibration, no camera — just the blade.
                  </span>
                </div>
              ) : (
                <div className="stance__cam">
                  <div className={`cam-frame${camLive ? " is-live" : ""}`}>
                    <span className="cam-frame__live-tag" aria-hidden="true">
                      <i />
                      Live
                    </span>
                    <video ref={videoRef} autoPlay playsInline muted />
                    <div className="cam-frame__idle">
                      <CamOffIcon />
                      <p>Grant camera access to preview and calibrate your reach.</p>
                    </div>
                  </div>

                  <div className="stance__controls">
                    <button
                      className="btn-enable"
                      type="button"
                      onClick={camLive ? stopCam : enableCam}
                    >
                      {camLive ? "Stop camera" : "Enable camera"}
                    </button>
                    {camErr && (
                      <p className="cam-err" role="alert">
                        {camErr}
                      </p>
                    )}

                    <div className="field">
                      <div className="field__label">
                        <span className="field__name">Gesture reach</span>
                        <span className="field__note">
                          How far a swing must travel to cut
                        </span>
                      </div>
                      <div className="field__control">
                        <input
                          className="slider"
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          aria-label="Gesture reach"
                          value={hand.sensitivity}
                          style={{ "--val": `${hand.sensitivity}%` } as CSSProperties}
                          onChange={(e) => setHandSensitivity(+e.target.value)}
                        />
                        <span className="slider__val">{hand.sensitivity}</span>
                      </div>
                    </div>

                    <div className="field">
                      <div className="field__label">
                        <span className="field__name">Leading hand</span>
                      </div>
                      <div className="field__control">
                        <div
                          className="seg"
                          role="radiogroup"
                          aria-label="Leading hand"
                        >
                          {(["left", "right"] as LeadingHand[]).map((h) => (
                            <button
                              key={h}
                              className={`seg__opt${
                                hand.hand === h ? " is-active" : ""
                              }`}
                              role="radio"
                              aria-checked={hand.hand === h}
                              type="button"
                              onClick={() => setLeadingHand(h)}
                            >
                              {h === "left" ? "Left" : "Right"}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <p className="privacy">
                      <LockIcon />
                      <span>
                        Your camera stays on this device — video is read{" "}
                        <em>locally</em> to track your hand and is never uploaded
                        or recorded.
                      </span>
                    </p>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* ===== TRAINING ===== */}
          <section className="sect">
            <h3 className="sect__sign">Training</h3>
            <div className="field">
              <div className="field__label">
                <span className="field__name">The First Lesson</span>
                <span className="field__note">
                  Three cuts to master: slash, focus, super strike
                </span>
              </div>
              <div className="field__control">
                <button className="btn-acc" type="button" onClick={repeatLesson}>
                  Repeat the lesson
                </button>
              </div>
            </div>
          </section>

          {/* ===== SOUND ===== */}
          <section className="sect">
            <h3 className="sect__sign">Sound</h3>
            <div className="field">
              <div className="field__label">
                <span className="field__name">Ambience</span>
                <span className="field__note">Moonlit wind & smoldering embers</span>
              </div>
              <div className="field__control">
                <Toggle
                  label="Ambience"
                  on={sound.ambience}
                  onToggle={() => setAmbience(!sound.ambience)}
                />
              </div>
            </div>
            <div className="field">
              <div className="field__label">
                <span className="field__name">Strikes</span>
                <span className="field__note">
                  Blade slashes & super-strike impact
                </span>
              </div>
              <div className="field__control">
                <Toggle
                  label="Strikes"
                  on={sound.sfx}
                  onToggle={() => setSfx(!sound.sfx)}
                />
              </div>
            </div>
            <div className="field">
              <div className="field__label">
                <span className="field__name">Music</span>
                <span className="field__note">The soundtrack that carries the duel</span>
              </div>
              <div className="field__control">
                <Toggle
                  label="Music"
                  on={sound.music}
                  onToggle={() => setMusic(!sound.music)}
                />
              </div>
            </div>
            <div className={`field${!sound.music ? " is-off" : ""}`}>
              <div className="field__label">
                <span className="field__name">Soundtrack</span>
                <span className="field__note">
                  Classic — a self-contained ninja soundtrack · Drive — your own
                  tracks (drop files in public/audio/drive)
                </span>
              </div>
              <div className="field__control">
                <div className="seg" role="radiogroup" aria-label="Soundtrack">
                  {(["classic", "drive"] as MusicMode[]).map((m) => (
                    <button
                      key={m}
                      className={`seg__opt${
                        sound.musicMode === m ? " is-active" : ""
                      }`}
                      role="radio"
                      aria-checked={sound.musicMode === m}
                      type="button"
                      disabled={!sound.music}
                      onClick={() => setMusicMode(m)}
                    >
                      {m === "drive" ? "Drive" : "Classic"}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className={`field${soundOff ? " is-off" : ""}`}>
              <div className="field__label">
                <span className="field__name">Volume</span>
              </div>
              <div className="field__control">
                <input
                  className="slider"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  aria-label="Volume"
                  disabled={soundOff}
                  value={sound.volume}
                  style={{ "--val": `${sound.volume}%` } as CSSProperties}
                  onChange={(e) => setVolume(+e.target.value)}
                />
                <span className="slider__val">{sound.volume}</span>
              </div>
            </div>
          </section>

          {/* ===== NAME (local, this browser) ===== */}
          <section className="sect">
            <h3 className="sect__sign">Your name</h3>
            <Account
              guestNick={profile?.nick}
              onSetName={() => navigate("/?auth=1")}
              onForget={signOutGuest}
            />
          </section>
        </div>
      </main>
    </>
  );
}

// ---- cut-steel toggle switch ----
function Toggle({
  label,
  on,
  onToggle,
}: {
  label: string;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      className="toggle"
      role="switch"
      aria-label={label}
      aria-pressed={on}
      type="button"
      onClick={onToggle}
    >
      <span className="toggle__knob" />
    </button>
  );
}

// ---- name plate (a local nickname, this browser only) ----
function Account({
  guestNick,
  onSetName,
  onForget,
}: {
  guestNick?: string;
  onSetName: () => void;
  onForget: () => void;
}) {
  if (guestNick) {
    return (
      <div className="account">
        <span className="account__avatar" aria-hidden="true">
          {guestNick[0].toUpperCase()}
        </span>
        <div className="account__body">
          <span className="account__nick">{guestNick}</span>
          <span className="account__tag">
            This browser only · <em>stored locally, never uploaded</em>
          </span>
        </div>
        <div className="account__actions">
          <button
            className="btn-acc btn-acc--primary"
            type="button"
            onClick={onSetName}
          >
            Change
          </button>
          <button
            className="btn-acc btn-acc--danger"
            type="button"
            onClick={onForget}
          >
            Forget
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="account">
      <span className="account__avatar is-shadow" aria-hidden="true">
        <MaskIcon />
      </span>
      <div className="account__body">
        <span className="account__nick">No name yet</span>
        <span className="account__tag">
          Play as a shadow, or pick a name for your records
        </span>
      </div>
      <div className="account__actions">
        <button
          className="btn-acc btn-acc--primary"
          type="button"
          onClick={onSetName}
        >
          Set name
        </button>
      </div>
    </div>
  );
}

// ---- Dojo-local glyphs (kept out of the shared icon set) ----
function HandGlyph({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 512 512" aria-hidden="true">
      <path d="M227.227 21.777c-1.845 0-3.704.05-5.567.157-15.314.875-30.76 5.305-39.494 10.863l-.008 73.15c2.884-.094 5.777-.147 8.676-.142 23.382.036 47.104 3.286 68.47 9.513l.01-87.507c-7.034-3.518-19.178-6.03-32.087-6.033zm80.74 9.16c-11.925.15-23.077 2.364-29.967 5.596l-.008 77.602v7.658c38.486 15.67 64.814 42.48 58.735 78.764l-.96 5.73-5.562 1.674c-17.45 5.253-34.872 9.703-52.225 13.335v25.234c25.562-.704 51.327-2.687 77.145-6.098l.02-197.928c-8.284-5.563-23.508-10.243-38.842-11.328a100.065 100.065 0 0 0-8.336-.238zM143.223 46.294a99.206 99.206 0 0 0-16.491 1.172c-15.67 2.454-31.477 8.565-40.406 15.402l-.01 72.955c18.808-15.81 46.704-25.143 77.15-28.54l.007-57.966c-4.82-1.752-12.018-2.916-20.25-3.023zm258.394 3.46c-10.804.117-20.722 1.93-27.043 4.655l-.02 183.182c25.074-4.02 50.16-9.412 75.122-16.358l1.99-158.447c-8.352-5.9-23.648-11.025-39.05-12.553a100.98 100.98 0 0 0-11-.478zm-222.775 74.202c-53.72.702-101.407 20.365-97.887 66.6 15.836-3.918 30.84-5.893 44.94-6.1 34.84-.51 64.213 9.704 87.318 27.613 34.608-3.11 69.852-10 105.412-20.314.14-41.287-74.098-68.657-139.783-67.8zm-48.877 78.65c-1.296-.003-2.603.012-3.92.045-17.256.436-36.45 4.03-57.566 11.037 5.79 53.808 26.325 106.41 58.5 143.346 6.226 7.15 12.856 13.712 19.875 19.615 29.303 9.282 69.26 12.917 110.534 12.14 3.777-55.805-8.717-108.357-36.193-142.74-21.265-26.61-51.064-43.39-91.232-43.444zm129.326 22.282a545.177 545.177 0 0 1-27.995 4.15 138.77 138.77 0 0 1 4.502 5.346c3.146 3.937 6.094 8.062 8.873 12.334 9.916.144 19.868.125 29.857-.106H259.29v-21.723zm191.817 15.343c-65.406 17.826-131.462 25.41-195.85 25.315 16.998 35.144 23.828 78.093 21.013 122.6 42.482-2.08 85.03-8.23 118.187-15.983 26.693-32.78 47.37-77.118 56.65-131.932zM400.51 389.9c-38.334 9.145-87.95 16.056-136.873 17.454-47.67 1.36-94.336-2.228-129.448-15.262l-.01 78.93c27.187 12.568 76.414 20.205 127.318 20.298 51.224.094 104.214-7.173 139-20.773l.012-80.647z" />
    </svg>
  );
}

function BladeGlyph({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 512 512" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M150 156 A106 106 0 0 1 362 156 L362 366 A96 96 0 0 1 266 462 L246 462 A96 96 0 0 1 150 366 Z M238 132 a18 30 0 1 0 36 0 a18 30 0 1 0 -36 0 Z M250 64 L262 64 L262 100 L250 100 Z M250 164 L262 164 L262 250 L250 250 Z"
      />
    </svg>
  );
}

// Crossed swords — the Two Swords weapon (game-icons.net, CC BY 3.0; same glyph
// as the "Two Shadows" seal).
function SwordsGlyph({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 512 512" aria-hidden="true">
      <path d="M19.75 14.438c59.538 112.29 142.51 202.35 232.28 292.718l3.626 3.75.063-.062c21.827 21.93 44.04 43.923 66.405 66.25-18.856 14.813-38.974 28.2-59.938 40.312l28.532 28.53 68.717-68.717c42.337 27.636 76.286 63.646 104.094 105.81l28.064-28.06c-42.47-27.493-79.74-60.206-106.03-103.876l68.936-68.938-28.53-28.53c-11.115 21.853-24.413 42.015-39.47 60.593-43.852-43.8-86.462-85.842-130.125-125.47-.224-.203-.432-.422-.656-.625C183.624 122.75 108.515 63.91 19.75 14.437zm471.875 0c-83.038 46.28-154.122 100.78-221.97 161.156l22.814 21.562 56.81-56.812 13.22 13.187-56.438 56.44 24.594 23.186c61.802-66.92 117.6-136.92 160.97-218.72zm-329.53 125.906 200.56 200.53a402.965 402.965 0 0 1-13.405 13.032L148.875 153.53l13.22-13.186zm-76.69 113.28-28.5 28.532 68.907 68.906c-26.29 43.673-63.53 76.414-106 103.907l28.063 28.06c27.807-42.164 61.758-78.174 104.094-105.81l68.718 68.717 28.53-28.53c-20.962-12.113-41.08-25.5-59.937-40.313 17.865-17.83 35.61-35.433 53.157-52.97l-24.843-25.655-55.47 55.467c-4.565-4.238-9.014-8.62-13.374-13.062l55.844-55.844-24.53-25.374c-18.28 17.856-36.602 36.06-55.158 54.594-15.068-18.587-28.38-38.758-39.5-60.625z" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 12.5l5 5 11-11" />
    </svg>
  );
}

function CamOffIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M17 10.5V7a1 1 0 0 0-1-1H9.5l9 9V10.5zM2.4 3.1 1.1 4.4l1.5 1.5A1 1 0 0 0 2 7v10a1 1 0 0 0 1 1h13l3.6 3.6 1.3-1.3L2.4 3.1zM17 15.3 8.7 7H3v10h14v-1.7z" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 10V8a6 6 0 0 1 12 0v2h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h1zm2 0h8V8a4 4 0 0 0-8 0v2zm4 4a1.5 1.5 0 0 0-.8 2.8V19h1.6v-2.2A1.5 1.5 0 0 0 12 14z" />
    </svg>
  );
}

function MaskIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3.2c-4.1 0-7.2 2.7-7.2 6.6v2.8c0 3.7 3.1 6.2 7.2 6.2s7.2-2.5 7.2-6.2V9.8C19.2 5.9 16.1 3.2 12 3.2zM6.6 10.5h4.3v2.4H6.5a3 3 0 0 1 .1-2.4zm6.5 0h4.3a3 3 0 0 1 .1 2.4h-4.4v-2.4z" />
    </svg>
  );
}
