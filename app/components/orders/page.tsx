import { LazyMotion, MotionConfig } from "motion/react";
import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from "react";
import { Link, useFetcher, useLocation, useNavigate, useSearchParams } from "react-router";

import { useFetcherResult, useNotice } from "~/components/action";
import { useConfirmed } from "~/components/confirmation";
import { useCopy, useLinks } from "~/components/copy-context";
import { EmptyState } from "~/components/empty-state";
import { smoothTransition } from "~/components/motion";
import { StatusAlert } from "~/components/status";
import { buttonLink } from "~/components/ui/button-variants";

import type { AppCopy } from "../../app-copy";
import { appHref } from "../../app-links";
import {
  exportHref,
  exportSection,
  exportedSelection,
  forgetExportedSelection,
  keepExportedSelection,
} from "../../orders/export-scope";
import { snapshotParam } from "../../orders/order-criteria";
import { pagesParam, rememberStore } from "../../orders/order-list";
import { searchParam } from "../../orders/order-search";
import {
  ebayDownNotice,
  importingNotice,
  remainingUnlocks,
  unlockable,
  unlockForm,
  type OrdersPageData,
  type UnlockResult,
} from "../../orders/page-data";
import { usePageTiming } from "../../page-timing";
import { orderPeriods, type OrderView } from "../../view-models";
import { OrderCard } from "./card";
import { useEnterIndexes, useListSnapshot, useNewOrders } from "./list-snapshot";
import { MarketingProposal } from "./marketing-proposal";
import { OrdersHeader, OrdersNotices, TrialNotice } from "./notices";
import { FirstUse, NoOrders } from "./onboarding";
import { usePendingList } from "./pending-list";
import { SelectionBar, useOrderSelection } from "./selection";
import { ActiveCriteria, OrdersToolbar } from "./toolbar";

const unlockableOrder = (order: OrderView) => unlockable(order.fiscal);

// Il dettaglio arriva alla prima apertura e resta montato per conservarne la chiusura e il focus.
const OrderSheet = lazy(() =>
  import("./detail").then(({ OrderSheet }) => ({ default: OrderSheet })),
);

/** Attesa massima del primo momento libero: le animazioni arrivano comunque subito dopo. */
const motionIdleTimeout = 1_500;

// Le animazioni sono un complemento: se il modulo non arriva, per esempio perché si lascia
// la pagina mentre si carica, le schede restano ferme senza un errore non gestito. Il modulo
// si scarica quando il browser è libero, senza contendere il primo disegno alla pagina; le
// animazioni, una volta caricate, sono le stesse.
const loadMotionFeatures = () =>
  new Promise<void>((resolve) => {
    if (typeof requestIdleCallback === "function")
      requestIdleCallback(() => resolve(), { timeout: motionIdleTimeout });
    else setTimeout(resolve, motionIdleTimeout);
  })
    .then(() => import("./motion-features"))
    .then(
      (module) => module.default,
      () => new Promise<never>(() => {}),
    );

type Unlock = ReturnType<typeof useUnlock>;

/**
 * Sblocco tramite l'azione del server: il dato arriva solo dopo la verifica della quota. La
 * conferma è un avviso breve; un errore resta in pagina, con gli ordini interessati, fino al
 * tentativo successivo.
 */
function useUnlock(unlockAction: string, t: AppCopy) {
  const notify = useNotice();
  const fetcher = useFetcher<UnlockResult>();
  const attempted = useRef<string[]>([]);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  useFetcherResult(fetcher, (result) => {
    if (result.error) {
      setFailed(new Set(attempted.current));
      return;
    }
    notify(
      result.unlocked.length === 1
        ? t.orders.unlocked(result.remaining)
        : t.orders.unlockedMany(result.unlocked.length),
    );
  });
  return {
    submit: (ids: string[], skipConfirmation = false) => {
      attempted.current = ids;
      setFailed(new Set());
      void fetcher.submit(unlockForm(ids, skipConfirmation), {
        method: "post",
        action: unlockAction,
      });
    },
    failed,
    pending: new Set(
      fetcher.state === "idle" ? [] : String(fetcher.formData?.get("ids") ?? "").split(","),
    ),
    // Gli ordini appena sbloccati mostrano il dato con una dissolvenza.
    revealed: new Set(fetcher.data?.unlocked ?? []),
  };
}

function LoadMore({ data }: { data: OrdersPageData }) {
  const { t } = useCopy();
  const [params] = useSearchParams();
  return (
    <div className="flex justify-center">
      {data.nextHref ? (
        <Link to={data.nextHref} preventScrollReset {...buttonLink({ variant: "outline" })}>
          {t.orders.loadMore}
        </Link>
      ) : (
        <p className="text-sm text-muted-foreground">
          {data.limited
            ? t.orders.listLimit
            : importingNotice(data)
              ? t.orders.importMore
              : (orderPeriods as readonly string[]).includes(params.get("periodo") ?? "")
                ? t.orders.allShown
                : t.orders.allShownAll}
        </p>
      )}
    </div>
  );
}

