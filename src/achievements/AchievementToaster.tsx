import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "./Badge";
import type { Achievement } from "./catalog";
import { RARITY, type Rarity } from "./icons";
import { achievements } from "./engine";

/**
 * Unlock toasts in the bottom-right quiet zone (PROJECT_AUDIT §1.3): at most two
 * on screen, the rest queued (DESIGN_DECISIONS §D1). The signature ritual is one
 * katana blade-sweep across the seal; reduced-motion falls back to a plain fade
 * via `achievements.css`. Mount once, app-wide (in App.tsx), so retro-grants on
 * the menu and unlocks in-game both surface.
 */

const CEREMONY: Record<Rarity, { ms: number; label: string }> = {
  common: { ms: 4200, label: "Achievement unlocked" },
  rare: { ms: 4200, label: "Achievement unlocked" },
  epic: { ms: 4800, label: "A rare seal is claimed" },
  legendary: { ms: 5600, label: "A legend joins the wall" },
};

const MAX_VISIBLE = 2;
const EXIT_MS = 350;

interface Live {
  key: number;
  ach: Achievement;
}

export default function AchievementToaster() {
  const [live, setLive] = useState<Live[]>([]);
  const queue = useRef<Achievement[]>([]);
  const nextKey = useRef(1);

  // Move as many queued seals as fit into the visible set (≤ MAX_VISIBLE).
  const pump = useCallback(() => {
    setLive((cur) => {
      if (cur.length >= MAX_VISIBLE || queue.current.length === 0) return cur;
      const take = queue.current.splice(0, MAX_VISIBLE - cur.length);
      return [...cur, ...take.map((ach) => ({ key: nextKey.current++, ach }))];
    });
  }, []);

  useEffect(() => {
    return achievements.subscribe((ach) => {
      queue.current.push(ach);
      pump();
    });
  }, [pump]);

  const remove = useCallback(
    (key: number) => {
      setLive((cur) => cur.filter((t) => t.key !== key));
      requestAnimationFrame(pump); // let a queued seal take the freed slot
    },
    [pump],
  );

  return (
    <div className="ach-toasts" aria-live="polite">
      {live.map((t) => (
        <ToastItem key={t.key} ach={t.ach} onDone={() => remove(t.key)} />
      ))}
    </div>
  );
}

function ToastItem({ ach, onDone }: { ach: Achievement; onDone: () => void }) {
  const [inView, setInView] = useState(false);
  const rite = CEREMONY[ach.rarity];

  useEffect(() => {
    const raf = requestAnimationFrame(() => setInView(true));
    const hold = window.setTimeout(() => {
      setInView(false);
      window.setTimeout(onDone, EXIT_MS);
    }, rite.ms);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(hold);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`ach-toast ach-toast--${ach.rarity}${inView ? " is-in" : ""}`}>
      <Badge ach={ach} size={46} />
      <span className="ach-toast__text">
        <b>{rite.label}</b>
        <i>{ach.name}</i>
        <em className={`ach-rarity ach-rarity--${ach.rarity}`}>
          {RARITY[ach.rarity].label}
          {ach.secret ? " · secret" : ""}
        </em>
      </span>
      <span className="ach-toast__slash" aria-hidden="true" />
    </div>
  );
}
