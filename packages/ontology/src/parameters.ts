/** Research snapshot and annual declaration year. Document dates can cross these boundaries. */
export const profile = {
  id: "cz.domestic.b2b.2026",
  from: "2026-01-01",
  through: "2026-12-31",
  currency: "CZK",
  regime:
    "Czech businesses, ordinary domestic sales and bank receipts. Advance requests only in the book. Calendar year, no cross-border transactions.",
} as const;

/** Technical bounds of this release. These are not statutory limits. */
export const limits = { text: 160, periods: 366 } as const;
