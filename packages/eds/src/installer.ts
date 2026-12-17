import {
  assetName,
  binaryPath,
  hasBinary,
  isCheckFresh,
  parseChecksums,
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

export type EnsureBinaryOptions = {
  checksumsTimeoutMs?: number;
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
 * When a binary is already installed, network or update failures are non-fatal:
 * a warning goes to stderr and the existing binary is used.
 */
export async function ensureBinary(options: EnsureBinaryOptions = {}): Promise<string> {
  const asset = assetName();
  const destination = binaryPath();
  const pinned = pinnedVersion();
  const base = releaseBaseUrl(pinned);
  const installed = hasBinary(destination);
  const meta = readMeta();
  // Falling back to the installed binary is only valid when it satisfies an
  // explicit pin; an unsatisfied pin must fail instead of running another version.
  const canFallback = installed && (!pinned || meta?.version === pinned);

  if (installed) {
    const versionMatches = !pinned || meta?.version === pinned;
    if (versionMatches && (updateCheckDisabled() || (meta && isCheckFresh(meta, Date.now(), UPDATE_CHECK_TTL_MS)))) {
      return destination;
    }
  }

  const checksumsUrl = `${base}/checksums.txt`;
  const checksumsTimeout =
    options.checksumsTimeoutMs ?? (installed ? LAUNCH_CHECKSUMS_TIMEOUT_MS : INSTALL_CHECKSUMS_TIMEOUT_MS);

  let checksums: string;
  let version: string | null;
  try {
    const downloaded = await download(checksumsUrl, checksumsTimeout);
    checksums = await downloaded.response.text();
    version = pinned ?? downloaded.version ?? meta?.version ?? null;
  } catch (error) {
    if (canFallback) {
      console.error(`eds: could not check for updates (${errorMessage(error)}); using the installed binary`);
      return destination;
    }
    throw new Error(`cannot fetch ${checksumsUrl}: ${errorMessage(error)}`);
  }

  const expected = parseChecksums(checksums, asset);
  if (!expected) {
    if (canFallback) {
      console.error(`eds: ${asset} is not listed in the release checksums.txt; using the installed binary`);
      return destination;
    }
    throw new Error(`${asset} is not listed in the release checksums.txt`);
  }

  if (installed && sha256File(destination) === expected) {
    writeMeta({ version, checkedAt: new Date().toISOString() });
    return destination;
  }

  let binary: Uint8Array;
  try {
    const downloaded = await download(`${base}/${asset}`, BINARY_TIMEOUT_MS);
    binary = new Uint8Array(await downloaded.response.arrayBuffer());
  } catch (error) {
    if (canFallback) {
      console.error(`eds: update failed (${errorMessage(error)}); using the installed binary`);
      return destination;
    }
    throw new Error(`cannot download ${base}/${asset}: ${errorMessage(error)}`);
  }

  const actual = sha256(binary);
  if (actual !== expected) {
    const message = `checksum mismatch for ${asset}: expected ${expected}, got ${actual}`;
    if (canFallback) {
      console.error(`eds: update failed (${message}); using the installed binary`);
      return destination;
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
      return destination;
    }
    throw new Error(`cannot write ${destination}: ${errorMessage(error)}`);
  }

  writeMeta({ version, checkedAt: new Date().toISOString() });

  if (installed) {
    const suffix = meta?.version && meta.version !== version ? ` (v${meta.version} → v${version ?? 'unknown'})` : '';
    console.error(`eds: updated ${asset}${suffix}`);
  } else {
    console.info(`eds: installed ${asset}${version ? ` (v${version})` : ''}`);
  }

  return destination;
}

export { INSTALL_HINT };
