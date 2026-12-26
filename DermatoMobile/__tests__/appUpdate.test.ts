import { APP_VERSION, PLAY_STORE_WEB_URL, compareVersions, decideUpdate, parseVersion } from '../src/services/appUpdate';
import type { AppVersionInfo } from '../src/api/client';

const info = (overrides: Partial<AppVersionInfo> = {}): AppVersionInfo => ({
  platform: 'android',
  latest_version: '1.3.3',
  download_url: 'https://example.test/dermato.apk',
  release_url: 'https://example.test/releases/v1.3.3',
  release_name: 'Dermato 1.3.3',
  min_supported_version: null,
  ...overrides,
});

test('APP_VERSION comes from package.json', () => {
  expect(parseVersion(APP_VERSION)).not.toBeNull();
});

test('compareVersions is numeric, not lexical', () => {
  expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
  expect(compareVersions('v1.2', '1.2.0')).toBe(0);
  expect(compareVersions('1.3.0', '1.3.1')).toBeLessThan(0);
  expect(compareVersions('garbage', '1.0.0')).toBe(0);
});

test('never prompts for optional updates: Google Play installs those itself', () => {
  // A "newer" GitHub release must not trigger anything in the Play build.
  expect(decideUpdate(info({ latest_version: '9.9.9' }), '1.4.0').kind).toBe('none');
  expect(decideUpdate(null, '1.4.0').kind).toBe('none');
});

test('requires an update only below the minimum supported version', () => {
  expect(decideUpdate(info({ min_supported_version: '1.5.0' }), '1.4.0')).toEqual({ kind: 'required', minVersion: '1.5.0' });
  expect(decideUpdate(info({ min_supported_version: '1.4.0' }), '1.4.0').kind).toBe('none');
  expect(decideUpdate(info({ min_supported_version: '1.3.0' }), '1.4.0').kind).toBe('none');
  // Even when the GitHub "latest" is older than this build (no more GitHub releases after Play).
  expect(decideUpdate(info({ latest_version: '1.3.3', min_supported_version: '1.5.0' }), '1.4.0').kind).toBe('required');
});

test('a malformed minimum never blocks anyone', () => {
  expect(decideUpdate(info({ min_supported_version: 'soon' }), '1.4.0').kind).toBe('none');
});

test('the Play listing points at the Play package id', () => {
  expect(PLAY_STORE_WEB_URL).toBe('https://play.google.com/store/apps/details?id=cloud.dermato.app');
});
