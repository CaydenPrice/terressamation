import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  FileText,
  Heart,
  HeartHandshake,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import {
  SPONSOR_CONTACT_EMAIL,
  SPONSOR_CTA_LABEL,
  SPONSOR_OFFER_URL,
  SPONSOR_SLOT_COUNT,
  safeExternalUrl,
  sponsorBoard,
  type SponsorSlot,
} from '../lib/sponsors';

interface SupportTier {
  id: string;
  name: string;
  amount: string;
  cadence: string;
  summary: string;
  perks: string[];
  featured?: boolean;
}

const TIERS: SupportTier[] = [
  {
    id: 'supporter',
    name: 'Supporter',
    amount: '$5–$25',
    cadence: 'one-time or monthly',
    summary: 'For people who want to keep free automation free.',
    perks: [
      'Your name listed on this page (or give anonymously).',
      'A thank-you note in the next release notes when you agree.',
      'The good feeling of keeping tools open to everyone.',
    ],
  },
  {
    id: 'builder',
    name: 'Builder',
    amount: '$25–$100',
    cadence: 'per month',
    summary: 'For small teams and indie makers who use Terressamation often.',
    perks: [
      'Your name, logo, and link on this page.',
      'Your logo and link in the Studio sponsor section.',
      'Tier label shown with your listing.',
    ],
    featured: true,
  },
  {
    id: 'partner',
    name: 'Partner',
    amount: 'Custom',
    cadence: 'talk to us by email',
    summary: 'For companies that want to support the project and reach builders.',
    perks: [
      'Everything in Builder.',
      'A short note about your product under your listing.',
      'A direct email contact for project updates.',
    ],
  },
];

const SUPPORTED: { title: string; copy: string }[] = [
  {
    title: 'Bug fixes and updates',
    copy: 'Dependency updates, browser changes, and fixes that keep the studio working.',
  },
  {
    title: 'Security reviews and tests',
    copy: 'Time spent checking the site, the workflow engine, and the server edition against attacks.',
  },
  {
    title: 'Documentation and accessibility',
    copy: 'Node guides, setup docs, keyboard support, and fixes that make the site easier to use for everyone.',
  },
  {
    title: 'Free, quiet software',
    copy: 'Keeping the browser edition free of accounts, ads, trackers, and paid tiers.',
  },
];

const NOT_BOUGHT: string[] = [
  'Changes to the privacy or security promises. Your work stays yours.',
  'Access to user data. There is none to sell, and no analytics or telemetry.',
  'Removal of the MIT license or limits on the open-source code.',
  'Removal of features from people who do not pay.',
];

const FAQS: { question: string; answer: string }[] = [
  {
    question: 'Is Terressamation still free?',
    answer:
      'Yes. Terressamation is free and open source under the MIT license. Every feature in the repository is available to everyone without paying. Sponsorship is optional.',
  },
  {
    question: 'Do sponsors see my workflows, keys, or API keys?',
    answer:
      'No. Sponsors get no access to your work. The site has no analytics or telemetry, and in the browser edition your workflows, keys, and replies stay in your browser. In the server edition your data stays on your own server.',
  },
  {
    question: 'Can I sponsor anonymously?',
    answer:
      'Yes. Say so in your email and you can support the project without your name or logo being shown on the site.',
  },
  {
    question: 'Can I stop sponsoring at any time?',
    answer:
      'Yes. Send an email and you can stop or change your support whenever you like. You can also ask to have your name and logo removed from the page.',
  },
  {
    question: 'Where else does sponsorship show up?',
    answer:
      'Sponsor listings appear here and in the sponsor section on the Studio page. The README and .github/FUNDING.yml point to the same contact email for sponsorship.',
  },
  {
    question: 'I found a security problem. Should I email the sponsorship address?',
    answer:
      'No. For security issues, use the private reporting steps in SECURITY.md in the repository. The sponsorship email is only for sponsorship questions.',
  },
];

function slotNumber(index: number): string {
  return String(index + 1).padStart(2, '0');
}

