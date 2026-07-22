/**
 * 1€ ("One-Euro") filter — Casiez, Roussel & Vogel (2012).
 *
 * A low-pass filter whose cutoff adapts to speed: at low speed it cuts hard
 * (kills jitter when the hand is steady), at high speed it loosens (keeps lag
 * low during fast swipes). Exactly the trade-off a blade tip needs. Tuned by two
 * knobs: `minCutoff` (lower = steadier but laggier when still) and `beta`
 * (higher = less lag when moving fast).
 *
 * See https://gery.casiez.net/1euro/
 */
class LowPass {
  private hatPrev: number | null = null;

  filter(x: number, alpha: number): number {
    this.hatPrev =
      this.hatPrev === null ? x : alpha * x + (1 - alpha) * this.hatPrev;
    return this.hatPrev;
  }

  get last(): number | null {
    return this.hatPrev;
  }

  reset(): void {
    this.hatPrev = null;
  }
}

export class OneEuroFilter {
  private readonly x = new LowPass();
  private readonly dx = new LowPass();
  private lastTime: number | null = null;

  constructor(
    private readonly minCutoff = 1.0,
    private readonly beta = 0.5,
    private readonly dCutoff = 1.0,
  ) {}

  private alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  /**
   * The smoothed derivative estimate (units/second) from the last filter()
   * call — the same signal that adapts the cutoff. Near zero while the input
   * hovers, so it's safe to lead the output by `velocity × horizon` to
   * compensate sensing latency without adding jitter at rest.
   */
  get velocity(): number {
    return this.dx.last ?? 0;
  }

  /** Filter a value sampled at `tSec` (seconds). */
  filter(value: number, tSec: number): number {
    let dt = this.lastTime === null ? 1 / 60 : tSec - this.lastTime;
    if (!(dt > 0)) dt = 1 / 60; // guard against equal/backwards timestamps
    this.lastTime = tSec;

    const prev = this.x.last;
    const dValue = prev === null ? 0 : (value - prev) / dt;
    const edValue = this.dx.filter(dValue, this.alpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edValue);
    return this.x.filter(value, this.alpha(cutoff, dt));
  }

  reset(): void {
    this.x.reset();
    this.dx.reset();
    this.lastTime = null;
  }
}
