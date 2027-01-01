// Frame pacing: an even clock for the simulation, GPU timing, and a resolution governor that changes rarely and in steps.
import { clamp } from './math.js';
export const LEVELS = [1, .88, .76, .66, .57];

/** Turns jittery frame times into an even step while staying locked to real time */
export class Clock {
  constructor() { this.avg = 16.7; this.debt = 0; }
  next(ms) {
    ms = clamp(ms, 1, 100); const steady = Math.abs(ms - this.avg) < this.avg * .4; this.avg += (ms - this.avg) * (steady ? .06 : .02); if (!steady) { this.debt = 0; return ms / 1000; }
    const pay = clamp(this.debt * .12, -.8, .8); this.debt += ms - this.avg - pay; return (this.avg + pay) / 1000;
  }
}

/** GPU time per frame where the browser can report it */
export class GpuTimer {
  constructor(gl) { this.gl = gl; this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.ms = null; this.n = 0; this.q = null; }
  begin() { if (!this.ext || this.q || this.n++ % 6) return; this.q = this.gl.createQuery(); this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.q); this.open = true; }
  end() { if (this.open) { this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.open = false; return; } const g = this.gl, q = this.q; if (!q || !g.getQueryParameter(q, g.QUERY_RESULT_AVAILABLE)) return; if (!g.getParameter(this.ext.GPU_DISJOINT_EXT)) { const v = g.getQueryParameter(q, g.QUERY_RESULT) / 1e6; this.ms = this.ms === null ? v : this.ms + (v - this.ms) * .25; } g.deleteQuery(q); this.q = null; }
}

/** Decides when to trade resolution for frame rate. step() returns 'up' | 'down' | 'quality' | null */
export class Governor {
  constructor() { this.level = 0; this.reset(); this.retry = 0; this.hold = 0; this.was = 0; this.futile = 0; }
  reset() { this.f = []; this.calm = 0; this.low = 0; this.skip = 20; }
  step(ms, now, gpu) {
    if (this.skip > 0) { this.skip--; return null; } this.f.push(ms); if (this.f.length < 50) return null; const a = this.f.sort((x, y) => x - y), m = a[25]; this.f = []; this.median = m;
    if (m > 19.5) {
      this.calm = 0; if (gpu !== null && gpu < m * .55) return null;      // the processor is the limit, fewer pixels would not help
      if (now < this.hold) return null; this.futile = this.was && m > this.was * .94 ? this.futile + 1 : 0; this.was = m;
      if (this.futile >= 2) { this.futile = this.was = 0; this.level = Math.max(0, this.level - 2); this.hold = now + 120000; this.skip = 15; return 'up'; }      // a capped display or a busy processor: give the pixels back
      if (this.level < LEVELS.length - 1) { this.level = Math.min(LEVELS.length - 1, this.level + (m > 30 ? 2 : 1)); if (now - this.raised < 20000) this.retry = now + 120000; this.skip = 15; return 'down'; }
      return m > 32 && ++this.low >= 3 ? (this.low = 0, 'quality') : null;
    }
    this.low = this.was = this.futile = 0; if (!this.level || now < this.retry) return null; const k = (LEVELS[this.level - 1] / LEVELS[this.level]) ** 2; if (gpu !== null ? gpu * k < 11.5 : m < 17.6) this.calm++; else this.calm = 0;
    if (this.calm >= (gpu !== null ? 5 : 12)) { this.calm = 0; this.level--; this.raised = now; this.skip = 15; return 'up'; } return null;
  }
}
