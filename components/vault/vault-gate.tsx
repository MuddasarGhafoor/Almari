"use client";

import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { BackButton, EntryScreen } from "@/components/entry-screen";
import { SignOutDialog } from "@/components/vault/account-dialogs";
import { Footer, Intro, RecoverForm, SaveRecoveryKey, TextButton, UnlockForm } from "@/components/vault/entry-parts";
import {
  DigitsInput,
  EmailField,
  FormMessage,
  NewPasswordFields,
  PasswordField,
  readEmail,
  readNewPassword,
  readText,
  SubmitButton,
  useForm,
  useWork,
} from "@/components/vault/form";
import { NotesApp } from "@/components/vault/notes-app";
import { PrivateDoor } from "@/components/vault/private-door";
import { useVaultActions, useVaultState } from "@/components/vault/vault-provider";
import { appName, NEW_ACCOUNT } from "@/lib/site";

/** Decides what to show: sign in, the password, the new recovery key, or the notes. */
export function VaultGate() {
  const state = useVaultState();
  const { recoveryKeySaved } = useVaultActions();

  if (state.status === "loading") return null;
  if (state.status === "open" && !state.recoveryKey) {
    return (
      <PrivateDoor>
        {/* For useSearchParams. Only around the notes: around this whole component, React would load
            it later than the provider and find a different screen than the server sent. */}
        <Suspense fallback={null}>
          {/* A new app for each space, so nothing from one stays in the other: search, selection, dialogs. */}
          <NotesApp key={state.private ? "private" : "normal"} />
        </Suspense>
      </PrivateDoor>
    );
  }

  return (
    <EntryScreen>
      {state.status === "unavailable" && (
        <Intro title="Your browser is blocking storage">
          Notes can&apos;t be opened in a private window or with storage turned off. Open {appName} in a normal window.
        </Intro>
      )}
      {state.status === "signed-out" && <SignedOutScreen />}
      {state.status === "locked" && <LockedScreen key={state.account.userId} />}
      {state.status === "open" && state.recoveryKey && <SaveRecoveryKey recoveryKey={state.recoveryKey} onSaved={recoveryKeySaved} />}
    </EntryScreen>
  );
}

function SignedOutScreen() {
  // Only drawn in the browser, so the address can be read right away.
  const [fromHome] = useState(() => window.location.hash === NEW_ACCOUNT);
  const [screen, setScreen] = useState<"start" | "sign-in" | "sign-up" | "recover">("start");
  useEffect(() => {
    if (window.location.hash === NEW_ACCOUNT) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  if (screen === "start" && fromHome) return <SignUp onSignIn={() => setScreen("sign-in")} />;
  if (screen === "sign-up") return <SignUp onSignIn={() => setScreen("sign-in")} onBack={() => setScreen("sign-in")} />;
  if (screen === "recover") return <RecoverForm onBack={() => setScreen("sign-in")} />;
  return <SignInForm onNew={() => setScreen("sign-up")} onForgot={() => setScreen("recover")} />;
}

function SignInForm({ onNew, onForgot }: { onNew: () => void; onForgot: () => void }) {
  const { signIn } = useVaultActions();
  const { busy, error, onSubmit } = useForm((form) => signIn(readEmail(form), readText(form, "password")));
  return (
    <>
      <BackButton />
      <Intro title={`Sign in to ${appName}`} />
      <form onSubmit={onSubmit} className="space-y-4">
        <EmailField />
        <PasswordField />
        <FormMessage error={error} />
        <SubmitButton busy={busy}>Sign in</SubmitButton>
        <TextButton onClick={onForgot}>Forgot your password?</TextButton>
      </form>
      <Footer text="New here?" action="Create an account" onClick={onNew} />
    </>
  );
}

/** Without `onBack`, the arrow goes to the home page. */
function SignUp({ onSignIn, onBack }: { onSignIn: () => void; onBack?: () => void }) {
  const { sendCode } = useVaultActions();
  const [details, setDetails] = useState<{ email: string; password: string } | null>(null);
  const [typedEmail, setTypedEmail] = useState("");
  const { busy, error, onSubmit } = useForm(async (form) => {
    const next = { email: readEmail(form), password: readNewPassword(form) };
    await sendCode(next.email);
    setTypedEmail(next.email);
    setDetails(next);
  });

  if (details) return <EmailCode {...details} onBack={() => setDetails(null)} />;
  return (
    <>
      <BackButton onClick={onBack} />
      <Intro title="Create an account">
        Your password locks your notes before they leave this device, so not even {appName} can read them.
      </Intro>
      <form onSubmit={onSubmit} className="space-y-4">
        <EmailField initial={typedEmail} />
        <NewPasswordFields label="Password" />
        <FormMessage error={error} />
        <SubmitButton busy={busy}>Continue</SubmitButton>
      </form>
      <Footer text="Have an account?" action="Sign in" onClick={onSignIn} />
    </>
  );
}

function EmailCode({ email, password, onBack }: { email: string; password: string; onBack: () => void }) {
  const { sendCode, signUp } = useVaultActions();
  const [code, setCode] = useState("");
  const { busy, error, run } = useWork();

  const finish = (value: string) =>
    run(async () => {
      try {
        await signUp(email, value, password);
      } catch (reason) {
        setCode("");
        throw reason;
      }
    });
  const again = () =>
    run(async () => {
      await sendCode(email);
      toast.success("New code sent");
    });

  return (
    <>
      <BackButton onClick={onBack} />
      <Intro title="Check your email">
        We sent a code with 6 digits to <span className="font-medium break-words text-foreground">{email}</span>. It works for 15 minutes.
      </Intro>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void finish(code);
        }}
        className="space-y-4"
      >
        <DigitsInput length={6} label="Code from the email" value={code} onChange={setCode} onDone={finish} disabled={busy} />
        <FormMessage error={error} />
        <SubmitButton busy={busy}>Create account</SubmitButton>
        <TextButton onClick={again} disabled={busy}>
          Send a new code
        </TextButton>
      </form>
    </>
  );
}

/** The account is on this device, but the device isn't signed in anymore. */
function LockedScreen() {
  const state = useVaultState();
  const { unlock } = useVaultActions();
  const [recovering, setRecovering] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  if (state.status !== "locked") return null;
  const { account, notice } = state;

  if (recovering) return <RecoverForm email={account.email} onBack={() => setRecovering(false)} />;
  return (
    <>
      <BackButton />
      <UnlockForm title="Welcome back" text={notice ?? "Enter your password once. After that, your notes open right away on this device."} onPassword={unlock}>
        <TextButton onClick={() => setRecovering(true)}>Forgot your password?</TextButton>
      </UnlockForm>
      <Footer text={account.email} action="Sign out" onClick={() => setSigningOut(true)} />
      {signingOut && <SignOutDialog onClose={() => setSigningOut(false)} />}
    </>
  );
}
