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

/** Where the "Become a sponsor" button points. Change this to your own page. */
export const SPONSOR_OFFER_URL = 'https://github.com/sponsors/CaydenPrice';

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
