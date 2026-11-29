import { cn } from "cn";

import { FaqList, type FaqItem } from "~/components/faq-list";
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
  const items = faqItems(copy.items, language);
  // Ogni argomento parte dalla domanda che lo dichiara e prosegue fino al successivo.
  const topics: Array<{ id: string; title: string; items: FaqItem[] }> = [];
  copy.items.forEach((item: { topic?: { id: string; title: string } }, index) => {
    if (item.topic) topics.push({ ...item.topic, items: [] });
    topics.at(-1)!.items.push(items[index]!);
  });
  return { language, origin, signedIn: Boolean(session), copy: { ...copy, items, topics } };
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

/**
 * Domande prima di iniziare, per argomento; quelle sull'uso dell'app stanno in Supporto. Da 1024 px
 * l'indice degli argomenti e il rimando al Supporto restano a lato, come il menu delle Guide.
 */
export default function Faq({ loaderData }: Route.ComponentProps) {
  const { language, signedIn, copy: t } = loaderData;
  const support = (
    <p className="text-pretty">
      {t.more}{" "}
      <a
        href={localizedPath(language, supportPath)}
        className="font-medium text-primary underline-offset-[0.25em] hover:underline"
      >
        {t.support}
      </a>
    </p>
  );
  return (
    <SiteLayout path={faqPath} signedIn={signedIn}>
      <PageIntro title={t.title} />
      <div
        className={cn(
          siteColumn,
          "grid gap-12 py-12 sm:py-16 lg:grid-cols-[minmax(0,1fr)_16rem] lg:gap-16",
        )}
      >
        <div className="grid content-start gap-12">
          {t.topics.map((topic) => (
            <section
              key={topic.id}
              id={topic.id}
              aria-labelledby={`${topic.id}-titolo`}
              className="grid scroll-mt-8 gap-4"
            >
              <h2 id={`${topic.id}-titolo`} className="text-xl font-semibold text-balance">
                {topic.title}
              </h2>
              <FaqList items={topic.items} />
            </section>
          ))}
          <div className="lg:hidden">{support}</div>
        </div>
        <aside className="grid content-start gap-8 max-lg:hidden lg:sticky lg:top-8 lg:self-start">
          <nav aria-label={t.topicsTitle}>
            <p className="font-semibold">{t.topicsTitle}</p>
            <ul className="mt-3 grid gap-1 border-l">
              {t.topics.map((topic) => (
                <li key={topic.id}>
                  <a
                    href={`#${topic.id}`}
                    className="-ml-px block border-l-2 border-transparent py-1.5 pl-4 text-sm text-pretty text-muted-foreground transition-colors duration-(--duration-quick) hover:text-foreground"
                  >
                    {topic.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          {support}
        </aside>
      </div>
    </SiteLayout>
  );
}
