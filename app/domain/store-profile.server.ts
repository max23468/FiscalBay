import { grants } from "../integrations/ebay/environment.server";
import {
  readFeedbackSummary,
  readSellerLevel,
  readStore,
  type FeedbackSummary,
  type SellerLevel,
} from "../integrations/ebay/seller-profile.server";
import {
  readSellerStanding,
  readStoreProfile,
  type StoreProfile,
} from "../integrations/ebay/trading.server";
import { UpstreamError } from "../integrations/http.server";
import { dayMilliseconds } from "../time";
import {
  limitKey,
  rateLimitWait,
  recordRateLimit,
  sourcesOf,
  type Context,
} from "./order-acquisition-context.server";

/** Profilo e feedback cambiano di rado: una lettura a settimana li tiene aggiornati. */
export const storeProfileRefreshMilliseconds = 7 * dayMilliseconds;

/**
 * Lettura accessoria del profilo: null se la sua quota è sospesa o la lettura non riesce. Il limite
 * di una chiamata Trading sospende soltanto quella chiamata.
 */
async function profileCall<T>(ctx: Context, call: string, read: () => Promise<T>) {
  const now = new Date(ctx.at);
  const key = limitKey(ctx.access.configuration.apiOrigin, call);
  if ((await rateLimitWait(ctx.db, key, now)) > 0) return null;
  try {
    return await read();
  } catch (error) {
    if (error instanceof UpstreamError && error.details.limit !== undefined)
      await recordRateLimit(ctx.db, key, error, now);
    return null;
  }
}

/** Livello del venditore da Trading: soltanto Top Rated, gli altri livelli non si distinguono. */
async function tradingLevel(ctx: Context): Promise<SellerLevel | null | undefined> {
  const standing = await profileCall(ctx, "GetUser", () => readSellerStanding(ctx.access));
  return standing === null ? undefined : standing.topRated ? "top_rated" : null;
}

/**
 * Rilegge il profilo pubblico del negozio eBay quando l'ultima lettura è più vecchia di una
 * settimana (D350). Con il nuovo consenso nome, logo e indirizzo vengono dalla Stores API e il
 * livello del venditore dalla Analytics API; senza, da Trading fino allo spegnimento. Percentuale
 * positiva e valutazioni degli ultimi dodici mesi vengono dalla Feedback API per ogni negozio. È un
 * dato accessorio: una lettura non riuscita lascia i valori precedenti e la settimana successiva li
 * rilegge. Le poche chiamate settimanali non scalano il budget delle passate sugli ordini.
 */
export async function refreshStoreProfile(ctx: Context): Promise<void> {
  const store = await ctx.db
    .prepare(
      `SELECT display_name FROM ebay_stores
        WHERE id = ? AND (store_profile_read_at IS NULL OR store_profile_read_at <= ?)`,
    )
    .bind(ctx.storeId, new Date(Date.parse(ctx.at) - storeProfileRefreshMilliseconds).toISOString())
    .first<{ display_name: string | null }>();
  if (!store) return;
  const sources = sourcesOf(ctx);
  const modernStore = grants(ctx.access, "sell.stores");
  const modernLevel = grants(ctx.access, "sell.analytics.readonly");
  const [profile, level, feedback] = await Promise.all([
    modernStore
      ? profileCall(ctx, "store", () => readStore(ctx.access))
      : sources.trading
        ? profileCall(ctx, "GetStore", () => readStoreProfile(ctx.access))
        : Promise.resolve<StoreProfile | null>(null),
    modernLevel
      ? profileCall(ctx, "seller_standards_profile", () => readSellerLevel(ctx.access)).then(
          (value) => (value === null ? undefined : value),
        )
      : sources.trading
        ? tradingLevel(ctx)
        : Promise.resolve(undefined),
    store.display_name
      ? profileCall(ctx, "feedback_rating_summary", () =>
          readFeedbackSummary(ctx.access.configuration, ctx.access.fetcher, store.display_name!),
        )
      : Promise.resolve<FeedbackSummary | null>(null),
  ]);
  if (!profile && level === undefined && !feedback) return;
  const statements = [
    ctx.db
      .prepare(
        "UPDATE ebay_stores SET store_profile_read_at = ? WHERE id = ? AND disconnected_at IS NULL",
      )
      .bind(ctx.at, ctx.storeId),
  ];
  if (profile)
    statements.push(
      ctx.db
        .prepare(
          `UPDATE ebay_stores SET store_name = ?, store_logo_url = ?, store_url = ?
            WHERE id = ? AND disconnected_at IS NULL`,
        )
        .bind(profile.name, profile.logoUrl, profile.url, ctx.storeId),
    );
  if (level !== undefined)
    statements.push(
      ctx.db
        .prepare("UPDATE ebay_stores SET seller_level = ? WHERE id = ? AND disconnected_at IS NULL")
        .bind(level, ctx.storeId),
    );
  if (feedback)
    statements.push(
      ctx.db
        .prepare(
          `UPDATE ebay_stores SET feedback_positive_percent = ?, feedback_count = ?
            WHERE id = ? AND disconnected_at IS NULL`,
        )
        .bind(feedback.positivePercent, feedback.ratings, ctx.storeId),
    );
  await ctx.db.batch(statements);
}
