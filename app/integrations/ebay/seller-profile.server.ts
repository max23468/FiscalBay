import { z } from "zod";

import { UpstreamError, upstreamJson } from "../http.server";
import {
  applicationToken,
  ebayApiUrl,
  ebayScope,
  type EbayAccess,
  type EbayConfiguration,
} from "./environment.server";
import { qualifiedEbayUrl, qualifiedImageUrl, type StoreProfile } from "./trading.server";

/**
 * Profilo pubblico del venditore dalle API moderne (D350): negozio dalla Stores API, sintesi del
 * feedback dalla Feedback API con il solo token dell'applicazione, livello del venditore dal
 * profilo degli standard della Analytics API. Nessuna chiamata di scrittura: `sell.stores` serve
 * soltanto a leggere il logo.
 */

const storePath = "/sell/stores/v1/store";

const storeSchema = z.looseObject({
  name: z.string().nullish(),
  url: z.string().nullish(),
  logo: z.looseObject({ url: z.string().nullish() }).nullish(),
});

/** Nome, logo e indirizzo del negozio eBay; profilo vuoto per chi non ha un negozio. */
export async function readStore(access: EbayAccess): Promise<StoreProfile> {
  const url = ebayApiUrl(access.configuration, storePath, storePath);
  let store: z.infer<typeof storeSchema>;
  try {
    store = await upstreamJson(access.fetcher, url.href, storeSchema, {
      headers: { authorization: `Bearer ${access.accessToken}` },
    });
  } catch (error) {
    // eBay rifiuta la lettura a chi non ha un abbonamento al negozio (225002).
    if (error instanceof UpstreamError && error.failure === "rejected")
      return { name: null, logoUrl: null, url: null };
    throw error;
  }
  const name = store.name?.trim();
  return {
    name: name && name.length <= 200 ? name : null,
    logoUrl: store.logo?.url ? qualifiedImageUrl(store.logo.url) : null,
    url: store.url ? qualifiedEbayUrl(store.url) : null,
  };
}

export type SellerLevel = "top_rated" | "above_standard" | "below_standard";

const levels: Record<string, SellerLevel> = {
  TOP_RATED: "top_rated",
  ABOVE_STANDARD: "above_standard",
  BELOW_STANDARD: "below_standard",
};

const standardsPath = "/sell/analytics/v1/seller_standards_profile";

const standardsSchema = z.looseObject({
  standardsProfiles: z
    .array(
      z.looseObject({
        defaultProgram: z.boolean().nullish(),
        standardsLevel: z.string().nullish(),
        cycle: z.looseObject({ cycleType: z.string().nullish() }).nullish(),
      }),
    )
    .nullish(),
});

/**
 * Livello del venditore nel programma predefinito, nel ciclo di valutazione corrente; null se eBay
 * non lo valuta ancora.
 */
export async function readSellerLevel(access: EbayAccess): Promise<SellerLevel | null> {
  const url = ebayApiUrl(access.configuration, standardsPath, standardsPath);
  const data = await upstreamJson(access.fetcher, url.href, standardsSchema, {
    headers: { authorization: `Bearer ${access.accessToken}` },
  });
  const current = (data.standardsProfiles ?? []).filter(
    (profile) => profile.cycle?.cycleType === "CURRENT",
  );
  const profile = current.find((item) => item.defaultProgram) ?? current[0];
  return levels[profile?.standardsLevel ?? ""] ?? null;
}

const feedbackPath = "/commerce/feedback/v1/feedback_rating_summary";

const metricsSchema = z.looseObject({
  feedbackRatingSummary: z
    .array(
      z.looseObject({
        ratingType: z.string().nullish(),
        ratingSummaryByRatingType: z
          .array(
            z.looseObject({
              userRoleType: z.string().nullish(),
              period: z
                .looseObject({ unit: z.string().nullish(), value: z.number().nullish() })
                .nullish(),
              feedbackMetrics: z
                .array(z.looseObject({ metricName: z.string(), metricValue: z.number() }))
                .nullish(),
              feedbackRatingValueDistribution: z
                .array(z.looseObject({ value: z.string(), count: z.number() }))
                .nullish(),
            }),
          )
          .nullish(),
      }),
    )
    .nullish(),
});

export type FeedbackSummary = { positivePercent: number | null; ratings: number | null };

/** Valutazioni ricevute negli ultimi dodici mesi: la finestra della percentuale mostrata da eBay. */
const feedbackLookbackDays = 365;

/**
 * Percentuale positiva (neutri esclusi) e numero di valutazioni ricevute come venditore negli
 * ultimi dodici mesi. Bastano lo username e il token dell'applicazione: vale anche per i negozi
 * senza il nuovo consenso. eBay può restituire più finestre (7, 30, 180 e 365 giorni): vale quella
 * dei dodici mesi. Senza metriche aggregate i valori si ricavano dalla distribuzione di positivi,
 * neutri e negativi. Null se la risposta non porta né l'una né l'altra: i valori precedenti
 * restano.
 */
export async function readFeedbackSummary(
  configuration: EbayConfiguration,
  fetcher: typeof fetch,
  username: string,
): Promise<FeedbackSummary | null> {
  const token = await applicationToken(
    configuration,
    fetcher,
    {},
    ebayScope("commerce.feedback.readonly"),
  );
  const url = ebayApiUrl(configuration, feedbackPath, feedbackPath);
  url.searchParams.set("user_id", username);
  url.searchParams.set(
    "filter",
    `ratingType:OVERALL_EXPERIENCE,lookbackPeriodInDays:${feedbackLookbackDays}`,
  );
  const data = await upstreamJson(fetcher, url.href, metricsSchema, {
    headers: { authorization: `Bearer ${token}` },
  });
  const sellers = (data.feedbackRatingSummary ?? [])
    .flatMap((summary) => summary.ratingSummaryByRatingType ?? [])
    .filter((summary) => summary.userRoleType === "SELLER");
  const seller =
    sellers.find(
      ({ period }) => period?.value === feedbackLookbackDays && (period.unit ?? "DAY") === "DAY",
    ) ?? (sellers.length === 1 && !sellers[0]!.period ? sellers[0] : undefined);
  const metric = (name: string) =>
    seller?.feedbackMetrics?.find((item) => item.metricName === name)?.metricValue;
  const counts = new Map(
    (seller?.feedbackRatingValueDistribution ?? []).map(({ value, count }) => [value, count]),
  );
  const [positive, neutral, negative] = ["POSITIVE", "NEUTRAL", "NEGATIVE"].map((value) =>
    counts.get(value),
  );
  const judged = positive !== undefined && negative !== undefined ? positive + negative : 0;
  const percent =
    metric("POSITIVE_PERCENT_EXCLUDING_NEUTRAL_FEEDBACK")
    ?? (judged > 0 ? Math.round((positive! / judged) * 1000) / 10 : undefined);
  const count =
    metric("COUNT")
    ?? (positive !== undefined && neutral !== undefined && negative !== undefined
      ? positive + neutral + negative
      : undefined);
  const summary = {
    positivePercent:
      percent !== undefined && Number.isFinite(percent) && percent >= 0 && percent <= 100
        ? percent
        : null,
    ratings: count !== undefined && Number.isSafeInteger(count) && count >= 0 ? count : null,
  };
  return summary.positivePercent === null && summary.ratings === null ? null : summary;
}
