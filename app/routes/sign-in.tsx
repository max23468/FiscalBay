import { cn } from "cn";
import { LogOut } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useLocation, useRouteLoaderData } from "react-router";

import { AccessNotice, VerifyEmail } from "~/components/access-notice";
import { BrandPanel } from "~/components/access/brand-panel";
import { EmailField, PasswordField } from "~/components/access/credential-fields";
import { ConfirmEmail } from "~/components/access/email-code";
import { useLastUsed } from "~/components/access/last-used";
import { EbayMark, GoogleMark } from "~/components/access/marks";
import { PasskeyButton, usePasskeySignIn } from "~/components/access/passkey-button";
import { usePasswordCheck } from "~/components/access/password-check";
import { rise } from "~/components/access/rise";
import { useCopy } from "~/components/copy-context";
import { DeleteAccount } from "~/components/delete-account";
import { useFieldErrors, type FieldErrors } from "~/components/form-validation";
import { LanguageSwitch } from "~/components/language-switch";
import { ProfileFields } from "~/components/profile-fields";
import { SiteFooter } from "~/components/site-footer";
import { SourceLinks } from "~/components/source-links";
import { Logo } from "~/components/standalone-page";
import { useTurnstile } from "~/components/turnstile";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "~/components/ui/field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";

import { areaPage } from "../account-area.server";
import { accessAction, accessLoader, type LoginMethod } from "../account-page.server";
import { appCopy, pageTitle } from "../app-copy";
import {
  accessPath,
  planChoice,
  planChoiceParam,
  privacyPath,
  securityReturnPath,
  termsPath,
} from "../app-links";
import type { SignupOpeningSource } from "../domain/signup-openings.server";
import { languageFromPath, localizedPath } from "../i18n";
import { clearAppBadge } from "../installed-app";
import { pageHeaders } from "../request-limits.server";
import { sourceParam } from "../signup-source";
import { turnstileActions } from "../turnstile";
import type { Route } from "./+types/sign-in";

export function meta({ location, loaderData }: Route.MetaArgs): Route.MetaDescriptors {
  const language = languageFromPath(location.pathname);
  const { access } = appCopy[language];
  const title = loaderData?.authenticated
    ? access.agreementTitle
    : loaderData?.resetToken
      ? access.passwordResetTitle
      : access.signIn;
  return [{ title: pageTitle(title) }, { name: "description", content: access.description }];
}

// Con Auth o database non disponibili l'accesso risponde 503 senza dati, come l'area.
export function loader({ request }: Route.LoaderArgs) {
  return areaPage(request, () => accessLoader(request));
}

export const headers = pageHeaders;

export function action({ request }: Route.ActionArgs) {
  return areaPage(request, () => accessAction(request));
}

/** Campi inviati da ricompilare dopo un errore, senza la password. */
type Remembered = { tab: string; values: Record<string, string> };

/** Ritorno alla Sicurezza chiesto dall'indirizzo, soltanto fra quelli ammessi. */
function useReturnTo() {
  const { language } = useCopy();
  const { search } = useLocation();
  return securityReturnPath(language, new URLSearchParams(search).get("returnTo"));
}

/**
 * Indirizzo dei moduli: conserva il ritorno alla Sicurezza anche quando l'errore resta qui, e la
 * provenienza che la registrazione salva sul nuovo account (D304).
 */
function useAccessAction() {
  const { language } = useCopy();
  const returnTo = useReturnTo();
  const arrival = useRouteLoaderData<{ arrival: string | null }>("root")?.arrival;
  const query = new URLSearchParams({
    ...(returnTo ? { returnTo } : {}),
    ...(arrival ? { [sourceParam]: arrival } : {}),
  });
  const path = localizedPath(language, accessPath);
  return query.size ? `${path}?${query}` : path;
}

/**
 * Termini obbligatori e marketing facoltativo, entrambi mai preselezionati. Il marketing manca per
 * chi ha già una scelta, che si cambia dalle Impostazioni.
 */
