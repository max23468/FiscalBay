import { guidePaths, guidesPath, isDemoPath } from "../app-links";
import { canonicalPath } from "../i18n";

const sources = ["home", "guide", "demo"] as const;
export type SignupOpeningSource = (typeof sources)[number];
export const signupOpeningDays = 30;

/** Pagina immediatamente precedente al modulo. Il Referer completo non viene conservato. */
export function signupOpeningSource(request: Request): SignupOpeningSource | null {
  const from = URL.parse(request.headers.get("referer") ?? "");
  if (!from || from.origin !== new URL(request.url).origin) return null;
  const path = canonicalPath(from.pathname);
  if (path === "/") return "home";
  if (path === guidesPath || (guidePaths as readonly string[]).includes(path)) return "guide";
  if (isDemoPath(from.pathname)) return "demo";
  return null;
}

export async function recordSignupOpening(db: D1Database, source: string, now = new Date()) {
  if (!(sources as readonly string[]).includes(source)) return;
  await db
    .prepare(
      `INSERT INTO signup_openings (day, source, count) VALUES (date(?), ?, 1)
       ON CONFLICT (day, source) DO UPDATE SET count = count + 1`,
    )
    .bind(now.toISOString(), source)
    .run();
}

export async function signupOpenings(db: D1Database, days: number, now: string) {
  const window = Math.min(days, signupOpeningDays);
  const { results } = await db
    .prepare(
      `SELECT source, SUM(count) AS count FROM signup_openings
       WHERE day BETWEEN date(?1, ?2) AND date(?1)
       GROUP BY source`,
    )
    .bind(now, `-${window - 1} days`)
    .all<{ source: SignupOpeningSource; count: number }>();
  return {
    days: window,
    counts: sources.map((source) => ({
      source,
      count: results.find((row) => row.source === source)?.count ?? 0,
    })),
  };
}
