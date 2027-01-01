# Terms of Use

**Effective date:** December 31, 2026

**Plain-language notice:** These terms explain how this free, open-source project works. They are not legal advice, and they do not replace the law where you live. Rights that consumer or privacy law gives you and cannot be waived still apply.

Terressamation is maintained by an individual open-source developer (“we”, “us”). Contact: <kidder797@gmail.com>. The same terms are on the website at `#/terms`.

## 1. Acceptance of these terms

By using the hosted browser edition of Terressamation, or by using this repository and its server edition, you agree to these Terms of Use. If you do not agree, do not use the service. If you use Terressamation for an organization, you confirm that you may accept these terms for that organization.

## 2. What Terressamation is

- **Open-source software.** Terressamation is a free workflow automation studio released under the MIT License. The source code is public.
- **Browser edition.** The hosted studio at <https://caydenwolfe.github.io/terressamation/> is a static site on GitHub Pages. It runs in your browser and keeps your work in this browser's local storage.
- **Server edition.** You or another operator can self-host the same studio with a Node.js server. The person running that server controls it, its data folder, and who can reach it.

Terressamation is not a company, and it is not a paid cloud service. GitHub hosts the static site, but GitHub is not a party to these terms.

## 3. Open-source license

The software is licensed under the MIT License in the [LICENSE](../LICENSE) file. These terms do not reduce or replace rights the MIT License gives you to use, copy, modify, and distribute the source code. If these terms conflict with the MIT License for use of the code, the MIT License controls that use.

## 4. Eligibility

You must be old enough to use online services in your country and to agree to these terms. If you are under the age of majority where you live, use Terressamation only with the involvement and consent of a parent or guardian. The service is not directed to children under 13.

## 5. Acceptable use

You may use Terressamation for lawful personal, educational, and business workflows. You agree not to:

- Break any law, infringe rights, or help others do so.
- Access accounts, systems, or data that you do not own or have permission to access.
- Send malware, phishing links, spam, or harassing content through forms, chat, webhooks, or workflows.
- Attack, overload, scrape against, or disrupt GitHub, the hosted site, the maintainer's email, or any third-party service.
- Use automated means to evade rate limits, access controls, the studio access key, or API key checks.
- Resell or rebrand the hosted GitHub Pages site as your own paid hosting service, or use it in a way that violates GitHub's terms.
- Violate the terms, rate limits, or acceptable-use policies of outside services you connect (for example Google, Microsoft, Apple, Slack, Discord, or Stripe).
- Process illegal content or sensitive personal data without the consent and legal basis required by law.

We may block or limit access when we reasonably believe this section has been broken, and we may report illegal activity to the proper authorities.

## 6. Your workflows, content, and keys

- **You keep ownership.** You keep all rights to the workflows, prompts, text, files, and keys you create or upload. We claim no ownership of your work.
- **You are responsible.** You are responsible for your workflows, the data they process, the messages they send, and the keys and third-party accounts you use. Keep backups of work you need; browser data can be lost if you clear site data or your device fails.
- **Secrets.** Use limited or test keys in the browser edition. Do not use production keys on a shared computer. In the browser edition, saved connections are not passcode-encrypted, and any page under the same GitHub Pages account origin could read this browser's local storage.
- **Exports and imports.** Exported workflow files scrub secret-named and look-alike fields, sensitive header and query rows, webhook URLs in text, URL credentials, and literal `key=value` secrets outside Code steps, and the Builder warns before download when free text still looks like a secret. Code steps and other free text are exported as written, so review exports before sharing them. Imported workflows can contain Code steps, which run as unsandboxed JavaScript; only import files from sources you trust. The app asks you to confirm before importing a workflow that contains Code steps.
- **Automation results.** AI and automation can make mistakes. Review outputs before you rely on them, publish them, or send them to other people.

## 7. Third-party services, links, and names

Terressamation can connect to outside APIs and can link to outside websites. Those services are run by other companies and are governed by their own terms and privacy policies. We do not control them and are not responsible for their content, availability, or data practices.

Terressamation is not affiliated with or endorsed by GitHub, Google, Apple, Microsoft, Notion, Slack, Discord, Stripe, n8n, or any other provider named in the app. All names and marks belong to their owners.

## 8. Public links and shared triggers

On the server edition, webhook URLs and form or chat links can be opened by other people while a workflow is Live. The server operator is responsible for what is published, for keeping secrets out of public forms and chat prompts, and for telling people how their submissions are used. Local demo links in the browser edition work only on this device in this browser.

## 9. Availability and changes

The browser edition is served on a best-effort basis through GitHub Pages, which has its own limits and may rate-limit or stop serving a site. We do not promise uptime, support times, or that any feature will stay available. We may change, pause, or remove features, documentation, or the hosted site at any time. The open-source code remains available under the MIT License.

## 10. Disclaimers

To the fullest extent the law allows, Terressamation is provided “as is” and “as available”, without warranties of any kind, whether express or implied, including implied warranties of merchantability, fitness for a particular purpose, title, and non-infringement. We do not promise that the service will be uninterrupted, secure, error-free, or that workflows will produce accurate results.

## 11. Limitation of liability

To the fullest extent the law allows, the maintainer is not liable for indirect, incidental, special, consequential, or punitive damages, or for lost profits, lost revenue, lost data, or business interruption, arising from your use of Terressamation or third-party services, even if we were told such damages were possible. Our total liability for any claim is limited to the amount you paid us for the service, which is zero because the service is free. Nothing in these terms excludes or limits liability that cannot be excluded or limited by law, including mandatory consumer rights.

## 12. Indemnity

To the extent the law allows, you agree to defend and hold harmless the maintainer from claims, damages, and reasonable costs (including reasonable legal fees) that come from your misuse of Terressamation, your workflows or content, your keys, or your breach of these terms or the rights of others.

## 13. Security and reporting

Do not test security by attacking GitHub, other users, or third-party services. To report a vulnerability in Terressamation, read the [security policy](../SECURITY.md) and email <kidder797@gmail.com> with the subject “Terressamation security”. Give us a fair chance to fix the issue before public disclosure.

## 14. Copyright complaints

If you believe content on this site or in this repository infringes your copyright, email <kidder797@gmail.com> with the subject “Terressamation copyright” and include:

1. Your name and contact details.
2. The work you say is protected.
3. The exact URL or file you say infringes it.
4. A statement that you have a good-faith belief the use is not authorized.
5. A statement under penalty of perjury that your notice is accurate and you are the owner or authorized agent.
6. Your physical or electronic signature.

We will review valid notices and remove or disable infringing material where required.

## 15. Governing law and consumer rights

These terms are governed by the laws that apply where the maintainer lives, without regard to conflict-of-law rules, and subject to any mandatory consumer protections that apply where you live. Nothing in these terms takes away a right you have under the law of your own country that cannot be waived by agreement. Disputes should first be raised with us by email so we can try to solve them informally.

## 16. Changes to these terms

We may update these terms from time to time. The effective date above shows the latest version. Large changes are noted in [CHANGELOG.md](../CHANGELOG.md) and the documentation. If you keep using the service after a change, the updated terms apply to your future use. If you do not agree, stop using the service.

## 17. Contact

Questions about these terms: email <kidder797@gmail.com> with the subject “Terressamation terms”.

See also: [Privacy Policy](PRIVACY.md), [Cookie Policy](COOKIE_POLICY.md), [Accessibility Statement](ACCESSIBILITY.md), and [Licenses](LICENSES.md).
