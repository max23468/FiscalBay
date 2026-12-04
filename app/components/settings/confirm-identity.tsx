import { KeyRound } from "lucide-react";
import { useId, useState } from "react";
import { useFetcher } from "react-router";

import { useFetcherResult } from "~/components/action";
import { useCopy, useLinks } from "~/components/copy-context";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { FieldError, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

import { loadPasskeyClient } from "../../account/passkey";
import { passkeyFailure, type PasskeyFailure } from "../../account/passkey-error";
import type { SignInMethods } from "../../domain/sign-in-methods.server";
import type { ConfirmResult } from "../../security-actions.server";

function resolvePasskeyNotice(
  passkeyError: PasskeyFailure | null,
  result: ConfirmResult | undefined,
  submitted: "password" | "passkey" | null,
  errors: Record<PasskeyFailure, string>,
): string | null {
  if (passkeyError) return errors[passkeyError];
  if (result?.ok === false && submitted === "passkey" && !result.switched)
    return result.notice ?? null;
  return null;
}

function ConfirmPasswordForm({
  id,
  label,
  confirmLabel,
  notice,
  pending,
  onSubmit,
}: {
  id: string;
  label: string;
  confirmLabel: string;
  notice: string | null;
  pending: boolean;
  onSubmit: (password: string) => void;
}) {
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onSubmit(String(new FormData(event.currentTarget).get("password") ?? ""));
      }}
    >
      <FieldLabel htmlFor={`${id}-password`}>{label}</FieldLabel>
      <Input
        id={`${id}-password`}
        name="password"
        type="password"
        autoComplete="current-password"
        required
        autoFocus
        aria-invalid={notice !== null || undefined}
        aria-describedby={notice !== null ? `${id}-error` : undefined}
      />
      {notice ? (
        <FieldError id={`${id}-error`} role="alert">
          {notice}
        </FieldError>
      ) : null}
      <Button type="submit" size="sm" className="w-fit" pending={pending}>
        {confirmLabel}
      </Button>
    </form>
  );
}

/**
 * Conferma dell'identità sul posto, quando l'ultimo accesso è più vecchio di 24 ore: password o
 * passkey aprono una sessione nuova senza lasciare la pagina, poi la modifica prosegue. Chi accede
 * soltanto con Google o eBay esce e rientra. Per le passkey di un admin vale solo la passkey.
 */
export function ConfirmIdentity({
  methods,
  passkeyOnly,
  actionPath,
  returnTo,
  body,
  currentSession,
  onConfirmed,
  onCancel,
}: {
  methods: SignInMethods;
  passkeyOnly: boolean;
  actionPath: string;
  /** Pagina a cui tornare dopo l'uscita e il nuovo accesso. */
  returnTo: string;
  /** Motivo della conferma: accesso oltre 24 ore, passkey dell'admin o cancellazione. */
  body: string;
  currentSession: string | null;
  onConfirmed: () => void;
  onCancel: () => void;
}) {
  const { access: t, common } = useCopy().t;
  const { preview } = useLinks();
  const fetcher = useFetcher<ConfirmResult>();
  const [passkeyError, setPasskeyError] = useState<PasskeyFailure | null>(null);
  const [pending, setPending] = useState(false);
  // Metodo dell'ultimo invio: `pending` torna falso prima che arrivi l'esito.
  const [submitted, setSubmitted] = useState<"password" | "passkey" | null>(null);
  const id = useId();
  const result = fetcher.state === "idle" ? fetcher.data : undefined;
  useFetcherResult(fetcher, (confirmed) => {
    if (confirmed.ok) onConfirmed();
    // Solo se una passkey di un altro account ha davvero aperto la sua sessione la pagina si rilegge.
    else if (confirmed.switched) window.location.reload();
  });
  const submit = (method: "password" | "passkey", fields: Record<string, string>) => {
    setSubmitted(method);
    void fetcher.submit(
      { intent: "conferma-accesso", metodo: method, ...fields },
      { method: "post", action: actionPath },
    );
  };
  const password = methods.accounts.password && !passkeyOnly;
  const passkey = methods.passkeys.length > 0;
  const passkeyNotice = resolvePasskeyNotice(passkeyError, result, submitted, t.passkeyErrors);
  const passwordNotice = result?.ok === false ? (result.notice ?? null) : null;
  const confirmWithPasskey = async () => {
    setPasskeyError(null);
    setPending(true);
    try {
      // Nell'anteprima la passkey non si apre: la conferma va subito alla route simulata.
      if (preview) return submit("passkey", {});
      const authClient = await loadPasskeyClient();
      if (!authClient) return setPasskeyError("unsupported");
      const signed = await authClient.signIn.passkey();
      if (signed.error) return setPasskeyError(passkeyFailure(signed.error));
      submit("passkey", { precedente: currentSession ?? "" });
    } catch (failure) {
      setPasskeyError(passkeyFailure(failure));
    } finally {
      setPending(false);
    }
  };
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t.confirmTitle}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        {password ? (
          <ConfirmPasswordForm
            id={id}
            label={t.password}
            confirmLabel={t.confirm}
            notice={passwordNotice}
            pending={fetcher.state !== "idle"}
            onSubmit={(value) => submit("password", { password: value })}
          />
        ) : null}
        {passkey ? (
          <div className="grid gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-fit"
              disabled={fetcher.state !== "idle"}
              pending={pending}
              onClick={() => void confirmWithPasskey()}
            >
              <KeyRound aria-hidden="true" data-icon="inline-start" />
              {t.confirmPasskey}
            </Button>
            {passkeyNotice ? <FieldError role="alert">{passkeyNotice}</FieldError> : null}
          </div>
        ) : null}
        {passkeyOnly ? null : (
          <div className="grid justify-items-start gap-2 text-sm text-muted-foreground">
            <p>{t.confirmOther}</p>
            <form method="post" action={actionPath}>
              <input type="hidden" name="returnTo" value={returnTo} />
              <Button type="submit" variant="outline" size="sm" name="intent" value="riautentica">
                {t.signOutSignIn}
              </Button>
            </form>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{common.cancel}</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
