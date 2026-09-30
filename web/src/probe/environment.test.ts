import { describe, expect, test } from 'vitest';
import { browserFromBrands, fromUserAgent, systemFromHints } from './environment';

/*
 * A probe result names the browser, its version, the system and the device model, and never keeps
 * the user-agent string itself (owner decision OD3).
 */
describe('what a probe result says of the browser', () => {
  test('from the client hints: the browser brand, not Chromium or the made-up one', () => {
    const chrome = [
      { brand: 'Not)A;Brand', version: '8.0.0.0' },
      { brand: 'Chromium', version: '141.0.7390.55' },
      { brand: 'Google Chrome', version: '141.0.7390.55' },
    ];
    expect(browserFromBrands(chrome)).toEqual({ name: 'Google Chrome', version: '141.0.7390.55' });
    expect(browserFromBrands([{ brand: 'Chromium', version: '141.0.7390.55' }, { brand: 'Not_A Brand', version: '24' }])).toEqual({
      name: 'Chromium',
      version: '141.0.7390.55',
    });
    expect(browserFromBrands([])).toBeNull();
  });

  test('from the user agent, where there are no client hints (Safari, Firefox, and any page over plain HTTP)', () => {
    expect(fromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36')).toEqual({
      browser: { name: 'Chrome', version: '141.0.0.0' },
      os: 'Windows',
      model: null,
    });
    expect(fromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.3537.57').browser).toEqual({
      name: 'Edge',
      version: '141.0.3537.57',
    });
    expect(fromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0').browser).toEqual({ name: 'Firefox', version: '143.0' });
    expect(
      fromUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1'),
    ).toEqual({ browser: { name: 'Safari', version: '18.6' }, os: 'iOS', model: 'iPhone' });
    expect(fromUserAgent('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36')).toEqual({
      browser: { name: 'Chrome', version: '141.0.0.0' },
      os: 'Android',
      // Chrome freezes the model to "K": it says nothing.
      model: null,
    });
    expect(fromUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15')).toEqual({
      browser: { name: 'Safari', version: '26.0' },
      os: 'macOS',
      model: null,
    });
    expect(fromUserAgent('curl/8.9.1')).toEqual({ browser: null, os: null, model: null });
  });
});

describe('what a probe result says of the system, from the client hints', () => {
  test('Windows by its release: a platform version of 13 or more is Windows 11, 1 to 12 is Windows 10', () => {
    expect(systemFromHints('Windows', '19.0.0')).toBe('Windows 11');
    expect(systemFromHints('Windows', '13.0.0')).toBe('Windows 11');
    expect(systemFromHints('Windows', '10.0.0')).toBe('Windows 10');
    expect(systemFromHints('Windows', '0.3.0')).toBe('Windows (platform version 0.3.0)');
    expect(systemFromHints('Windows', '')).toBe('Windows');
    expect(systemFromHints('macOS', '15.2.0')).toBe('macOS 15.2.0');
    expect(systemFromHints('Android', '14.0.0')).toBe('Android 14.0.0');
  });
});
