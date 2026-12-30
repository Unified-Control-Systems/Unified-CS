/** The address in the web app of a list that shows only the named record. */
export function listLink(page: string, tab: string, search: string): string {
  return `/${page}?${new URLSearchParams({ tab, search }).toString()}`;
}
