import { useEffect, useRef, useState } from "react";
import { useRouteLoaderData } from "react-router";

import { useCopy, useLinks } from "~/components/copy-context";

import { turnstileField, turnstileScript, type TurnstileAction } from "../turnstile";

type TurnstileApi = {
  render(container: HTMLElement, options: Record<string, unknown>): string | null | undefined;
  execute(widget: string): void;
  reset(widget: string): void;
  remove(widget: string): void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** Attesa massima lato client prima di inviare il modulo senza bloccare l'utente. */
const clientTimeoutMs = 4_000;

let loading: Promise<TurnstileApi> | null = null;

/** Script del widget, caricato una volta per pagina; un errore di rete permette di riprovare. */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = turnstileScript;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error()));
    script.onerror = () => {
      script.remove();
      loading = null;
      reject(new Error());
    };
    document.head.appendChild(script);
  });
  return loading;
}

type Waiting = { resolve: (token: string) => void; reject: () => void };

/**
 * Verifica Turnstile non bloccante di un modulo: se il widget produce un token in tempo, viene
 * allegato all'invio; se lo script è bloccato dal browser, va in errore o supera il timeout, il
 * modulo parte lo stesso senza fermare l'utente.
 */
export function useTurnstile(action: TurnstileAction | null) {
  const root = useRouteLoaderData<{ turnstileSiteKey?: string }>("root");
  const { preview } = useLinks();
  const siteKey = preview || !action ? undefined : root?.turnstileSiteKey;
  const { language } = useCopy();
  const container = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const widget = useRef<string | null>(null);
  const waiting = useRef<Waiting | null>(null);
  const pending = useRef<Promise<string | null> | null>(null);
  const ready = useRef<string | null>(null);
  const claiming = useRef(false);
  const bypassed = useRef(false);
  const [interactive, setInteractive] = useState(false);

  useEffect(() => {
    if (!siteKey) return;
    return () => {
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
      waiting.current?.reject();
      waiting.current = null;
    };
  }, [siteKey]);

  /** Verifica in corso o nuova; null se non è riuscita o ha superato l'attesa. */
  function verify(): Promise<string | null> {
    pending.current ??= run().finally(() => {
      pending.current = null;
    });
    return pending.current;
  }

  /** Token per un invio, usato una volta sola: quello anticipato o uno nuovo. */
  async function token(): Promise<string | null> {
    if (claiming.current) return null;
    claiming.current = true;
    try {
      const value = ready.current ?? (await verify());
      ready.current = null;
      return value;
    } finally {
      claiming.current = false;
    }
  }

  async function run(): Promise<string | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        (async () => {
          const api = await loadTurnstile();
          return await new Promise<string>((resolve, reject) => {
            waiting.current = { resolve, reject };
            const settle = (value: string | null) => {
              const current = waiting.current;
              waiting.current = null;
              if (value) current?.resolve(value);
              else current?.reject();
            };
            if (widget.current) {
              api.reset(widget.current);
            } else {
              widget.current =
                api.render(container.current!, {
                  sitekey: siteKey,
                  action,
                  language,
                  execution: "execute",
                  appearance: "interaction-only",
                  "response-field": false,
                  "refresh-expired": "manual",
                  callback: (value: string) => settle(value),
                  "error-callback": () => {
                    settle(null);
                    return true;
                  },
                  "timeout-callback": () => settle(null),
                  "expired-callback": () => {
                    ready.current = null;
                  },
                  "unsupported-callback": () => settle(null),
                  "before-interactive-callback": () => setInteractive(true),
                  "after-interactive-callback": () => setInteractive(false),
                }) ?? null;
            }
            if (!widget.current) return settle(null);
            api.execute(widget.current);
          });
        })(),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), clientTimeoutMs);
        }),
      ]);
      return result;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    enabled: Boolean(siteKey),
    token: async () => (siteKey ? token() : ""),
    prepare() {
      if (!siteKey || ready.current || pending.current) return;
      void verify().then((value) => {
        if (!claiming.current) ready.current = value;
      });
    },
    submit(event: React.FormEvent<HTMLFormElement>) {
      if (!siteKey || event.defaultPrevented) return;
      if (bypassed.current) {
        bypassed.current = false;
        return;
      }
      const field = input.current;
      if (field?.value) return;
      event.preventDefault();
      if (!field) return;
      const form = event.currentTarget;
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      void token().then((value) => {
        setTimeout(() => {
          if (value) {
            field.value = value;
          } else {
            field.value = "";
            bypassed.current = true;
          }
          form.requestSubmit(submitter);
          field.value = "";
        });
      });
    },
    field: siteKey ? (
      <>
        <input ref={input} type="hidden" name={turnstileField} defaultValue="" />
        <div
          ref={container}
          className={interactive ? "contents" : "absolute size-0 overflow-hidden"}
        />
      </>
    ) : null,
  };
}
