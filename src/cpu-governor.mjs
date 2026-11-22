// Adaptive multi-core CPU detection and runtime thermal/jitter guard.
// Keeps the main thread responsive and prevents memory bloat or runaway fan noise
// while scaling up across cores when hardware and SharedArrayBuffer support allow it.

export function detectCpuProfile(env = {}) {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const coresRaw = Number(env.cores ?? nav.hardwareConcurrency ?? 2);
  const cores = Number.isFinite(coresRaw) && coresRaw >= 1 ? Math.trunc(coresRaw) : 2;
  const memRaw = Number(env.memoryGb ?? nav.deviceMemory ?? 4);
  const memoryGb = Number.isFinite(memRaw) && memRaw > 0 ? memRaw : 4;
  const crossOriginIsolated = Boolean(env.crossOriginIsolated ?? (typeof globalThis !== 'undefined' && globalThis.crossOriginIsolated && typeof SharedArrayBuffer === 'function'));
  const saveData = Boolean(env.saveData ?? nav.connection?.saveData);
  const isMobile = Boolean(env.isMobile ?? nav.userAgentData?.mobile ?? (typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '')));
  const reserveCores = cores >= 8 ? 2 : cores >= 4 ? 1 : 0;

  let maxWorkers = 1;
  let extremeShards = 1;
  let tier = 'eco';

  if (cores <= 2 || memoryGb < 4 || saveData) {
    maxWorkers = 1;
    extremeShards = 1;
    tier = 'eco';
  } else if (isMobile) {
    maxWorkers = Math.min(2, Math.max(1, cores - reserveCores));
    extremeShards = Math.min(2, maxWorkers);
    tier = 'mobile';
  } else if (!crossOriginIsolated) {
    // Without SharedArrayBuffer each worker allocates its own copy of distance tables.
    maxWorkers = Math.min(2, Math.max(1, Math.floor(cores / 2)));
    extremeShards = Math.min(2, maxWorkers);
    tier = 'safe';
  } else if (cores < 8 || memoryGb < 8) {
    maxWorkers = Math.min(3, Math.max(2, cores - reserveCores));
    extremeShards = 2;
    tier = 'balanced';
  } else if (cores < 12) {
    maxWorkers = Math.min(4, cores - reserveCores);
    extremeShards = Math.min(3, Math.max(2, Math.floor(cores / 3)));
    tier = 'performance';
  } else {
    // Reserve cores for OS + UI/3D rendering; cap at 6 (one per cross color) and 4 extreme shards.
    maxWorkers = Math.min(6, Math.max(4, Math.min(cores - reserveCores, Math.floor(cores * 0.55))));
    extremeShards = Math.min(4, Math.max(2, Math.floor(cores / 3)));
    tier = 'performance';
  }

  let override = env.overrideWorkers;
  if (override == null && typeof location !== 'undefined' && location.search) {
    const param = new URLSearchParams(location.search).get('workers');
    if (param != null && /^\d+$/.test(param)) override = Number(param);
  }
  if (Number.isFinite(override) && override >= 1) {
    const clamped = Math.max(1, Math.min(6, Math.min(cores, Math.trunc(override))));
    maxWorkers = clamped;
    extremeShards = Math.min(4, clamped);
    tier = 'custom';
  }

  return {
    cores,
    memoryGb,
    crossOriginIsolated,
    isMobile,
    saveData,
    reserveCores,
    maxWorkers,
    multiColorWorkers: maxWorkers,
    extremeShards: Math.min(maxWorkers, extremeShards),
    tier,
  };
}

export const GUARD_PROFILES = {
  normal: { mode: 'normal', sliceMs: 30, cooldownMs: 0, duty: 1 },
  throttled: { mode: 'throttled', sliceMs: 16, cooldownMs: 18, duty: 0.47 },
  background: { mode: 'background', sliceMs: 14, cooldownMs: 42, duty: 0.25 },
};

// Event-loop jitter + page-visibility governor with hysteresis to avoid rapid flapping.
export function createRuntimeGuard(opts = {}) {
  const warnDriftMs = opts.warnDriftMs ?? 95;
  const severeDriftMs = opts.severeDriftMs ?? 220;
  const recoverDriftMs = opts.recoverDriftMs ?? 30;
  const warnStreakNeeded = opts.warnStreakNeeded ?? 2;
  const recoverStreakNeeded = opts.recoverStreakNeeded ?? 4;

  let hidden = Boolean(opts.hidden);
  let throttled = false;
  let highDriftStreak = 0;
  let calmStreak = 0;
  let throttleCount = 0;
  let mode = hidden ? 'background' : 'normal';

  const currentMode = () => (hidden ? 'background' : throttled ? 'throttled' : 'normal');
  const snapshot = () => ({ ...GUARD_PROFILES[mode], hidden, throttleCount });

  function sync() {
    const next = currentMode();
    const changed = next !== mode;
    mode = next;
    return { changed, state: snapshot() };
  }

  return {
    observeDrift(driftMs) {
      if (hidden) return { changed: false, state: snapshot() };
      const drift = Math.max(0, Number(driftMs) || 0);
      if (drift >= severeDriftMs) {
        highDriftStreak = warnStreakNeeded;
        calmStreak = 0;
      } else if (drift >= warnDriftMs) {
        highDriftStreak++;
        calmStreak = 0;
      } else if (drift <= recoverDriftMs) {
        calmStreak++;
        highDriftStreak = 0;
      } else {
        highDriftStreak = Math.max(0, highDriftStreak - 1);
      }

      if (!throttled && highDriftStreak >= warnStreakNeeded) {
        throttled = true;
        throttleCount++;
        calmStreak = 0;
      } else if (throttled && calmStreak >= recoverStreakNeeded) {
        throttled = false;
        highDriftStreak = 0;
      }
      return sync();
    },
    setHidden(isHidden) {
      hidden = Boolean(isHidden);
      if (!hidden) {
        // Returning to foreground clears transient background drift counters.
        highDriftStreak = 0;
      }
      return sync();
    },
    reset() {
      throttled = false;
      highDriftStreak = 0;
      calmStreak = 0;
      return sync();
    },
    state: snapshot,
  };
}
