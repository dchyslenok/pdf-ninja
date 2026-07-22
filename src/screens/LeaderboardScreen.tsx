import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAppStore } from "../store/useAppStore";
import { loadRuns, type Discipline, type RunRecord } from "../lib/storage";
import { AmbientScene } from "../pixi/AmbientScene";
import {
  BackIcon,
  GuestMaskIcon,
  WayOfHandIcon,
  WayOfBladeIcon,
} from "../components/icons";
import "../styles/leaderboard.css";

// The two ways to play, ranked apart: blade = mouse, hand = camera gesture.
const MEDAL: Record<number, "gold" | "silver" | "bronze"> = {
  1: "gold",
  2: "silver",
  3: "bronze",
};

const fmt = (n: number) => n.toLocaleString("en-US");
const initial = (s: string) => (s.trim()[0] || "?").toUpperCase();

// A run's finish date, short and quiet ("12 Jul"). Falsy/invalid → "".
const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString("en-US", { day: "numeric", month: "short" });
};

// The Ascent — your personal records. Everything is local to this browser:
// finished runs are banked into localStorage (see lib/storage) and ranked here,
// two disciplines apart. Design ported 1:1 from the prototype
// (art-tmp/leaderboard.html); the live board is now your own ledger.
export default function LeaderboardScreen() {
  const navigate = useNavigate();
  const fxRef = useRef<HTMLDivElement>(null);

  const mode = useAppStore((s) => s.settings.mode);
  const profile = useAppStore((s) => s.profile); // local name (this browser only)

  // Default to the axis the player actually plays.
  const [discipline, setDiscipline] = useState<Discipline>(
    mode === "mouse" ? "blade" : "hand"
  );

  // Read the ledger once on mount — it only changes when a run finishes, which
  // happens on the game screen, not here.
  const [runs] = useState<RunRecord[]>(() => loadRuns());

  // Same katana cursor-trail + drifting ash as the other quiet screens.
  useEffect(() => {
    const scene = new AmbientScene();
    scene.init(fxRef.current!, { ash: true, embers: false });
    return () => scene.destroy();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") navigate("/");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  // Runs for the chosen path, best first — the ranked ledger.
  const ranked = useMemo(
    () =>
      runs
        .filter((r) => r.discipline === discipline)
        .sort((a, b) => b.score - a.score),
    [runs, discipline]
  );

  const name = profile?.nick || "You";
  const best = ranked[0]?.score ?? 0;
  const top = best || 1;
  const pathName = discipline === "blade" ? "blade" : "open-hand";

  return (
    <>
      <h1 className="sr-only">PDF Ninja — your records, the ascent</h1>

      <div className="scene" aria-hidden="true">
        <div className="layer ladder-bg" />
        <div className="layer layer--vignette" />
        <div className="layer layer--fx" ref={fxRef} />
      </div>

      <main className="ladder" tabIndex={0} role="region" aria-label="Your records">
        <div className="ladder__inner">
          <div className="ladder__head">
            <button
              className="btn-icon"
              type="button"
              aria-label="Back to the menu"
              title="Menu"
              onClick={() => navigate("/")}
            >
              <BackIcon />
            </button>
            <h2 className="ladder__title">The Ascent</h2>
          </div>
          <p className="ladder__sub">
            Your own climb — every run you finish, ranked. The blade and the fist
            keep separate ledgers.
          </p>

          {/* the hero axis: two disciplines */}
          <div className="disc" role="tablist" aria-label="Discipline">
            <button
              className={`disc__tab${discipline === "hand" ? " is-active" : ""}`}
              role="tab"
              aria-selected={discipline === "hand"}
              type="button"
              onClick={() => setDiscipline("hand")}
            >
              <WayOfHandIcon />
              <span className="disc__txt">
                <span className="disc__name">Way of the Hand</span>
                <span className="disc__mode">Camera · gesture</span>
              </span>
            </button>
            <button
              className={`disc__tab${discipline === "blade" ? " is-active" : ""}`}
              role="tab"
              aria-selected={discipline === "blade"}
              type="button"
              onClick={() => setDiscipline("blade")}
            >
              <WayOfBladeIcon />
              <span className="disc__txt">
                <span className="disc__name">Way of the Blade</span>
                <span className="disc__mode">Cursor · mouse</span>
              </span>
            </button>
          </div>

          <div className="board__bar">
            <span className="board__count">
              <em>{ranked.length}</em> run{ranked.length === 1 ? "" : "s"} on the{" "}
              {pathName} path
            </span>
          </div>

          {ranked.length === 0 ? (
            <p className="board__empty">
              No runs yet — play the {pathName} path and your climb begins.
            </p>
          ) : (
            // Re-key on the axis so the forge-in animation replays on a swap.
            <ol className="board" key={discipline}>
              {ranked.map((run, i) => (
                <Row
                  key={`${run.at}-${i}`}
                  run={run}
                  rank={i + 1}
                  top={top}
                  name={name}
                  hasName={!!profile}
                />
              ))}
            </ol>
          )}
        </div>
      </main>

      <Standing
        hasRuns={ranked.length > 0}
        best={best}
        runCount={ranked.length}
        name={name}
        hasName={!!profile}
        onSetName={() => navigate("/?auth=1")}
        onPlay={() => navigate("/")}
      />
    </>
  );
}

// ---- a single record row ----
function Row({
  run,
  rank,
  top,
  name,
  hasName,
}: {
  run: RunRecord;
  rank: number;
  top: number;
  name: string;
  hasName: boolean;
}) {
  const medal = MEDAL[rank];
  const cls = ["row"];
  if (medal) cls.push(`row--${medal}`);
  if (rank === 1) cls.push("row--you"); // your best run gets the highlight
  const reach = Math.max(0.06, run.score / top);
  const date = fmtDate(run.at);

  return (
    <li
      className={cls.join(" ")}
      style={
        {
          "--i": rank - 1,
          "--reach": reach.toFixed(3),
        } as React.CSSProperties
      }
      aria-label={`Rank ${rank}, ${fmt(run.score)} points${
        date ? `, ${date}` : ""
      }`}
    >
      {medal ? (
        <div className="row__medal">
          <span>{rank}</span>
        </div>
      ) : (
        <div className="row__rank">{rank}</div>
      )}

      <span className="row__ava">
        {hasName ? initial(name) : <GuestMaskIcon />}
      </span>

      <div className="row__id">
        <div className="row__name">
          <span className="row__name-txt">{hasName ? name : "Shadow"}</span>
          {rank === 1 && <span className="tag-you">Best</span>}
        </div>
        <div className="row__meta">
          <em>{date || "run"}</em>
        </div>
      </div>

      <div className="row__reach" aria-hidden="true">
        <span className="row__reach-fill" />
      </div>

      <div className="row__score">
        {fmt(run.score)}
        <small>pts</small>
      </div>
    </li>
  );
}

// ---- the pinned "your standing" plate ----
function Standing({
  hasRuns,
  best,
  runCount,
  name,
  hasName,
  onSetName,
  onPlay,
}: {
  hasRuns: boolean;
  best: number;
  runCount: number;
  name: string;
  hasName: boolean;
  onSetName: () => void;
  onPlay: () => void;
}) {
  // Runs banked, name set → the full plate with the personal best.
  if (hasRuns && hasName) {
    return (
      <div className="standing">
        <div className="standing__plate">
          <div className="standing__rank">
            #1
            <small>your best</small>
          </div>
          <span className="row__ava">{initial(name)}</span>
          <div className="standing__id">
            <div className="standing__name">
              <span className="row__name-txt">{name}</span>
              <span className="tag-you">You</span>
            </div>
            <div className="standing__note">
              {runCount} run{runCount === 1 ? "" : "s"} on this path · personal
              best
            </div>
          </div>
          <div className="standing__score">
            {fmt(best)}
            <small>pts</small>
          </div>
        </div>
      </div>
    );
  }

  // Runs banked but no name yet — offer to put a name on them.
  if (hasRuns) {
    return (
      <div className="standing">
        <div className="standing__plate is-shadow">
          <span className="row__ava">
            <GuestMaskIcon />
          </span>
          <div className="standing__id" style={{ gridColumn: "span 2" }}>
            <div className="standing__name">
              <span className="row__name-txt">
                Best {fmt(best)} pts · unnamed
              </span>
            </div>
            <div className="standing__note">
              Pick a name and your records wear it
            </div>
          </div>
          <button className="btn-carve" type="button" onClick={onSetName}>
            Set name
          </button>
        </div>
      </div>
    );
  }

  // Nothing banked yet.
  return (
    <div className="standing">
      <div className="standing__plate is-shadow">
        <span className="row__ava">
          <GuestMaskIcon />
        </span>
        <div className="standing__id" style={{ gridColumn: "span 2" }}>
          <div className="standing__name">
            <span className="row__name-txt">No climb yet</span>
          </div>
          <div className="standing__note">
            Finish a run and your first record is carved here
          </div>
        </div>
        <button className="btn-carve" type="button" onClick={onPlay}>
          To the menu
        </button>
      </div>
    </div>
  );
}