function AgreementFields({
  v,
  values,
  marketing = true,
}: {
  v: FieldErrors;
  values?: Record<string, string>;
  marketing?: boolean;
}) {
  const { t: copy, language } = useCopy();
  const t = copy.access;
  return (
    <div className="grid gap-4 rounded-lg bg-muted/50 p-3">
      {/* Come il consenso marketing: casella in alto e asterisco dentro la frase. */}
      <Field orientation="horizontal">
        <Checkbox
          id="termini"
          name="termini"
          required
          defaultChecked={values?.termini === "on"}
          aria-labelledby="terms-label"
          {...v.control("termini")}
        />
        <FieldContent>
          <FieldLabel htmlFor="termini" className="font-normal">
            <span id="terms-label">
              {t.terms.before}
              <a href={localizedPath(language, termsPath)} className="link-underline">
                {t.terms.terms}
              </a>
              {t.terms.middle}
              <a href={localizedPath(language, privacyPath)} className="link-underline">
                {t.terms.privacy}
              </a>
              {t.terms.after}
              <span aria-hidden="true"> *</span>
            </span>
          </FieldLabel>
        </FieldContent>
      </Field>
      {v.error("termini")}
      {marketing ? (
        <Field orientation="horizontal">
          <Checkbox
            id="marketing"
            name="marketing"
            defaultChecked={values?.marketing === "on"}
            aria-labelledby="marketing-label"
            aria-describedby="marketing-hint"
          />
          <FieldContent>
            <FieldLabel id="marketing-label" htmlFor="marketing" className="font-normal">
              {t.marketing}
            </FieldLabel>
            <FieldDescription id="marketing-hint">{t.marketingHint}</FieldDescription>
          </FieldContent>
        </Field>
      ) : null}
    </div>
  );
}

function ReturnToField() {
  const target = useReturnTo();
  return target ? <input type="hidden" name="returnTo" value={target} /> : null;
}

/** Offerta scelta in Prezzi, portata dalla registrazione alla pagina Piano. */
function PlanChoiceField() {
  const chosen = planChoice(new URLSearchParams(useLocation().search).get(planChoiceParam));
  return chosen ? <input type="hidden" name={planChoiceParam} value={chosen} /> : null;
}

function SocialForms({
  lastMethod,
  registering = false,
}: {
  lastMethod?: LoginMethod | null;
  registering?: boolean;
}) {
  const { t: copy } = useCopy();
  const formAction = useAccessAction();
  const t = copy.access;
  const google = useLastUsed(lastMethod === "google");
  const ebay = useLastUsed(lastMethod === "ebay");
  return (
    <form method="post" action={formAction} className="grid gap-2">
      <ReturnToField />
      <Button
        type="submit"
        variant="outline"
        name="intent"
        value="google"
        className="w-full"
        {...google.props}
      >
        <GoogleMark />
        {t.google}
        {google.badge}
      </Button>
      <Button
        type="submit"
        variant="outline"
        name="intent"
        value={registering ? "ebay-registrazione" : "ebay"}
        className="w-full"
        {...ebay.props}
      >
        <EbayMark />
        {t.ebay}
        {ebay.badge}
      </Button>
    </form>
  );
}

function OrSeparator() {
  const t = useCopy().t.access;
  return (
    <FieldSeparator className="*:data-[slot=field-separator-content]:bg-card">
      {t.or}
    </FieldSeparator>
  );
}

function SignInAlternatives({
  recovering,
  lastMethod,
  passkey,
}: {
  recovering: boolean;
  lastMethod: LoginMethod | null;
  passkey: ReturnType<typeof usePasskeySignIn>;
}) {
  if (recovering) return null;
  return (
    <>
      <OrSeparator />
      <div className="grid gap-2">
        <SocialForms lastMethod={lastMethod} />
        <PasskeyButton passkey={passkey} lastUsed={lastMethod === "passkey"} />
      </div>
    </>
  );
}

