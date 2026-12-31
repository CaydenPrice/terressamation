# Security Policy

Terressamation is self-hosted automation software. It stores credentials, runs arbitrary JavaScript in its Code node, and accepts traffic from webhooks, forms, and chat pages. We take reports seriously and ask you to disclose them privately.

## Supported versions

| Version | Supported |
| --- | --- |
| Latest `main` / 1.x | Yes |
| Older releases | Best effort |

Security fixes land on `main` first. There are no backports or long-term support branches yet.

## Report a vulnerability privately

**Do not open a public issue, pull request, or discussion for a suspected vulnerability.**

Use GitHub's private vulnerability reporting for this repository:

1. Open the **Security** tab.
2. Choose **Report a vulnerability**.
3. Describe the issue with enough detail to reproduce it.

If private reporting is not available to you, contact the maintainers listed on the repository profile without sharing exploit details in public.

Please include:

- A clear summary and impact.
- Steps to reproduce or a minimal proof of concept.
- Affected version or commit.
- Any setup details that matter (deployment mode, reverse proxy, configuration).
- How you would like to be credited, if at all.

## What to expect

Terressamation is maintained on a best-effort basis. We aim to acknowledge reports within a few days, confirm the issue, and agree on a disclosure timeline. We do not offer a bug bounty or a guaranteed response time. Please give us a reasonable window to ship a fix before publishing details.

## In scope

- Credential vault and encryption (`TERRESSAMATION_ENCRYPTION_KEY`, `.data/secret.key`, stored credentials).
- Masked credential metadata leaking secret values through API responses.
- Export sanitization: secrets, credential ids, webhook auth tokens, or sensitive header/query rows appearing in exported workflow JSON.
- Webhook header-token authentication bypass, timing issues, or token comparison flaws.
- Studio access-key bypass, wrong-key rate limit bypass, cross-origin write / CSRF bypass on studio routes, or sensitive webhook headers appearing in saved runs.
- API key storage, key verification, or bypass of `/api/v1` authentication.
- Arbitrary file read/write or path traversal through API routes, imports, data directory handling, or static serving.
- Expression evaluation or Code node escaping the intended workflow context in a way that affects other users' data. (Code node is documented trusted code; see below.)
- Stored or reflected cross-site scripting in the UI, form pages, chat pages, or API responses.
- Dependency vulnerabilities with a realistic path to exploitation.

## Out of scope by design

These are known limits of the current single-user, local-first design. Reports about them are still welcome as hardening suggestions, but they are not treated as vulnerabilities unless they bypass an existing control.

- **One shared studio access key, not full user management.** Production requires the key for the studio UI and internal `/api` routes (including workflows, folders, and custom API nodes), but there are no per-user accounts, roles, teams, SSO, MFA, or audit log yet. Anyone with the key can edit workflows, run Code nodes, and change settings. Development mode is open unless `TERRESSAMATION_ACCESS_KEY` is set, and `TERRESSAMATION_ALLOW_OPEN=true` explicitly opens production. Do not expose the development server.
- **Code node executes trusted JavaScript in-process.** There is no sandbox or task runner. Do not run workflows from people you do not trust.
- **Public form, chat, and webhook endpoints are open by design** when a workflow is Live, except for optional webhook header-token auth. They are intended to be shared; use unguessable paths and network controls where needed.
- **Outbound HTTP has no SSRF allowlist.** HTTP Request nodes and integrations can reach hosts the server can reach, including internal networks.
- **Tokens typed into node fields or ordinary fields** (integration tokens, custom API node tokens and passwords, API keys, URLs, bodies, prompts, Slack or Discord webhook URLs, Code nodes) remain in workflow config and in the data folder. Token, password, and API key fields are stripped from exports, but anyone with the studio access key or an API key can read the workflow API that returns them. Use Connections for secrets you want encrypted at rest.
- **Local data folder access.** An attacker who can read `TERRESSAMATION_DATA_DIR` and the encryption key can decrypt saved credentials. Protect the volume and the key with OS or container permissions and backups.
- **Social engineering, denial of service from an authenticated operator, and third-party AI providers' handling of prompts.**

## Hardening checklist for operators

- Keep the studio access key private. Set `TERRESSAMATION_ACCESS_KEY` or use the generated `access-key.txt` (mode `600`) in the data folder. Do not set `TERRESSAMATION_ALLOW_OPEN` unless you really mean to run production with an open studio API.
- Never expose the development server (`npm run dev`) to the internet. It is open unless `TERRESSAMATION_ACCESS_KEY` is set.
- Browser edition: tokens typed into integration node fields (including custom API node tokens and basic-auth passwords) stay in this browser's local storage. Do not use production keys there; use the server edition with saved Connections instead.
- Browser edition: workflows, folders, and custom API node definitions use local storage, not cookies. Local storage is isolated per browser profile, not per person: anyone who can use the same browser profile on that device can open the site and read the saved workflows. Use separate browser profiles on shared computers, or the server edition behind its access key.
- Browser edition downloads keep custom API node definitions (`customDef`) but strip keys named like tokens, passwords, or API keys from node configs. Review downloaded files before sharing them.
- Server edition: folders and custom API node definitions are stored in `folders.json` and `custom-nodes.json` in the data folder. They use the same studio access key as workflows; anyone with the key can read or change them.
- Run Terressamation on `127.0.0.1` or a private network. The app listens on `0.0.0.0` by default so containers work; use firewall rules, Docker network settings, or a reverse proxy to restrict access.
- Put an authenticating proxy (for example Caddy, Nginx, or an identity-aware proxy) in front of the app and terminate TLS there when you need per-user accounts, SSO, or an extra layer beyond the studio access key.
- Set `TERRESSAMATION_ENCRYPTION_KEY` to a long random value and keep it out of version control. Back it up separately from the data volume. If you use a generated `access-key.txt`, back that up too, or set `TERRESSAMATION_ACCESS_KEY` so the key survives restarts.
- Restrict network egress from the container or host if workflows process untrusted input.
- Keep the host, Node.js, and dependencies patched. Review `npm audit` and Dependabot alerts.
- Back up `TERRESSAMATION_DATA_DIR`, and test restoring it.
- Revoke API keys that are no longer used. Use one key per integration.
- Use header-token auth on webhooks. Treat form and chat paths as public links.

## Safe harbor

We will not pursue or support legal action against researchers who act in good faith, avoid privacy violations and service disruption, only test accounts and data they own or have permission to use, and give us reasonable time to fix the issue before disclosure.
