# Licenses and Third-Party Notices

**Effective date:** December 31, 2026

The same notice is on the website at `#/licenses`. Questions or corrections: <kidder797@gmail.com> with the subject “Terressamation licenses”.

## Terressamation license

Terressamation is free and open-source software released under the **MIT License**. The copyright line in the [LICENSE](../LICENSE) file is “Terressamation contributors”.

You may use, copy, modify, merge, publish, distribute, sublicense, and sell copies of the software under the MIT terms, provided you keep the copyright notice and permission notice in copies or substantial portions of the software. The MIT License includes a warranty disclaimer and limits liability.

Nothing on this page changes the license text; if this summary and the license differ, the license text controls.

## Documentation and content

The guides in `docs/` (including the usage guide, node reference, connection guide, privacy policy, terms, cookie policy, accessibility statement, and this notice) are part of the project and are provided under the same MIT License unless a file says otherwise.

Workflows, prompts, and other content you create belong to you. Service names and logos mentioned in the docs belong to their owners and are used only to identify integrations.

## Third-party components included in the app

The browser and server builds include the following open-source packages. Each package keeps its own license and copyright notices in its package directory and repository.

| Component | Used for | License |
| --- | --- | --- |
| React and React DOM | User interface rendering | MIT |
| React Router | Page routing in the studio | MIT |
| Zustand | Studio state stores | MIT |
| `@xyflow/react` | Workflow canvas and minimap | MIT |
| `lucide-react` | Interface icons | ISC |
| Express | Self-hosted server routes | MIT |

The browser bundle and server also include the transitive dependencies of these packages. The installed production dependency tree currently has 103 packages and uses only these licenses: MIT, ISC, BSD-3-Clause (`qs` and `d3-ease`), and SIL OFL 1.1 for the fonts. Examples of transitive packages in the browser bundle include `scheduler`, `react-compiler-runtime`, `react-router`, `router`, `cookie`, `set-cookie-parser`, `classcat`, `@xyflow/system`, and the `d3-color`, `d3-dispatch`, `d3-drag`, `d3-ease`, `d3-interpolate`, `d3-selection`, `d3-timer`, `d3-transition`, and `d3-zoom` modules. The server adds the Express dependency tree, including `body-parser`, `qs`, `path-to-regexp`, `proxy-addr`, `ipaddr.js`, `send`, and `serve-static`. TypeScript `@types` packages are build-time only.

The complete resolved list with versions is in [`package-lock.json`](../package-lock.json). Each installed package folder under `node_modules` contains its own license file.

## Fonts

The studio bundles these fonts through Fontsource packages. The font files are licensed under the **SIL Open Font License 1.1**, which allows free use, bundling, and redistribution.

| Font | Used for | License |
| --- | --- | --- |
| Instrument Sans | Body and interface text | SIL Open Font License 1.1 |
| Instrument Serif | Display headings | SIL Open Font License 1.1 |
| JetBrains Mono | Code, expressions, and identifiers | SIL Open Font License 1.1 |

## Build and test tools

These tools help build and test the project. They are not needed to use the hosted browser edition.

| Tool | Role | License |
| --- | --- | --- |
| TypeScript | Type checking | Apache License 2.0 |
| Vite and `@vitejs/plugin-react` | Bundling and development server | MIT |
| Vitest | Automated tests | MIT |
| tsx | Running TypeScript scripts and server | MIT |
| supertest | HTTP route tests | MIT |
| `@types` packages | TypeScript type definitions | MIT |

## Trademarks and no affiliation

Terressamation is not affiliated with, sponsored by, or endorsed by any third-party service it can connect to. Names such as GitHub, Google, Apple, Microsoft, Notion, Slack, Discord, Stripe, Shopify, Salesforce, Zoom, Twilio, Telegram, Dropbox, Airtable, Trello, Asana, ClickUp, Linear, Jira, HubSpot, Zendesk, Calendly, WhatsApp, and n8n are trademarks of their respective owners. They appear only to describe integrations.

n8n is a separate product with its own license and terms. Terressamation is an independent project and is not connected to n8n.

## Where to find full license texts

Full license texts ship in each dependency inside `node_modules` after you install the project, and in each package's public source repository. The project LICENSE file is in the repository root. If you redistribute a build, keep the license notices for the bundled packages and fonts with it.

See also: [Terms of Use](TERMS.md), [Privacy Policy](PRIVACY.md), and [Accessibility Statement](ACCESSIBILITY.md).