/** Scheda di accesso con email e password, con il recupero della password e le alternative. */
function SignInPanel({
  remembered,
  challenge,
  lastMethod,
  recovering,
  setRecovering,
}: {
  remembered: Remembered | null;
  challenge: boolean;
  lastMethod: LoginMethod | null;
  recovering: boolean;
  setRecovering: (recovering: boolean) => void;
}) {
  const { t: copy } = useCopy();
  const formAction = useAccessAction();
  const t = copy.access;
  const values = remembered?.values;
  const signIn = useFieldErrors(t.validation);
  const signInCheck = usePasswordCheck();
  // Il suggerimento delle passkey nel campo email resta attivo anche durante il recupero.
  const passkey = usePasskeySignIn(useReturnTo());
  // Il recupero passa sempre da Turnstile; l'accesso con password soltanto dopo alcuni tentativi
  // falliti dallo stesso IP.
  const recovery = useTurnstile(
    recovering ? turnstileActions.passwordReset : challenge ? turnstileActions.signIn : null,
  );
  return (
    <>
      {recovering ? <p className="text-muted-foreground">{t.passwordRecoveryBody}</p> : null}
      <form
        method="post"
        action={formAction}
        {...signIn.form}
        onBlur={signInCheck.prepare}
        onSubmit={(event) => {
          if (!signIn.check(event)) return;
          signInCheck.submit(event);
          recovery.submit(event);
        }}
      >
        <FieldGroup className="gap-3">
          <ReturnToField />
          <EmailField
            id="email"
            label={t.email}
            autoComplete="username webauthn"
            enterKeyHint={recovering ? "send" : "next"}
            defaultValue={remembered?.tab === "accedi" ? values?.email : undefined}
            v={signIn}
          />
          {recovering ? null : (
            <PasswordField
              id="password"
              label={t.password}
              autoComplete="current-password"
              v={signIn}
            />
          )}
          {recovering ? null : signInCheck.field}
          {recovery.field}
          <Button
            type="submit"
            className="w-full"
            name={recovering ? "intent" : undefined}
            value={recovering ? "recupera-password" : undefined}
          >
            {recovering ? t.passwordRecoverySend : t.signIn}
          </Button>
        </FieldGroup>
      </form>
      <Button
        type="button"
        variant="link"
        className="h-auto w-fit px-0 py-1"
        onClick={() => setRecovering(!recovering)}
      >
        {recovering ? t.backToSignIn : t.passwordRecovery}
      </Button>
      <SignInAlternatives recovering={recovering} lastMethod={lastMethod} passkey={passkey} />
    </>
  );
}

/** Un solo form visibile evita che il browser compili i campi dell'altra scheda. */
function AccessForms({
  remembered,
  initialTab,
  signUpBody,
  challenge,
  lastMethod,
  signupOpening,
}: {
  remembered: Remembered | null;
  initialTab: string;
  signUpBody: string;
  challenge: boolean;
  lastMethod: LoginMethod | null;
  signupOpening: SignupOpeningSource | null;
}) {
  const { t: copy, language } = useCopy();
  const formAction = useAccessAction();
  const t = copy.access;
  const [tab, setTab] = useState(initialTab);
  const [recovering, setRecovering] = useState(false);
  const values = remembered?.values;
  const signUp = useFieldErrors(t.validation);
  const signUpCheck = usePasswordCheck((input) => signUp.reject(input, t.leakedPassword));
  const registration = useTurnstile(turnstileActions.signUp);
  const openingSent = useRef(false);
  const reportOpening = useEffectEvent(() => {
    if (initialTab !== "registrati" || !signupOpening || remembered || openingSent.current) return;
    openingSent.current = true;
    void fetch(localizedPath(language, accessPath), {
      method: "POST",
      body: new URLSearchParams({ intent: "apertura-registrazione", origine: signupOpening }),
      credentials: "omit",
      referrerPolicy: "origin",
      keepalive: true,
    }).catch(() => {
      // Una misura mancante non interrompe l’accesso.
    });
  });
  useEffect(() => {
    reportOpening();
  }, []);
  return (
    <Tabs
      value={tab}
      onValueChange={(next) => {
        setTab(String(next));
        setRecovering(false);
      }}
      className="gap-4"
    >
      <TabsList aria-label={t.choose} className="w-full">
        <TabsTrigger value="accedi">{t.signIn}</TabsTrigger>
        <TabsTrigger value="registrati">{t.signUp}</TabsTrigger>
      </TabsList>
      <TabsContent value="accedi" keepMounted className={cn("grid gap-3", rise)}>
        <SignInPanel
          remembered={remembered}
          challenge={challenge}
          lastMethod={lastMethod}
          recovering={recovering}
          setRecovering={setRecovering}
        />
      </TabsContent>
      <TabsContent value="registrati" keepMounted className={cn("grid gap-5", rise)}>
        <p className="text-muted-foreground">{signUpBody}</p>
        <form
          method="post"
          action={formAction}
          {...signUp.form}
          // La verifica parte al primo campo toccato e il controllo della password all'uscita
          // dal campo: all'invio gli esiti sono di solito già pronti.
          onFocus={registration.prepare}
          onBlur={signUpCheck.prepare}
          onSubmit={(event) => {
            if (!signUp.check(event)) return;
            signUpCheck.submit(event);
            registration.submit(event);
          }}
        >
          <FieldGroup>
            <ProfileFields
              v={signUp}
              values={remembered?.tab === "registrati" ? values : undefined}
            />
            <EmailField
              id="signup-email"
              label={t.email}
              autoComplete="username"
              defaultValue={remembered?.tab === "registrati" ? values?.email : undefined}
              v={signUp}
            />
            <PasswordField
              id="signup-password"
              label={t.newPassword}
              autoComplete="new-password"
              enterKeyHint="next"
              v={signUp}
            />
            <AgreementFields
              v={signUp}
              values={remembered?.tab === "registrati" ? values : undefined}
            />
            {registration.field}
            <PlanChoiceField />
            <Button type="submit" name="intent" value="registrati" className="w-full">
              {t.signUp}
            </Button>
          </FieldGroup>
        </form>
        <OrSeparator />
        <SocialForms registering />
      </TabsContent>
    </Tabs>
  );
}

