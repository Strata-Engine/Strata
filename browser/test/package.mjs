import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const packager = fileURLToPath(new URL('../package.mjs', import.meta.url));
const run = promisify(execFile);
const assetPath = 'assets/wasm/game.wasm';
const wasm = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
const htmlPrefix = '\uFEFF<!doctype html>\n<!-- <head> -->\n<html><HEAD data-text=">">';
const htmlSuffix = '\n<link rel="preload" href="./assets/wasm/game.wasm?v=1">\n</head><body>Game</body></html>\n';
const html = htmlPrefix + htmlSuffix;

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'strata-package-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const site = join(root, 'site');
  const output = join(root, 'public');
  mkdirSync(join(site, 'assets', 'wasm'), { recursive: true });
  writeFileSync(join(site, 'index.html'), html);
  writeFileSync(join(site, assetPath), wasm);
  return { root, site, output };
}

function invoke(...args) {
  return spawnSync(process.execPath, [packager, ...args], { encoding: 'utf8' });
}

function packageSite(site, output, ...options) {
  const result = invoke(site, output, ...options);
  assert.equal(result.status, 0, result.stderr);
  const release = result.stdout.trim();
  assert.match(release, /^release-[0-9a-f]{64}$/);
  return release;
}

test('packages nested assets and keeps the launcher at the project URL', t => {
  const { site, output } = fixture(t);
  const release = packageSite(site, output);
  assert.deepEqual(readdirSync(output).sort(), ['.nojekyll', 'index.html', release]);
  assert.equal(readFileSync(join(output, '.nojekyll')).length, 0);
  assert.deepEqual(readFileSync(join(output, release, assetPath)), wasm);
  assert.equal(readFileSync(join(output, release, 'index.html'), 'utf8'), html);

  const launcher = readFileSync(join(output, 'index.html'), 'utf8');
  const baseHref = launcher.match(/<base href="([^"]+)">/)?.[1];
  assert.equal(baseHref, `./${release}/`);
  assert.equal(launcher, `${htmlPrefix}\n  <base href="${baseHref}">${htmlSuffix}`);
  for (const launchPath of ['/', '/games/ur/', '/games/ur/index.html']) {
    const launchUrl = new URL(launchPath + '?seed=42#game', 'https://example.com');
    const asset = new URL('./' + assetPath + '?v=1', new URL(baseHref, launchUrl));
    assert.equal(asset.href, new URL(`${release}/${assetPath}?v=1`, launchUrl).href);
    assert.equal(launchUrl.href, `https://example.com${launchPath}?seed=42#game`);
  }
});

test('inserts the base before game assets when the head tag is omitted', t => {
  const { site, output } = fixture(t);
  const source = '<!DOCTYPE html>\n<html lang="en">\n<title>Game</title><script src="game.js"></script>';
  writeFileSync(join(site, 'index.html'), source);
  const release = packageSite(site, output);
  assert.equal(readFileSync(join(output, 'index.html'), 'utf8'),
    `<!DOCTYPE html>\n<html lang="en">\n\n  <base href="./${release}/"><title>Game</title><script src="game.js"></script>`);
});

test('launches a nested entry with the same relative asset paths as the original', t => {
  const { site, output } = fixture(t);
  const entryDirectory = 'nested game';
  const entry = `${entryDirectory}/game.html`;
  const source = '<!doctype html><head><script src="../assets/host.mjs"></script></head>';
  mkdirSync(join(site, entryDirectory));
  writeFileSync(join(site, entry), source);
  writeFileSync(join(site, 'assets/host.mjs'), 'export {};');

  const release = packageSite(site, output);
  assert.equal(packageSite(site, output, entry), release);
  assert.equal(readFileSync(join(output, release, entry), 'utf8'), source);
  const launcher = readFileSync(join(output, 'index.html'), 'utf8');
  const baseHref = launcher.match(/<base href="([^"]+)">/)?.[1];
  assert.equal(baseHref, `./${release}/nested%20game/`);
  const baseUrl = new URL(baseHref, 'https://example.com/community/ur/?seed=42');
  assert.equal(new URL('../assets/host.mjs', baseUrl).pathname, `/community/ur/${release}/assets/host.mjs`);
  assert.deepEqual(readdirSync(output).sort(), ['.nojekyll', 'index.html', release]);

  rmSync(join(site, 'index.html'));
  const nestedOnly = packageSite(site, output, entry);
  assert.notEqual(nestedOnly, release);
  assert.ok(readFileSync(join(output, 'index.html'), 'utf8').includes(`href="./${nestedOnly}/nested%20game/"`));
});

