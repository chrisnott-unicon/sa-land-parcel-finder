// Installing Bheka as an app. Browsers that fire beforeinstallprompt get a real
// install button; the rest (Safari on iPhone, iPad and Mac, Firefox) get the
// steps for their platform, since only the person can add it there.

/** Platform and browser from the user agent, for choosing the install steps. */
export function detectPlatform({ ua = '', platform = '', maxTouchPoints = 0 } = {}) {
  // iPadOS 13+ reports itself as a Mac; touch points give it away.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  const os = ios ? 'ios'
    : /Android/.test(ua) ? 'android'
      : /CrOS/.test(ua) ? 'linux'
        : /Windows/.test(ua) || /^Win/.test(platform) ? 'windows'
          : /Macintosh|Mac OS X/.test(ua) ? 'mac'
            : /Linux/.test(ua) ? 'linux' : 'other';
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? 'edge'
    : /SamsungBrowser/.test(ua) ? 'samsung'
      : /Firefox|FxiOS/.test(ua) ? 'firefox'
        : /Chrome|CriOS|Chromium/.test(ua) ? 'chrome'
          : /Safari/.test(ua) ? 'safari' : 'other';
  return { os, browser };
}

/**
 * Whether this browser can install the site at all. On iPhone and iPad every
 * browser can add to the Home Screen (iOS 16.4 and later); Firefox on a
 * computer cannot install web apps.
 */
export function canInstall({ os, browser }) {
  if (os === 'ios' || os === 'android') return true;
  if (browser === 'firefox') return false;
  if (os === 'mac') return browser === 'safari' || browser === 'chrome' || browser === 'edge';
  return browser === 'chrome' || browser === 'edge';
}

/** True when the page is already running as an installed app. */
export function isStandalone(win = globalThis) {
  return !!(win.matchMedia?.('(display-mode: standalone)').matches || win.matchMedia?.('(display-mode: window-controls-overlay)').matches || win.navigator?.standalone);
}

/** File types the installed app opens (manifest file_handlers), by extension. */
export const OPENS = ['.kml', '.kmz', '.gpx', '.geojson', '.csv'];
