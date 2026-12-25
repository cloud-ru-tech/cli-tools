import {
  assetName,
  binaryPath,
  hasBinary,
  isCheckFresh,
  isValidVersionDir,
  parseChecksums,
  pruneCacheVersions,
  readMeta,
  releaseBaseUrl,
  sha256,
  sha256File,
  UPDATE_CHECK_TTL_MS,
  versionFromReleaseUrl,
  writeBinary,
  writeMeta,
} from './lib';

// The launch-time freshness check must never noticeably delay the CLI.
const LAUNCH_CHECKSUMS_TIMEOUT_MS = 3_000;
const INSTALL_CHECKSUMS_TIMEOUT_MS = 15_000;
const BINARY_TIMEOUT_MS = 120_000;
const INSTALL_HINT =
  'Reinstall with npm scripts enabled, or use the standalone installer: ' +
  'https://github.com/cloud-ru/evolution-devservices-cli#installation';

// Only used when a release URL does not reveal the version. meta.json keeps
// `version: null` in that case, so the next unpinned launch re-checks anyway.
const UNKNOWN_VERSION = 'unknown';

export type EnsureBinaryOptions = {
  checksumsTimeoutMs?: number;
  // Explicit installs should check the latest release instead of trusting the
  // 24h freshness window of the launch-time check.
  ignoreCacheTtl?: boolean;
};

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const pinnedVersion = (): string | undefined => {
  const version = process.env.EDS_VERSION?.trim();
  return version ? version.replace(/^v/, '') : undefined;
};

const updateCheckDisabled = (): boolean => process.env.EDS_NO_UPDATE_CHECK === '1';

type DownloadResult = {
  response: Response;
  version: string | null;
};

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 6;

// Redirects are followed manually: `/releases/latest/download/...` first
// redirects to `/releases/download/v<version>/...` (where the version is
// visible), and only then to the CDN that actually serves the asset.
async function download(url: string, timeoutMs: number): Promise<DownloadResult> {
  let current = url;
  let version: string | null = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error(`redirect without location from ${current}`);
      }
      current = new URL(location, current).toString();
      version = versionFromReleaseUrl(current) ?? version;
      continue;
    }

    if (!response.ok) {
      throw new Error(`download ${current}: HTTP ${response.status} ${response.statusText}`);
    }

    return { response, version };
  }

  throw new Error(`too many redirects for ${url}`);
}

/**
 * Makes sure a verified `eds` binary for the current platform is present in the
 * package cache and is not older than the TTL (or matches `EDS_VERSION`).
 *
 * Cached binaries live at `<cache>/<version>/<asset>`, so the running version
 * never depends on meta.json: a stale or failed metadata write cannot make an
 * explicit `EDS_VERSION` run a different binary.
 *
 * For unpinned runs, network or update failures are non-fatal when a binary of
 * a known version is already installed: a warning goes to stderr and that
 * binary is used. With `EDS_VERSION` an unsatisfied pin fails instead.
 */
