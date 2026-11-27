export interface LoopHandlers {
  /** Fixed-rate simulation step (seconds). Runs 0..n times per frame. */
  fixed(dt: number): void;
  /** Once per rendered frame (seconds since previous frame). */
  frame(dt: number): void;
}

/** requestAnimationFrame loop with a fixed-timestep accumulator for deterministic prediction. */
export class Loop {
  private acc = 0;
  private last = performance.now();
  private running = false;

  constructor(private readonly step: number, private readonly h: LoopHandlers) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    requestAnimationFrame(this.tick);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.acc = Math.min(this.acc + dt, 0.25);
    while (this.acc >= this.step) { this.acc -= this.step; this.h.fixed(this.step); }
    this.h.frame(dt);
  };
}
