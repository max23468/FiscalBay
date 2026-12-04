import { useCopy } from "~/components/copy-context";
import { useFieldErrors } from "~/components/form-validation";
import { ProfileInput } from "~/components/profile-fields";
import { Button } from "~/components/ui/button";
import { FieldLabel, FieldLegend, FieldSet } from "~/components/ui/field";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";

import type { AccountView } from "../../view-models";
import type { Draft } from "./unsaved";

/**
 * Profilo: informazioni personali minime raccolte alla registrazione, incluso il tipo di account
 * modificabile fra privato e azienda. La bozza appartiene alla pagina, che ne tiene l'avviso
 * d'uscita.
 */
export function ProfileSection({
  account,
  form,
}: {
  account: Pick<AccountView, "profile">;
  form: Draft<Record<string, string>>;
}) {
  const { t } = useCopy();
  const v = useFieldErrors(t.access.validation);
  const { draft, setDraft, dirty, submit, action } = form;
  const accountType =
    draft.tipo ?? (account.profile.accountType === "business" ? "azienda" : "privato");
  const business = accountType === "azienda";
  // Ogni campo è obbligatorio: niente asterischi né legenda, l'errore lo spiega accanto.
  const field = (name: "nome" | "cognome" | "ragione_sociale", id: string, className?: string) => (
    <ProfileInput
      name={name}
      id={id}
      v={v}
      marked={false}
      className={className}
      value={draft[name] ?? ""}
      disabled={!v.ready || action.pending}
      onChange={(event) => {
        const value = event.currentTarget.value;
        setDraft((current) => ({ ...current, [name]: value }));
      }}
    />
  );
  return (
    <form
      className="grid gap-4"
      {...v.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (!dirty || action.pending) return;
        if (!v.check(event)) return;
        submit({
          tipo: accountType,
          ragione_sociale: business ? (draft.ragione_sociale ?? "") : "",
        });
      }}
    >
      <FieldSet className="max-w-2xl">
        <FieldLegend variant="label" id="profile-account-type-label">
          {t.profile.accountType}
        </FieldLegend>
        <RadioGroup
          name="tipo"
          value={accountType}
          disabled={!v.ready || action.pending}
          onValueChange={(next) =>
            setDraft((current) => ({
              ...current,
              tipo: String(next),
              ...(next === "privato" ? { ragione_sociale: "" } : {}),
            }))
          }
          aria-labelledby="profile-account-type-label"
          className="grid max-w-sm grid-cols-2 gap-2"
        >
          {(["privato", "azienda"] as const).map((value) => (
            <FieldLabel
              key={value}
              className="w-full rounded-lg border border-input/40 px-3 py-2 font-normal transition-colors duration-(--duration-quick) has-data-checked:border-primary has-data-checked:bg-info-surface"
            >
              <RadioGroupItem value={value} aria-labelledby={`profile-account-type-${value}`} />
              <span id={`profile-account-type-${value}`}>
                {value === "privato" ? t.access.private : t.access.business}
              </span>
            </FieldLabel>
          ))}
        </RadioGroup>
      </FieldSet>
      <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
        {field("nome", "profile-name")}
        {field("cognome", "profile-last-name")}
        {business ? field("ragione_sociale", "profile-company", "sm:col-span-2") : null}
      </div>
      <Button type="submit" className="w-fit" disabled={!dirty} pending={action.pending}>
        {action.pending ? t.common.saving : t.common.save}
      </Button>
      {action.result ? (
        <p
          role={action.result.ok ? "status" : "alert"}
          className={action.result.ok ? "text-sm text-muted-foreground" : "text-sm text-danger"}
        >
          {action.result.notice}
        </p>
      ) : null}
    </form>
  );
}
