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

/** The name a hostname's organisation goes by: `lytics` for `app.lytics.com`, the host for `localhost`. */
export const orgOf = (hostname: string | null): string | null => {
  if (!hostname) return null;
  const parts = hostname.split('.');
  return parts.length === 1 ? hostname : (parts[parts.length - 2] ?? null);
};

/** The organisation a rule's pattern names: `lytics` for `*.lytics.io`. */
export const patternOrgOf = (pattern: string): string | null =>
  pattern.match(/([^.]+)\.[^.]+$/)?.[1] ?? null;
