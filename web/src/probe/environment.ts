/*
 * What a §8.2 probe result says of the machine it ran on (owner decision OD3): the device model, its
 * CPU and GPU, the browser's name and version and the system, never the user-agent string itself.
 * Chromium's client hints give them in a secure context; elsewhere (Safari, Firefox, and a LAN
 * preview over plain HTTP) they are read from the user agent here and only these fields kept.
 */

/** A browser by name and version. */
export interface Browser {
  name: string;
  version: string;
}

/** A client-hints brand (`navigator.userAgentData`). */
export interface Brand {
  brand: string;
  version: string;
}

/**
 * The browser among client-hints brands: the named one (Google Chrome, Microsoft Edge) before the
 * engine's (Chromium), never the made-up brand the browser adds so sites cannot match on the list.
 */
export function browserFromBrands(brands: readonly Brand[]): Browser | null {
  const real = brands.filter((b) => !/not.?a.?brand/i.test(b.brand));
  const pick = real.find((b) => b.brand !== 'Chromium') ?? real[0];
  return pick ? { name: pick.brand, version: pick.version } : null;
}

/**
 * The system as the client hints name it: `platform` and its `platformVersion`, with Windows by its
 * release, which the version encodes (13 and up is Windows 11, 1 to 12 Windows 10).
 */
export function systemFromHints(platform: string, version: string): string {
  if (platform !== 'Windows') return [platform, version].filter(Boolean).join(' ');
  if (version === '') return 'Windows';
  const major = Number(version.split('.')[0]);
  if (major >= 13) return 'Windows 11';
  if (major >= 1) return 'Windows 10';
  return `Windows (platform version ${version})`;
}

/** Browsers in the user agent, in the order to try them: the ones built on Chrome or Safari first. */
const BROWSERS: [string, RegExp][] = [
  ['Edge', /\bEdg(?:e|A|iOS)?\/([\d.]+)/],
  ['Opera', /\bOPR\/([\d.]+)/],
  ['Samsung Internet', /\bSamsungBrowser\/([\d.]+)/],
  ['Firefox', /\b(?:Firefox|FxiOS)\/([\d.]+)/],
  ['Chrome', /\b(?:Chrome|CriOS)\/([\d.]+)/],
  ['Safari', /\bVersion\/([\d.]+).*\bSafari\//],
];

const SYSTEMS: [string, RegExp][] = [
  ['iOS', /\b(?:iPhone|iPad|iPod)\b/],
  ['Android', /\bAndroid\b/],
  ['Windows', /\bWindows\b/],
  ['macOS', /\bMac OS X\b/],
  ['ChromeOS', /\bCrOS\b/],
  ['Linux', /\bLinux\b/],
];

/**
 * The browser, the system and the device model named in a user agent, and nothing else of it.
 * Chrome on Android freezes the model to "K", which says nothing: null.
 */
export function fromUserAgent(ua: string): { browser: Browser | null; os: string | null; model: string | null } {
  let browser: Browser | null = null;
  for (const [name, re] of BROWSERS) {
    const m = re.exec(ua);
    if (m) {
      browser = { name, version: m[1] };
      break;
    }
  }
  const os = SYSTEMS.find(([, re]) => re.test(ua))?.[0] ?? null;
  const model = /\b(iPhone|iPad|iPod)\b/.exec(ua)?.[1] ?? null;
  return { browser, os, model };
}

interface UserAgentData {
  brands: Brand[];
  mobile: boolean;
  platform: string;
  getHighEntropyValues(hints: string[]): Promise<{ model?: string; platformVersion?: string; architecture?: string; bitness?: string; fullVersionList?: Brand[] }>;
}

/** What the page can say about the machine: see the file's comment. `entryTypes` are the performance entries the browser reports. */
export async function environment(entryTypes: readonly string[]) {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: UserAgentData };
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const parsed = fromUserAgent(navigator.userAgent);
  let browser = parsed.browser;
  let os = parsed.os;
  let model = parsed.model;
  let architecture: string | null = null;
  const hints = nav.userAgentData;
  if (hints) {
    try {
      const high = await hints.getHighEntropyValues(['model', 'platformVersion', 'architecture', 'bitness', 'fullVersionList']);
      browser = browserFromBrands(high.fullVersionList ?? hints.brands) ?? browser;
      os = systemFromHints(hints.platform, high.platformVersion ?? '') || os;
      model = high.model || model;
      architecture = [high.architecture, high.bitness && `${high.bitness}-bit`].filter(Boolean).join(' ') || null;
    } catch {
      // The low-entropy hints, or the user agent's reading, stand.
      browser = browserFromBrands(hints.brands) ?? browser;
    }
  }
  return {
    browser,
    os,
    model,
    /** The GPU, as WebGL names it: a run on the software rasterizer shows here. */
    renderer: gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown',
    cpu: { cores: navigator.hardwareConcurrency ?? null, architecture },
    deviceMemoryGiB: nav.deviceMemory ?? null,
    mobile: hints?.mobile ?? null,
    devicePixelRatio: window.devicePixelRatio,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    screen: { width: screen.width, height: screen.height },
    entryTypes: [...entryTypes],
  };
}
