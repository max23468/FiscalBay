import { cn } from "cn";

import { FaqList } from "~/components/faq-list";
import { siteColumn } from "~/components/site-column";
import { PageIntro, SiteLayout } from "~/components/site-layout";

import { faqPath, supportPath } from "../app-links";
import { sitePages } from "../copy/site-pages.server";
import { localizedPath } from "../i18n";
import { siteMeta } from "../site-meta";
import { faqItems, publicPage, publicPageHeaders } from "../site.server";
import type { Route } from "./+types/faq";

export async function loader({ request }: Route.LoaderArgs) {
  const { language, origin, session } = await publicPage(request);
  const copy = sitePages[language].faq;
  return {
    language,
    origin,
    signedIn: Boolean(session),
    copy: { ...copy, items: faqItems(copy.items, language) },
  };
}

export const headers = publicPageHeaders;

export function meta({ loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  const { language, origin, copy: t } = loaderData;
  return [
    ...siteMeta({
      language,
      origin,
      path: faqPath,
      title: t.metaTitle,
      description: t.description,
    }),
    {
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        inLanguage: language,
        mainEntity: t.items.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
    },
  ];
}

/** Domande prima di iniziare; quelle sull'uso dell'app stanno in Supporto. */
export default function Faq({ loaderData }: Route.ComponentProps) {
  const { language, signedIn, copy: t } = loaderData;
  return (
    <SiteLayout path={faqPath} signedIn={signedIn}>
      <PageIntro title={t.title} />
      <div className={cn(siteColumn, "py-12 sm:py-16")}>
        <div className="grid max-w-[65ch] gap-8">
          <FaqList items={t.items} level={2} />
          <p className="text-pretty">
            {t.more}{" "}
            <a
              href={localizedPath(language, supportPath)}
              className="font-medium text-primary underline-offset-[0.25em] hover:underline"
            >
              {t.support}
            </a>
          </p>
        </div>
      </div>
    </SiteLayout>
  );
}
