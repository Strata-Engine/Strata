import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { bindCommands, bindSaves, bindSnapshot, instantiateUr, monthProgress } from './core.mjs';

const args = process.argv.slice(2);
const long = args.includes('--long');
const [wasmPath, nativePath] = args.filter(arg => arg !== '--long');
assert.ok(wasmPath && nativePath, 'Usage: node test-parity.mjs <core.wasm> <native parity executable> [--long]');
const checkpoints = long ? [0, 1, 12, 120, 600] : [0, 1, 12];
const decoder = new TextDecoder();
const camera = { cx: 240, cz: 176, zoom: 120, yaw: 0.55 };
const binary = await readFile(wasmPath);
const core = await instantiateUr(binary);
const commands = bindCommands(core);
const saves = bindSaves(core);
assert.equal(core.ur_step(-4, 0), 1, 'expected a fresh core with the connected-region selector');

function saveCity() {
  return JSON.parse(decoder.decode(saves.save(camera)));
}

function advanceMonth(controller, month) {
  try {
    assert.equal(controller.beginMonth(), 1);
    let state;
    do { state = controller.stepMonth(); } while (state === monthProgress.pending);
    assert.equal(state, monthProgress.settled);
  } catch (error) {
    throw new Error(`Browser could not settle month ${month}.`, { cause: error });
  }
}

async function verifyNativeLoad(path, month) {
  const bytes = await readFile(path);
  const restored = await instantiateUr(binary);
  const restoredCommands = bindCommands(restored);
  assert.equal(restoredCommands.start(0), 1);
  const snapshot = bindSnapshot(restored);
  assert.deepEqual(bindSaves(restored).load(bytes).camera, camera);
  assert.equal(snapshot.read().stats[1], month);
  advanceMonth(restoredCommands, month + 1);
  assert.equal(snapshot.read().stats[1], month + 1);
  console.log(`Browser loaded native month ${month} and settled month ${month + 1}.`);
}

function canonicalSave(save) {
  // The map serializes addresses in platform-dependent hash order.
  save.households.addresses.sort(([a], [b]) => a - b);
  return save;
}

function difference(native, browser, path = 'save') {
  if (native === browser) return null;
  if (!native || !browser || typeof native !== 'object' || typeof browser !== 'object' ||
      Array.isArray(native) !== Array.isArray(browser)) return { path, native, browser };
  if (Array.isArray(native) && native.length !== browser.length) {
    return { path: `${path}.length`, native: native.length, browser: browser.length };
  }
  for (const key of new Set([...Object.keys(native), ...Object.keys(browser)])) {
    const child = Array.isArray(native) ? `${path}[${key}]` : `${path}.${key}`;
    const mismatch = difference(native[key], browser[key], child);
    if (mismatch) return mismatch;
  }
  return null;
}

const directory = await mkdtemp(join(tmpdir(), 'ur-parity-'));
const child = spawn(nativePath, [], {
  env: { ...process.env, UR_BROWSER_PARITY_LONG: long ? '1' : '0', UR_BROWSER_PARITY_OUT: directory },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const completion = once(child, 'close');
// Start observing spawn errors before the line iterator reaches EOF.
completion.catch(() => {});
let previous = 0, index = 0;
try {
  for await (const line of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
    const month = checkpoints[index++];
    assert.equal(line, String(month), 'unexpected native checkpoint notification');
    const native = JSON.parse(await readFile(join(directory, `${month}.json`), 'utf8'));
    assert.equal(native.game.city.month, month, 'unexpected native checkpoint');
    for (let current = previous + 1; current <= month; current++) {
      advanceMonth(commands, current);
      if (long && current % 120 === 0 && current !== month) {
        console.log(`Browser reached month ${current} (${core.memory.buffer.byteLength} linear bytes).`);
      }
    }
    const mismatch = difference(canonicalSave(native), canonicalSave(saveCity()));
    if (mismatch) {
      const show = value => String(JSON.stringify(value)).slice(0, 100);
      assert.fail(`Month ${month}, ${mismatch.path}: native ${show(mismatch.native)}, browser ${show(mismatch.browser)}`);
    }
    console.log(`Native/browser connected region matches at month ${month} ` +
      `(${core.memory.buffer.byteLength} linear bytes, ${core.ur_live_bytes()} live bytes).`);
    previous = month;
  }
  const [code, signal] = await completion;
  assert.equal(code, 0, `native parity executable failed (${signal ?? code})`);
  assert.equal(index, checkpoints.length, 'native parity executable did not emit every checkpoint');
  await verifyNativeLoad(join(directory, `${previous}.json`), previous);
} finally {
  if (child.exitCode === null && child.signalCode === null) child.kill();
  await completion.catch(() => {});
  await rm(directory, { recursive: true });
}
