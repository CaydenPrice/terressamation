# Cookie Policy

**Effective date:** December 31, 2026

**Plain-language notice:** This policy explains how this free, open-source project uses browser storage. It is not legal advice, and rights that privacy law gives you and cannot be waived still apply.

The same policy is on the website at `#/cookies`. See also the [Privacy Policy](PRIVACY.md).

## Summary

Terressamation does **not** use cookies for your work data, analytics, advertising, or tracking. It does not show a cookie consent banner because it does not set optional or tracking cookies. Workflows, saved provider keys, API keys, runs, form replies, chat messages, and schedule state stay in your browser's local storage on this device.

## Why no cookies for work data

- **Cookies go to the web server with every request.** On GitHub Pages, that means GitHub's servers receive them. Local storage is never attached to web requests.
- **Cookies are small.** Each cookie holds about 4 KB, far too small for workflows and run history.
- **Cookies do not protect shared browsers.** Anyone using the same browser profile can read them too.
- **Local storage is not sent anywhere.** It stays on the device, which matches the browser edition's privacy promise.

## What Terressamation stores in your browser

| Storage key or area | What it holds | When it is used |
| --- | --- | --- |
| `localStorage`: `terressamation.browser.v1` | Workflows, runs, versions, variables, folders, custom nodes, saved provider connections (including secret values), API key metadata and SHA-256 hashes, schedule last-run times, and the first-run seed flag. | Browser edition, until you clear this site's data. |
| `localStorage`: `terressamation.ios-clip-dismissed` | A small flag that remembers you dismissed the iPhone Home Screen tip. | Browser edition on iPhone or iPad. |
| `sessionStorage`: `terressamation.accessKey` | The studio access key you type on the unlock screen. | Server edition only, for the current browser tab. |
| Cookies set by Terressamation | None. Terressamation code does not set cookies for the app, your work data, preferences, or tracking. | Never. |

Saved provider connections in the browser edition are stored in local storage without a passcode. They are masked in the app and left out of exports, but anyone using the same browser profile can read them. Use separate browser profiles on shared computers, or the server edition behind its access key.

The same storage is also readable by any other site published under the same GitHub Pages account origin (`https://<account>.github.io`). Browser storage is separated by origin, not by project path. See the [Privacy Policy](PRIVACY.md#shared-devices-and-honest-limits) for isolation options.

Version history inside that storage keeps full copies of earlier workflows, including old tokens or URLs typed in node fields, until you overwrite the version, delete the workflow, or clear site data. Remember this when you share a profile or a device.

## GitHub Pages and third-party cookies

The browser edition is hosted on GitHub Pages. GitHub may process request logs and set its own essential cookies for security, load balancing, or rate limiting when it serves any GitHub Pages site. Those cookies belong to GitHub and are governed by GitHub's privacy statement and cookie documentation, not by Terressamation.

Terressamation has no advertising, analytics, embedded video, social buttons, or other third-party content that would set tracking cookies.

## How to clear or block local storage

You can clear this site's data at any time in your browser settings. The exact menu depends on your browser and device:

- **Chrome or Edge:** Settings → Privacy and security → Third-party cookies or Site settings → View all site data → find this site → Delete.
- **Safari:** Settings (or Safari menu) → Privacy → Manage Website Data → find this site → Remove.
- **Firefox:** Settings → Privacy & Security → Cookies and Site Data → Manage Data → find this site → Remove.
- **Phones and tablets:** use the browser's site settings or clear browsing data for this site.

Clearing site data removes your saved workflows, runs, folders, custom nodes, saved provider keys, API key hashes, and schedule state from this browser. Export workflows you want to keep first, but review each export before storing or sharing it: secret-named fields, sensitive rows, and recognizable secrets in free text are scrubbed, and the Builder warns before download when free text still looks like a secret. Blocking storage may stop the browser edition from saving changes; the studio keeps working in memory for the current page while storage is blocked. If storage fills up, the app trims older runs first, and it can stop saving while the tab keeps working in memory.

## Do Not Track and Global Privacy Control

Because Terressamation does not track you across sites and runs no analytics, there is nothing for Do Not Track or Global Privacy Control signals to switch off. We honor them by not tracking.

## Changes and contact

We may update this policy if the app changes. The effective date above shows the latest version. Questions? Email <kidder797@gmail.com> with the subject “Terressamation cookies”.

The app also shows this policy at `#/cookies` and documents the full data map in [PRIVACY.md](PRIVACY.md).
