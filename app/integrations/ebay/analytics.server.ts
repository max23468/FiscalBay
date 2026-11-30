import { z } from "zod";

import type { EbayEnvironment } from "../../view-models";
import { applicationToken, ebayConfiguration, type EbayAccess } from "./environment.server";
import { graphqlRequest } from "./graphql.server";

/**
 * Quote e soglie di trasferimento dei dati dell'applicazione dalla App Insights API (D348), con il
 * token dell'applicazione: nessun token di un venditore e nessuna chiamata per conto dei negozi.
 * Ogni lettura ha un'attesa propria, più breve di quella delle letture.
 */

const timeoutMs = 8_000;

const windowSchema = z.object({
  count: z.number().int().nonnegative().optional(),
  limit: z.number().int().nonnegative(),
  remaining: z.number().int().optional(),
  resetAt: z.string().max(64).optional(),
  timeWindow: z.number().int().positive(),
});

const rateLimitsQuery = `query ApplicationRateLimits {
  applicationApiRateLimits {
    apiRateLimits {
      apiContext
      apiName
      rateLimitTarget
      rates { timeWindow resetAt ... on RateLimitWindowByCount { count limit remaining } }
    }
  }
}`;

const rateLimitsSchema = z.object({
  applicationApiRateLimits: z
    .object({
      apiRateLimits: z
        .array(
          z.object({
            apiContext: z.string().max(64),
            apiName: z.string().max(128),
            rateLimitTarget: z.string().max(200),
            rates: z.array(z.unknown()).max(10),
          }),
        )
        .max(1000),
    })
    .nullish(),
});

export type ApiRate = {
  limit: number;
  /** Chiamate fatte nella finestra corrente. */
  used: number;
  /**
   * Quota consumata nella finestra: con una quota condivisa fra più chiamate, come quella di
   * Trading, il residuo è comune e il consumo supera le chiamate della singola voce.
   */
  consumed: number;
  remaining: number;
  /** Azzeramento della finestra; null se eBay non lo indica. */
  resetAt: string | null;
  /** Durata della finestra, in secondi: 86400 per la quota giornaliera. */
  windowSeconds: number;
};

export type ApiQuota = {
  environment: EbayEnvironment;
  api: string;
  resource: string;
  rates: ApiRate[];
};

function rate(value: z.infer<typeof windowSchema>): ApiRate {
  const used = value.count ?? Math.max(0, value.limit - (value.remaining ?? value.limit));
  const reset = value.resetAt && !Number.isNaN(Date.parse(value.resetAt)) ? value.resetAt : null;
  return {
    limit: value.limit,
    used,
    consumed: Math.max(used, value.limit - (value.remaining ?? value.limit)),
    remaining: value.remaining ?? Math.max(0, value.limit - used),
    resetAt: reset ? new Date(reset).toISOString() : null,
    windowSeconds: value.timeWindow,
  };
}

function apiLabel(context: string, name: string) {
  if (context.toLowerCase() === "tradingapi") return "Trading";
  if (context.toLowerCase() === "sell" && name.toLowerCase() === "fulfillment")
    return "Fulfillment";
  return `${context}.${name}`;
}

/** Accesso dell'applicazione all'ambiente, per le letture GraphQL senza un negozio. */
async function applicationAccess(
  env: Env,
  environment: EbayEnvironment,
  fetcher: typeof fetch,
): Promise<EbayAccess> {
  const configuration = ebayConfiguration(env, environment);
  const accessToken = await applicationToken(configuration, fetcher, { timeoutMs });
  return { fetcher, configuration, accessToken };
}

/**
 * Quote dell'ambiente indicato, una riga per API e chiamata. Le finestre senza un conteggio non
 * sono quote di chiamate e restano fuori.
 */