test('exports the async packager without running its CLI on import', async t => {
  const { site, output } = fixture(t);
  const node = await run(process.execPath, ['--input-type=module', '-e', `
    const {packageSite} = await import(${JSON.stringify(new URL('../package.mjs', import.meta.url).href)});
    const result = packageSite(process.argv[1], process.argv[2]);
    if (!(result instanceof Promise)) throw new Error('Expected a promise');
    console.log(await result);
  `, site, output]);
  assert.equal(node.stderr, '');
  const release = node.stdout.trim();
  assert.match(release, /^release-[0-9a-f]{64}$/);
  assert.deepEqual(readFileSync(join(output, release, assetPath)), wasm);
});

test('requires a relative entry path within the source', t => {
  const { root, site, output } = fixture(t);
  for (const entry of ['../other.html', join(root, 'other.html'), 'C:\\root\\other.html']) {
    const result = invoke(site, output, entry);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /relative entry path/);
  }
  const missing = invoke(site, output, 'games/missing.html');
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /games\/missing\.html/);
  assert.equal(existsSync(output), false);
});

test('derives stable releases from both asset paths and asset bytes', t => {
  const { root, site, output } = fixture(t);
  const original = packageSite(site, output);
  const copiedSite = join(root, 'copied-site');
  mkdirSync(join(copiedSite, 'assets', 'wasm'), { recursive: true });
  writeFileSync(join(copiedSite, assetPath), wasm);
  writeFileSync(join(copiedSite, 'index.html'), html);
  assert.equal(packageSite(copiedSite, output), original);
  assert.deepEqual(readdirSync(output).sort(), ['.nojekyll', 'index.html', original]);

  const changedAsset = Buffer.concat([wasm, Buffer.from([0, 1, 0])]);
  writeFileSync(join(site, assetPath), changedAsset);
  const changed = packageSite(site, output);
  assert.notEqual(changed, original);
  assert.deepEqual(readFileSync(join(output, original, assetPath)), wasm);
  assert.deepEqual(readFileSync(join(output, changed, assetPath)), changedAsset);
  assert.ok(readFileSync(join(output, 'index.html'), 'utf8').includes(`href="./${changed}/"`));

  renameSync(join(site, assetPath), join(site, 'assets/wasm/renamed.wasm'));
  const renamed = packageSite(site, output);
  assert.notEqual(renamed, changed);
  assert.deepEqual(readdirSync(output).sort(), ['.nojekyll', 'index.html', ...[original, changed, renamed].sort()]);
});

test('rejects missing inputs and output paths inside the source', t => {
  const { root, site, output } = fixture(t);
  assert.match(invoke().stderr, /Usage/);
  const invalidSite = join(root, 'no-index');
  mkdirSync(invalidSite);
  const missingIndex = invoke(invalidSite, output);
  assert.notEqual(missingIndex.status, 0);
  assert.match(missingIndex.stderr, /index\.html/);
  assert.equal(existsSync(output), false);

  const alias = join(root, 'site-alias');
  symlinkSync(site, alias, 'dir');
  const nestedOutput = join(alias, 'new', 'public');
  const overlap = invoke(site, nestedOutput);
  assert.notEqual(overlap.status, 0);
  assert.match(overlap.stderr, /outside the source/);
  assert.equal(existsSync(join(site, 'new')), false);
  assert.notEqual(invoke(site, site).status, 0);
});

test('leaves the live launcher in place when a release cannot be installed', t => {
  const { root, site, output } = fixture(t);
  const original = packageSite(site, output);
  const liveIndex = readFileSync(join(output, 'index.html'));
  writeFileSync(join(site, assetPath), 'new contents');
  const next = packageSite(site, join(root, 'second-output'));
  mkdirSync(join(output, next));
  writeFileSync(join(output, next, 'index.html'), 'incomplete release');

  const failed = invoke(site, output);
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /Existing release/);
  assert.deepEqual(readFileSync(join(output, 'index.html')), liveIndex);
  assert.deepEqual(readFileSync(join(output, original, assetPath)), wasm);
  assert.equal(readFileSync(join(output, next, 'index.html'), 'utf8'), 'incomplete release');
});

test('concurrent packaging of identical files installs one release', async t => {
  const { site, output } = fixture(t);
  const builds = await Promise.all([run(process.execPath, [packager, site, output]),
    run(process.execPath, [packager, site, output])]);
  const release = builds[0].stdout.trim();
  assert.match(release, /^release-[0-9a-f]{64}$/);
  assert.equal(builds[1].stdout.trim(), release);
  assert.deepEqual(readdirSync(output).sort(), ['.nojekyll', 'index.html', release]);
  assert.deepEqual(readFileSync(join(output, release, assetPath)), wasm);
});
