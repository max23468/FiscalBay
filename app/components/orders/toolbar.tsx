import { cn } from "cn";
import { FileSpreadsheet, ListChecks, SlidersHorizontal, X } from "lucide-react";
import { useId, useState, useSyncExternalStore } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { useAction } from "~/components/action";
import { useCopy } from "~/components/copy-context";
import { PremiumSelectItem } from "~/components/premium-select-item";
import { Button } from "~/components/ui/button";
import { buttonLink } from "~/components/ui/button-variants";
import { Field, FieldLabel } from "~/components/ui/field";
import { Select, SelectContent, SelectTrigger, SelectValue } from "~/components/ui/select";

import { listFilterParams, type ListFilterParam } from "../../orders/order-criteria";
import { rememberStore, withoutListPosition } from "../../orders/order-list";
import { searchParam } from "../../orders/order-search";
import {
  fiscalSituations,
  orderPeriods,
  paymentStatuses,
  premiumOrderPeriods,
  shippingStatuses,
  type Plan,
} from "../../view-models";
import { usePendingList } from "./pending-list";

interface FilterOption {
  value: string;
  label: string;
  /** Opzione del piano Premium: visibile con la corona ma non selezionabile. */
  premium?: boolean;
}

const wideToolbar = "(min-width: 48rem)";
const toolbarIsWide = () => window.matchMedia(wideToolbar).matches;
const serverToolbarIsWide = () => false;
const watchToolbarWidth = (changed: () => void) => {
  const media = window.matchMedia(wideToolbar);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};