export async function ensureBinary(options: EnsureBinaryOptions = {}): Promise<string> {
  const asset = assetName();
  const pinned = pinnedVersion();
  const meta = readMeta();
  const metaVersion = meta?.version;
  // meta.json is local state and may be corrupted; do not let a bogus version
  // string turn into a path outside the cache.
  const knownVersion = metaVersion && isValidVersionDir(metaVersion) ? metaVersion : null;

  // Fast path: the version is known locally. With EDS_VERSION the versioned
  // path is authoritative — meta.json may be stale (e.g. its write failed
  // after a successful binary install) and must not affect the result.
  if (pinned) {
    const destination = binaryPath(pinned);
    if (hasBinary(destination)) {
      return destination;
    }
  } else if (
    knownVersion &&
    (updateCheckDisabled() ||
      (!options.ignoreCacheTtl && meta !== null && isCheckFresh(meta, Date.now(), UPDATE_CHECK_TTL_MS))) &&
    hasBinary(binaryPath(knownVersion))
  ) {
    return binaryPath(knownVersion);
  }

  // A fallback is only meaningful for unpinned runs, and only to a binary
  // whose version we know from meta.json. With EDS_VERSION running any other
  // version would violate the pin.
  const fallback = !pinned && knownVersion ? binaryPath(knownVersion) : null;
  const canFallback = fallback !== null && hasBinary(fallback);

  const base = releaseBaseUrl(pinned);
  const checksumsUrl = `${base}/checksums.txt`;
  const checksumsTimeout =
    options.checksumsTimeoutMs ?? (canFallback ? LAUNCH_CHECKSUMS_TIMEOUT_MS : INSTALL_CHECKSUMS_TIMEOUT_MS);

  let checksums: string;
  let version: string | null;
  try {
    const downloaded = await download(checksumsUrl, checksumsTimeout);
    checksums = await downloaded.response.text();
    version = pinned ?? downloaded.version ?? knownVersion ?? null;
    if (version && !isValidVersionDir(version)) {
      version = null;
    }
  } catch (error) {
    if (canFallback) {
      console.error(`eds: could not check for updates (${errorMessage(error)}); using the installed binary`);
      return fallback;
    }
    throw new Error(`cannot fetch ${checksumsUrl}: ${errorMessage(error)}`);
  }

  const expected = parseChecksums(checksums, asset);
  if (!expected) {
    if (canFallback) {
      console.error(`eds: ${asset} is not listed in the release checksums.txt; using the installed binary`);
      return fallback;
    }
    throw new Error(`${asset} is not listed in the release checksums.txt`);
  }

  const destination = binaryPath(version ?? UNKNOWN_VERSION);
  const existingMatches = (): boolean => {
    try {
      return hasBinary(destination) && sha256File(destination) === expected;
    } catch {
      return false;
    }
  };
  const saveMeta = (): void => {
    try {
      writeMeta({ version, checkedAt: new Date().toISOString() });
    } catch (error) {
      // meta.json is now only a hint for the unpinned fast path. A failed
      // write just means the next unpinned launch re-checks for updates.
      console.error(`eds: could not update cache metadata (${errorMessage(error)})`);
    }
  };

  if (existingMatches()) {
    saveMeta();
    pruneCacheVersions([version, knownVersion]);
    return destination;
  }

  let binary: Uint8Array;
  try {
    const downloaded = await download(`${base}/${asset}`, BINARY_TIMEOUT_MS);
    binary = new Uint8Array(await downloaded.response.arrayBuffer());
  } catch (error) {
    if (canFallback) {
      console.error(`eds: update failed (${errorMessage(error)}); using the installed binary`);
      return fallback;
    }
    throw new Error(`cannot download ${base}/${asset}: ${errorMessage(error)}`);
  }

  const actual = sha256(binary);
  if (actual !== expected) {
    const message = `checksum mismatch for ${asset}: expected ${expected}, got ${actual}`;
    if (canFallback) {
      console.error(`eds: update failed (${message}); using the installed binary`);
      return fallback;
    }
    throw new Error(message);
  }

  try {
    writeBinary(destination, binary);
  } catch (error) {
    // On Windows replacing a binary that another process is currently running
    // fails; the update will be retried on the next launch.
    if (canFallback) {
      console.error(`eds: update failed (${errorMessage(error)}); using the installed binary`);
      return fallback;
    }
    throw new Error(`cannot write ${destination}: ${errorMessage(error)}`);
  }

  saveMeta();
  pruneCacheVersions([version, knownVersion]);

  if (canFallback) {
    const suffix = knownVersion && knownVersion !== version ? ` (v${knownVersion} → v${version ?? 'unknown'})` : '';
    console.error(`eds: updated ${asset}${suffix}`);
  } else {
    console.error(`eds: installed ${asset}${version ? ` (v${version})` : ''}`);
  }

  return destination;
}

export { INSTALL_HINT };
