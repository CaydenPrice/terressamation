import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Accessibility,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Cookie,
  ExternalLink,
  FileText,
  Heart,
  Info,
  Mail,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';

export type LegalKind = 'privacy' | 'terms' | 'cookies' | 'accessibility' | 'licenses';

const CONTACT_EMAIL = 'kidder797@gmail.com';
const EFFECTIVE_DATE = 'December 31, 2026';
const REPO_DOCS = 'https://github.com/caydenwolfe/terressamation/blob/main/docs';
const REPO_ROOT = 'https://github.com/caydenwolfe/terressamation';

type IconComponent = typeof Scale;

interface LegalPageMeta {
  kind: LegalKind;
  to: string;
  label: string;
  title: string;
  lede: string;
  icon: IconComponent;
  doc: string;
}

const LEGAL_PAGES: LegalPageMeta[] = [
  {
    kind: 'privacy',
    to: '/privacy',
    label: 'Privacy Policy',
    title: 'Privacy Policy',
    lede: 'What data Terressamation handles, where it lives, and what can leave your device.',
    icon: ShieldCheck,
    doc: 'PRIVACY.md',
  },
  {
    kind: 'terms',
    to: '/terms',
    label: 'Terms of Use',
    title: 'Terms of Use',
    lede: 'The rules for using the hosted browser edition and this open-source project.',
    icon: Scale,
    doc: 'TERMS.md',
  },
  {
    kind: 'cookies',
    to: '/cookies',
    label: 'Cookie Policy',
    title: 'Cookie Policy',
    lede: 'Terressamation sets no cookies for your work data or tracking. Here is what stays in your browser instead.',
    icon: Cookie,
    doc: 'COOKIE_POLICY.md',
  },
  {
    kind: 'accessibility',
    to: '/accessibility',
    label: 'Accessibility',
    title: 'Accessibility Statement',
    lede: 'How we make Terressamation usable with a keyboard, screen reader, zoom, and reduced motion.',
    icon: Accessibility,
    doc: 'ACCESSIBILITY.md',
  },
  {
    kind: 'licenses',
    to: '/licenses',
    label: 'Licenses',
    title: 'Licenses and Notices',
    lede: 'The open-source license behind Terressamation and the third-party components it uses.',
    icon: FileText,
    doc: 'LICENSES.md',
  },
];