export async function readApiQuotas(
  env: Env,
  environment: EbayEnvironment,
  fetcher: typeof fetch,
): Promise<ApiQuota[]> {
  const access = await applicationAccess(env, environment, fetcher);
  const data = await graphqlRequest(
    access,
    "ApplicationRateLimits",
    rateLimitsQuery,
    {},
    rateLimitsSchema,
  );
  return (data.applicationApiRateLimits?.apiRateLimits ?? []).map((limit) => ({
    environment,
    api: apiLabel(limit.apiContext, limit.apiName),
    resource: limit.rateLimitTarget,
    rates: limit.rates.flatMap((value) => {
      const parsed = windowSchema.safeParse(value);
      return parsed.success ? [rate(parsed.data)] : [];
    }),
  }));
}

const thresholdsQuery = `query BulkDataThresholds {
  bulkDataTransferThresholds {
    thresholds {
      region
      policyFramework
      policyVersion
      window { aggregationWindowStartsAt aggregationWindowEndsAt }
      metrics { dataCategory thresholdStatus thresholdPercentage thresholdLimit currentCount }
    }
  }
}`;

const thresholdsSchema = z.object({
  bulkDataTransferThresholds: z
    .object({
      thresholds: z
        .array(
          z.object({
            region: z.string().min(1).max(16),
            policyFramework: z.string().min(1).max(64),
            policyVersion: z.string().max(32).nullish(),
            window: z.object({
              aggregationWindowStartsAt: z.iso.datetime(),
              aggregationWindowEndsAt: z.iso.datetime(),
            }),
            metrics: z
              .array(
                z.object({
                  dataCategory: z.string().min(1).max(128),
                  thresholdStatus: z.string(),
                  thresholdPercentage: z.number().nonnegative(),
                  thresholdLimit: z.number().int().nonnegative(),
                  currentCount: z.number().int().nonnegative(),
                }),
              )
              .max(50),
          }),
        )
        .max(50),
    })
    .nullish(),
});

/** Soglia vicina o raggiunta, nella forma della notifica `BULK_DATA_TRANSFER_THRESHOLD`. */
export type BulkDataReading = {
  policyFramework: string;
  policyVersion?: string;
  region: string;
  window: { aggregationWindowStart: string; aggregationWindowEnd: string };
  metricData: Array<{
    metricDataType: string;
    thresholdStatus: "WARNING" | "REACHED";
    thresholdPercentage: number;
    thresholdLimit: number;
    currentCount: number;
  }>;
};

/**
 * Soglie della Bulk Data Transfer Policy dell'ambiente con almeno una categoria vicina o oltre il
 * limite; le categorie nella norma restano fuori, come nelle notifiche di eBay.
 */
export async function readBulkDataThresholds(
  env: Env,
  environment: EbayEnvironment,
  fetcher: typeof fetch,
): Promise<BulkDataReading[]> {
  const access = await applicationAccess(env, environment, fetcher);
  const data = await graphqlRequest(
    access,
    "BulkDataThresholds",
    thresholdsQuery,
    {},
    thresholdsSchema,
  );
  return (data.bulkDataTransferThresholds?.thresholds ?? []).flatMap((threshold) => {
    const metricData = threshold.metrics.flatMap((metric): BulkDataReading["metricData"] => {
      const status = metric.thresholdStatus;
      return status === "WARNING" || status === "REACHED"
        ? [
            {
              metricDataType: metric.dataCategory,
              thresholdStatus: status,
              thresholdPercentage: metric.thresholdPercentage,
              thresholdLimit: metric.thresholdLimit,
              currentCount: metric.currentCount,
            },
          ]
        : [];
    });
    return metricData.length
      ? [
          {
            policyFramework: threshold.policyFramework,
            ...(threshold.policyVersion ? { policyVersion: threshold.policyVersion } : {}),
            region: threshold.region,
            window: {
              aggregationWindowStart: threshold.window.aggregationWindowStartsAt,
              aggregationWindowEnd: threshold.window.aggregationWindowEndsAt,
            },
            metricData,
          },
        ]
      : [];
  });
}