function ResetPassword({ token }: { token: string }) {
  const { t: copy, language } = useCopy();
  const formAction = useAccessAction();
  const t = copy.access;
  const v = useFieldErrors(t.validation);
  const passwordCheck = usePasswordCheck((input) => v.reject(input, t.leakedPassword));
  return (
    <form
      method="post"
      action={formAction}
      className="grid gap-4"
      {...v.form}
      onBlur={passwordCheck.prepare}
      onSubmit={(event) => {
        if (v.check(event)) passwordCheck.submit(event);
      }}
    >
      <h1 className="text-xl font-semibold">{t.passwordResetTitle}</h1>
      <input type="hidden" name="token" value={token} />
      <ReturnToField />
      <PasswordField id="reset-password" label={t.newPassword} autoComplete="new-password" v={v} />
      <Button type="submit" name="intent" value="reimposta-password">
        {t.passwordRecoveryConfirm}
      </Button>
      <a
        href={localizedPath(language, accessPath)}
        className="w-fit text-sm text-primary link-underline"
      >
        {t.backToSignIn}
      </a>
    </form>
  );
}

/** Passaggio per chi ha una sessione ma non ha ancora profilo o Termini correnti. */
function CompleteRegistration({
  needsProfile,
  needsAgreement,
  needsMarketing,
  suggestedName,
  remembered,
}: {
  needsProfile: boolean;
  needsAgreement: boolean;
  needsMarketing: boolean;
  suggestedName: { firstName: string; lastName: string };
  remembered: Remembered | null;
}) {
  const { t: copy } = useCopy();
  const formAction = useAccessAction();
  const t = copy.access;
  const values = remembered?.tab === "completa" ? remembered.values : undefined;
  const v = useFieldErrors(t.validation);
  return (
    <div className="grid gap-5">
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">{t.agreementTitle}</h1>
        <p className="text-sm text-muted-foreground">{t.agreementBody}</p>
      </div>
      <form method="post" action={formAction} {...v.form} onSubmit={(event) => void v.check(event)}>
        <FieldGroup>
          {needsProfile ? <ProfileFields v={v} values={values} suggested={suggestedName} /> : null}
          {needsAgreement ? (
            <AgreementFields v={v} values={values} marketing={needsMarketing} />
          ) : null}
          <Button type="submit" name="intent" value="completa" className="w-full">
            {t.agreementSubmit}
          </Button>
        </FieldGroup>
      </form>
    </div>
  );
}

function SignOutForm() {
  const { t: copy } = useCopy();
  const formAction = useAccessAction();
  const t = copy.access;
  return (
    <form method="post" action={formAction}>
      <Button type="submit" variant="outline" name="intent" value="esci">
        <LogOut aria-hidden="true" data-icon="inline-start" />
        {t.signOut}
      </Button>
    </form>
  );
}

function AccessPanel({
  loaderData,
  remembered,
  codeError,
}: {
  loaderData: Awaited<ReturnType<typeof loader>>;
  remembered: Remembered | null;
  codeError: string | null;
}) {
  const { t: copy } = useCopy();
  const t = copy.access;
  if (loaderData.authenticated) {
    return (
      <div className="grid gap-6">
        <CompleteRegistration
          needsProfile={loaderData.needsProfile}
          needsAgreement={loaderData.needsAgreement}
          needsMarketing={loaderData.needsMarketing}
          suggestedName={loaderData.suggestedName}
          remembered={remembered}
        />
        {/* Senza registrazione completa le Impostazioni non si aprono: la cancellazione è qui. */}
        <div className="border-t pt-4">
          <DeleteAccount
            email={loaderData.email}
            access={loaderData.deletion}
            actionPath={localizedPath(loaderData.language, accessPath)}
            inline
          />
        </div>
      </div>
    );
  }
  if (loaderData.resetToken) {
    return <ResetPassword token={loaderData.resetToken} />;
  }
  if (remembered?.tab === "conferma") {
    return (
      <ConfirmEmail
        email={remembered.values.email ?? ""}
        plan={remembered.values[planChoiceParam] || undefined}
        error={codeError}
      />
    );
  }
  return (
    <AccessForms
      remembered={remembered}
      initialTab={remembered && remembered.tab !== "completa" ? remembered.tab : loaderData.tab}
      signUpBody={loaderData.registrationRestricted ? t.registrationRestricted : t.signUpBody}
      challenge={loaderData.challenge}
      lastMethod={loaderData.lastMethod}
      signupOpening={loaderData.signupOpening ?? null}
    />
  );
}