function SponsorBoardCard({ sponsor, index }: { sponsor: SponsorSlot | null; index: number }) {
  const number = slotNumber(index);

  if (!sponsor) {
    return (
      <li>
        <div className="sponsors-slot sponsors-slot--open">
          <span className="sponsors-slot-mark" aria-hidden="true">
            {number}
          </span>
          <span className="sponsors-slot-copy">
            <span className="sponsors-slot-kicker">Sponsor slot {number}</span>
            <strong className="sponsors-slot-name">Your logo here</strong>
            <span className="sponsors-slot-sub">Open for a project, team, or company.</span>
          </span>
          <span className="sponsors-slot-state">Open</span>
        </div>
      </li>
    );
  }

  const safeUrl = safeExternalUrl(sponsor.url);
  const body = (
    <>
      <span className="sponsors-slot-mark sponsors-slot-mark--filled" aria-hidden="true">
        {sponsor.name.slice(0, 2).toUpperCase()}
      </span>
      <span className="sponsors-slot-copy">
        <span className="sponsors-slot-kicker">
          {sponsor.tier ? `Sponsor · ${sponsor.tier}` : `Sponsor ${number}`}
        </span>
        <strong className="sponsors-slot-name">{sponsor.name}</strong>
        <span className="sponsors-slot-sub">{sponsor.tagline}</span>
      </span>
      {safeUrl ? (
        <ArrowUpRight size={17} className="sponsors-slot-arrow" aria-hidden="true" />
      ) : null}
    </>
  );

  return (
    <li>
      {safeUrl ? (
        <a
          className="sponsors-slot sponsors-slot--filled"
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${sponsor.name}${sponsor.tier ? `, ${sponsor.tier} sponsor` : ''} (opens in a new tab)`}
        >
          {body}
        </a>
      ) : (
        <div className="sponsors-slot sponsors-slot--filled">{body}</div>
      )}
    </li>
  );
}

export function Sponsors() {
  const slots = sponsorBoard();
  const filled = slots.filter((slot): slot is SponsorSlot => slot !== null);
  const open = SPONSOR_SLOT_COUNT - filled.length;

  return (
    <AppShell active="sponsors">
      <div className="page sponsors-page">
        <header className="page-head sponsors-hero">
          <div className="page-head-copy">
            <p className="eyebrow">
              <HeartHandshake size={14} aria-hidden="true" />
              Sponsors
            </p>
            <h1 className="display">
              Keep free automation <em className="hl">free.</em>
            </h1>
            <p className="page-lede">
              Terressamation is free and open source under the MIT license. There is no paywall, no ad
              network, and no selling of user data. Sponsors pay for the time it takes to keep it that way:
              maintenance, security reviews, docs, and accessibility work.
            </p>
            <div className="sponsors-hero-actions">
              <a className="btn btn-primary btn-lg" href={SPONSOR_OFFER_URL}>
                <Mail size={18} aria-hidden="true" />
                {SPONSOR_CTA_LABEL}
                <ArrowUpRight size={16} aria-hidden="true" />
              </a>
              <Link to="/documentation" className="btn btn-outline btn-lg">
                Read the documentation
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
            <ul className="sponsors-promise-chips" aria-label="Sponsorship promises">
              <li>
                <Heart size={13} aria-hidden="true" />
                Optional support
              </li>
              <li>
                <Lock size={13} aria-hidden="true" />
                No access to your data
              </li>
              <li>
                <ShieldCheck size={13} aria-hidden="true" />
                No ads or trackers added
              </li>
              <li>
                <Sparkles size={13} aria-hidden="true" />
                MIT licensed forever
              </li>
            </ul>
          </div>

          <aside className="card sponsors-hero-card" aria-labelledby="sponsors-hero-card-title">
            <span className="sponsors-hero-mark" aria-hidden="true">
              <HeartHandshake size={20} />
            </span>
            <h2 id="sponsors-hero-card-title">What your support pays for</h2>
            <ul className="sponsors-hero-list">
              <li>
                <Check size={15} strokeWidth={2.8} aria-hidden="true" />
                Bug fixes and dependency updates
              </li>
              <li>
                <Check size={15} strokeWidth={2.8} aria-hidden="true" />
                Security reviews and attack tests
              </li>
              <li>
                <Check size={15} strokeWidth={2.8} aria-hidden="true" />
                Documentation, node guides, and accessibility
              </li>
              <li>
                <Check size={15} strokeWidth={2.8} aria-hidden="true" />
                A browser edition with no accounts, ads, or trackers
              </li>
            </ul>
            <p className="sponsors-hero-foot">
              Sponsors never buy changes to privacy or security. Those promises are not for sale.
            </p>
          </aside>
        </header>

        <section className="sponsors-section" aria-labelledby="sponsors-board-title">
          <div className="section-row">
            <div className="section-heading">
              <h2 className="section-title" id="sponsors-board-title">
                <Heart size={17} aria-hidden="true" />
                Sponsor board
              </h2>
              <span className="count-badge">
                {filled.length} of {SPONSOR_SLOT_COUNT} filled
              </span>
            </div>
            <p className="sponsors-section-note">
              {open === SPONSOR_SLOT_COUNT
                ? 'All sponsor slots are open right now.'
                : open > 0
                  ? `${open} sponsor slot${open === 1 ? '' : 's'} still open.`
                  : 'Thank you to every sponsor below.'}
            </p>
          </div>
          <ul className="sponsors-board-grid">
            {slots.map((sponsor, index) => (
              <SponsorBoardCard key={sponsor ? sponsor.name : `open-${slotNumber(index)}`} sponsor={sponsor} index={index} />
            ))}
          </ul>
          <p className="sponsors-board-note">
            Sponsor names, logos, and links appear here and in the sponsor section on the Studio page once a
            sponsorship is confirmed.
          </p>
        </section>

        <section className="sponsors-section" aria-labelledby="sponsors-tiers-title">
          <div className="section-row">
            <div className="section-heading">
              <h2 className="section-title" id="sponsors-tiers-title">
                <Sparkles size={17} aria-hidden="true" />
                Ways to support
              </h2>
            </div>
            <p className="sponsors-section-note">Suggested amounts. No payment is taken on this site.</p>
          </div>
          <div className="sponsors-tier-grid">
            {TIERS.map((tier) => (
              <article
                key={tier.id}
                className={`card sponsors-tier${tier.featured ? ' sponsors-tier--featured' : ''}`}
                aria-labelledby={`sponsors-tier-${tier.id}`}
              >
                <div className="sponsors-tier-head">
                  <h3 id={`sponsors-tier-${tier.id}`}>{tier.name}</h3>
                  {tier.featured ? <span className="sponsors-tier-badge">Popular</span> : null}
                </div>
                <p className="sponsors-tier-amount">
                  <strong>{tier.amount}</strong>
                  <span>{tier.cadence}</span>
                </p>
                <p className="sponsors-tier-summary">{tier.summary}</p>
                <ul className="sponsors-tier-perks">
                  {tier.perks.map((perk) => (
                    <li key={perk}>
                      <Check size={15} strokeWidth={2.8} aria-hidden="true" />
                      <span>{perk}</span>
                    </li>
                  ))}
                </ul>
                <a
                  className={`btn ${tier.featured ? 'btn-primary' : 'btn-outline'} sponsors-tier-cta`}
                  href={SPONSOR_OFFER_URL}
                  aria-label={`Email about the ${tier.name} sponsorship level`}
                >
                  <Mail size={15} aria-hidden="true" />
                  Email about {tier.name}
                </a>
              </article>
            ))}
          </div>
          <p className="sponsors-fineprint">
            Amounts are suggestions to make a starting point easy. Pay what works for you. There is no
            checkout on this website, and no card details are collected here.
          </p>
        </section>

        <section className="sponsors-section" aria-labelledby="sponsors-how-title">
          <div className="section-row">
            <div className="section-heading">
              <h2 className="section-title" id="sponsors-how-title">
                <Mail size={17} aria-hidden="true" />
                How sponsorship works
              </h2>
            </div>
          </div>
          <ol className="sponsors-steps">
            <li className="card sponsors-step">
              <span className="sponsors-step-num" aria-hidden="true">
                1
              </span>
              <div>
                <h3>Send an email</h3>
                <p>
                  Write to{' '}
                  <a href={SPONSOR_OFFER_URL} className="sponsors-inline-link">
                    {SPONSOR_CONTACT_EMAIL}
                  </a>{' '}
                  with the subject &ldquo;Terressamation sponsorship&rdquo;.
                </p>
              </div>
            </li>
            <li className="card sponsors-step">
              <span className="sponsors-step-num" aria-hidden="true">
                2
              </span>
              <div>
                <h3>Share your details</h3>
                <p>
                  Tell me your name or company, the tier you want, the link to show, and whether you want a
                  logo or an anonymous listing.
                </p>
              </div>
            </li>
            <li className="card sponsors-step">
              <span className="sponsors-step-num" aria-hidden="true">
                3
              </span>
              <div>
                <h3>Get a reply and get listed</h3>
                <p>
                  You get a reply with the details and ways to pay. Once the arrangement is confirmed, your
                  name and logo are added. You can stop or ask to be removed at any time.
                </p>
              </div>
            </li>
          </ol>

          <div className="sponsors-two-col">
            <article className="card sponsors-list-card" aria-labelledby="sponsors-supported-title">
              <h3 id="sponsors-supported-title">
                <Check size={17} strokeWidth={2.8} aria-hidden="true" />
                What sponsorship supports
              </h3>
              <ul className="sponsors-bullet-list sponsors-bullet-list--good">
                {SUPPORTED.map((item) => (
                  <li key={item.title}>
                    <Check size={15} strokeWidth={2.8} aria-hidden="true" />
                    <span>
                      <strong>{item.title}.</strong> {item.copy}
                    </span>
                  </li>
                ))}
              </ul>
            </article>
            <article className="card sponsors-list-card" aria-labelledby="sponsors-not-bought-title">
              <h3 id="sponsors-not-bought-title">
                <X size={17} strokeWidth={2.8} aria-hidden="true" />
                What sponsorship does not buy
              </h3>
              <ul className="sponsors-bullet-list sponsors-bullet-list--no">
                {NOT_BOUGHT.map((item) => (
                  <li key={item}>
                    <X size={15} strokeWidth={2.8} aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </article>
          </div>
        </section>

        <section className="sponsors-section" aria-labelledby="sponsors-faq-title">
          <div className="section-row">
            <div className="section-heading">
              <h2 className="section-title" id="sponsors-faq-title">
                <FileText size={17} aria-hidden="true" />
                Sponsorship questions
              </h2>
            </div>
          </div>
          <div className="sponsors-faq">
            {FAQS.map((item) => (
              <details className="card sponsors-faq-item" key={item.question}>
                <summary>{item.question}</summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="sponsors-cta" aria-labelledby="sponsors-cta-title">
          <div className="sponsors-cta-copy">
            <p className="section-eyebrow">Ready to help?</p>
            <h2 id="sponsors-cta-title">Keep Terressamation free for everyone.</h2>
            <p>
              Send a short email and I will reply with the details. No form, no account, and no payment is
              taken on this website.
            </p>
          </div>
          <div className="sponsors-cta-actions">
            <a className="btn btn-primary btn-lg" href={SPONSOR_OFFER_URL}>
              <Mail size={18} aria-hidden="true" />
              {SPONSOR_CTA_LABEL}
              <ArrowUpRight size={16} aria-hidden="true" />
            </a>
            <a className="sponsors-cta-mail" href={SPONSOR_OFFER_URL}>
              {SPONSOR_CONTACT_EMAIL}
            </a>
            <Link to="/" className="sponsors-cta-link">
              Back to Studio
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </section>

        <p className="sponsors-footer-note">
          Sponsorship questions only. For security reports, follow <code>SECURITY.md</code> in the
          repository. For privacy details, read the <Link to="/privacy">Privacy Policy</Link>.
        </p>
      </div>
    </AppShell>
  );
}