function FilterSelect({
  label,
  name,
  value,
  options,
  allLabel,
  onChange,
  fit = true,
}: {
  label: string;
  name: string;
  value: string;
  options: FilterOption[];
  allLabel: string;
  onChange: (name: string, value: string) => void;
  /**
   * Da desktop il campo parte dalla larghezza della sua voce più lunga. Senza, per i nomi dei
   * negozi, parte da 8rem e un nome lungo si tronca con i puntini.
   */
  fit?: boolean;
}) {
  const id = useId();
  const items: FilterOption[] = [{ value: "", label: allLabel }, ...options];
  // Un valore sconosciuto nell'URL vale come «Tutti», come fa il server.
  const current = items.some((item) => item.value === value && !item.premium) ? value : "";
  return (
    <Field
      className={cn(
        "lg:w-auto lg:max-w-64 lg:min-w-0",
        fit ? "lg:flex-[1_1_auto]" : "lg:flex-[1_1_8rem]",
      )}
    >
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select items={items} value={current} onValueChange={(next) => onChange(name, next ?? "")}>
        <SelectTrigger id={id} className="w-full min-w-0">
          {/*
            Un valore più lungo del campo si tronca con i puntini e il menu lo mostra intero. Da
            desktop le voci invisibili nella stessa cella danno al campo la larghezza di partenza.
          */}
          <SelectValue className="min-w-0">
            {(selected: string) => (
              <span className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
                <span className="truncate [grid-area:1/1]">
                  {items.find((item) => item.value === selected)?.label ?? allLabel}
                </span>
                {fit
                  ? items.map((item) => (
                      <span
                        key={item.value}
                        aria-hidden="true"
                        className="invisible hidden h-0 [grid-area:1/1] lg:block"
                      >
                        {item.label}
                      </span>
                    ))
                  : null}
              </span>
            )}
          </SelectValue>
        </SelectTrigger>
        {/*
          Largo quanto la voce più lunga, mai meno del campo, fino a 24rem ed entro il margine
          laterale della pagina: un nome di negozio molto lungo va a capo.
        */}
        <SelectContent
          collisionPadding={16}
          className="w-max max-w-[min(var(--available-width),24rem)] min-w-(--anchor-width)"
        >
          {items.map((item) => (
            <PremiumSelectItem key={item.value} {...item} />
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/**
 * Esportazione dell'elenco filtrato, disattivata con l'elenco vuoto. Durante la selezione esporta
 * la barra contestuale.
 */
function ExportListButton({
  href,
  selecting,
}: {
  href: string | null | undefined;
  selecting: boolean;
}) {
  const { t } = useCopy();
  if (href === undefined || selecting) return null;
  const content = (
    <>
      <FileSpreadsheet aria-hidden="true" data-icon="inline-start" />
      {t.orders.exportSelected}
    </>
  );
  if (href === null)
    return (
      <Button variant="outline" disabled focusableWhenDisabled>
        {content}
      </Button>
    );
  return (
    <Link to={href} {...buttonLink({ variant: "outline" })}>
      {content}
    </Link>
  );
}

/** Comandi dell'elenco, nello stesso gruppo quando la finestra cambia larghezza. */
function ToolbarActions({
  empty,
  exportHref,
  confirmUnlock,
  selecting,
  onToggleSelect,
  selectRef,
}: {
  empty: boolean;
  exportHref?: string | null;
  confirmUnlock?: boolean;
  selecting: boolean;
  onToggleSelect: () => void;
  selectRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useCopy();
  const action = useAction();
  return (
    <div className="col-start-2 row-start-1 flex flex-wrap items-center justify-end gap-2 md:order-last md:shrink-0">
      {confirmUnlock === false ? (
        <Button
          variant="outline"
          size="sm"
          disabled={action.pending}
          onClick={() => action.run("unlock-confirmation")}
        >
          {t.orders.restoreUnlockConfirmation}
        </Button>
      ) : null}
      <Button
        variant={selecting ? "secondary" : "outline"}
        ref={selectRef}
        aria-pressed={selecting}
        disabled={empty && !selecting}
        focusableWhenDisabled
        onClick={onToggleSelect}
      >
        <ListChecks aria-hidden="true" data-icon="inline-start" />
        {t.orders.select}
      </Button>
      <ExportListButton href={exportHref} selecting={selecting} />
    </div>
  );
}

/** Filtri dell'elenco, uguali nei menu e nelle etichette dei filtri attivi. */
function useFilters(
  stores: Array<{ id: string; name: string }>,
  plan: Plan,
): Array<{ name: ListFilterParam; label: string; options: FilterOption[]; fit?: boolean }> {
  const { t } = useCopy();
  return [
    ...(stores.length > 1
      ? [
          {
            name: "negozio" as const,
            label: t.orders.store,
            options: stores.map((store) => ({ value: store.id, label: store.name })),
            fit: false,
          },
        ]
      : []),
    {
      name: "periodo",
      label: t.orders.period,
      options: orderPeriods.map((period) => ({
        value: period,
        label: t.orders.periods[period],
        premium: plan !== "premium" && premiumOrderPeriods.has(period),
      })),
    },
    {
      name: "pagamento",
      label: t.orders.paymentStatus,
      options: paymentStatuses.map((value) => ({ value, label: t.orders.payment[value] })),
    },
    {
      name: "spedizione",
      label: t.orders.shippingStatus,
      options: shippingStatuses.map((value) => ({ value, label: t.orders.shipping[value] })),
    },
    {
      name: "fiscale",
      label: t.orders.fiscalStatus,
      options: fiscalSituations.map((value) => ({ value, label: t.orders.fiscal[value] })),
    },
  ];
}

/**
 * Filtri dell'elenco nell'URL, modalità Seleziona, esportazione dell'elenco filtrato e ripristino
 * della conferma di sblocco.
 */
export function OrdersToolbar({
  stores,
  plan,
  ...actionsProps
}: {
  empty: boolean;
  /**
   * Esportazione degli ordini dell'elenco, con filtri e ricerca: null con l'elenco vuoto, assente
   * se la sezione non esiste. Durante la selezione esporta la barra contestuale.
   */
  exportHref?: string | null;
  stores: Array<{ id: string; name: string }>;
  plan: Plan;
  confirmUnlock?: boolean;
  selecting: boolean;
  onToggleSelect: () => void;
  selectRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useCopy();
  const [, setParams] = useSearchParams();
  // I filtri mostrano subito la scelta, anche mentre l'elenco si carica.
  const { params } = usePendingList();
  const filterList = useFilters(stores, plan);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [settled, setSettled] = useState(false);
  const active = listFilterParams.filter((key) => params.get(key)).length;
  // Un filtro diverso apre un nuovo elenco, dall'inizio e con una nuova istantanea.
  const change = (name: string, value: string) => {
    const next = withoutListPosition(params);
    if (value) next.set(name, value);
    else next.delete(name);
    if (name === "negozio") rememberStore(value || null);
    setParams(next, { preventScrollReset: true });
  };
  const wide = useSyncExternalStore(watchToolbarWidth, toolbarIsWide, serverToolbarIsWide);
  const filters = (
    <div
      key="filters"
      data-open={filtersOpen || undefined}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === "grid-template-rows")
          setSettled(filtersOpen);
      }}
      className={cn(
        // Chiuso non occupa spazio: il margine negativo assorbe la distanza dalla riga sopra.
        "col-span-2 row-start-2 grid grid-rows-[0fr] transition-[grid-template-rows,margin-top,visibility] duration-(--duration-quick) ease-(--ease-smooth-out) motion-reduce:transition-none max-md:invisible max-md:-mt-4 md:contents",
        "data-open:grid-rows-[1fr] data-open:duration-(--duration-fast) max-md:data-open:visible max-md:data-open:mt-0",
      )}
    >
      <div
        id="orders-filters"
        className={cn(
          // Due colonne anche su smartphone: i filtri aperti lasciano in vista i primi risultati.
          // Da desktop una sola riga: ogni filtro parte dalla larghezza della sua voce più lunga
          // e, se lo spazio non basta, tutti si restringono in proporzione. Sul tablet le righe
          // restano piene: quattro filtri su due colonne, cinque su tre.
          "grid grid-cols-2 gap-3 md:order-first md:flex-1 lg:flex",
          stores.length > 1 ? "md:grid-cols-3" : "md:grid-cols-2",
          !settled && "max-md:min-h-0 max-md:overflow-hidden",
        )}
      >
        {filterList.map((filter) => (
          <FilterSelect
            key={filter.name}
            {...filter}
            value={params.get(filter.name) ?? ""}
            allLabel={t.orders.all}
            onChange={change}
          />
        ))}
      </div>
    </div>
  );
  const actions = <ToolbarActions key="actions" {...actionsProps} />;
  return (
    // I due gruppi conservano posizione e controlli: cambia soltanto il loro ordine nel DOM,
    // così la tastiera segue le righe visibili anche dopo un ridimensionamento della finestra.
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-4 md:flex md:items-end md:gap-4">
      <Button
        variant="outline"
        className="col-start-1 row-start-1 w-fit md:hidden"
        aria-expanded={filtersOpen}
        aria-controls="orders-filters"
        onClick={() => {
          // Senza animazione il pannello è subito al suo posto e non serve il ritaglio.
          setSettled(
            window.matchMedia("(prefers-reduced-motion: reduce)").matches ? !filtersOpen : false,
          );
          setFiltersOpen((open) => !open);
        }}
      >
        <SlidersHorizontal aria-hidden="true" data-icon="inline-start" />
        {t.orders.filters}
        {active > 0 ? <span className="font-code">({active})</span> : null}
      </Button>
      {wide ? filters : actions}
      {wide ? actions : filters}
    </div>
  );
}

/** Criterio attivo con il comando che lo toglie, quando c'è. */
function CriterionChip({
  label,
  removeLabel,
  onRemove,
}: {
  label: string;
  removeLabel: string;
  onRemove?: () => void;
}) {
  return (
    <li className="flex min-w-0 items-center gap-1 rounded-md border bg-card py-0.5 pr-0.5 pl-2.5">
      <span className="text-pretty break-words">{label}</span>
      {onRemove ? (
        <Button variant="ghost" size="icon-sm" aria-label={removeLabel} onClick={onRemove}>
          <X aria-hidden="true" />
        </Button>
      ) : null}
    </li>
  );
}

/**
 * Ricerca e filtri attivi sotto i filtri, ognuno con la sua X; con più di un filtro anche
 * «Reimposta filtri», che lascia la ricerca. La ricerca resta senza X quando toglierla lascerebbe
 * la pagina vuota: lì c'è già «Cancella ricerca».
 */
export function ActiveCriteria({
  query,
  searchClearable = true,
  stores,
  plan,
}: {
  query: string | null;
  searchClearable?: boolean;
  stores: Array<{ id: string; name: string }>;
  plan: Plan;
}) {
  const { t } = useCopy();
  const navigate = useNavigate();
  // Come i filtri, le etichette seguono subito la scelta anche mentre l'elenco si carica.
  const { params } = usePendingList();
  // Come nei menu, un valore sconosciuto o un periodo Pro nel Free valgono «Tutti».
  const filters = useFilters(stores, plan).flatMap(({ name, label, options }) => {
    const option = options.find((item) => item.value === params.get(name) && !item.premium);
    return option ? [{ key: name, name: label, label: option.label }] : [];
  });
  if (!query && filters.length === 0) return null;
  const without = (keys: readonly string[]) => {
    const next = withoutListPosition(params);
    for (const key of keys) next.delete(key);
    // Anche il negozio ricordato si azzera, altrimenti il nuovo accesso lo riapplica.
    if (keys.includes("negozio")) rememberStore(null);
    void navigate({ search: next.toString() }, { preventScrollReset: true });
  };
  return (
    <div className="-mt-2 flex flex-wrap items-center gap-2 text-sm">
      <ul aria-label={t.orders.activeCriteria} className="flex flex-wrap items-center gap-2">
        {query ? (
          <CriterionChip
            label={t.orders.searchActive(query)}
            removeLabel={t.orders.clearSearch}
            onRemove={searchClearable ? () => without([searchParam]) : undefined}
          />
        ) : null}
        {filters.map((filter) => (
          <CriterionChip
            key={filter.key}
            label={`${filter.name}: ${filter.label}`}
            removeLabel={t.orders.removeFilter(filter.name)}
            onRemove={() => without([filter.key])}
          />
        ))}
      </ul>
      {filters.length > 1 ? (
        <Button variant="link" size="sm" onClick={() => without(listFilterParams)}>
          {t.orders.resetFilters}
        </Button>
      ) : null}
    </div>
  );
}
