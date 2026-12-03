import { cn } from "cn";
import { Fragment } from "react";

import type { Language } from "../i18n";
import responsiveWidths from "../site-shot-widths.json";
import { shots, shotSource as source, type AnyShot } from "../site-shots";

export type ShotName = Exclude<AnyShot, `${string}-mobile`>;

const prioritySizes =
  "(width < 40rem) min(24rem, calc(100vw - 2rem)), (width < 64rem) calc(100vw - 2rem), calc((min(72rem, 100vw - 2rem) - 2.5rem) * 7 / 12)";
const rowSizes =
  "(width < 48rem) calc(100vw - 2rem), calc((min(72rem, 100vw - 2rem) - 3rem) * 3 / 5)";
const telegramSizes =
  "(width < 48rem) min(28rem, calc(100vw - 2rem)), min(28rem, calc((min(72rem, 100vw - 2rem) - 3rem) * 3 / 5))";

/** Varianti per larghezza della schermata grande, con l'originale alla sua larghezza. */
const sourceSet = (
  name: AnyShot,
  language: Language,
  scheme: "light" | "dark",
  format: "webp" | "avif",
) => {
  const responsive = responsiveWidths[name as keyof typeof responsiveWidths];
  const original = source(name, language, scheme, format);
  if (!responsive) return original;
  return [
    ...responsive.widths.map(
      (width) => `${source(name, language, scheme, format, width)} ${width}w`,
    ),
    `${original} ${shots[name][language].width * responsive.scale}w`,
  ].join(", ");
};

/**
 * Schermata reale dell'app presa dall'anteprima con i dati di esempio
 * (`scripts/site-screenshots.mjs`), nel tema del sistema. Sotto i 640 px usa la variante per
 * smartphone, se esiste, perché una schermata larga rimpicciolita sarebbe illeggibile; le
 * dimensioni riservano lo spazio. L'immagine del primo schermo arriva per prima, in AVIF con il
 * WebP per i browser che non lo leggono.
 */
export function ProductShot({
  name,
  language,
  alt,
  priority = false,
  eager = priority,
  sizes = priority ? prioritySizes : "min(72rem, calc(100vw - 2rem))",
  className,
}: {
  name: ShotName;
  language: Language;
  alt: string;
  /** Immagine nel primo schermo: caricata subito e con priorità alta. */
  priority?: boolean;
  /** Caricata subito e con priorità alta. */
  eager?: boolean;
  sizes?: string;
  className?: string;
}) {
  const size = shots[name][language];
  const phone = `${name}-mobile` as AnyShot;
  const small = phone in shots ? shots[phone][language] : null;
  const formats = priority ? (["avif", "webp"] as const) : (["webp"] as const);
  return (
    <picture>
      {formats.map((format) => (
        <Fragment key={format}>
          {small ? (
            <>
              <source
                media="(max-width: 639px) and (prefers-color-scheme: dark)"
                srcSet={sourceSet(phone, language, "dark", format)}
                sizes={sizes}
                type={`image/${format}`}
                width={small.width}
                height={small.height}
              />
              <source
                media="(max-width: 639px)"
                srcSet={sourceSet(phone, language, "light", format)}
                sizes={sizes}
                type={`image/${format}`}
                width={small.width}
                height={small.height}
              />
            </>
          ) : null}
          <source
            media="(prefers-color-scheme: dark)"
            srcSet={sourceSet(name, language, "dark", format)}
            sizes={sizes}
            type={`image/${format}`}
          />
          {priority ? (
            <source
              srcSet={sourceSet(name, language, "light", format)}
              sizes={sizes}
              type={`image/${format}`}
            />
          ) : null}
        </Fragment>
      ))}
      <img
        src={source(name, language, "light")}
        srcSet={sourceSet(name, language, "light", "webp")}
        sizes={sizes}
        alt={alt}
        width={size.width}
        height={size.height}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : undefined}
        decoding={eager ? undefined : "async"}
        className={cn(
          "h-auto w-full rounded-xl border bg-card shadow-lg shadow-brand-navy/10",
          className,
        )}
      />
    </picture>
  );
}

/**
 * Funzione con la sua schermata: testo e immagine affiancati da 768 px, con l'immagine più larga
 * perché resti leggibile; `reverse` mette l'immagine a sinistra per alternare le righe.
 */
export function ShotRow({
  id,
  title,
  badge,
  body,
  shot,
  language,
  alt,
  reverse = false,
  heading: Heading = "h3",
  link,
  eager = false,
}: {
  id: string;
  title: string;
  badge?: React.ReactNode;
  body: string;
  /** Pagina che approfondisce la funzione, sotto il testo. */
  link?: { label: string; href: string };
  shot: ShotName;
  language: Language;
  alt: string;
  reverse?: boolean;
  heading?: "h2" | "h3";
  /** Schermata nel primo schermo della pagina, caricata subito. */
  eager?: boolean;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "grid items-center gap-6 md:gap-12",
        reverse
          ? "md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
          : "md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]",
      )}
    >
      <div className={cn("grid content-start gap-3", reverse && "md:order-last")}>
        <Heading
          id={id}
          className="flex flex-wrap items-center gap-2 text-xl font-semibold sm:text-2xl"
        >
          {title}
          {badge}
        </Heading>
        <p className="leading-relaxed text-pretty text-muted-foreground">{body}</p>
        {link ? (
          <a
            href={link.href}
            className="w-fit font-medium text-primary underline-offset-[0.25em] hover:underline"
          >
            {link.label}
          </a>
        ) : null}
      </div>
      <ProductShot
        name={shot}
        language={language}
        alt={alt}
        eager={eager}
        sizes={shot === "telegram" ? telegramSizes : rowSizes}
        className={cn(shot === "telegram" && "mx-auto max-w-md")}
      />
    </section>
  );
}
