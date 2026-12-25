import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  assetName: vi.fn(),
  binaryPath: vi.fn(),
  hasBinary: vi.fn(),
  isCheckFresh: vi.fn(),
  isValidVersionDir: vi.fn(),
  parseChecksums: vi.fn(),
  pruneCacheVersions: vi.fn(),
  readMeta: vi.fn(),
  releaseBaseUrl: vi.fn(),
  sha256: vi.fn(),
  sha256File: vi.fn(),
  versionFromReleaseUrl: vi.fn(),
  writeBinary: vi.fn(),
  writeMeta: vi.fn(),
}));

vi.mock('../src/lib', () => ({
  ...mocks,
  UPDATE_CHECK_TTL_MS: 86_400_000,
}));

import { ensureBinary } from '../src/installer';

const pinnedPath = '/cache/0.5.0/eds-darwin-arm64';
const previousPath = '/cache/0.4.0/eds-darwin-arm64';

beforeEach(() => {
  vi.resetAllMocks();
  delete process.env.EDS_VERSION;
  delete process.env.EDS_NO_UPDATE_CHECK;

  mocks.assetName.mockReturnValue('eds-darwin-arm64');
  mocks.binaryPath.mockImplementation((version: string) => `/cache/${version}/eds-darwin-arm64`);
  mocks.hasBinary.mockReturnValue(false);
  mocks.isCheckFresh.mockReturnValue(true);
  mocks.isValidVersionDir.mockImplementation((version: string) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(version));
  mocks.parseChecksums.mockReturnValue('abc');
  mocks.readMeta.mockReturnValue(null);
  mocks.releaseBaseUrl.mockImplementation((version?: string) => `https://example.test/releases/${version ?? 'latest'}`);
  mocks.sha256.mockReturnValue('abc');
  mocks.sha256File.mockReturnValue('abc');
  mocks.versionFromReleaseUrl.mockReturnValue(null);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('EDS_VERSION uses the pinned path even with stale meta and no network', async () => {
  process.env.EDS_VERSION = 'v0.5.0';
  mocks.readMeta.mockReturnValue({ version: '0.4.0', checkedAt: '2020-01-01T00:00:00Z' });
  mocks.isCheckFresh.mockReturnValue(false);
  mocks.hasBinary.mockImplementation((path: string) => path === pinnedPath);
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);

  await expect(ensureBinary()).resolves.toBe(pinnedPath);

  expect(fetchMock).not.toHaveBeenCalled();
  expect(mocks.binaryPath).toHaveBeenCalledWith('0.5.0');
});

test('a failed meta.json write does not make EDS_VERSION run another version', async () => {
  process.env.EDS_VERSION = '0.5.0';
  mocks.readMeta.mockReturnValue({ version: '0.4.0', checkedAt: '2026-12-20T00:00:00Z' });
  mocks.writeMeta.mockImplementation(() => {
    throw new Error('disk full');
  });
  const fetchMock = vi.fn(async (url: string) =>
    String(url).endsWith('checksums.txt')
      ? new Response('abc  eds-darwin-arm64', { status: 200 })
      : new Response(new Uint8Array([1, 2, 3]), { status: 200 }),
  );
  vi.stubGlobal('fetch', fetchMock);

  await expect(ensureBinary()).resolves.toBe(pinnedPath);

  expect(mocks.writeBinary).toHaveBeenCalledWith(pinnedPath, expect.any(Uint8Array));
  expect(mocks.pruneCacheVersions).toHaveBeenCalledWith(['0.5.0', '0.4.0']);
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('could not update cache metadata'));
});

test('EDS_VERSION never falls back to a binary of another version', async () => {
  process.env.EDS_VERSION = '0.5.0';
  mocks.readMeta.mockReturnValue({ version: '0.4.0', checkedAt: '2026-12-20T00:00:00Z' });
  mocks.hasBinary.mockImplementation((path: string) => path === previousPath);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('offline');
    }),
  );

  await expect(ensureBinary()).rejects.toThrow(/cannot fetch/);
  expect(mocks.writeBinary).not.toHaveBeenCalled();
});

test('unpinned runs keep the installed version when the check fails', async () => {
  mocks.readMeta.mockReturnValue({ version: '0.4.0', checkedAt: '2020-01-01T00:00:00Z' });
  mocks.isCheckFresh.mockReturnValue(false);
  mocks.hasBinary.mockImplementation((path: string) => path === previousPath);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('offline');
    }),
  );

  await expect(ensureBinary()).resolves.toBe(previousPath);
});

test('unpinned runs use a fresh meta version without network', async () => {
  mocks.readMeta.mockReturnValue({ version: '0.4.0', checkedAt: '2026-12-21T00:00:00Z' });
  mocks.hasBinary.mockImplementation((path: string) => path === previousPath);
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);

  await expect(ensureBinary()).resolves.toBe(previousPath);
  expect(fetchMock).not.toHaveBeenCalled();
});

test('ignoreCacheTtl re-checks the release even when meta is fresh', async () => {
  mocks.readMeta.mockReturnValue({ version: '0.4.0', checkedAt: '2026-12-21T00:00:00Z' });
  mocks.hasBinary.mockReturnValue(true);
  const fetchMock = vi.fn(async () => new Response('abc  eds-darwin-arm64', { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);

  await expect(ensureBinary({ ignoreCacheTtl: true })).resolves.toBe(previousPath);

  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(mocks.writeBinary).not.toHaveBeenCalled();
});

test('ignoreCacheTtl falls back to the installed binary when offline', async () => {
  mocks.readMeta.mockReturnValue({ version: '0.4.0', checkedAt: '2026-12-21T00:00:00Z' });
  mocks.hasBinary.mockReturnValue(true);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('offline');
    }),
  );

  await expect(ensureBinary({ ignoreCacheTtl: true })).resolves.toBe(previousPath);
});

test('EDS_NO_UPDATE_CHECK keeps the cached binary even with ignoreCacheTtl', async () => {
  process.env.EDS_NO_UPDATE_CHECK = '1';
  mocks.readMeta.mockReturnValue({ version: '0.4.0', checkedAt: '2020-01-01T00:00:00Z' });
  mocks.hasBinary.mockReturnValue(true);
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);

  await expect(ensureBinary({ ignoreCacheTtl: true })).resolves.toBe(previousPath);
  expect(fetchMock).not.toHaveBeenCalled();
});
