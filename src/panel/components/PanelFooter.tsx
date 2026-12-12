/** The README's section on how a rule's pattern matches, until the project site has its own page. */
export const HOW_RULES_MATCH_URL =
  'https://github.com/prosdevlab/auth-header-injector#understanding-pattern-matching';

/** What Auth HI! does and doesn't do, under the rules. */
export function PanelFooter() {
  return (
    <footer className="mt-auto border-t border-outline-variant px-4 pt-3 pb-4 text-xs leading-normal text-on-surface-variant">
      Headers go on requests a page makes, not when you open a page. Tokens stay on this computer.{' '}
      <a
        href={HOW_RULES_MATCH_URL}
        target="_blank"
        rel="noreferrer"
        className="text-primary underline hover:text-on-surface"
      >
        How rules match
      </a>
    </footer>
  );
}
