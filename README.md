# Auth HI!

A Chrome extension that adds a header to the requests you choose, by site: `Authorization`, or a header you name,
such as `X-API-Key`. Name a site, paste a token, and the requests pages make to that site carry it, and, if you choose,
the site's pages when they open. Nothing else does.

For developers who test APIs and staging sites with different tokens, without pasting a token into every tool.

[![CI](https://github.com/prosdevlab/auth-header-injector/actions/workflows/ci.yml/badge.svg)](https://github.com/prosdevlab/auth-header-injector/actions/workflows/ci.yml)
![License](https://img.shields.io/badge/license-MIT-green)

- **By site:** a rule names a site, and optionally a path. It covers that site only, or the site and its
  subdomains.
- **Bearer, Basic or Custom:** paste a token, give a user name and password, or write the whole header value,
  in the header you name, such as `X-API-Key`.
- **This page:** the side panel shows which rule's header Chrome added on the tab you're on, from Chrome's own
  record.
- **Stays on your computer:** rules and tokens are kept in Chrome's local storage. Nothing is tracked, and nothing
  is sent anywhere but the header itself, to the sites you name.

## Install

Install **Auth HI!** from the
[Chrome Web Store](https://chromewebstore.google.com/detail/auth-hi/ddiooflfafaohgaanacpenialdamjckb). Chrome keeps
it up to date. It needs Chrome 158 or later; an older Chrome keeps the version it has.

The official extension's ID is `ddiooflfafaohgaanacpenialdamjckb`; you can see it at `chrome://extensions` with
Developer mode on.

To build it yourself, see [Development](#development).

## Get started

1. Click the Auth HI! icon in Chrome's toolbar. The side panel opens.
2. **Add your first rule.** Name the site that receives the token: often that's your API, such as
   `api.example.com`, not the page you're on.
3. Choose the kind of token and paste it. It stays hidden after you save.
4. Use the page as usual. Under **This page**, press **Refresh** to see which rule Chrome added a header with on
   that tab.

The switch at the top turns every rule off at once. Your rules are kept.

## How rules match

A rule adds its header to requests a page makes, with `fetch` or `XMLHttpRequest`, to the addresses it covers.
Images, scripts and stylesheets don't get it, and opening a page doesn't either, unless the rule says so.

### When a page opens

Some sites want the header before they show anything, like a protected preview. Turn on **Also when a page of it
opens** in the rule sheet, and the rule also adds its header when a page it covers opens: from a link, a redirect
or a typed address, from any site. Chrome also sends it when it loads a page ahead of a click, a prefetch or
prerender the page you're on asks for, so the site can get a request for a page you never open.
A frame gets it when a page of the same site opens the frame.

It's off for every rule, and a copy made with **Duplicate** starts with it off, since it widens where the token
goes. Even when it's on:

- It adds the header only to pages opened with GET, so a form posted to the site opens without it, wherever the
  form is. A site's own service worker can pass a request on, though, and that is a request like any other: the
  rule adds the header to it, page loads or not.
- A frame gets it only when a page of the same site opens it. Chrome checks what opened the frame, not the page
  around it: a frame on another site's page doesn't get it, unless the frame later opens a page of the site
  itself.
- A page the site's own service worker answers from its cache never reaches the network, so it carries no header.

### Site

| Site | Choice | Covers | Doesn't cover |
| --- | --- | --- | --- |
| `api.example.com` | This site only | `api.example.com` | `v2.api.example.com`, `example.com` |
| `example.com` | This site and its subdomains | `example.com`, `api.example.com`, `www.example.com` | `example.org` |
| `localhost:3000` | This site only | `localhost:3000` | `localhost:8080` |

A site matches from the start of the host name, so a rule for `example.com` never matches an address that only
mentions it, such as `other.site/?next=example.com`. It covers `http` and `https`.

### Path

A path narrows a rule to part of a site, and ends at a path boundary:

| Site and path | Covers | Doesn't cover |
| --- | --- | --- |
| `api.example.com` `/admin` | `/admin`, `/admin/users`, `/admin?page=2` | `/administrator` |
| `api.example.com` `/v1/` | `/v1/users` | `/v1` |
| `api.example.com` `/files*` | `/files`, `/files2`, `/files/a` | `/file` |

Leave the path empty to cover every path.

### When two rules match

Rules that set the same header compete: a request gets it from the most specific rule. A rule is more specific
when it names more of the host
(`api.example.com` beats `example.com`), more of the path (`/v1/admin` beats `/v1`), or covers this site only.
When two rules are equally specific, the sheet asks which one wins, and **Try an address** shows which rule's
header an address would get. Rules that set different headers don't compete: each header is sent.

### Advanced: write the filter yourself

**Advanced** in the rule sheet takes Chrome's own
[URL filter syntax](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest#property-RuleCondition-urlFilter),
such as `||example.com/api/*/users`. Use it when a site and a path can't say what you mean. The sheet checks
the filter as Chrome will, and **Try an address** works here too.

## Kinds of token

| Kind | You give | Header sent |
| --- | --- | --- |
| **Bearer** | a token | `Authorization: Bearer <token>` |
| **Basic** | a user name and a password | `Authorization: Basic <base64 of user:password>` |
| **Custom** | a header name and the whole value | `<header>: <value>`, such as `Authorization: Token abc123` or `X-API-Key: abc123` |

For Bearer, paste only the token, not the word `Bearer`.

Custom sends `Authorization` unless you name another header, such as `X-API-Key`; Bearer and Basic always send
`Authorization`. Auth HI! won't set a header that Chrome or the site depends on, such as `Cookie` or `Host`, and
the sheet says why. A site that needs two headers takes two Custom rules: for Cloudflare Access, one sends
`CF-Access-Client-Id` and the other `CF-Access-Client-Secret`, and both are sent.

When the token is a JWT with an expiry (`exp`), for Bearer or for Custom after `Bearer `, the rule's row says
when it expires, with the date and time. Once that time has passed, the row says "Expired" and the rule's sheet
asks you to replace the token. Auth HI! still sends it: the site decides what an expired token gets. The expiry
is read from the token each time the panel shows it, and nothing is sent anywhere to check it.

## The rules file

Export saves your rules to a JSON file, and import reads one back, on another computer or a teammate's (both
arrive in 2.2). The file names where each rule goes and how: **it never holds a token or a Basic user name**,
so imported rules arrive turned off, waiting for yours. A secret you typed into a rule's name, path or filter
goes with it, so check those before sharing.

```json
{
  "format": "auth-hi-rules",
  "version": 1,
  "rules": [
    {
      "site": "api.example.com",
      "path": "/v1",
      "exact": false,
      "scheme": "Raw",
      "header": "X-API-Key",
      "label": "Staging API",
      "needs": 2
    }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `format`, `version` | Always `"auth-hi-rules"` and `1`. A file with another version is refused. |
| `site` | The host, such as `api.example.com` or `*.example.com`. Empty when the rule uses `filter`. |
| `path` | Optional. The path the rule covers, such as `/v1`. |
| `filter` | Optional. A URL filter written by hand (**Advanced**), in place of `site` and `path`. |
| `exact` | Required. `true` covers the site only; `false` covers its subdomains too. |
| `scheme` | `"Bearer"`, `"Basic"` or `"Raw"` (Custom). |
| `header` | Optional, Custom only. The header to send in place of `Authorization`. |
| `pageLoads` | Optional. `true` also adds the header when a page opens. |
| `label` | Optional. The rule's name. |
| `needs` | Required. Which Auth HI! can use the rule: `2` (2.1 or later) if it uses `header` or `pageLoads`, otherwise `1`. |

A reader ignores fields it doesn't know, and skips a rule whose `needs` is higher than it can read, saying
so. Rules made by a newer Auth HI! than the one exporting are left out of the file, and export says how many.

## Privacy and permissions

Rules and tokens are stored in Chrome's local storage, on this computer. They don't sync to your other
computers. Auth HI! sends a token only as its rule's header, `Authorization` unless you name another, to the
sites the rule names. It collects no usage data, has no analytics, and makes no requests of its own.

| Permission | Why |
| --- | --- |
| `declarativeNetRequest` | To ask Chrome to add the header to the requests your rules cover. Chrome adds it; no Auth HI! code sees the requests. |
| `declarativeNetRequestFeedback` | For **This page**: to read Chrome's record of which rules it applied on a tab. |
| `storage` | To keep your rules and tokens on this computer. |
| `tabs` | To show the address of the tab you're on, under **This page**. |
| `sidePanel` | To show Auth HI! in Chrome's side panel. |
| Access to all sites | Chrome adds a header only on sites the extension can access. Auth HI! adds one only on the sites your rules name. |

The [privacy policy](https://auth-hi.prosdevlab.com/privacy) has the details.

### Updating from 0.1.x

Version 2 copies your rules and the on/off switch from Chrome sync once, the first time it starts, and shows what
changed. From then on, rules stay on each computer. The copy in Chrome sync is left as it was, so a computer still
on 0.1.x keeps working. Every copied rule covers its site and subdomains, as it did before.

### Going back to an earlier version

A version before 2.1 can't send a header other than `Authorization`, or add one when a page opens. It lists a
rule that does either as made by a newer Auth HI!, with an upgrade icon in place of its switch, and doesn't use
it. It can delete that rule but not change it; the rule works again once Auth HI! is updated.

## Troubleshooting

**This page says no header was added.**

- Use the page, then press **Refresh**: Chrome keeps about five minutes of its record.
- The page may call an API at another address. Check the requests in DevTools' Network tab, and add a rule for
  the host they go to.
- Check that the rule and the switch at the top are on.
- Only requests made with `fetch` or `XMLHttpRequest` get the header, and the page itself only when its rule
  has **Also when a page of it opens** on.

**A rule is marked as refused.** Chrome refused the set of rules, so none is applied. The panel names the rule
and its reason; edit it or turn it off.

**The header arrives, but the server rejects it.** Check the kind: a Bearer token shouldn't start with `Bearer`,
and a server that expects a different prefix, such as `Token`, or another header, needs **Custom**.

## Development

You'll need Node.js 26 (the version in `.nvmrc`; `nvm use` picks it up) and pnpm.

```bash
git clone https://github.com/prosdevlab/auth-header-injector.git
cd auth-header-injector
pnpm install
pnpm build        # into dist/
```

In `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `dist/`. `pnpm dev`
rebuilds on every change; reload the extension to see it.

Before opening a pull request, run the checks CI runs:

```bash
pnpm lint && pnpm type-check && pnpm test && pnpm build
pnpm exec playwright install chromium   # once per machine
pnpm test:e2e                           # the built extension, in a real Chromium
```

[AGENTS.md](AGENTS.md) describes the code, how it works and the project's rules, for people and coding agents.
[RELEASING.md](RELEASING.md) has the release steps. Commit messages follow
[Conventional Commits](https://www.conventionalcommits.org/).

Questions and bugs: [GitHub Issues](https://github.com/prosdevlab/auth-header-injector/issues).

## License

[MIT](LICENSE)
