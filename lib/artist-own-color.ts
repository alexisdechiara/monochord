/**
 * The artist's own colour (worked out from their pictures), or null when
 * none is known yet. Adaptive mode colours the artist page's charts with
 * it. Stand-in until per-artist colours land: always null, so charts use
 * the theme's primary.
 */
export function ownColorOf(_mbid: string | null | undefined): string | null {
  return null;
}
