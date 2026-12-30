import type { PublicStats } from "./api.js";
import type { EM } from "./db.js";

const prague = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague" });

// Match the dashboard's two registers: purchases use receivedOn and tax.gross,
// issued invoices use issuedOn and claim.original (including invoice rounding).
// Only aggregates leave the database. Keep the CZK sum decimal all the way to the browser.
export async function publicStats(em: EM, now: number): Promise<PublicStats> {
  const today = prague.format(now);
  const year = Number(today.slice(0, 4));
  // Prague is on Central European Time at midnight on January 1.
  const start = Date.parse(`${year}-01-01T00:00:00+01:00`);
  const [row] = await em.execute(
    `SELECT (SELECT COUNT(*) FROM account_user WHERE last_login_at BETWEEN ? AND ?) AS users,
            COUNT(*) AS invoices,
            CAST(COALESCE(SUM(CAST(
              COALESCE(JSON_VALUE(result, '$.claim.original'), JSON_VALUE(result, '$.tax.gross'))
              AS DECIMAL(38, 2))), 0.00) AS CHAR) AS totalCzk
       FROM book_record
      WHERE (source LIKE 'invoice/%' OR source LIKE 'purchase/%')
        AND COALESCE(JSON_VALUE(result, '$.receivedOn'), JSON_VALUE(result, '$.issuedOn')) BETWEEN ? AND ?`,
    [start, now, `${year}-01-01`, today],
  );
  return { year, users: Number(row.users), invoices: Number(row.invoices), totalCzk: row.totalCzk };
}

// Share one aggregate query across landing-page visitors, including concurrent requests.
export function createPublicStats() {
  let cached: { day: string; until: number; result: Promise<PublicStats> } | undefined;
  return {
    read(em: EM) {
      const now = Date.now();
      const day = prague.format(now);
      if (cached && cached.day === day && now < cached.until) return cached.result;
      const result = publicStats(em, now).catch((error) => {
        if (cached?.result === result) cached = undefined;
        throw error;
      });
      cached = { day, until: now + 15_000, result };
      return result;
    },
    invalidate() {
      cached = undefined;
    },
  };
}
