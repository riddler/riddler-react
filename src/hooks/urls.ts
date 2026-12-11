// Which presented URLs a binding draws (ADR-0001, the Note of 2026-12-11 on
// the DOM components), shared by both bindings.
//
// An image's `src` is drawn when it is an `https:` URL, a `data:` URL or
// host-relative; a link's `href` when it is an `https:` URL or
// host-relative. Host-relative is a path opening on one `/`, resolved
// against the host's `baseUrl`; with no `baseUrl`, or one that is not an
// `https:` URL, it is not drawn. Anything
// else - `javascript:`, `http:`, a protocol-relative `//host`, a relative
// path - is not drawn. A URL holding a space or a control character is
// not drawn either: a browser drops a tab or a line break inside a URL, so
// `/` then a tab then `/host` would reach it as `//host`.
//
// It is internal to the bindings: no entry point exports it.

/** True when `url` holds a space, a control character or a backslash anywhere. */
function unsafeCharacters(url: string): boolean {
  for (let i = 0; i < url.length; i += 1) {
    const code = url.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f || code === 0x5c) return true;
  }
  return false;
}

/**
 * The origin of `baseUrl` (its scheme and authority), or null where it has
 * none or is not an `https:` URL: a host-relative URL resolved against it is
 * then `https:` too, as the rule asks of every URL drawn.
 */
function originOf(baseUrl: string): string | null {
  if (unsafeCharacters(baseUrl)) return null;
  const match = /^(https:\/\/[^/?#@]+)(?:[/?#].*)?$/i.exec(baseUrl);
  return match?.[1] ?? null;
}

/** `url` resolved against `baseUrl` where it is host-relative; null where it is not, or there is no origin to resolve it against. */
function hostRelative(url: string, baseUrl: string | undefined): string | null {
  if (url.length < 1 || url[0] !== "/" || url[1] === "/") return null;
  if (baseUrl === undefined) return null;
  const origin = originOf(baseUrl);
  return origin === null ? null : origin + url;
}

function opensOn(url: string, scheme: string): boolean {
  return url.slice(0, scheme.length).toLowerCase() === scheme;
}

/** The `src` an image is drawn with, or null where it is not drawn. */
export function imageSource(src: unknown, baseUrl: string | undefined): string | null {
  if (typeof src !== "string" || src === "" || unsafeCharacters(src)) return null;
  if (opensOn(src, "https://") || opensOn(src, "data:")) return src;
  return hostRelative(src, baseUrl);
}

/** The `href` a link is drawn with, or null where it is not drawn. */
export function linkTarget(href: unknown, baseUrl: string | undefined): string | null {
  if (typeof href !== "string" || href === "" || unsafeCharacters(href)) return null;
  if (opensOn(href, "https://")) return href;
  return hostRelative(href, baseUrl);
}
