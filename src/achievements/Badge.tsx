import type { CSSProperties } from "react";
import type { Achievement } from "./catalog";
import { ICONS, RARITY } from "./icons";

/**
 * The clan seal — an octagonal cut-steel plate with a rarity edge/glow and a
 * vector glyph (DESIGN_DECISIONS §D4). A locked secret shows the "uncertainty"
 * glyph. Ported from art-tmp's `badgeHTML`; styled by `achievements.css`.
 */
export function Badge({
  ach,
  size = 48,
  locked = false,
  mystery = false,
}: {
  ach: Achievement;
  size?: number;
  locked?: boolean;
  mystery?: boolean;
}) {
  const r = RARITY[ach.rarity];
  const path = mystery ? ICONS.uncertainty : ICONS[ach.icon] ?? ICONS.katana;
  const glyph = Math.round(size * 0.56);
  const style = {
    "--sz": `${size}px`,
    "--edge": r.edge,
    "--glow": r.glow,
    "--ink": r.ink,
  } as CSSProperties;

  return (
    <span
      className={`ach-badge${locked ? " is-locked" : ""} ach-badge--${ach.rarity}`}
      style={style}
    >
      <svg
        viewBox="0 0 512 512"
        width={glyph}
        height={glyph}
        fill="currentColor"
        aria-hidden="true"
      >
        <path d={path} />
      </svg>
    </span>
  );
}