/**
 * Con nuovi filtri o una nuova ricerca l'elenco mostrato si attenua finché arriva il nuovo:
 * l'attenuazione parte dopo 150 ms e finisce subito.
 */
function ChangingList({ children }: { children: React.ReactNode }) {
  const { changing } = usePendingList();
  return (
    <div
      aria-busy={changing || undefined}
      // Stessa griglia della pagina: elenco e «Carica altri» mantengono la loro distanza.
      className="grid grid-cols-[minmax(0,1fr)] gap-6 transition-opacity duration-(--duration-quick) aria-busy:opacity-60 aria-busy:delay-(--duration-quick)"
    >
      {children}
    </div>
  );
}

/** Criteri senza risultati, con la strada per toglierli. */
function NoResults({
  criteria,
  onlySearch,
  href,
}: {
  criteria: URLSearchParams;
  onlySearch: boolean;
  href: string;
}) {
  const { t } = useCopy();
  return (
    <EmptyState
      variant="search"
      className="rounded-xl border bg-card px-5"
      title={t.orders.noResultsTitle}
      description={onlySearch ? t.orders.noSearchResultsBody : t.orders.noResultsBody}
      action={
        criteria.size > 0 ? (
          <Link
            to={href}
            preventScrollReset
            // Anche il negozio ricordato si azzera, altrimenti il nuovo accesso lo riapplica.
            onClick={onlySearch ? undefined : () => rememberStore(null)}
            {...buttonLink({ variant: "outline" })}
          >
            {onlySearch ? t.orders.clearSearch : t.orders.resetFilters}
          </Link>
        ) : undefined
      }
    />
  );
}

/** Esito dello sblocco e sblocchi rimasti, sopra l'elenco. */
function ListNotices({
  data,
  orders,
  unlock,
}: {
  data: OrdersPageData;
  orders: OrderView[];
  unlock: Unlock;
}) {
  const { t } = useCopy();
  const remaining = remainingUnlocks(data.account);
  return (
    <>
      {/* Con il dettaglio aperto l'errore sta nel pannello, accanto al dato. */}
      {unlock.failed.size > 0 && data.detail === null ? (
        <StatusAlert tone="danger" title={t.orders.unlockFailed} />
      ) : null}
      {remaining !== null && remaining > 0 && orders.some(unlockableOrder) ? (
        <p className="text-sm text-muted-foreground">{t.orders.unlockBalance(remaining)}</p>
      ) : null}
    </>
  );
}

