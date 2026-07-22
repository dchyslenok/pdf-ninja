import type { NormalizedPoint, PointerSource } from "./PointerSource";

/**
 * Mouse/touch fallback pointer. Useful for developing game logic without a
 * webcam, and as a graceful degradation if hand tracking fails to initialize.
 * Mapped to the on-screen controls: moving the mouse is the blade, holding
 * Shift stands in for the open-palm focus/slow-time gesture, and pressing
 * Space stands in for the punch (super strike).
 */
export class MousePointer implements PointerSource {
  readonly kind = "mouse" as const;
  // A mouse drives a single blade, so the slot array is always length 1.
  private points: NormalizedPoint[] = [
    { x: 0.5, y: 0.5, present: false, palmOpen: false },
  ];
  private punchPending = false;

  constructor(private readonly target: HTMLElement) {}

  async start(): Promise<void> {
    this.target.addEventListener("pointermove", this.onMove);
    this.target.addEventListener("pointerleave", this.onLeave);
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
  }

  read(): NormalizedPoint[] {
    // The punch is a one-frame trigger: report it once, then clear it.
    if (this.punchPending) {
      this.punchPending = false;
      return [{ ...this.points[0], punch: true }];
    }
    return this.points;
  }

  stop(): void {
    this.target.removeEventListener("pointermove", this.onMove);
    this.target.removeEventListener("pointerleave", this.onLeave);
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
  }

  private onMove = (e: PointerEvent) => {
    const rect = this.target.getBoundingClientRect();
    this.points[0] = {
      ...this.points[0],
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
      present: true,
    };
  };

  private onLeave = () => {
    this.points[0] = { ...this.points[0], present: false };
  };

  private onKey = (e: KeyboardEvent) => {
    if (e.repeat) return;
    // Space = punch / super strike (one-frame trigger on press).
    if (e.code === "Space") {
      e.preventDefault(); // no page scroll, no "click" on a focused button
      if (e.type === "keydown") this.punchPending = true;
      return;
    }
    // Shift (held) = open-palm focus / slow-time.
    if (e.key === "Shift") {
      this.points[0] = { ...this.points[0], palmOpen: e.type === "keydown" };
    }
  };
}