/** Frase del marchio sui telefoni, assente nella pagina del codice, e titolo per i lettori. */
function AccessIntro({
  headline,
  title,
  tabs,
  confirming,
}: {
  headline: string;
  title: string;
  tabs: boolean;
  confirming: boolean;
}) {
  return (
    <>
      {confirming ? null : (
        <div className="grid gap-2 lg:hidden">
          <p className="text-2xl font-semibold text-balance">{headline}</p>
        </div>
      )}
      {/* Completamento, nuova password e codice hanno un titolo visibile; le schede no. */}
      {tabs ? <h1 className="sr-only">{title}</h1> : null}
    </>
  );
}

/** Esito da mostrare: quello del modulo inviato o quello arrivato con l'indirizzo. */
function formOutcome(
  loaderData: Route.ComponentProps["loaderData"],
  actionData: Route.ComponentProps["actionData"],
) {
  // Gli esiti della cancellazione arrivano al suo riquadro: qui soltanto quelli dei moduli.
  const form = actionData && "remembered" in actionData ? actionData : null;
  const notice = form?.notice ?? loaderData.notice;
  const remembered = form?.remembered ?? null;
  const confirming = remembered?.tab === "conferma";
  // Il codice errato si legge sotto le caselle, dove si corregge.
  const codeError = confirming && notice?.key === "codice-errato" ? notice.text : null;
  return { notice, remembered, confirming, codeError };
}

/** Accesso, registrazione e completamento: marchio a sinistra, form a destra. */
export default function SignIn({ loaderData, actionData }: Route.ComponentProps) {
  const { key } = useLocation();
  return <AccessPage key={key} loaderData={loaderData} actionData={actionData} />;
}

function AccessPage({
  loaderData,
  actionData,
}: Pick<Route.ComponentProps, "loaderData" | "actionData">) {
  // Al ritorno dalla posta React Router rilegge la sessione e scarta l'esito del POST.
  // Conservalo nella pagina corrente, finché un altro invio o una navigazione lo sostituisce.
  const [lastAction, setLastAction] = useState(actionData);
  if (actionData && actionData !== lastAction) setLastAction(actionData);
  const { language } = loaderData;
  const { notice, remembered, confirming, codeError } = formOutcome(
    loaderData,
    actionData ?? lastAction,
  );
  const t = appCopy[language].access;
  // L'uscita e la sessione scaduta arrivano qui: l'icona dell'app installata non conta più nulla.
  const signedOut = !loaderData.authenticated;
  useEffect(() => {
    if (signedOut) clearAppBadge();
  }, [signedOut]);
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <BrandPanel />
      <main className="flex flex-col px-4 py-4 sm:px-8 lg:px-12">
        <header className="flex items-center justify-between gap-4">
          <Logo className="h-7 w-auto lg:invisible" />
          <LanguageSwitch
            label={t.language}
            current={language}
            hrefFor={(code) => localizedPath(code, accessPath)}
          />
        </header>
        <div
          className={cn(
            "mx-auto grid w-full flex-1 gap-4 py-4 sm:max-w-md",
            !loaderData.authenticated && loaderData.resetToken
              ? "content-start lg:content-center"
              : "content-center",
          )}
        >
          <AccessIntro
            headline={t.headline}
            title={t.choose}
            tabs={!loaderData.authenticated && !loaderData.resetToken && !confirming}
            confirming={confirming}
          />
          <AccessNotice notice={codeError ? null : notice} />
          {loaderData.authenticated ? (
            <VerifyEmail email={loaderData.email} verified={loaderData.emailVerified} />
          ) : null}
          <div className={cn("rounded-2xl border bg-card p-4 shadow-sm sm:p-5", rise)}>
            {confirming ? null : (
              <p className="mb-3 text-sm text-muted-foreground">{t.requiredFields}</p>
            )}
            <AccessPanel loaderData={loaderData} remembered={remembered} codeError={codeError} />
          </div>
          {loaderData.authenticated ? <SignOutForm /> : null}
        </div>
        <SiteFooter className="w-full pb-2 sm:max-w-md" />
        <SourceLinks />
      </main>
    </div>
  );
}
