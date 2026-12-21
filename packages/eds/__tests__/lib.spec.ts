import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import {
  assetName,
  binaryPath,
  isCheckFresh,
  isInstalledAsDependency,
  parseChecksums,
  platformKey,
  pruneCacheVersions,
  releaseBaseUrl,
  sha256,
  versionFromReleaseUrl,
} from '../src/lib';

test('maps node platforms to GoReleaser assets', () => {
  expect(platformKey('darwin', 'arm64')).toBe('darwin-arm64');
  expect(platformKey('darwin', 'x64')).toBe('darwin-amd64');
  expect(platformKey('linux', 'x64')).toBe('linux-amd64');
  expect(platformKey('win32', 'x64')).toBe('windows-amd64');
  expect(assetName('win32', 'x64')).toBe('eds-windows-amd64.exe');
  expect(assetName('linux', 'arm64')).toBe('eds-linux-arm64');
});

test('rejects unsupported platforms', () => {
  expect(() => platformKey('win32', 'arm64')).toThrow(/unsupported platform/);
  expect(() => platformKey('freebsd', 'x64')).toThrow(/unsupported platform/);
});

test('builds latest and pinned release base urls', () => {
  expect(releaseBaseUrl()).toBe('https://github.com/cloud-ru/evolution-devservices-cli/releases/latest/download');
  expect(releaseBaseUrl('0.4.0')).toBe(
    'https://github.com/cloud-ru/evolution-devservices-cli/releases/download/v0.4.0',
  );
});

test('parses checksums.txt entries', () => {
  const checksums = ['AAAA  eds-darwin-arm64', 'bbbb *eds-linux-amd64', 'cccc  dist/eds-windows-amd64.exe', ''].join(
    '\r\n',
  );
  expect(parseChecksums(checksums, 'eds-darwin-arm64')).toBe('aaaa');
  expect(parseChecksums(checksums, 'eds-linux-amd64')).toBe('bbbb');
  expect(parseChecksums(checksums, 'eds-windows-amd64.exe')).toBe('cccc');
  expect(parseChecksums(checksums, 'eds-linux-arm64')).toBeNull();
  expect(parseChecksums('', 'eds-darwin-arm64')).toBeNull();
});

test('extracts the release version from the final redirect url', () => {
  expect(
    versionFromReleaseUrl(
      'https://github.com/cloud-ru/evolution-devservices-cli/releases/download/v0.5.0/checksums.txt',
    ),
  ).toBe('0.5.0');
  expect(versionFromReleaseUrl('https://github.com/cloud-ru/evolution-devservices-cli/releases')).toBeNull();
});

test('treats freshness check as valid within ttl', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  const ttl = 24 * 60 * 60 * 1000;
  expect(isCheckFresh({ version: '0.5.0', checkedAt: '2026-12-17T00:00:00Z' }, now, ttl)).toBe(true);
  expect(isCheckFresh({ version: '0.5.0', checkedAt: '2026-12-16T00:00:00Z' }, now, ttl)).toBe(false);
  expect(isCheckFresh({ version: null, checkedAt: 'not-a-date' }, now, ttl)).toBe(false);
});

test('hashes bytes with sha256', () => {
  expect(sha256(new TextEncoder().encode('abc'))).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

test('distinguishes a consumer install from the monorepo checkout', () => {
  expect(isInstalledAsDependency('/home/user/.npm/_npx/abc/node_modules/@cloud-ru/cli-eds/dist/cjs')).toBe(true);
  expect(isInstalledAsDependency('/work/cli-tools/packages/eds/dist/cjs')).toBe(false);
});

test('stores each binary under its own version directory', () => {
  expect(binaryPath('0.5.0', 'darwin', 'arm64').endsWith(join('0.5.0', 'eds-darwin-arm64'))).toBe(true);
  expect(() => binaryPath('../0.5.0', 'darwin', 'arm64')).toThrow(/invalid binary version/);
  expect(() => binaryPath('..', 'darwin', 'arm64')).toThrow(/invalid binary version/);
  expect(() => binaryPath('0.5.0/../../etc', 'darwin', 'arm64')).toThrow(/invalid binary version/);
});

test('prunes old version directories while keeping the requested ones', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eds-cache-'));
  try {
    for (const version of ['0.4.0', '0.5.0', '0.6.0']) {
      mkdirSync(join(dir, version));
    }
    writeFileSync(join(dir, 'meta.json'), '{}');

    pruneCacheVersions(['0.5.0', '0.6.0', null], dir);

    expect(existsSync(join(dir, '0.4.0'))).toBe(false);
    expect(existsSync(join(dir, '0.5.0'))).toBe(true);
    expect(existsSync(join(dir, '0.6.0'))).toBe(true);
    expect(existsSync(join(dir, 'meta.json'))).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('pruning a missing cache directory is a no-op', () => {
  const dir = join(tmpdir(), `eds-missing-cache-${process.pid}-${Date.now()}`);
  expect(existsSync(dir)).toBe(false);

  expect(() => pruneCacheVersions(['0.5.0'], dir)).not.toThrow();
});
