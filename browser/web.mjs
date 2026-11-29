import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { packageSite } from './package.mjs';

const [manifestPath, generated, output] = process.argv.slice(2);
if (!manifestPath || !generated || !output || process.argv.length !== 5) {
  throw new Error('Usage: node browser/web.mjs MANIFEST GENERATED_DIR OUTPUT_DIR');
}
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const stage = await mkdtemp(join(tmpdir(), 'strata-web-'));
try {
  const files = new Map();
  for (const [root, entries] of [[dirname(resolve(manifestPath)), manifest.files], [resolve(generated), manifest.generated]]) {
    for (const [target, source] of Object.entries(entries ?? {})) {
      if (isAbsolute(target) || target.includes('\\') || target.split('/').some(part => !part || part === '.' || part === '..')) {
        throw new Error(`Invalid web asset path: ${target}`);
      }
      if (files.has(target)) throw new Error(`Duplicate web asset path: ${target}`);
      files.set(target, resolve(root, source));
    }
  }
  for (const [target, source] of files) {
    const destination = join(stage, target);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(source, destination);
  }
  console.log(await packageSite(stage, output, manifest.entry));
} finally {
  await rm(stage, { recursive: true, force: true });
}
