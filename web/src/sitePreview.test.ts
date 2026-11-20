import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { PREVIEW_IMAGE, previewTags, siteUrl } from './sitePreview';

const WEB = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const page = readFileSync(join(WEB, 'index.html'), 'utf8');
/** The `content` of the page's meta tag with this `name` or `property`. */
const meta = (key: string) => new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)" />`).exec(page)?.[1] ?? null;

describe('what a pasted link to the site shows (`index.html`, `sitePreview.ts`)', () => {
  test('the page has a title under 60 characters that says what this is, a description of about 150 that says it is simulated, and the same words for Open Graph', () => {
    const title = /<title>([^<]*)<\/title>/.exec(page)?.[1] ?? '';
    const description = meta('description') ?? '';
    expect(title).toBe('Skein: a console for a simulated team of search drones');
    expect(title.length).toBeLessThan(60);
    expect([description.length >= 130, description.length <= 160], `${description.length} characters`).toEqual([true, true]);
    expect(description).toContain('simulated');
    expect([meta('og:title'), meta('og:description'), meta('og:type'), meta('og:site_name')]).toEqual([title, description, 'website', 'Skein']);
    // The content boundary, in the words a preview shows: what it does, and nothing outside it.
    expect(`${title} ${description}`).not.toMatch(/weapon|target|strike|engage|attack|enemy|hostile|kill|destroy|lethal|munition|effector/i);
    // The tags that need the site's address are the build's to add: none is written here with a placeholder.
    expect(page).not.toMatch(/og:image|og:url|twitter:|%VITE_/);
    // The icon is the page's own file, fingerprinted with the rest.
    expect(page).toContain('<link rel="icon" type="image/svg+xml" href="/favicon.svg" />');
    const icon = readFileSync(join(WEB, 'favicon.svg'), 'utf8');
    expect([icon.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">'), icon.length < 1024]).toEqual([true, true]);
    // The icon's two colours are the console's ground and a drone's frame, as the stylesheet's tokens have them.
    const css = readFileSync(join(WEB, 'src/ui/app.css'), 'utf8');
    const token = (name: string) => new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(css)![1];
    expect([...new Set(icon.match(/#[0-9a-f]{6}/g))].sort()).toEqual([token('bg'), token('friendly')].sort());
  });

  test('with the site’s address the build adds its URL and the preview image’s, absolute, at a stable name and 1200 × 630, and the large card', () => {
    const tags = previewTags('https://kaselunt.github.io/skein/');
    const of = (key: string) => tags.find((t) => (t.attrs.property ?? t.attrs.name) === key)?.attrs.content;
    expect(of('og:url')).toBe('https://kaselunt.github.io/skein/');
    expect(of('og:image')).toBe('https://kaselunt.github.io/skein/og.png');
    expect([of('og:image:width'), of('og:image:height'), of('og:image:type')]).toEqual(['1200', '630', 'image/png']);
    expect([of('twitter:card'), of('twitter:image')]).toEqual(['summary_large_image', 'https://kaselunt.github.io/skein/og.png']);
    expect([of('og:image:alt'), of('twitter:image:alt')]).toEqual([PREVIEW_IMAGE.alt, PREVIEW_IMAGE.alt]);
    expect(tags.every((t) => t.tag === 'meta' && t.injectTo === 'head')).toBe(true);
    // A site at a domain's root, and an address given without its closing slash.
    expect(previewTags('https://skein.example').find((t) => t.attrs.property === 'og:image')?.attrs.content).toBe('https://skein.example/og.png');
    expect(siteUrl('https://kaselunt.github.io/skein')).toBe('https://kaselunt.github.io/skein/');
  });

  test('the preview image the tags point to is in web/: a PNG of 1200 × 630, as they say, and light enough for a crawler', () => {
    const png = readFileSync(join(WEB, PREVIEW_IMAGE.file));
    // The PNG signature, then the header chunk: its width and height, big-endian, at bytes 16 and 20.
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.subarray(12, 16).toString('latin1')).toBe('IHDR');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([PREVIEW_IMAGE.width, PREVIEW_IMAGE.height]);
    expect(png.length).toBeLessThan(1024 * 1024);
  });

  test('without an address, a local build, there is no image and no URL: the small card alone, and nothing that points anywhere', () => {
    for (const raw of [undefined, '', '   ']) {
      expect(siteUrl(raw)).toBeNull();
      expect(previewTags(raw)).toEqual([{ tag: 'meta', attrs: { name: 'twitter:card', content: 'summary' }, injectTo: 'head' }]);
    }
  });

  test('an address that is not the site’s own http(s) URL is refused: a path, another scheme, a query, a fragment, credentials', () => {
    for (const raw of ['/skein/', 'skein', 'javascript:alert(1)', 'data:text/html,x', 'ftp://host/skein/', 'https://host/skein/?x=1', 'https://host/skein/#x', 'https://user:pw@host/skein/']) {
      expect(() => siteUrl(raw), raw).toThrow(/VITE_SITE_URL/);
    }
  });
});