function Sec({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="legal-section" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="legal-section-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

function DataTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="legal-table-wrap">
      <table className="legal-table">
        <thead>
          <tr>
            {head.map((cell) => (
              <th key={cell} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, cellIndex) =>
                cellIndex === 0 ? (
                  <th key={cellIndex} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={cellIndex}>{cell}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TickList({ items }: { items: ReactNode[] }) {
  return (
    <ul className="legal-list legal-list--ticks">
      {items.map((item, index) => (
        <li key={index}>
          <CheckCircle2 size={15} aria-hidden="true" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function DocLink({ file, children }: { file: string; children?: ReactNode }) {
  return (
    <a href={`${REPO_DOCS}/${file}`} className="legal-inline-link" target="_blank" rel="noopener noreferrer">
      {children ?? `docs/${file}`}
      <ExternalLink size={13} aria-hidden="true" />
    </a>
  );
}

/* ------------------------------- Privacy -------------------------------- */

function PrivacyContent() {
  return (
    <>
      <Sec id="privacy-overview" title="Overview">
        <p>
          Terressamation is a free, open-source workflow automation studio. It is maintained by an individual
          open-source developer (“we”, “us”). You can use it as the hosted browser edition on GitHub Pages, or
          run the server edition on your own computer or server.
        </p>
        <p>
          This policy explains what data Terressamation handles and where it lives. The short version: in the
          browser edition, your work stays in your browser and is never sent to GitHub or to us. The full data
          map, with technical detail, is in <DocLink file="PRIVACY.md" />.
        </p>
      </Sec>

      <Sec id="privacy-browser" title="Browser edition: your work stays in your browser">
        <p>
          The hosted studio at <strong>caydenwolfe.github.io/terressamation</strong> is a set of static files.
          There is no Terressamation account and no Terressamation backend for the browser edition. Your data is
          saved only in this browser’s local storage on this device:
        </p>
        <TickList
          items={[
            'Workflows, run history, version history, variables, folders, custom API node definitions, and the workflow name and editor preferences you save.',
            'Saved provider connections (Ollama, OpenAI-compatible keys, and HTTP header values you add under Connections).',
            'API keys you create under Developers: the full key is shown once, and only a SHA-256 hash is kept in this browser.',
            'Local webhook test payloads, form replies, chat messages, and schedule last-run times.',
          ]}
        />
        <p>
          This data is not uploaded to GitHub, to the maintainer, or to any analytics service. Only the
          workflow steps you run that call an outside API, or a connection Test you click, send data, and they
          send it directly from your browser to the service you chose. Demo AI makes no network calls.
        </p>
        <p className="legal-note">
          <strong>Shared browser profile:</strong> there are no accounts in the browser edition. Anyone who
          uses the same browser profile on the same device can open the site and read your saved data. Saved
          provider connections are not passcode-encrypted. On a shared computer, use a separate browser profile,
          clear this site’s data when you finish, or use the server edition behind its access key.
        </p>
        <p className="legal-note">
          <strong>Same GitHub Pages account, same browser origin:</strong> GitHub Pages serves all of an
          account’s project sites from <code>https://&lt;account&gt;.github.io</code>. Browser storage is
          separated by origin, not by project path, so any other page published under the same GitHub account
          could read this site’s local storage in this browser. For stronger isolation, use a separate browser
          profile or browser, avoid production keys in the browser edition, run the server edition, or host the
          browser build on a dedicated custom domain.
        </p>
        <p className="legal-note">
          <strong>Old versions and imports:</strong> Version history keeps full copies of earlier workflows,
          including old tokens or URLs typed into node fields, until you overwrite the version, delete the
          workflow, or clear site data. Imported workflows can contain Code steps, which run unsandboxed
          JavaScript and can read data in this browser and contact other sites. Workflows that contain Code steps ask for trust confirmation
          before import; only import files from people you trust. Expressions use a limited interpreter that
          cannot reach browser or Node globals.
        </p>
      </Sec>

      <Sec id="privacy-server" title="Server edition: you or your operator control the data">
        <p>
          The server edition is self-hosted software. Workflows, runs, folders, custom nodes, variables, API
          key hashes, saved connections, and schedule state live in the data folder chosen by the person running
          the server (for example <code>./.data</code> or <code>/data</code>). Saved connections are encrypted
          at rest with AES-256-GCM. The studio is protected by a studio access key, and the server operator
          controls the machine, logs, backups, and who can reach it.
        </p>
        <p>
          We do not receive server edition data. There is no telemetry. Public webhook, form, and chat routes
          are open to whoever has the link while a workflow is Live; that is a feature of the server operator’s
          setup, not data sent to us.
        </p>
      </Sec>

      <Sec id="privacy-hosting" title="Hosting and GitHub">
        <p>
          The browser edition is served by GitHub Pages. When you open the site, GitHub receives normal web
          request information such as your IP address, browser user agent, the page and file requested, and the
          time of the request. GitHub handles that information under its own privacy statement. GitHub may
          also set its own essential cookies when serving Pages. Terressamation does not control GitHub’s
          processing and sets no cookies for work data itself.
        </p>
        <p>
          Terressamation has no analytics, no advertising, no third-party scripts, and no GitHub API calls in
          the app. Nothing from your browser is written to GitHub servers or to the terressamation repository.
          See the <Link to="/cookies" className="legal-inline-link">Cookie Policy</Link>, the{' '}
          <Link to="/terms" className="legal-inline-link">Terms of Use</Link>, and <DocLink file="PRIVACY.md" /> for
          GitHub Pages limits.
        </p>
      </Sec>

      <Sec id="privacy-no" title="What we do not do">
        <TickList
          items={[
            'We do not sell, rent, or trade personal data.',
            'We do not run analytics, advertising, tracking pixels, or third-party scripts.',
            'We do not ask you to create an account, and we do not send marketing email.',
            'We do not receive the keys, workflows, form replies, chat messages, or run history you keep in the browser edition.',
          ]}
        />
      </Sec>

      <Sec id="privacy-third-parties" title="Third-party services you connect">
        <p>
          Integration nodes, HTTP Request nodes, and custom API nodes call outside services when you test them
          or run a workflow. The data those steps send goes directly from your browser (or from your server
          edition) to the service you chose. Those services handle the data under their own terms and privacy
          policies. You are responsible for the keys you use and for following each provider’s terms.
        </p>
      </Sec>

      <Sec id="privacy-retention" title="Retention and deletion">
        <ul className="legal-list">
          <li>
            <strong>Browser edition:</strong> data stays in this browser until you clear this site’s data in
            your browser settings, use the reset option, or remove individual items such as connections, keys,
            workflows, or runs. Clearing data also removes saved provider keys and API key hashes.
          </li>
          <li>
            <strong>Server edition:</strong> the server operator decides how long data is kept. Delete
            workflows, runs, keys, or the data folder to remove it, and remember backups.
          </li>
          <li>
            <strong>Exports:</strong> downloaded workflow files and n8n JSON files scrub secret-named and
            look-alike fields (such as token, password, authKey, and API key), sensitive header and query rows,
            webhook URLs in text, URL credentials, literal `key=value` secrets outside Code steps, and detectable
            literal secrets in custom API templates. The Builder warns before download when free text such as
            Code or prompts still looks like a secret. Code steps and other free text are exported as written, so
            review every file before you share it; exported files keep custom API node definitions.
          </li>
        </ul>
      </Sec>

      <Sec id="privacy-security" title="How we protect your data">
        <ul className="legal-list">
          <li>Saved connections and API keys are masked in browser API responses; API keys are stored only as SHA-256 hashes.</li>
          <li>Workflow exports scrub common secret and look-alike fields, sensitive headers and query rows, webhook URLs in text, URL credentials, and literal `key=value` secrets outside Code steps. The Builder warns before download when free text such as Code or prompts still looks like a secret. Code steps and other free text are exported as written. Sensitive headers and query values are redacted from saved local webhook and form runs.</li>
          <li>API keys are workspace-admin level: anyone with a key can read workflows, including tokens typed directly into node fields. Prefer saved Connections for secrets and revoke keys you no longer need. Browser-edition local keys only gate the local demo console and are not a security boundary.</li>
          <li>Expressions run in a limited interpreter with no access to browser or Node globals. Outbound requests block cloud metadata addresses, block loopback and private network addresses by default, re-check redirects, and cap response size.</li>
          <li>The browser edition uses a strict Content Security Policy and makes no network calls for local API routes.</li>
          <li>Server edition saved connections are encrypted at rest with AES-256-GCM, and studio routes require the access key.</li>
          <li>Automated isolation, security, and privacy tests run on every self-check.</li>
        </ul>
        <p>
          No system is perfectly secure. Keep your browser profile and device protected, use limited or test keys
          in the browser edition, and do not put production secrets on a shared computer.
        </p>
      </Sec>

      <Sec id="privacy-children" title="Children’s privacy">
        <p>
          Terressamation is not directed to children under 13 years old, or under the minimum age required in
          your country. We do not knowingly collect personal information from children. The browser edition
          sends no personal information to us. If you believe a child has shared personal information with us
          by email, contact us and we will delete it.
        </p>
      </Sec>

      <Sec id="privacy-rights" title="Your choices and rights">
        <p>
          You can read, export, and delete your browser data yourself through the app and your browser settings.
          Server edition data is controlled by the server operator. Depending on where you live, privacy laws
          may give you rights to access, correct, delete, or restrict processing of personal data, and to object
          to certain processing. We do not sell or share personal data for cross-context advertising. To ask a
          question or make a request, email <a className="legal-inline-link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </Sec>

      <Sec id="privacy-international" title="International users">
        <p>
          The site files are hosted by GitHub Pages, which operates globally. Request information may be
          processed in other countries under GitHub’s privacy statement. Your workspace data stays on your
          device in the browser edition, or on your own server in the server edition.
        </p>
      </Sec>

      <Sec id="privacy-changes" title="Changes to this policy">
        <p>
          We may update this policy when the app or the law changes. The effective date at the top of this page
          shows the latest version. Large changes are noted in the changelog and the documentation. Continued
          use after an update means you accept the updated policy, to the extent the law allows.
        </p>
      </Sec>

      <Sec id="privacy-contact" title="Contact">
        <p>
          Questions about privacy or this policy: email{' '}
          <a className="legal-inline-link" href={`mailto:${CONTACT_EMAIL}?subject=Terressamation%20privacy`}>
            {CONTACT_EMAIL}
          </a>{' '}
          with the subject “Terressamation privacy”. The technical data map is in <DocLink file="PRIVACY.md" />.
        </p>
      </Sec>
    </>
  );
}

/* ------------------------------- Cookies -------------------------------- */

function CookiesContent() {
  return (
    <>
      <Sec id="cookies-summary" title="Summary">
        <p>
          Terressamation does <strong>not</strong> use cookies for your work data, analytics, advertising, or
          tracking. It does not ask for cookie consent because it does not set optional or tracking cookies.
          Workflows, saved provider keys, API keys, runs, form replies, chat messages, and schedule state stay in
          your browser’s local storage on this device.
        </p>
      </Sec>

      <Sec id="cookies-why" title="Why no cookies for work data">
        <ul className="legal-list">
          <li>
            <strong>Cookies go to the web server with every request.</strong> On GitHub Pages, that means
            GitHub’s servers receive them. Local storage is never attached to web requests.
          </li>
          <li>
            <strong>Cookies are small.</strong> Each cookie holds about 4 KB, far too small for workflows and
            run history.
          </li>
          <li>
            <strong>Cookies do not protect shared browsers.</strong> Anyone using the same browser profile can
            read them too.
          </li>
        </ul>
      </Sec>

      <Sec id="cookies-storage" title="What Terressamation stores in your browser">
        <DataTable
          head={['Storage key or area', 'What it holds', 'When it is used']}
          rows={[
            [
              'localStorage: terressamation.browser.v1',
              'Workflows, runs, versions, variables, folders, custom nodes, saved provider connections (including secret values), API key metadata and SHA-256 hashes, schedule last-run times, and the first-run seed flag.',
              'Browser edition, until you clear this site’s data.',
            ],
            [
              'localStorage: terressamation.ios-clip-dismissed',
              'A small flag that remembers you dismissed the iPhone Home Screen tip.',
              'Browser edition on iPhone or iPad.',
            ],
            [
              'sessionStorage: terressamation.accessKey',
              'The studio access key you type on the unlock screen.',
              'Server edition only, for the current browser tab.',
            ],
            [
              'Cookies set by Terressamation',
              'None. Terressamation code does not set cookies for the app, your work data, preferences, or tracking.',
              'Never.',
            ],
          ]}
        />
        <p>
          Saved provider connections in the browser edition are stored in local storage without a passcode.
          They are masked in the app and left out of exports, but anyone using the same browser profile can read
          them. Use separate browser profiles on shared computers, or the server edition behind its access key.
          This storage is also shared with any other site under the same GitHub Pages account origin
          (<code>https://&lt;account&gt;.github.io</code>). Version history inside that storage keeps full
          copies of earlier workflows, including old tokens or URLs, until you overwrite the version, delete the
          workflow, or clear site data.
        </p>
      </Sec>

      <Sec id="cookies-github" title="GitHub Pages and third-party cookies">
        <p>
          The browser edition is hosted on GitHub Pages. GitHub may process request logs and set its own
          essential cookies for security, load balancing, or rate limiting when it serves any GitHub Pages
          site. Those cookies belong to GitHub and are governed by GitHub’s privacy statement and cookie
          documentation, not by Terressamation. Terressamation has no advertising, analytics, embedded video,
          social buttons, or other third-party content that would set tracking cookies.
        </p>
      </Sec>

      <Sec id="cookies-clear" title="How to clear or block local storage">
        <p>
          You can clear this site’s data at any time in your browser settings. The exact menu depends on your
          browser and device:
        </p>
        <ul className="legal-list">
          <li><strong>Chrome or Edge:</strong> Settings → Privacy and security → Third-party cookies or Site settings → View all site data → find this site → Delete.</li>
          <li><strong>Safari:</strong> Settings (or Safari menu) → Privacy → Manage Website Data → find this site → Remove.</li>
          <li><strong>Firefox:</strong> Settings → Privacy &amp; Security → Cookies and Site Data → Manage Data → find this site → Remove.</li>
          <li><strong>Phones and tablets:</strong> use the browser’s site settings or clear browsing data for this site.</li>
        </ul>
        <p>
          Clearing site data removes your saved workflows, runs, folders, custom nodes, saved provider keys, API
          key hashes, and schedule state from this browser. Export workflows you want to keep first. Blocking
          storage may stop the browser edition from saving changes; the studio keeps working in memory for the
          current page while storage is blocked.
        </p>
      </Sec>

      <Sec id="cookies-signals" title="Do Not Track and Global Privacy Control">
        <p>
          Because Terressamation does not track you across sites and runs no analytics, there is nothing for
          Do Not Track or Global Privacy Control signals to switch off. We honor them by not tracking.
        </p>
      </Sec>

      <Sec id="cookies-changes" title="Changes and contact">
        <p>
          We may update this policy if the app changes. The effective date above shows the latest version.
          Questions? Email{' '}
          <a className="legal-inline-link" href={`mailto:${CONTACT_EMAIL}?subject=Terressamation%20cookies`}>
            {CONTACT_EMAIL}
          </a>
          . The same information is in <DocLink file="COOKIE_POLICY.md" /> and the full privacy policy is on the{' '}
          <Link to="/privacy" className="legal-inline-link">Privacy Policy</Link> page.
        </p>
      </Sec>
    </>
  );
}

/* -------------------------------- Terms --------------------------------- */

function TermsContent() {
  return (
    <>
      <Sec id="terms-acceptance" title="1. Acceptance of these terms">
        <p>
          By using the hosted browser edition of Terressamation, or by using this repository and its server
          edition, you agree to these Terms of Use. If you do not agree, do not use the service. If you use
          Terressamation for an organization, you confirm that you may accept these terms for that organization.
        </p>
      </Sec>

      <Sec id="terms-service" title="2. What Terressamation is">
        <ul className="legal-list">
          <li>
            <strong>Open-source software.</strong> Terressamation is a free workflow automation studio released
            under the MIT License. The source code is public.
          </li>
          <li>
            <strong>Browser edition.</strong> The hosted studio at caydenwolfe.github.io/terressamation is a
            static site on GitHub Pages. It runs in your browser and keeps your work in this browser’s local
            storage.
          </li>
          <li>
            <strong>Server edition.</strong> You or another operator can self-host the same studio with a
            Node.js server. The person running that server controls it, its data folder, and who can reach it.
          </li>
        </ul>
        <p>
          Terressamation is maintained by an individual open-source developer. It is not a company, and it is
          not a paid cloud service. GitHub hosts the static site, but GitHub is not a party to these terms.
        </p>
      </Sec>

      <Sec id="terms-license" title="3. Open-source license">
        <p>
          The software is licensed under the MIT License in the{' '}
          <a className="legal-inline-link" href={`${REPO_ROOT}/blob/main/LICENSE`} target="_blank" rel="noopener noreferrer">
            LICENSE file
            <ExternalLink size={13} aria-hidden="true" />
          </a>
          . These terms do not reduce or replace rights the MIT License gives you to use, copy, modify, and
          distribute the source code. If these terms conflict with the MIT License for use of the code, the
          MIT License controls that use.
        </p>
      </Sec>

      <Sec id="terms-eligibility" title="4. Eligibility">
        <p>
          You must be old enough to use online services in your country and to agree to these terms. If you are
          under the age of majority where you live, use Terressamation only with the involvement and consent of
          a parent or guardian. The service is not directed to children under 13.
        </p>
      </Sec>

      <Sec id="terms-acceptable" title="5. Acceptable use">
        <p>You may use Terressamation for lawful personal, educational, and business workflows. You agree not to:</p>
        <ul className="legal-list">
          <li>Break any law, infringe rights, or help others do so.</li>
          <li>Access accounts, systems, or data that you do not own or have permission to access.</li>
          <li>Send malware, phishing links, spam, or harassing content through forms, chat, webhooks, or workflows.</li>
          <li>Attack, overload, scrape against, or disrupt GitHub, the hosted site, the maintainer’s email, or any third-party service.</li>
          <li>Use automated means to evade rate limits, access controls, the studio access key, or API key checks.</li>
          <li>Resell or rebrand the hosted GitHub Pages site as your own paid hosting service, or use it in a way that violates GitHub’s terms.</li>
          <li>Violate the terms, rate limits, or acceptable-use policies of outside services you connect (for example Google, Microsoft, Apple, Slack, Discord, or Stripe).</li>
          <li>Process illegal content or sensitive personal data without the consent and legal basis required by law.</li>
        </ul>
        <p>
          We may block or limit access when we reasonably believe this section has been broken, and we may
          report illegal activity to the proper authorities.
        </p>
      </Sec>

      <Sec id="terms-content" title="6. Your workflows, content, and keys">
        <ul className="legal-list">
          <li>
            <strong>You keep ownership.</strong> You keep all rights to the workflows, prompts, text, files, and
            keys you create or upload. We claim no ownership of your work.
          </li>
          <li>
            <strong>You are responsible.</strong> You are responsible for your workflows, the data they process,
            the messages they send, and the keys and third-party accounts you use. Keep backups of work you
            need; browser data can be lost if you clear site data or your device fails.
          </li>
          <li>
            <strong>Secrets.</strong> Use limited or test keys in the browser edition. Do not use production keys
            on a shared computer. In the browser edition, saved connections are not passcode-encrypted, and any
            page under the same GitHub Pages account origin could read this browser’s local storage.
          </li>
          <li>
            <strong>Exports and imports.</strong> Exported workflow files scrub secret-named and look-alike
            fields, sensitive header and query rows, webhook URLs in text, URL credentials, and literal
            `key=value` secrets outside Code steps, and the Builder warns before download when free text still
            looks like a secret. Code steps and other free text are exported as written. Review exports before sharing them. Imported
            workflows can contain Code steps, which run as unsandboxed JavaScript; only import files from
            sources you trust. The app asks you to confirm before importing a workflow that contains Code
            steps.
          </li>
          <li>
            <strong>Automation results.</strong> AI and automation can make mistakes. Review outputs before you
            rely on them, publish them, or send them to other people.
          </li>
        </ul>
      </Sec>

      <Sec id="terms-third-parties" title="7. Third-party services, links, and names">
        <p>
          Terressamation can connect to outside APIs and can link to outside websites. Those services are run
          by other companies and are governed by their own terms and privacy policies. We do not control them
          and are not responsible for their content, availability, or data practices. Terressamation is not
          affiliated with or endorsed by GitHub, Google, Apple, Microsoft, Notion, Slack, Discord, Stripe, n8n,
          or any other provider named in the app. All names and marks belong to their owners.
        </p>
      </Sec>

      <Sec id="terms-public" title="8. Public links and shared triggers">
        <p>
          On the server edition, webhook URLs and form or chat links can be opened by other people while a
          workflow is Live. The server operator is responsible for what is published, for keeping secrets out
          of public forms and chat prompts, and for telling people how their submissions are used. Local demo
          links in the browser edition work only on this device in this browser.
        </p>
      </Sec>

      <Sec id="terms-availability" title="9. Availability and changes">
        <p>
          The browser edition is served on a best-effort basis through GitHub Pages, which has its own limits
          and may rate-limit or stop serving a site. We do not promise uptime, support times, or that any
          feature will stay available. We may change, pause, or remove features, documentation, or the hosted
          site at any time. The open-source code remains available under the MIT License.
        </p>
      </Sec>

      <Sec id="terms-disclaimer" title="10. Disclaimers">
        <p>
          To the fullest extent the law allows, Terressamation is provided “as is” and “as available”, without
          warranties of any kind, whether express or implied, including implied warranties of merchantability,
          fitness for a particular purpose, title, and non-infringement. We do not promise that the service
          will be uninterrupted, secure, error-free, or that workflows will produce accurate results.
        </p>
      </Sec>

      <Sec id="terms-liability" title="11. Limitation of liability">
        <p>
          To the fullest extent the law allows, the maintainer is not liable for indirect, incidental, special,
          consequential, or punitive damages, or for lost profits, lost revenue, lost data, or business
          interruption, arising from your use of Terressamation or third-party services, even if we were told
          such damages were possible. Our total liability for any claim is limited to the amount you paid us for
          the service, which is zero because the service is free. Nothing in these terms excludes or limits
          liability that cannot be excluded or limited by law, including mandatory consumer rights.
        </p>
      </Sec>

      <Sec id="terms-indemnity" title="12. Indemnity">
        <p>
          To the extent the law allows, you agree to defend and hold harmless the maintainer from claims,
          damages, and reasonable costs (including reasonable legal fees) that come from your misuse of
          Terressamation, your workflows or content, your keys, or your breach of these terms or the rights of
          others.
        </p>
      </Sec>

      <Sec id="terms-security" title="13. Security and reporting">
        <p>
          Do not test security by attacking GitHub, other users, or third-party services. To report a
          vulnerability in Terressamation, read the{' '}
          <a className="legal-inline-link" href={`${REPO_ROOT}/blob/main/SECURITY.md`} target="_blank" rel="noopener noreferrer">
            security policy
            <ExternalLink size={13} aria-hidden="true" />
          </a>{' '}
          and email{' '}
          <a className="legal-inline-link" href={`mailto:${CONTACT_EMAIL}?subject=Terressamation%20security`}>
            {CONTACT_EMAIL}
          </a>
          . Give us a fair chance to fix the issue before public disclosure.
        </p>
      </Sec>

      <Sec id="terms-copyright" title="14. Copyright complaints">
        <p>
          If you believe content on this site or in this repository infringes your copyright, email{' '}
          <a className="legal-inline-link" href={`mailto:${CONTACT_EMAIL}?subject=Terressamation%20copyright`}>
            {CONTACT_EMAIL}
          </a>{' '}
          with: your name and contact details, the work you say is protected, the exact URL or file you say
          infringes it, a statement that you have a good-faith belief the use is not authorized, a statement
          under penalty of perjury that your notice is accurate and you are the owner or authorized agent, and
          your physical or electronic signature. We will review valid notices and remove or disable infringing
          material where required.
        </p>
      </Sec>

      <Sec id="terms-law" title="15. Governing law and consumer rights">
        <p>
          These terms are governed by the laws that apply where the maintainer lives, without regard to
          conflict-of-law rules, and subject to any mandatory consumer protections that apply where you live.
          Nothing in these terms takes away a right you have under the law of your own country that cannot be
          waived by agreement. Disputes should first be raised with us by email so we can try to solve them
          informally.
        </p>
      </Sec>

      <Sec id="terms-changes" title="16. Changes to these terms">
        <p>
          We may update these terms from time to time. The effective date above shows the latest version.
          Large changes are noted in the changelog and documentation. If you keep using the service after a
          change, the updated terms apply to your future use. If you do not agree, stop using the service.
        </p>
      </Sec>

      <Sec id="terms-contact" title="17. Contact">
        <p>
          Questions about these terms: email{' '}
          <a className="legal-inline-link" href={`mailto:${CONTACT_EMAIL}?subject=Terressamation%20terms`}>
            {CONTACT_EMAIL}
          </a>
          . The same terms are in <DocLink file="TERMS.md" />.
        </p>
      </Sec>
    </>
  );
}

/* ---------------------------- Accessibility ----------------------------- */

function AccessibilityContent() {
  return (
    <>
      <Sec id="accessibility-commitment" title="Our commitment">
        <p>
          Terressamation aims to be usable by as many people as possible, including people who use a keyboard,
          a screen reader, screen magnification, voice control, or reduced motion. We aim to meet the Web
          Content Accessibility Guidelines (WCAG) 2.2 Level AA for the studio web app.
        </p>
        <p>
          <strong>Current status: partially conformant.</strong> We have built and checked the core pages against
          WCAG 2.2 AA practices, but an independent external audit has not been done yet. We describe known
          limits below instead of claiming full conformance.
        </p>
      </Sec>

      <Sec id="accessibility-features" title="Accessibility features in the app">
        <TickList
          items={[
            'A “Skip to main content” link is the first focusable item so keyboard and screen reader users can bypass the sidebar and banner.',
            'Semantic page structure: one main landmark, navigation landmarks with labels, headings in order, and lists for menus and steps.',
            'Visible keyboard focus outlines on links, buttons, inputs, cards, and menu items. Components do not remove focus outlines.',
            'Full keyboard use for the sidebar, pages, dialogs, forms, and chat. Press Escape to close dialogs and the mobile menu. The mobile menu moves focus into the sidebar, keeps focus inside while it is open, and returns focus to the menu button when it closes.',
            'Dialogs keep keyboard focus inside, make the rest of the page inert, return focus to the control that opened them, and expose role="dialog", aria-modal, and a labelled title.',
            'The active page is marked with aria-current, and page changes update the document title and move focus to the main content.',
            'Form fields have labels, required markers, help text, and error messages linked with aria-describedby and aria-invalid. Errors are announced to screen readers.',
            'Toasts and status messages use live regions so screen readers announce success and error updates without moving focus.',
            'The chat page uses a log region for new messages, and forms and chat support keyboard submission.',
            'Motion respects prefers-reduced-motion: animations and transitions are reduced or turned off when you ask for less motion.',
            'Layouts are responsive for small screens and larger text sizes, touch controls meet 44px targets on touch screens, and text does not rely on color alone. A formal 200% zoom audit across every page has not been completed yet.',
            'Images have alternative text. Many icons are paired with text labels or marked aria-hidden, but some older decorative icons may still be announced by some screen readers.',
            'There is no autoplaying audio or video, no flashing content, and no time limit to finish a form.',
            'The Documentation tab explains every node and includes the privacy statement in plain text.',
          ]}
        />
        <p>
          <strong>Useful shortcuts:</strong> press Tab from the top of a page to reach the skip link. In the
          workflow builder press <kbd>N</kbd> or <kbd>/</kbd> to open the node library, and <kbd>?</kbd> to see
          the shortcut list. Press Escape to close menus and dialogs.
        </p>
      </Sec>

      <Sec id="accessibility-limitations" title="Known limitations">
        <ul className="legal-list">
          <li>
            <strong>Workflow canvas connections.</strong> The visual canvas uses pointer drag actions to draw a
            connection between two steps. You can add steps from the node library with a click or keyboard, edit
            every setting in the inspector, and run workflows from the toolbar. Moving steps or drawing a new
            connection on the canvas without a pointer is not fully supported yet.
          </li>
          <li>
            <strong>Third-party pages and content.</strong> Provider sign-in pages, API consoles, and the GitHub
            Pages host are outside our control. AI-generated text and user-submitted form or chat messages come
            from workflow owners and users and may not be accessible.
          </li>
          <li>
            <strong>Formal audit.</strong> This statement is based on self-assessment. We have not yet completed
            an independent audit with people who use assistive technology, or a full screen-reader audit on
            physical devices and phones.
          </li>
        </ul>
      </Sec>

      <Sec id="accessibility-standards" title="Standards and compatibility">
        <p>
          We use WCAG 2.2 Level AA and WAI-ARIA authoring practices as our target. The app is built to work in
          current versions of Chrome, Edge, Firefox, and Safari, with screen readers such as NVDA, JAWS,
          VoiceOver, and TalkBack, and with operating system settings for reduced motion and larger text. The
          layout is responsive from small phone widths up to large desktops.
        </p>
        <DataTable
          head={['Area', 'Target', 'How we check it']}
          rows={[
            ['Perceivable', 'Text contrast, resize text, alternatives for images', 'Color contrast review, semantic images and labels, responsive checks'],
            ['Operable', 'Keyboard access, focus order, skip link, no traps', 'Manual keyboard pass, modal focus trap, escape handling, automated checks'],
            ['Understandable', 'Clear labels, errors, consistent navigation, page titles', 'Form error messaging with aria-describedby, route titles, plain-language docs'],
            ['Robust', 'Valid semantics, ARIA used only when needed, live regions', 'Source review and static accessibility tests in the self-check'],
          ]}
        />
      </Sec>

      <Sec id="accessibility-assessment" title="Assessment and testing">
        <p>
          This statement was prepared on {EFFECTIVE_DATE}. We reviewed the app with a keyboard-only pass,
          checked heading order and landmarks, reviewed focus styles and color contrast, tested dialogs and
          mobile navigation, checked forms and chat with labels and live regions, and ran automated
          accessibility checks in the test suite. We also check pages in a real browser at phone and desktop
          widths.
        </p>
      </Sec>

      <Sec id="accessibility-feedback" title="Feedback and enforcement">
        <p>
          If you find a barrier, email{' '}
          <a
            className="legal-inline-link"
            href={`mailto:${CONTACT_EMAIL}?subject=Terressamation%20accessibility`}
          >
            {CONTACT_EMAIL}
          </a>{' '}
          with the subject “Terressamation accessibility”. Please include the page address, what you tried to
          do, your device and browser, and the assistive technology you use if any. We aim to reply in a
          reasonable time and will fix confirmed issues as soon as we can. If you are not satisfied with our
          reply, you can use the equality, disability, or accessibility complaint process available where you
          live. The same statement is in <DocLink file="ACCESSIBILITY.md" />.
        </p>
      </Sec>
    </>
  );
}

/* ------------------------------- Licenses ------------------------------- */

function LicensesContent() {
  return (
    <>
      <Sec id="licenses-project" title="Terressamation license">
        <p>
          Terressamation is free and open-source software released under the <strong>MIT License</strong>. The
          copyright line in the LICENSE file is “Terressamation contributors”. You may use, copy, modify, merge,
          publish, distribute, sublicense, and sell copies of the software under the MIT terms, provided you
          keep the copyright notice and permission notice in copies or substantial portions of the software.
        </p>
        <p>
          The MIT License includes a warranty disclaimer and limits liability. Read the full text in the{' '}
          <a
            className="legal-inline-link"
            href={`${REPO_ROOT}/blob/main/LICENSE`}
            target="_blank"
            rel="noopener noreferrer"
          >
            LICENSE file
            <ExternalLink size={13} aria-hidden="true" />
          </a>
          . Nothing on this page changes the license text; if this summary and the license differ, the license
          text controls.
        </p>
      </Sec>

      <Sec id="licenses-content" title="Documentation and content">
        <p>
          The guides in <code>docs/</code> (including the usage guide, node reference, connection guide, privacy
          policy, terms, cookie policy, accessibility statement, and this notice) are part of the project and are
          provided under the same MIT License unless a file says otherwise. Workflows, prompts, and other
          content you create belong to you. Service names and logos mentioned in the docs belong to their
          owners and are used only to identify integrations.
        </p>
      </Sec>

      <Sec id="licenses-runtime" title="Third-party components included in the app">
        <p>
          The browser and server builds include the following open-source packages. Each package keeps its own
          license and copyright notices in its package directory and repository.
        </p>
        <DataTable
          head={['Component', 'Used for', 'License']}
          rows={[
            ['React and React DOM', 'User interface rendering', 'MIT'],
            ['React Router', 'Page routing in the studio', 'MIT'],
            ['Zustand', 'Studio state stores', 'MIT'],
            ['@xyflow/react', 'Workflow canvas and minimap', 'MIT'],
            ['lucide-react', 'Interface icons', 'ISC'],
            ['Express', 'Self-hosted server routes', 'MIT'],
          ]}
        />
        <p>
          The browser bundle and server also include the transitive dependencies of these packages (for example
          scheduler, react-compiler-runtime, router, cookie, set-cookie-parser, @xyflow/system, the d3-* canvas
          modules, and the Express server dependency tree such as body-parser, qs, path-to-regexp, proxy-addr,
          ipaddr.js, send, and serve-static). In the current release every installed production package uses
          MIT, ISC, or BSD-3-Clause, and the fonts use SIL OFL 1.1. The exact resolved versions are in
          package-lock.json, and each package ships its license text under node_modules.
        </p>
      </Sec>

      <Sec id="licenses-fonts" title="Fonts">
        <p>
          The studio bundles these fonts through Fontsource packages. The font files are licensed under the
          SIL Open Font License 1.1, which allows free use, bundling, and redistribution.
        </p>
        <DataTable
          head={['Font', 'Used for', 'License']}
          rows={[
            ['Instrument Sans', 'Body and interface text', 'SIL Open Font License 1.1'],
            ['Instrument Serif', 'Display headings', 'SIL Open Font License 1.1'],
            ['JetBrains Mono', 'Code, expressions, and identifiers', 'SIL Open Font License 1.1'],
          ]}
        />
      </Sec>

      <Sec id="licenses-tools" title="Build and test tools">
        <p>
          These tools help build and test the project. They are not needed to use the hosted browser edition.
        </p>
        <DataTable
          head={['Tool', 'Role', 'License']}
          rows={[
            ['TypeScript', 'Type checking', 'Apache License 2.0'],
            ['Vite and @vitejs/plugin-react', 'Bundling and development server', 'MIT'],
            ['Vitest', 'Automated tests', 'MIT'],
            ['tsx', 'Running TypeScript scripts and server', 'MIT'],
            ['supertest', 'HTTP route tests', 'MIT'],
            ['@types packages', 'TypeScript type definitions', 'MIT'],
          ]}
        />
      </Sec>

      <Sec id="licenses-trademarks" title="Trademarks and no affiliation">
        <p>
          Terressamation is not affiliated with, sponsored by, or endorsed by any third-party service it can
          connect to. Names such as GitHub, Google, Apple, Microsoft, Notion, Slack, Discord, Stripe, Shopify,
          Salesforce, Zoom, Twilio, Telegram, Dropbox, Airtable, Trello, Asana, ClickUp, Linear, Jira, HubSpot,
          Zendesk, Calendly, WhatsApp, and n8n are trademarks of their respective owners. They appear only to
          describe integrations. n8n is a separate product with its own license and terms.
        </p>
      </Sec>

      <Sec id="licenses-full-texts" title="Where to find full license texts">
        <p>
          Full license texts ship in each dependency inside <code>node_modules</code> after you install the
          project, and in each package’s public source repository. The project LICENSE file is in the repository
          root. If you redistribute a build, keep the license notices for the bundled packages and fonts with
          it.
        </p>
        <p>
          License questions or corrections: email{' '}
          <a className="legal-inline-link" href={`mailto:${CONTACT_EMAIL}?subject=Terressamation%20licenses`}>
            {CONTACT_EMAIL}
          </a>{' '}
          with the subject “Terressamation licenses”. See also <DocLink file="LICENSES.md" />.
        </p>
      </Sec>
    </>
  );
}


export function Legal({ kind }: { kind: LegalKind }) {
  const page = LEGAL_PAGES.find((entry) => entry.kind === kind) ?? LEGAL_PAGES[0];
  const PageIcon = page.icon;
  return (
    <AppShell active="legal">
      <div className="page legal-page">
        <header className="page-head legal-head">
          <div className="page-head-copy">
            <p className="eyebrow">
              <PageIcon size={14} aria-hidden="true" />
              Legal and accessibility
            </p>
            <h1 className="display">{page.title}</h1>
            <p className="page-lede">{page.lede}</p>
            <p className="legal-meta">
              <span className="legal-meta-chip">Effective {EFFECTIVE_DATE}</span>
              <span className="legal-meta-chip">Plain-language version</span>
              <a className="legal-meta-link" href={`${REPO_DOCS}/${page.doc}`} target="_blank" rel="noopener noreferrer">
                Read docs/{page.doc}
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            </p>
          </div>
          <div className="page-head-actions">
            <Link to="/" className="btn btn-outline">
              <ArrowLeft size={15} aria-hidden="true" />
              Back to Studio
            </Link>
          </div>
        </header>

        <div className="legal-layout">
          <aside className="legal-side">
            <nav className="legal-nav" aria-label="Legal and accessibility pages">
              <span className="legal-nav-title">Policies</span>
              {LEGAL_PAGES.map((entry) => {
                const NavIcon = entry.icon;
                const current = entry.kind === page.kind;
                return (
                  <Link
                    key={entry.kind}
                    to={entry.to}
                    className={`legal-nav-link${current ? ' is-active' : ''}`}
                    aria-current={current ? 'page' : undefined}
                  >
                    <NavIcon size={16} aria-hidden="true" />
                    <span>{entry.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="card legal-contact">
              <span className="legal-contact-icon" aria-hidden="true">
                <Mail size={18} />
              </span>
              <h2>Questions or requests?</h2>
              <p>
                Email the maintainer with the subject “Terressamation {page.kind}”. We answer policy, privacy,
                and accessibility questions by email.
              </p>
              <a
                className="btn btn-dark btn-sm"
                href={`mailto:${CONTACT_EMAIL}?subject=Terressamation%20${page.kind}`}
              >
                <Mail size={14} aria-hidden="true" />
                {CONTACT_EMAIL}
              </a>
            </div>

            <div className="card legal-related">
              <h2>Helpful links</h2>
              <ul>
                <li>
                  <Link to="/documentation" className="legal-inline-link">
                    <BookOpen size={13} aria-hidden="true" />
                    Documentation tab
                  </Link>
                </li>
                <li>
                  <Link to="/sponsors" className="legal-inline-link">
                    <Heart size={13} aria-hidden="true" />
                    Sponsors
                  </Link>
                </li>
                <li>
                  <a
                    className="legal-inline-link"
                    href={`${REPO_ROOT}/blob/main/SECURITY.md`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ShieldCheck size={13} aria-hidden="true" />
                    Security policy
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>
                </li>
                <li>
                  <a
                    className="legal-inline-link"
                    href={`${REPO_ROOT}/blob/main/LICENSE`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <FileText size={13} aria-hidden="true" />
                    MIT License
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>
                </li>
              </ul>
            </div>
          </aside>

          <div className="legal-main">
            <div className="legal-callout" role="note">
              <Info size={18} aria-hidden="true" />
              <div>
                <strong>Plain-language notice.</strong> These policies explain how this free, open-source
                project works. They are not legal advice, and they do not replace the law where you live. Rights
                that consumer or privacy law gives you and cannot be waived still apply.
              </div>
            </div>

            <article className="card legal-article">
              {page.kind === 'privacy' && <PrivacyContent />}
              {page.kind === 'terms' && <TermsContent />}
              {page.kind === 'cookies' && <CookiesContent />}
              {page.kind === 'accessibility' && <AccessibilityContent />}
              {page.kind === 'licenses' && <LicensesContent />}
            </article>

            <nav className="legal-pager" aria-label="More policies">
              {LEGAL_PAGES.map((entry) => (
                <Link
                  key={entry.kind}
                  to={entry.to}
                  className={`legal-pager-link${entry.kind === page.kind ? ' is-current' : ''}`}
                  aria-current={entry.kind === page.kind ? 'page' : undefined}
                >
                  <span>{entry.label}</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              ))}
            </nav>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
