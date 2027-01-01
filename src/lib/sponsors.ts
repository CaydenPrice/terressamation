export interface SponsorSlot {
  /** Sponsor or project name shown in the slot. */
  name: string;
  /** One short line about the sponsor. */
  tagline: string;
  /** Link opened when the slot is clicked. */
  url: string;
  /** Optional tier label, such as Gold or Community. */
  tier?: string;
}

/** Number of sponsor slots shown on the Studio home page. */
export const SPONSOR_SLOT_COUNT = 3;

/** Email address shown on the "Contact for sponsorship" button and links. */
export const SPONSOR_CONTACT_EMAIL = 'kidder797@gmail.com';

/** Label for the sponsorship call to action. */
export const SPONSOR_CTA_LABEL = 'Contact for sponsorship';

/** Where the "Contact for sponsorship" button points. */
export const SPONSOR_OFFER_URL = `mailto:${SPONSOR_CONTACT_EMAIL}?subject=Terressamation%20sponsorship`;

/**
 * Filled sponsor slots, in display order. Leave empty to show "Your logo here"
 * placeholders. Add an entry when a sponsor claims a slot, for example:
 * { name: 'Acme', tagline: 'Tools for small teams', url: 'https://acme.example', tier: 'Gold' }
 */
export const SPONSOR_SLOTS: SponsorSlot[] = [];

/** Return exactly SPONSOR_SLOT_COUNT entries, using null for open slots. */
export function sponsorBoard(): (SponsorSlot | null)[] {
  return Array.from({ length: SPONSOR_SLOT_COUNT }, (_, index) => SPONSOR_SLOTS[index] ?? null);
}

/**
 * Return a trimmed http(s) URL, or undefined for anything else (javascript:, data:,
 * malformed links, or links with embedded credentials). Used before rendering sponsor links.
 */
export function safeExternalUrl(url: string | null | undefined): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    if (!parsed.hostname || parsed.username || parsed.password) return undefined;
    return trimmed;
  } catch {
    return undefined;
  }
}
