// The docs site that was here moved to https://auth-hi.prosdevlab.com. Each of its old pages goes to the
// closest new page; anything else, to the site's home page.

/** Where the docs site was served from, on GitHub Pages. */
export const BASE = '/auth-header-injector';

export const SITE = 'https://auth-hi.prosdevlab.com';

/** Each old page, by its path under BASE, and where it went. */
export const MOVED = {
  '': SITE,
  'getting-started': `${SITE}/set-up`,
  'guide/patterns': `${SITE}/set-up#covers`,
  'guide/auth-schemes': `${SITE}/set-up#kinds`,
  'guide/examples': `${SITE}/set-up#add`,
  'guide/troubleshooting': 'https://github.com/prosdevlab/auth-header-injector#troubleshooting',
  privacy: `${SITE}/privacy`,
  support: 'https://github.com/prosdevlab/auth-header-injector/issues',
};

/** The new address for an old page's path, such as `/auth-header-injector/guide/patterns.html`. */
export function newAddressOf(pathname) {
  const page = pathname
    .replace(new RegExp(`^${BASE}`), '')
    .replace(/(\/index)?(\.html)?\/?$/, '')
    .replace(/^\//, '');
  return MOVED[page] ?? SITE;
}
