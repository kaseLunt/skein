/*
 * What a link to the site shows where it is pasted: the page's title and description (`index.html` holds them, with the
 * Open Graph copies), and the tags only a deployed site can carry, which need its address: the page's own URL and the
 * preview image's, absolute, as a crawler requires. The build is given the address as `VITE_SITE_URL` (the Pages workflow
 * sets it); a build without one, a local build, carries the words and no image, which is harmless. Read by `vite.config.ts`
 * at build time; no part of the app.
 */

/** The preview image: a file at a stable name beside the page, at the size link previews ask for. */
export const PREVIEW_IMAGE = { file: 'og.png', width: 1200, height: 630, alt: 'The Skein console: a map of desert terrain with blue drone symbols and yellow vehicle symbols, lists at the left and a timeline below' } as const;

/** An element for the page's head, as Vite's `transformIndexHtml` takes one. */
export interface HeadTag {
  tag: 'meta';
  attrs: Record<string, string>;
  injectTo: 'head';
}

/**
 * The site's address as the build was given it: an absolute `http` or `https` URL with no query or fragment, written
 * with a closing slash, or null where none was given. Anything else is refused, since a wrong address here is one every
 * pasted link would show.
 */
export function siteUrl(raw: string | undefined): string | null {
  const given = raw?.trim() ?? '';
  if (given === '') return null;
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    throw new Error(`VITE_SITE_URL is not an absolute URL: ${given}`);
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.search !== '' || url.hash !== '' || url.username !== '' || url.password !== '') {
    throw new Error(`VITE_SITE_URL must be the site's own http(s) address, with no query or fragment: ${given}`);
  }
  return url.href.endsWith('/') ? url.href : `${url.href}/`;
}

/**
 * The tags that need the site's address: its URL and the preview image's (with its size and its description), and the
 * Twitter card's kind, large where there is an image to show. Without an address: the small card, and no URL at all.
 */
export function previewTags(raw: string | undefined): HeadTag[] {
  const site = siteUrl(raw);
  const meta = (attrs: Record<string, string>): HeadTag => ({ tag: 'meta', attrs, injectTo: 'head' });
  if (site === null) return [meta({ name: 'twitter:card', content: 'summary' })];
  const image = `${site}${PREVIEW_IMAGE.file}`;
  return [
    meta({ property: 'og:url', content: site }),
    meta({ property: 'og:image', content: image }),
    meta({ property: 'og:image:type', content: 'image/png' }),
    meta({ property: 'og:image:width', content: String(PREVIEW_IMAGE.width) }),
    meta({ property: 'og:image:height', content: String(PREVIEW_IMAGE.height) }),
    meta({ property: 'og:image:alt', content: PREVIEW_IMAGE.alt }),
    meta({ name: 'twitter:card', content: 'summary_large_image' }),
    meta({ name: 'twitter:image', content: image }),
    meta({ name: 'twitter:image:alt', content: PREVIEW_IMAGE.alt }),
  ];
}
