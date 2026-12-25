import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  ensureBinary: vi.fn(),
}));

vi.mock('../src/installer', () => ({
  ensureBinary: mocks.ensureBinary,
}));

import {
  binaryName,
  defaultBinDir,
  installToPath,
  isDirInPath,
  parseInstallArgs,
  runInstallCommand,
} from '../src/install-command';

let tempDir: string;

const createCachedBinary = (version = '0.5.0'): string => {
  const dir = join(tempDir, 'cache', version);
  const binary = join(dir, 'eds-darwin-arm64');
  mkdirSync(dir, { recursive: true });
  writeFileSync(binary, 'binary-bytes');
  return binary;
};

beforeEach(() => {
  vi.resetAllMocks();
  tempDir = mkdtempSync(join(tmpdir(), 'eds-install-'));
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(tempDir, { recursive: true, force: true });
});

test('parses install arguments', () => {
  expect(parseInstallArgs([])).toEqual({ binDir: undefined, help: false });
  expect(parseInstallArgs(['-b', '/opt/bin'])).toEqual({ binDir: '/opt/bin', help: false });
  expect(parseInstallArgs(['--bin-dir', '/opt/bin'])).toEqual({ binDir: '/opt/bin', help: false });
  expect(parseInstallArgs(['--bin-dir=/opt/bin'])).toEqual({ binDir: '/opt/bin', help: false });
  expect(parseInstallArgs(['--help'])).toEqual({ binDir: undefined, help: true });
});

test('rejects unknown or incomplete install arguments', () => {
  expect(() => parseInstallArgs(['--unknown'])).toThrow(/unknown option/);
  expect(() => parseInstallArgs(['-b'])).toThrow(/requires a directory path/);
  expect(() => parseInstallArgs(['--bin-dir='])).toThrow(/requires a directory path/);
});

test('uses EDS_BIN_DIR or ~/.local/bin by default', () => {
  const custom = join(tempDir, 'custom-bin');

  expect(defaultBinDir({})).toBe(join(homedir(), '.local', 'bin'));
  expect(defaultBinDir({ EDS_BIN_DIR: custom })).toBe(custom);
  expect(defaultBinDir({ EDS_BIN_DIR: '~/custom-bin' })).toBe(join(homedir(), 'custom-bin'));
});

test('detects whether the bin directory is in PATH', () => {
  expect(isDirInPath('/usr/local/bin', '/usr/bin:/usr/local/bin', 'linux')).toBe(true);
  expect(isDirInPath('/usr/local/bin/', '/usr/local/bin', 'linux')).toBe(true);
  expect(isDirInPath('/usr/local/bin', '/usr/bin:/bin', 'linux')).toBe(false);
  expect(isDirInPath('C:\\Tools\\bin', 'C:\\Windows;"C:\\Tools\\bin"', 'win32')).toBe(true);
  expect(isDirInPath('C:\\Tools\\bin', 'C:\\Windows', 'win32')).toBe(false);
});

test('copies the verified binary into the bin directory', async () => {
  const source = createCachedBinary('0.5.0');
  mocks.ensureBinary.mockResolvedValue(source);
  const binDir = join(tempDir, 'bin');

  const result = await installToPath({ binDir, env: { PATH: binDir }, platform: 'linux' });

  expect(mocks.ensureBinary).toHaveBeenCalledWith({ ignoreCacheTtl: true });
  expect(result).toEqual({
    binDir,
    destination: join(binDir, 'eds'),
    version: '0.5.0',
    inPath: true,
  });
  expect(readFileSync(result.destination, 'utf8')).toBe('binary-bytes');
  if (process.platform !== 'win32') {
    expect(statSync(result.destination).mode & 0o777).toBe(0o755);
  }
});

test('replaces an existing binary', async () => {
  const source = createCachedBinary('0.6.0');
  mocks.ensureBinary.mockResolvedValue(source);
  const binDir = join(tempDir, 'bin');
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(binDir, 'eds'), 'old-binary');

  const result = await installToPath({ binDir, env: {}, platform: 'linux' });

  expect(readFileSync(result.destination, 'utf8')).toBe('binary-bytes');
  expect(result.version).toBe('0.6.0');
});

test('fails when the destination is a directory', async () => {
  const source = createCachedBinary();
  mocks.ensureBinary.mockResolvedValue(source);
  const binDir = join(tempDir, 'bin');
  mkdirSync(join(binDir, 'eds'), { recursive: true });

  await expect(installToPath({ binDir, env: {}, platform: 'linux' })).rejects.toThrow(/is a directory/);
});

test('honours EDS_BIN_DIR when --bin-dir is not passed', async () => {
  const source = createCachedBinary();
  mocks.ensureBinary.mockResolvedValue(source);
  const binDir = join(tempDir, 'env-bin');

  const result = await installToPath({ env: { EDS_BIN_DIR: binDir, PATH: '' }, platform: 'linux' });

  expect(result.destination).toBe(join(binDir, 'eds'));
  expect(result.inPath).toBe(false);
});

test('prints help without downloading anything', async () => {
  await expect(runInstallCommand(['--help'])).resolves.toBe(0);

  expect(mocks.ensureBinary).not.toHaveBeenCalled();
  expect(console.info).toHaveBeenCalledWith(expect.stringContaining('Usage:'));
});

test('returns a non-zero code for unknown options', async () => {
  await expect(runInstallCommand(['--nope'])).resolves.toBe(1);

  expect(mocks.ensureBinary).not.toHaveBeenCalled();
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('unknown option'));
});

test('installs the binary and prints a PATH hint when needed', async () => {
  const source = createCachedBinary('0.5.0');
  mocks.ensureBinary.mockResolvedValue(source);
  const binDir = join(tempDir, 'bin');
  vi.stubEnv('PATH', '/usr/bin:/bin');

  await expect(runInstallCommand(['--bin-dir', binDir])).resolves.toBe(0);

  expect(console.info).toHaveBeenCalledWith(`eds: installed ${join(binDir, binaryName())} (v0.5.0)`);
  expect(console.info).toHaveBeenCalledWith(expect.stringContaining('is not in your PATH'));
  expect(existsSync(join(binDir, binaryName()))).toBe(true);
});

test('does not print a PATH hint when the bin directory is already in PATH', async () => {
  const source = createCachedBinary('0.5.0');
  mocks.ensureBinary.mockResolvedValue(source);
  const binDir = join(tempDir, 'bin');
  vi.stubEnv('PATH', `${binDir}:/usr/bin`);

  await expect(runInstallCommand(['--bin-dir', binDir])).resolves.toBe(0);

  expect(console.info).not.toHaveBeenCalledWith(expect.stringContaining('is not in your PATH'));
});

test('reports download failures with a non-zero code', async () => {
  mocks.ensureBinary.mockRejectedValue(new Error('offline'));
  const binDir = join(tempDir, 'bin');

  await expect(runInstallCommand(['--bin-dir', binDir])).resolves.toBe(1);

  expect(console.error).toHaveBeenCalledWith('eds: installation failed: offline');
  expect(existsSync(binDir)).toBe(false);
});
