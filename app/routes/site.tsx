import { env } from "cloudflare:workers";
import { cn } from "cn";
import { BadgeCheck, ClipboardCopy, Plug, RefreshCcw } from "lucide-react";
import { redirect } from "react-router";

import { useCopy } from "~/components/copy-context";
import { DemoCallout } from "~/components/demo-callout";
import { FaqList } from "~/components/faq-list";
import { IconTile } from "~/components/icon-tile";
import { ProductShot, ShotRow, type ShotName } from "~/components/product-shot";
import { siteColumn } from "~/components/site-column";
import { SiteLayout } from "~/components/site-layout";
import { StoreBadge } from "~/components/store-badge";
import { Badge } from "~/components/ui/badge";
import { buttonLink } from "~/components/ui/button-variants";

import { infoEmail } from "../app-copy";
import {
  accessPath,
  comparisonGuidePath,
  demoOrdersPath,
  faqPath,
  featuresPath,
  ordersPath,
  pricingPath,
  visitCookie,
  visitParam,
} from "../app-links";
import { annualPaidMonths } from "../catalog";
import { sitePages } from "../copy/site-pages.server";
import { languageFromPath, localizedPath } from "../i18n";
import { microsoftStoreUrl } from "../installed-app";
import { botUrl } from "../integrations/telegram.server";
import { appEntityId, appPlatforms, siteMeta } from "../site-meta";
import { faqItems, publicPage, siteListing } from "../site.server";
import type { Route } from "./+types/site";

const noStore = { "cache-control": "no-store" };

/**
 * Radice pubblica. Con la sessione porta agli Ordini, salvo la scelta «Visita fiscalbay.it»: il
 * parametro diventa un cookie di sessione del browser e l'indirizzo torna pulito, così la pagina
 * resta una sola e non c'è un ciclo fra sito e app. La risposta dipende dalla sessione: soltanto la
 * copia per chi non ha cookie passa dalla cache breve di `page-cache.server.ts`.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const language = languageFromPath(url.pathname);
  const visit = url.searchParams.get(visitParam);
  if (visit !== null) {
    const leaving = visit === "0";
    const secure = env.APP_ORIGIN.startsWith("https:") ? "; Secure" : "";
    const headers = new Headers(noStore);
    headers.append(
      "set-cookie",
      `${visitCookie}=${leaving ? "; Max-Age=0" : "1"}; Path=/; HttpOnly; SameSite=Lax${secure}`,
    );
    throw redirect(localizedPath(language, leaving ? ordersPath : "/"), { headers });
  }
  const visiting = (request.headers.get("cookie") ?? "")
    .split(";")
    .some((cookie) => cookie.trim() === `${visitCookie}=1`);
  const { origin, session } = await publicPage(request);
  if (session && !visiting) {
    throw redirect(localizedPath(language, ordersPath), { headers: noStore });
  }
  // La pagina annuncia la promozione in corso e la quota base appena finisce; prezzi e prova
  // seguono il listino di Prezzi, anche quello di riserva senza il database.
  const listing = await siteListing(request, language);
  const { freePromotion, prices, purchasesOpen, baseQuota } = listing;
  const pages = sitePages[language];
  const {
    freeQuota,
    freePromotion: promotionLine,
    premiumGross,
    premiumBody,
    premiumTrial,
    freeMonths,
    ...copy
  } = pages.home;
  return {
    language,
    signedIn: Boolean(session),
    origin,
    telegramBot: botUrl(env),
    copy: {
      ...copy,
      // Come in Prezzi: importo grande, periodo con l'IVA esclusa sotto e l'annuale in evidenza.
      premiumOffers: (["monthly", "annual"] as const).map((offer) => ({
        offer,
        name: pages.pricing.offers[offer].name,
        amount: prices[offer].net,
        period: `${pages.pricing.vat} ${pages.pricing.offers[offer].period}`,
        note: offer === "annual" ? freeMonths(12 - annualPaidMonths()) : null,
        best: offer === "annual",
      })),
      best: pages.pricing.best,
      premiumGross: premiumGross(prices.monthly.gross, prices.annual.gross),
      // Con acquisti e prove sospesi la home lo dice, come Prezzi, invece di promettere la prova;
      // il listino di riserva non dice né l'una né l'altra cosa.
      premiumBody: listing.reserve
        ? premiumBody
        : `${premiumBody} ${purchasesOpen ? premiumTrial : pages.pricing.closed}`,
      faq: faqItems(pages.faq.items.slice(0, 4), language),
      demoInvite: pages.demo,
      shots: pages.shots,
      quota:
        baseQuota === null
          ? null
          : freePromotion
            ? promotionLine(freePromotion.quota, listing.promotionEnd, baseQuota)
            : freeQuota(baseQuota),
    },
  };
}

export function headers(): HeadersInit {
  return noStore;
}

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  if (!loaderData) return [];
  const { language, origin, telegramBot, copy } = loaderData;
  const organization = `${origin}/#organization`;
  return [
    ...siteMeta({ language, origin, path: "/", title: copy.title, description: copy.description }),
    {
      "script:ld+json": {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "Organization",
            "@id": organization,
            name: "FiscalBay",
            url: `${origin}/`,
            logo: `${origin}/apple-touch-icon.png`,
            description: copy.description,
            // Profili che appartengono a FiscalBay: il bot Telegram dell'ambiente e la scheda dello
            // Store.
            sameAs: [telegramBot, microsoftStoreUrl(language)],
            // I contatti generali usano `info@`; `supporto@` resta all'assistenza clienti (§14).
            email: infoEmail,
          },
          {
            "@type": "WebSite",
            "@id": `${origin}/#website`,
            name: "FiscalBay",
            url: `${origin}/`,
            inLanguage: language,
            publisher: { "@id": organization },
          },
          // Lo stesso servizio che Prezzi descrive con le offerte, con lo stesso identificativo.
          {
            "@type": "SoftwareApplication",
            "@id": appEntityId(origin),
            name: "FiscalBay",
            applicationCategory: "BusinessApplication",
            operatingSystem: appPlatforms,
            url: `${origin}${localizedPath(language)}`,
            description: copy.description,
            publisher: { "@id": organization },
            offers: {
              "@type": "Offer",
              price: "0.00",
              priceCurrency: "EUR",
              url: `${origin}${localizedPath(language, pricingPath)}`,
            },
          },
        ],
      },
    },
  ];
}

// Sulla fascia blu i pulsanti restano chiari anche al passaggio e nel tema scuro.
const onBrand = "bg-white text-brand-navy hover:bg-white/90 hover:text-brand-navy";
const outlineOnBrand =
  "border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white dark:bg-transparent dark:hover:bg-white/10";

const stepIcons = [
  { icon: Plug, tone: "blue" },
  { icon: RefreshCcw, tone: "green" },
  { icon: ClipboardCopy, tone: "amber" },
] as const;

/** Id della sezione dei tre passaggi. */
const stepsId = "come-funziona";

