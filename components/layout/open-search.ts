/** Asks the header search (`<ArtistSearch>`) to open and take the focus. */
export const OPEN_SEARCH_EVENT = "monochord:open-search";

export function openSearch() {
  window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
}
