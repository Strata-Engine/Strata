import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

async function resolveOutput(path) {
  try {
    return await realpath(path);
  } catch (error) {
    if (error.code !== 'ENOENT' || path === dirname(path)) throw error;
    return join(await resolveOutput(dirname(path)), basename(path));
  }
}

async function* filesIn(directory, prefix = '') {
  for (const entry of await readdir(join(directory, prefix), { withFileTypes: true })) {
    const path = prefix + entry.name;
    if (entry.isDirectory()) {
      yield* filesIn(directory, path + '/');
    } else if (entry.isFile()) {
      yield path;
    } else {
      throw new Error(`Expected a regular file or directory: ${join(directory, path)}`);
    }
  }
}

async function sitePaths(directory) {
  const paths = [];
  for await (const path of filesIn(directory)) paths.push(path);
  return paths.sort();
}

async function hashSite(directory, paths, copyTo) {
  const hash = createHash('sha256');
  const length = Buffer.alloc(8);
  for (const path of paths) {
    const bytes = await readFile(join(directory, path));
    // A NUL-terminated path and fixed-width byte count separate file records.
    length.writeBigUInt64BE(BigInt(bytes.length));
    hash.update(path).update('\0').update(length).update(bytes);
    if (copyTo) {
      const destination = join(copyTo, path);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, bytes);
    }
  }
  return hash.digest('hex');
}

function launcherIndex(index, baseHref) {
  // Inspect ASCII markup without changing any bytes in the authored page.
  const html = index.toString('latin1');
  const leading = /[\t\n\f\r ]+|<!--[\s\S]*?-->|<(!doctype|html|head)(?=[\t\n\f\r />])(?:[^"'<>]|"[^"]*"|'[^']*')*>/iy;
  let offset = html.startsWith('\xef\xbb\xbf') ? 3 : 0;
  leading.lastIndex = offset;
  for (let token = leading.exec(html); token; token = leading.exec(html)) {
    offset = leading.lastIndex;
    if (token[1]?.toLowerCase() === 'head') break;
  }
  return Buffer.from(`${html.slice(0, offset)}\n  <base href="${baseHref}">${html.slice(offset)}`, 'latin1');
}

async function installRelease(staged, destination, digest) {
  let existing = await lstat(destination).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!existing) {
    try {
      await rename(staged, destination);
      return;
    } catch (error) {
      // A concurrent packager may have already installed this release.
      if (error.code !== 'EEXIST' && error.code !== 'ENOTEMPTY') throw error;
      existing = await lstat(destination);
    }
  }
  if (!existing.isDirectory() || await hashSite(destination, await sitePaths(destination)) !== digest) {
    throw new Error(`Existing release does not match its digest: ${destination}`);
  }
}

export async function packageSite(site, destination, entry = 'index.html') {
  if (!site || !destination || !entry) throw new Error('Expected a site directory, output directory, and entry path');
  if (entry.startsWith('/') || entry.includes('\\') || /^[a-z]:/i.test(entry) || entry.split('/').includes('..')) {
    throw new Error(`Expected a relative entry path within the site directory: ${entry}`);
  }
  const entryPath = posix.normalize(entry);
  const source = await realpath(resolve(site));
  if (!(await lstat(source)).isDirectory()) throw new Error(`Expected a site directory: ${site}`);
  const output = await resolveOutput(resolve(destination));
  const fromSource = relative(source, output);
  if (!isAbsolute(fromSource) && fromSource !== '..' && !fromSource.startsWith(`..${sep}`)) {
    throw new Error('Choose an output directory outside the source directory');
  }
  const paths = await sitePaths(source);
  if (!paths.includes(entryPath)) {
    throw new Error(`Expected a regular ${entryPath} in site directory: ${site}`);
  }

  await mkdir(output, { recursive: true });
  const staging = await mkdtemp(join(output, '.package-'));
  try {
    const stagedSite = join(staging, 'site');
    const digest = await hashSite(source, paths, stagedSite);
    const release = `release-${digest}`;
    const entryDirectories = entryPath.split('/').slice(0, -1).map(encodeURIComponent);
    const baseHref = `./${[release, ...entryDirectories].join('/')}/`;
    const index = join(staging, 'index.html');
    const marker = join(staging, '.nojekyll');
    await writeFile(index, launcherIndex(await readFile(join(stagedSite, entryPath)), baseHref));
    await writeFile(marker, '');

    await installRelease(stagedSite, join(output, release), digest);
    await rename(marker, join(output, '.nojekyll'));
    await rename(index, join(output, 'index.html'));
    return release;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length < 2 || args.length > 3 || args.includes('')) {
    console.error('Usage: node browser/package.mjs SITE_DIR OUTPUT_DIR [ENTRY_HTML]');
    process.exitCode = 1;
    return;
  }
  try {
    console.log(await packageSite(...args));
  } catch (error) {
    console.error(`Unable to package game: ${error.message}`);
    process.exitCode = 1;
  }
}

if (import.meta.main ?? (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)) {
  await main();
}