function OrdersList({
  data,
  orders,
  unlock,
}: {
  data: OrdersPageData;
  orders: OrderView[];
  unlock: Unlock;
}) {
  const { links } = useLinks();
  const { t } = useCopy();
  const location = useLocation();
  const navigate = useNavigate();
  const ebayDown = Boolean(ebayDownNotice(data)?.maintenance);
  const { freshHref } = data;
  // L'esportazione riceve l'intero contesto dell'elenco; la selezione, se c'è, prevale.
  // L'istantanea mostrata dà lo stesso conteggio dell'elenco, anche prima che l'indirizzo la
  // riceva, e identifica l'elenco a cui la selezione esportata ritorna.
  const listParams = new URLSearchParams(location.search);
  listParams.set(snapshotParam, data.snapshot);
  const listHref = `${location.pathname}?${listParams}`;
  const {
    selecting,
    selected,
    selectRef,
    startSelecting,
    stopSelecting,
    toggleSelected,
    selectOnly,
  } = useOrderSelection();
  useListSnapshot(data, selecting || data.detail !== null);
  // Si ripristina una volta: dettaglio, «Carica altri» e Indietro conservano poi la selezione
  // modificata, senza riportare quella esportata.
  const restoreExported = useEffectEvent((href: string) => {
    const ids = exportedSelection(href);
    if (!ids) return;
    forgetExportedSelection();
    startSelecting(ids);
  });
  useEffect(() => restoreExported(listHref), [listHref]);
  const exportPath = appHref(links, exportSection);
  const exportOrders = (ids?: string[]) =>
    data.exportable ? exportHref(exportPath, listParams, ids) : null;
  // Lo sblocco della selezione chiude la modalità; quello di una scheda la lascia com'è.
  const submitSelection = (ids: string[]) => {
    stopSelecting();
    unlock.submit(ids);
  };
  const ordersHref = appHref(links, "ordini");
  const criteria = new URLSearchParams(location.search);
  criteria.delete(pagesParam);
  criteria.delete(snapshotParam);
  const newIds = useNewOrders(orders, data.snapshot, criteria.toString());
  const enterIndexes = useEnterIndexes(orders, newIds);
  // La selezione vale soltanto per gli ordini ancora presenti e consultabili nell'elenco.
  const visibleSelected = orders.filter((order) => selected.has(order.id));
  const lockedSelected = visibleSelected.filter(unlockableOrder).map((order) => order.id);
  const onlySearch =
    criteria.has(searchParam) && [...criteria.keys()].every((key) => key === searchParam);
  return (
    <>
      <OrdersToolbar
        // Senza esportazione la selezione serve soltanto allo sblocco.
        empty={data.total === 0 || (!data.exportable && !orders.some(unlockableOrder))}
        exportHref={data.exportable ? (data.total > 0 ? exportOrders() : null) : undefined}
        stores={data.stores}
        plan={data.account.plan}
        confirmUnlock={data.confirmUnlock}
        selecting={selecting}
        selectRef={selectRef}
        onToggleSelect={() => (selecting ? stopSelecting() : startSelecting())}
      />
      <ActiveCriteria
        query={data.search}
        searchClearable={orders.length > 0 || !onlySearch}
        stores={data.stores}
        plan={data.account.plan}
      />
      <ListNotices data={data} orders={orders} unlock={unlock} />
      {freshHref ? (
        <div className="flex justify-center">
          <Link to={freshHref} replace preventScrollReset {...buttonLink({ variant: "secondary" })}>
            {t.orders.newOrders(data.incoming)} · {t.orders.showNew}
          </Link>
        </div>
      ) : null}
      {orders.length === 0 ? (
        <ChangingList>
          <NoResults criteria={criteria} onlySearch={onlySearch} href={ordersHref} />
        </ChangingList>
      ) : (
        <ChangingList>
          <LazyMotion features={loadMotionFeatures} strict>
            <MotionConfig reducedMotion="user" transition={smoothTransition}>
              <section aria-label={t.orders.list} className="grid gap-3 lg:grid-cols-2">
                {orders.map((order, position) => (
                  <OrderCard
                    key={order.id}
                    position={position}
                    order={order}
                    account={data.account}
                    ebayDown={ebayDown}
                    detailHref={`${ordersHref}/${order.id}${location.search}`}
                    selecting={selecting}
                    selected={selected.has(order.id)}
                    onSelect={(value) => toggleSelected(order.id, value)}
                    revealed={unlock.revealed.has(order.id)}
                    unlocking={unlock.pending.has(order.id)}
                    onUnlock={unlock.submit}
                    confirmUnlock={data.confirmUnlock}
                    isNew={newIds.has(order.id)}
                    enterIndex={enterIndexes.get(order.id)}
                    actions={data}
                    exportHref={exportOrders([order.id])}
                  />
                ))}
              </section>
            </MotionConfig>
          </LazyMotion>
          <LoadMore data={data} />
        </ChangingList>
      )}
      {selecting ? (
        <SelectionBar
          selected={visibleSelected.map((order) => order.id)}
          lockedSelected={lockedSelected}
          remaining={remainingUnlocks(data.account)}
          suspended={data.account.freeSuspended}
          loaded={orders.length}
          onSelectAll={(all) => selectOnly(all ? orders.map((order) => order.id) : [])}
          onUnlock={submitSelection}
          onCancel={stopSelecting}
          onExport={
            data.exportable
              ? () => {
                  const ids = visibleSelected.map((order) => order.id);
                  keepExportedSelection(listHref, ids);
                  void navigate(exportOrders(ids)!);
                }
              : undefined
          }
        />
      ) : null}
    </>
  );
}

/**
 * Pagina Ordini: la home dopo l'accesso, la stessa nell'area reale e nell'anteprima. Ricerca e
 * filtri vivono nell'URL, così dettaglio, indietro e ricarica conservano il contesto. Gli ordini in
 * verifica compaiono subito con l'ultimo stato salvato; `confirmation` porta, nella stessa
 * risposta, il loro stato confermato.
 */
export function OrdersPage({
  data,
  unlockAction,
  confirmation,
  notice,
  timing,
}: {
  data: OrdersPageData;
  unlockAction: string;
  confirmation?: Promise<OrderView[]>;
  /** Avvisi propri dell'area che ospita la pagina, sotto l'intestazione. */
  notice?: React.ReactNode;
  /** Biglietto del report delle misure, soltanto nell'area reale. */
  timing?: string;
}) {
  const { t } = useCopy();
  const unlock = useUnlock(unlockAction, t);
  const orders = useConfirmed(data.orders, confirmation);
  const [detail] = useConfirmed(data.detail ? [data.detail] : [], confirmation);
  const [detailOpened, setDetailOpened] = useState(false);
  if (detail && !detailOpened) setDetailOpened(true);
  usePageTiming("orders", timing);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <OrdersHeader data={data} />
      {notice}
      <OrdersNotices data={data} />
      <TrialNotice data={data} />
      {data.marketingProposal ? <MarketingProposal /> : null}
      {data.view === "no-store" ? (
        <FirstUse data={data} />
      ) : data.view === "empty" ? (
        <NoOrders data={data} />
      ) : (
        <OrdersList data={data} orders={orders} unlock={unlock} />
      )}
      <Suspense fallback={null}>
        {detailOpened ? (
          <OrderSheet
            detail={detail ?? null}
            account={data.account}
            ebayDown={Boolean(ebayDownNotice(data)?.maintenance)}
            templates={data.messageTemplates}
            confirmUnlock={data.confirmUnlock}
            unlock={unlock}
            actions={data}
          />
        ) : null}
      </Suspense>
    </div>
  );
}
