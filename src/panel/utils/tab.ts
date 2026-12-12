/** Whether an address is one of the browser's own pages, where no extension adds headers. */
export const isRestricted = (url: string): boolean =>
  ['chrome://', 'chrome-extension://', 'edge://', 'about:'].some((start) => url.startsWith(start));

/** An address's hostname, or the address itself if it can't be read, or null for none. */
export const hostnameOf = (url: string | null): string | null => {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};