const textLink = "font-medium text-primary underline-offset-[0.25em] hover:underline";

export default function Site({ loaderData }: Route.ComponentProps) {
  const { language, signedIn, copy: t } = loaderData;
  const site = useCopy().t.site;
  const introGuide = t.guideLinks.find((link) => link.afterIntro);
  const primary = signedIn
    ? { href: `${localizedPath(language)}?${visitParam}=0`, label: site.openApp }
    : { href: `${localizedPath(language, accessPath)}?registrati`, label: site.start };
  return (
    <SiteLayout path="/" signedIn={signedIn}>
      <section className="relative overflow-hidden bg-brand-navy text-white">
        {/* Righe della tessera del logo, come nella pagina di accesso. Da 1024 px il testo finisce
            in fondo alla fascia: il margine inferiore più ampio tiene le righe inclinate sotto. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-16 -left-24 grid rotate-[-8deg] gap-6 opacity-20"
        >
          <span className="h-8 w-[28rem] rounded-full bg-brand-sky" />
          <span className="h-8 w-80 rounded-full bg-brand-green" />
          <span className="h-8 w-40 rounded-full bg-brand-red" />
        </div>
        <div
          className={cn(
            siteColumn,
            "relative grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:pt-20 lg:pb-32",
          )}
        >
          <div className="grid gap-6">
            <h1 className="text-4xl leading-tight font-semibold text-balance sm:text-5xl">
              {t.hero}
            </h1>
            <div className="grid gap-2">
              <p className="text-lg leading-relaxed text-pretty text-white/80">{t.body}</p>
              {introGuide ? (
                <a
                  href={localizedPath(language, introGuide.path)}
                  className="w-fit font-medium text-white underline underline-offset-4"
                >
                  {introGuide.label}
                </a>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-3">
              {/* Alti quanto il badge dello Store (44 px), che su Windows sta nella stessa riga. */}
              <a
                href={primary.href}
                {...buttonLink({ size: "lg", className: cn(onBrand, "h-11") })}
              >
                {primary.label}
              </a>
              <a
                href={localizedPath(language, demoOrdersPath)}
                {...buttonLink({
                  variant: "outline",
                  size: "lg",
                  className: cn(outlineOnBrand, "h-11"),
                })}
              >
                {t.demo}
              </a>
              <StoreBadge onBrand />
            </div>
            <ul className="grid gap-2 text-sm text-white/80 sm:flex sm:flex-wrap sm:gap-x-6">
              {t.trust.map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <BadgeCheck aria-hidden="true" className="size-4 shrink-0 text-brand-sky" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <ProductShot
            name="ordini"
            language={language}
            alt={t.shots.ordini}
            priority
            className="border-white/20 shadow-2xl shadow-black/30 max-sm:mx-auto max-sm:max-w-sm"
          />
        </div>
      </section>
      <section
        id={stepsId}
        aria-labelledby={`${stepsId}-titolo`}
        className={cn(siteColumn, "grid scroll-mt-4 gap-8 py-14 sm:py-16")}
      >
        <h2 id={`${stepsId}-titolo`} className="text-2xl font-semibold sm:text-3xl">
          {t.howItWorks}
        </h2>
        <ol className="grid gap-6 md:grid-cols-3 md:gap-8">
          {t.steps.map((step, index) => (
            <li key={step.title} className="flex gap-4 md:grid md:content-start md:gap-3">
              <IconTile icon={stepIcons[index]!.icon} tone={stepIcons[index]!.tone} size="lg" />
              <div className="grid content-start gap-1.5">
                <h3 className="font-semibold">{step.title}</h3>
                <p className="leading-relaxed text-pretty text-muted-foreground">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <DemoCallout copy={t.demoInvite} href={localizedPath(language, demoOrdersPath)} />
      </section>
      <section aria-labelledby="dentro-fiscalbay" className="border-y bg-muted/40">
        <div className={cn(siteColumn, "grid gap-14 py-14 sm:gap-20 sm:py-20")}>
          <h2 id="dentro-fiscalbay" className="text-2xl font-semibold sm:text-3xl">
            {t.showcaseTitle}
          </h2>
          {t.highlights.map((item, index) => (
            <ShotRow
              key={item.shot}
              id={`dentro-${item.shot}`}
              title={item.title}
              badge={item.premium ? <Badge variant="premium">{t.premium}</Badge> : null}
              body={item.body}
              shot={item.shot as ShotName}
              language={language}
              alt={t.shots[item.shot as ShotName]}
              reverse={index % 2 === 1}
            />
          ))}
          <div className="flex flex-wrap gap-x-8 gap-y-3">
            <a href={localizedPath(language, featuresPath)} className={textLink}>
              {t.allFeatures}
            </a>
            <a href={localizedPath(language, comparisonGuidePath)} className={textLink}>
              {t.comparisonLink}
            </a>
            {t.guideLinks
              .filter((link) => !link.afterIntro)
              .map((link) => (
                <a key={link.path} href={localizedPath(language, link.path)} className={textLink}>
                  {link.label}
                </a>
              ))}
          </div>
        </div>
      </section>
      <section aria-labelledby="piani" className={cn(siteColumn, "grid gap-6 py-14 sm:py-16")}>
        <h2 id="piani" className="text-2xl font-semibold sm:text-3xl">
          {t.plansTitle}
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="grid content-start gap-2 rounded-2xl border bg-card p-6">
            <h3 className="font-semibold">{t.freePlan}</h3>
            <p className="text-3xl font-semibold">{t.freePrice}</p>
            {t.quota ? (
              <p className="leading-relaxed text-pretty text-muted-foreground">{t.quota}</p>
            ) : null}
          </div>
          <div className="grid content-start gap-2 rounded-2xl border border-primary bg-card p-6 ring-1 ring-primary">
            <h3 className="font-semibold">{t.premiumPlan}</h3>
            {/* Il badge sta sul bordo, così i due prezzi restano sulla stessa riga. */}
            <div className="mt-4 mb-2 grid grid-cols-2 gap-3">
              {t.premiumOffers.map((offer) => (
                <div
                  key={offer.offer}
                  className={cn(
                    "relative grid content-start gap-1 rounded-xl border p-3 sm:p-4",
                    offer.best && "border-primary bg-primary/5",
                  )}
                >
                  {offer.best ? (
                    <Badge className="absolute -top-2.5 right-3">{t.best}</Badge>
                  ) : null}
                  <p className="text-sm font-medium">{offer.name}</p>
                  <p className="text-2xl leading-tight font-semibold sm:text-3xl">{offer.amount}</p>
                  <p className="text-xs text-muted-foreground sm:text-sm">{offer.period}</p>
                  {offer.note ? (
                    <p className="text-xs font-semibold whitespace-nowrap sm:text-sm">
                      {offer.note}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
            <p className="text-sm text-pretty text-muted-foreground">{t.premiumGross}</p>
            <p className="leading-relaxed text-pretty text-muted-foreground">{t.premiumBody}</p>
          </div>
        </div>
        <a href={localizedPath(language, pricingPath)} className={cn(textLink, "w-fit")}>
          {t.pricingLink}
        </a>
      </section>
      <section aria-labelledby="domande" className="border-t">
        {/* Elenco largo quanto le altre sezioni: Funzioni e Piani occupano tutta la colonna. */}
        <div className={cn(siteColumn, "py-14 sm:py-16")}>
          <div className="grid gap-6">
            <h2 id="domande" className="text-2xl font-semibold sm:text-3xl">
              {t.faqTitle}
            </h2>
            <FaqList items={t.faq} />
            <a href={localizedPath(language, faqPath)} className={cn(textLink, "w-fit")}>
              {t.faqLink}
            </a>
          </div>
        </div>
      </section>
      <section className="bg-brand-navy text-white">
        <div className={cn(siteColumn, "flex flex-wrap items-center justify-between gap-6 py-12")}>
          <p className="text-2xl font-semibold text-balance">{t.closing}</p>
          <a href={primary.href} {...buttonLink({ size: "lg", className: onBrand })}>
            {primary.label}
          </a>
        </div>
      </section>
    </SiteLayout>
  );
}
