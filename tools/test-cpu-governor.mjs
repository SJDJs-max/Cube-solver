import assert from 'node:assert/strict';
import { detectCpuProfile, createRuntimeGuard, GUARD_PROFILES } from '../src/cpu-governor.mjs';
import * as S from '../src/solver.mjs';

// 1. Hardware auto-detection & protection tiers
const eco = detectCpuProfile({ cores: 2, memoryGb: 8, crossOriginIsolated: true });
assert.equal(eco.maxWorkers, 1);
assert.equal(eco.extremeShards, 1);
assert.equal(eco.tier, 'eco');

const lowMem = detectCpuProfile({ cores: 16, memoryGb: 2, crossOriginIsolated: true });
assert.equal(lowMem.maxWorkers, 1);
assert.equal(lowMem.tier, 'eco');

const saveData = detectCpuProfile({ cores: 16, memoryGb: 16, crossOriginIsolated: true, saveData: true });
assert.equal(saveData.maxWorkers, 1);

const mobile = detectCpuProfile({ cores: 8, memoryGb: 8, crossOriginIsolated: true, isMobile: true });
assert.equal(mobile.maxWorkers, 2);
assert.equal(mobile.tier, 'mobile');

const noSab = detectCpuProfile({ cores: 16, memoryGb: 16, crossOriginIsolated: false });
assert.equal(noSab.maxWorkers, 2);
assert.equal(noSab.tier, 'safe');

const mid = detectCpuProfile({ cores: 6, memoryGb: 8, crossOriginIsolated: true });
assert.equal(mid.maxWorkers, 3);
assert.equal(mid.extremeShards, 2);
assert.equal(mid.tier, 'balanced');

const octo = detectCpuProfile({ cores: 8, memoryGb: 8, crossOriginIsolated: true });
assert.equal(octo.maxWorkers, 4);
assert.equal(octo.extremeShards, 2);
assert(octo.cores - octo.maxWorkers >= 2, 'always reserve >=2 cores on >=8-core CPUs');

const high = detectCpuProfile({ cores: 16, memoryGb: 16, crossOriginIsolated: true });
assert.equal(high.maxWorkers, 6);
assert.equal(high.extremeShards, 4);
assert(high.cores - high.maxWorkers >= 2);

const custom = detectCpuProfile({ cores: 4, memoryGb: 8, crossOriginIsolated: true, overrideWorkers: 12 });
assert.equal(custom.maxWorkers, 4, 'override clamped to physical cores');
assert.equal(custom.tier, 'custom');

// 2. Runtime drift / thermal / background guard with hysteresis
const guard = createRuntimeGuard({ hidden: false });
assert.equal(guard.state().mode, 'normal');
assert.equal(guard.state().sliceMs, GUARD_PROFILES.normal.sliceMs);

// Single mild drift does not flap immediately
assert.equal(guard.observeDrift(110).changed, false);
assert.equal(guard.state().mode, 'normal');

// Sustained drift triggers throttling
const hit = guard.observeDrift(120);
assert.equal(hit.changed, true);
assert.equal(hit.state.mode, 'throttled');
assert(hit.state.cooldownMs > 0 && hit.state.duty < 0.6);

// Recovery requires sustained calm ticks (hysteresis)
for (let i = 0; i < 3; i++) assert.equal(guard.observeDrift(10).changed, false);
const recovered = guard.observeDrift(10);
assert.equal(recovered.changed, true);
assert.equal(recovered.state.mode, 'normal');

// Severe single spike throttles immediately
assert.equal(guard.observeDrift(260).state.mode, 'throttled');

// Background tab drops to lowest duty and foreground restores cleanly
const bg = guard.setHidden(true);
assert.equal(bg.changed, true);
assert.equal(bg.state.mode, 'background');
assert(bg.state.duty <= 0.3);
const fg = guard.setHidden(false);
assert.equal(fg.changed, true);
assert.equal(fg.state.mode, 'throttled', 'stays throttled until calm foreground ticks confirm recovery');
for (let i = 0; i < 4; i++) guard.observeDrift(5);
assert.equal(guard.state().mode, 'normal');

// 3. Shared distance buffer sizing sanity check
assert(S.SHARED_DISTANCE_BYTES > 4_900_000 && S.SHARED_DISTANCE_BYTES < 5_200_000);
console.log('CPU auto-detection, thermal/background guard and shared PDB buffer tests passed.');
