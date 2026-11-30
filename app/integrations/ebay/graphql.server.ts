import { z } from "zod";

import { UpstreamError, upstreamText } from "../http.server";
import type { EbayAccess } from "./environment.server";

/**
 * Richieste alle API GraphQL di eBay: un solo endpoint, POST in JSON, senza versioni né
 * introspezione. Il token del negozio viaggia soltanto verso `configuration.graphqlUrl`. Il nome
 * dell'operazione identifica la chiamata nel conteggio delle quote.
 */

const graphqlMaxBytes = 2_097_152;

const envelopeSchema = z.looseObject({
  data: z.unknown().optional(),
  errors: z
    .array(
      z.looseObject({ extensions: z.looseObject({ code: z.unknown().optional() }).optional() }),
    )
    .optional(),
});

/** Codici GraphQL di un token rifiutato o senza lo scope richiesto: va ricollegato. */
const credentialCodes = /^(?:UNAUTHENTICATED|UNAUTHORIZED|FORBIDDEN|INSUFFICIENT_SCOPE)$/u;

/** Nome dell'operazione di una richiesta GraphQL, dal corpo JSON; null se manca. */
export function graphqlOperation(body: unknown): string | null {
  if (typeof body !== "string") return null;
  try {
    const name = (JSON.parse(body) as { operationName?: unknown }).operationName;
    return typeof name === "string" && /^[A-Za-z]{1,64}$/u.test(name) ? name : null;
  } catch {
    return null;
  }
}

/**
 * Esegue un'operazione e valida `data` con lo schema. Errori senza dati sono un rifiuto; con dati
 * parziali la risposta vale, perché ogni campo letto è facoltativo nello schema di chi chiama.
 */
export async function graphqlRequest<Schema extends z.ZodType>(
  access: EbayAccess,
  operation: string,
  query: string,
  variables: Record<string, unknown>,
  schema: Schema,
  marketplaceId = "EBAY_IT",
): Promise<z.infer<Schema>> {
  const text = await upstreamText(
    access.fetcher,
    access.configuration.graphqlUrl,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${access.accessToken}`,
        "content-type": "application/json",
        "x-ebay-c-marketplace-id": marketplaceId,
      },
      body: JSON.stringify({ operationName: operation, query, variables }),
    },
    { maxBytes: graphqlMaxBytes },
  );
  let envelope: z.infer<typeof envelopeSchema>;
  try {
    envelope = envelopeSchema.parse(JSON.parse(text));
  } catch {
    throw new UpstreamError("invalid_response");
  }
  const codes = (envelope.errors ?? []).map(({ extensions }) => String(extensions?.code ?? ""));
  if (codes.some((code) => credentialCodes.test(code))) throw new UpstreamError("credentials");
  if (envelope.data === undefined || envelope.data === null)
    throw new UpstreamError(codes.length ? "rejected" : "invalid_response");
  const parsed = schema.safeParse(envelope.data);
  if (!parsed.success) throw new UpstreamError("invalid_response");
  return parsed.data;
}
