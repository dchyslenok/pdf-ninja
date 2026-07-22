import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { AmbientScene } from "../pixi/AmbientScene";
import { BackIcon } from "../components/icons";
import { Badge } from "../achievements/Badge";
import { achievements } from "../achievements/engine";
import { CATALOG, type Achievement, type Layer } from "../achievements/catalog";
import { RARITY } from "../achievements/icons";
import "../styles/achievements.css";
import "../styles/shrine.css";

// The Seal Wall — the achievements collection (DESIGN_DECISIONS §D3). A dense
// wall of forged clan seals grouped by layer; open / locked-with-progress /
// secret-as-"???". Design ported from art-tmp/achievements.html; data comes from
// the live client engine instead of the prototype's mock.

const LAYERS: { key: Layer; title: string; sub: string }[] = [
  { key: "onboarding", title: "First Steps", sub: "learn the blade" },
  { key: "ladder", title: "The Path", sub: "one step at a time" },
  { key: "mastery", title: "Mastery", sub: "no luck involved" },
  { key: "secret", title: "Secrets", sub: "whispered between players" },
];

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export default function AchievementsScreen() {
  const navigate = useNavigate();
  const fxRef = useRef<HTMLDivElement>(null);

  // Retroactive check before we read unlock state (idempotent) — §H.
  achievements.checkLadders({ silent: true });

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

  const total = CATALOG.length;
  const open = CATALOG.filter((a) => achievements.isUnlocked(a.id)).length;
  const secrets = CATALOG.filter((a) => a.secret);
  const secretsOpen = secrets.filter((a) => achievements.isUnlocked(a.id)).length;
  const goal = achievements.nextGoal();

  let idx = 0;

  return (
    <>
      <h1 className="sr-only">PDF Ninja — achievements, the seal wall</h1>

      <div className="scene" aria-hidden="true">
        <div className="layer shrine-bg" />
        <div className="layer layer--vignette" />
        <div className="layer layer--fx" ref={fxRef} />
      </div>

      <main className="shrine" tabIndex={0} role="region" aria-label="Achievement wall">
        <div className="shrine__inner">
          <div className="shrine__head">
            <button
              className="btn-icon"
              type="button"
              aria-label="Back to the menu"
              title="Menu"
              onClick={() => navigate("/")}
            >
              <BackIcon />
            </button>
            <h2 className="shrine__title">The Seal Wall</h2>
            <div className="shrine__stamp">
              <span className={`shrine__stamp-seal${open === 0 ? " is-bare" : ""}`}>
                {open}/{total}
              </span>
              <span className="shrine__stamp-text">
                {open === 0
                  ? "The wall is bare — every seal awaits its first cut"
                  : `seals claimed · secrets found: ${secretsOpen} of ${secrets.length}`}
              </span>
            </div>
          </div>

          {goal && (
            <div className="shrine__goal">
              <div className="next-goal">
                <Badge ach={goal.ach} size={42} locked />
                <div className="next-goal__body">
                  <span className="next-goal__label">Next goal</span>
                  <span className="next-goal__name">{goal.ach.name}</span>
                  <span className="ach-progress">
                    <span className="ach-progress__track">
                      <span
                        className="ach-progress__fill"
                        style={{ width: `${Math.round(goal.ratio * 100)}%` }}
                      />
                    </span>
                    <span className="ach-progress__num">
                      {goal.value} / {goal.ach.target}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          )}

          {LAYERS.map((layer) => {
            const items = CATALOG.filter((a) => a.layer === layer.key);
            const opened = items.filter((a) => achievements.isUnlocked(a.id)).length;
            return (
              <section className="rack" aria-label={layer.title} key={layer.key}>
                <h3 className="rack__sign">
                  {layer.title}
                  <span className="rack__count">
                    {opened} / {items.length} · {layer.sub}
                  </span>
                </h3>
                <div className="rack__row">
                  {items.map((a) => (
                    <Plaque key={a.id} ach={a} i={idx++} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </main>
    </>
  );
}

function Plaque({ ach, i }: { ach: Achievement; i: number }) {
  const isOpen = achievements.isUnlocked(ach.id);
  const mystery = !!ach.secret && !isOpen;
  const sealed = mystery && ach.hint === null;
  const r = RARITY[ach.rarity];

  // A later ladder step stays veiled until its predecessor is walked.
  let veiled = false;
  if (ach.ladder && (ach.step ?? 1) > 1) {
    const prev = CATALOG.find(
      (p) => p.ladder === ach.ladder && p.step === (ach.step ?? 1) - 1,
    );
    if (prev && !achievements.isUnlocked(prev.id)) veiled = true;
  }

  let name: string;
  let cap: React.ReactNode = null;
  let title = "";
  if (mystery) {
    name = "???";
    cap = (
      <span className="ema__cap is-hint">
        {sealed ? "No hint. Experiment." : `“${ach.hint}”`}
      </span>
    );
  } else if (veiled) {
    name = "???";
    cap = <span className="ema__cap">Walk the previous step first</span>;
  } else {
    name = ach.name;
    title = ach.desc;
    if (isOpen) {
      const ctx = achievements.unlockCtx(ach.id);
      const d = achievements.unlockDate(ach.id);
      title += `${d ? ` — found ${fmtDate(d)}` : ""}${
        ctx?.level ? ` · level ${ctx.level}` : ""
      }`;
    }
  }

  // Inline progress for the active (measurable) ladder step.
  let progress: React.ReactNode = null;
  if (ach.stat && ach.target != null && !isOpen && !veiled) {
    const v = Math.min(achievements.statValue(ach.stat), ach.target);
    progress = (
      <span className="ach-progress">
        <span className="ach-progress__track">
          <span
            className="ach-progress__fill"
            style={{ width: `${Math.round((v / ach.target) * 100)}%` }}
          />
        </span>
        <span className="ach-progress__num">
          {v} / {ach.target}
        </span>
      </span>
    );
  }

  // Rarity label only — the "found by N ninjas" clan counts await the real
  // social layer, so we don't render invented numbers.
  const meta = veiled || mystery ? null : (
    <span className="ema__meta">
      <em className={`ach-rarity--${ach.rarity}`}>{r.label}</em>
    </span>
  );

  // Honesty tag on locked, mode-gated seals (DESIGN_DECISIONS §F).
  let gate: React.ReactNode = null;
  if (!isOpen && !veiled) {
    if (ach.requiresTwoHands) gate = <span className="ema__gate">two hands</span>;
    else if (ach.camOnly) gate = <span className="ema__gate">camera</span>;
  }

  const cls = [
    "ema",
    `ema--${ach.rarity}`,
    isOpen ? "is-open" : "is-locked",
    veiled ? "is-veiled" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const style = {
    "--i": i,
    "--edge": mystery ? "rgba(127, 168, 216, .3)" : r.edge,
    "--glow": isOpen ? r.glow : "transparent",
  } as React.CSSProperties;

  return (
    <div
      className={cls}
      style={style}
      title={title || undefined}
      aria-label={mystery ? "Hidden achievement" : ach.name}
    >
      <Badge ach={ach} size={46} locked={!isOpen} mystery={mystery || veiled} />
      <i className="ema__name" style={{ fontStyle: "normal" }}>
        {name}
      </i>
      {cap}
      {progress}
      {meta}
      {sealed && <span className="ema__wax" aria-hidden="true" />}
      {isOpen && ach.secret && (
        <span className="ema__secret-tag" aria-hidden="true">
          secret
        </span>
      )}
      {gate}
    </div>
  );
}
