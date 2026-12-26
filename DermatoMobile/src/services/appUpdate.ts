// Forced-update check for the Google Play build. Play installs ordinary
// updates by itself, and Play policy forbids an app from downloading or
// installing updates any other way -- so the app never offers optional
// updates or APK downloads. Its one job: when the backend's
// ANDROID_MIN_SUPPORTED_VERSION is above this build (e.g. after an API change
// old builds can't handle), block the app and send the user to the Play
// listing to update.
import { version as packageVersion } from '../../package.json';
import type { AppVersionInfo } from '../api/client';

// Same field android/app/build.gradle derives versionName/versionCode from.
export const APP_VERSION: string = packageVersion;

// Must match applicationId in android/app/build.gradle.
export const PLAY_PACKAGE_ID = 'cloud.dermato.app';
export const PLAY_STORE_APP_URL = `market://details?id=${PLAY_PACKAGE_ID}`;
export const PLAY_STORE_WEB_URL = `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE_ID}`;

type Version = [number, number, number];

export function parseVersion(text: string | null | undefined): Version | null {
  const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?$/.exec((text ?? '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
}

// <0 if a is older than b, 0 if equal, >0 if newer. Unparseable versions
// compare as equal, so a bad value never blocks anyone.
export function compareVersions(a: string | null | undefined, b: string | null | undefined): number {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  if (!va || !vb) return 0;
  for (let i = 0; i < 3; i++) {
    if (va[i] !== vb[i]) return va[i] - vb[i];
  }
  return 0;
}

export type UpdateDecision = { kind: 'none' } | { kind: 'required'; minVersion: string };

export function decideUpdate(info: AppVersionInfo | null, current: string = APP_VERSION): UpdateDecision {
  const min = info?.min_supported_version;
  if (min && compareVersions(current, min) < 0) return { kind: 'required', minVersion: min };
  return { kind: 'none' };
}
