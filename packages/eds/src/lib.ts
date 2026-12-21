import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

export const REPO = 'cloud-ru/evolution-devservices-cli';

// Names of the raw binary assets published by GoReleaser (formats: binary).
export const ASSETS = {
  'darwin-amd64': 'eds-darwin-amd64',
  'darwin-arm64': 'eds-darwin-arm64',
  'linux-amd64': 'eds-linux-amd64',
  'linux-arm64': 'eds-linux-arm64',
  'windows-amd64': 'eds-windows-amd64.exe',
};

export type PlatformKey = keyof typeof ASSETS;

// Node reports process.arch as x64/arm64; GoReleaser names assets amd64/arm64.
const NODE_ARCH_TO_GO: Record<string, string> = {
  x64: 'amd64',
  arm64: 'arm64',
};

export type CacheMeta = {
  version: string | null;
  checkedAt: string;
};

// How long a successful freshness check is trusted before the launcher asks
// GitHub for the latest release again.
export const UPDATE_CHECK_TTL_MS = 24 * 60 * 60 * 1000;

export function platformKey(platform: string, arch: string): PlatformKey {
  const os = platform === 'win32' ? 'windows' : platform;
  const goarch = NODE_ARCH_TO_GO[arch] ?? arch;
  const key = `${os}-${goarch}`;
  if (!Object.hasOwn(ASSETS, key)) {
    throw new Error(`unsupported platform ${platform}/${arch}; supported: ${Object.keys(ASSETS).join(', ')}`);
  }
  return key as PlatformKey;
}

export function assetName(platform: string = process.platform, arch: string = process.arch): string {
  return ASSETS[platformKey(platform, arch)];
}

export function releaseBaseUrl(version?: string): string {
  const base = `https://github.com/${REPO}/releases`;
  return version ? `${base}/download/v${version}` : `${base}/latest/download`;
}

// Compiled file lives in `<package>/dist/cjs/`, so the package root is two levels up.
export function packageRoot(): string {
  return resolve(__dirname, '..', '..');
}

export function cacheDir(): string {
  return join(packageRoot(), '.cache');
}

// Versions come from release URLs, so they are used as directory names. Only
// allow plain names: no separators, no `.`/`..`, nothing that could escape the
// cache directory.
export function isValidVersionDir(version: string): boolean {
  return version !== '.' && version !== '..' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(version);
}

// Deliberately outside of `dist/`: npm's `files` allowlist only includes
// `dist/cjs`, `src`, `CHANGELOG.md` and `LICENSE`, so the downloaded binary is
// never packed into the tarball.
//
// The version is part of the path: the binary's version never depends on
// meta.json, so a failed metadata write cannot make another version run.
export function binaryPath(version: string, platform: string = process.platform, arch: string = process.arch): string {
  if (!isValidVersionDir(version)) {
    throw new Error(`invalid binary version ${version}`);
  }
  return join(cacheDir(), version, assetName(platform, arch));
}

// Keep only the listed versions in the cache; remove other version directories.
// Best-effort: a binary in use may be locked on Windows, and a concurrent run
// may still be writing into a directory we are removing. Both are safe to
// retry on the next launch, so cleanup never fails the installer.
export function pruneCacheVersions(keep: Array<string | null | undefined>, dir: string = cacheDir()): void {
  const keepSet = new Set(
    keep.filter((version): version is string => typeof version === 'string' && isValidVersionDir(version)),
  );
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !isValidVersionDir(entry.name) || keepSet.has(entry.name)) {
        continue;
      }
      rmSync(join(dir, entry.name), { recursive: true, force: true });
    }
  } catch {
    // A missing or unreadable cache directory, or a binary in use (Windows),
    // is harmless: leave it for the next cleanup instead of failing install.
  }
}

export function metaPath(): string {
  return join(cacheDir(), 'meta.json');
}

export function parseChecksums(checksums: string, asset: string): string | null {
  for (const line of checksums.split(/\r?\n/)) {
    const fields = line.trim().split(/\s+/);
    // sha256sum may prefix the filename with `*` for binary mode.
    const name = fields.length >= 2 ? fields[1].replace(/^\*/, '').split('/').pop() : undefined;
    if (fields.length >= 2 && name === asset) {
      return fields[0].toLowerCase();
    }
  }
  return null;
}

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function sha256File(path: string): string {
  return sha256(readFileSync(path));
}

// The `/releases/latest/download/...` endpoint redirects to
// `/releases/download/v<version>/<asset>`; the version is taken from the final
// URL, so no GitHub API call (and no rate limit) is involved.
export function versionFromReleaseUrl(url: string): string | null {
  const match = /\/releases\/download\/v([^/]+)\//.exec(url);
  return match ? decodeURIComponent(match[1]) : null;
}

export function isCheckFresh(meta: CacheMeta, now: number, ttlMs: number = UPDATE_CHECK_TTL_MS): boolean {
  const checkedAt = Date.parse(meta.checkedAt);
  return !Number.isNaN(checkedAt) && now - checkedAt < ttlMs;
}

export function readMeta(): CacheMeta | null {
  try {
    const meta: unknown = JSON.parse(readFileSync(metaPath(), 'utf8'));
    if (meta && typeof meta === 'object' && 'checkedAt' in meta) {
      const { version, checkedAt } = meta as { version?: unknown; checkedAt: unknown };
      if (typeof checkedAt === 'string') {
        return { version: typeof version === 'string' ? version : null, checkedAt };
      }
    }
  } catch {
    // Missing or corrupted meta is not an error: the binary is simply re-checked.
  }
  return null;
}

export function writeMeta(meta: CacheMeta): void {
  mkdirSync(cacheDir(), { recursive: true });
  // Same temp+rename approach as writeBinary: concurrent runs never read a
  // partially written meta.json.
  const temp = `${metaPath()}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(meta, null, 2)}\n`);
  renameSync(temp, metaPath());
}

export function writeBinary(destination: string, bytes: Uint8Array): void {
  mkdirSync(dirname(destination), { recursive: true });
  // Write to a sibling temp file and rename, so a concurrent run (or an
  // interrupted download) never sees a half-written binary.
  const temp = `${destination}.${process.pid}.tmp`;
  writeFileSync(temp, bytes);
  if (process.platform !== 'win32') {
    chmodSync(temp, 0o755);
  }
  renameSync(temp, destination);
}

export function hasBinary(destination: string): boolean {
  return existsSync(destination);
}

// pnpm runs `postinstall` of workspace packages too, so the installer has to
// tell a real consumer install (`.../node_modules/@cloud-ru/cli-eds/...`) from
// the monorepo checkout (`.../cli-tools/packages/eds/...`).
export function isInstalledAsDependency(dir: string = __dirname): boolean {
  return dir.split(sep).includes('node_modules');
}
