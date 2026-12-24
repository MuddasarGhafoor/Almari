"use client";

import { Suspense, useEffect, useState } from "react";
import { Copy, Download } from "lucide-react";
import { toast } from "sonner";
import { BackButton, EntryScreen } from "@/components/entry-screen";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SignOutDialog } from "@/components/vault/account-dialogs";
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
import { NewPin } from "@/components/vault/new-pin";
import { NotesApp } from "@/components/vault/notes-app";
import { useVaultActions, useVaultState } from "@/components/vault/vault-provider";
import { appName, NEW_ACCOUNT } from "@/lib/site";
import { PIN_LENGTH } from "@/lib/vault/crypto";

/** Decides what to show: sign in, unlock, the steps after signing in, or the notes. */
export function VaultGate() {
  const state = useVaultState();

  if (state.status === "loading") return null;
  if (state.status === "open" && !state.setup) {
    return (
      // For useSearchParams. Only around the notes: around this whole component, React would load
      // it later than the provider and find a different screen than the server sent.
      <Suspense fallback={null}>
        <NotesApp />
      </Suspense>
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
      {state.status === "open" && state.setup?.recoveryKey && <SaveRecoveryKey recoveryKey={state.setup.recoveryKey} />}
      {state.status === "open" && state.setup && !state.setup.recoveryKey && <OfferPin raw={state.setup.raw} />}
    </EntryScreen>
  );
}

function Intro({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="space-y-2 text-center not-last:mb-6">
      <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
      {children && <p className="text-sm text-pretty text-muted-foreground">{children}</p>}
    </div>
  );
}

/** A quiet second choice below the main button */
const TextButton = (props: React.ComponentProps<typeof Button>) => (
  <Button type="button" variant="ghost" size="lg" className="w-full font-normal text-muted-foreground" {...props} />
);

/** The last line, below a rule: a few words and one thing to do */
function Footer({ text, action, onClick }: { text: string; action: string; onClick: () => void }) {
  return (
    <div className="mt-4 flex items-center justify-center gap-0.5 border-t pt-4 text-sm">
      <p className="min-w-0 truncate text-muted-foreground">{text}</p>
      <Button variant="ghost" size="lg" onClick={onClick} className="px-2">
        {action}
      </Button>
    </div>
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

function RecoverForm({ email, onBack }: { email?: string; onBack: () => void }) {
  const { recover } = useVaultActions();
  const { busy, error, onSubmit } = useForm(async (form) => {
    await recover(readEmail(form), readText(form, "recovery-key"), readNewPassword(form));
    toast.success("New password saved");
  }, "That recovery key isn't right. Check it and try again.");
  return (
    <>
      <BackButton onClick={onBack} />
      <Intro title="Use your recovery key">
        Enter the key you saved when you made your account, then choose a new password. Your other devices are signed out.
      </Intro>
      <form onSubmit={onSubmit} className="space-y-4">
        <EmailField fixed={email} />
        <div className="space-y-2">
          <Label htmlFor="recovery-key">Recovery key</Label>
          <Input
            id="recovery-key"
            name="recovery-key"
            className="h-11 font-mono"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            required
          />
        </div>
        <NewPasswordFields />
        <FormMessage error={error} />
        <SubmitButton busy={busy}>Save password and sign in</SubmitButton>
      </form>
    </>
  );
}

/** This device has an account: open it with the PIN or the password. */
function LockedScreen() {
  const state = useVaultState();
  const [screen, setScreen] = useState<"unlock" | "password" | "recover">("unlock");
  const [signingOut, setSigningOut] = useState(false);
  if (state.status !== "locked") return null;
  const { account, notice } = state;

  if (screen === "recover") return <RecoverForm email={account.email} onBack={() => setScreen("password")} />;
  return (
    <>
      <BackButton onClick={account.pin && screen === "password" ? () => setScreen("unlock") : undefined} />
      {account.pin && screen === "unlock" ? (
        <PinForm onPassword={() => setScreen("password")} />
      ) : (
        <UnlockForm notice={notice} onForgot={() => setScreen("recover")} />
      )}
      <Footer text={account.email} action="Sign out" onClick={() => setSigningOut(true)} />
      {signingOut && <SignOutDialog onClose={() => setSigningOut(false)} />}
    </>
  );
}

function PinForm({ onPassword }: { onPassword: () => void }) {
  const { unlockPin } = useVaultActions();
  const [pin, setPin] = useState("");
  const { busy, error, run, setError } = useWork();

  const check = (value: string) =>
    run(async () => {
      const problem = await unlockPin(value);
      setPin("");
      if (problem) setTimeout(() => setError(problem));
    });

  return (
    <>
      <Intro title="Welcome back">Enter your PIN</Intro>
      <div className="space-y-4">
        <DigitsInput
          length={PIN_LENGTH}
          label="PIN"
          masked
          value={pin}
          onChange={(value) => {
            setPin(value);
            if (value) setError(null);
          }}
          onDone={check}
          disabled={busy}
        />
        {/* Keeps its line free, so nothing moves after a wrong PIN. */}
        <div className="-my-2 min-h-5">
          <FormMessage error={error} />
        </div>
        <TextButton onClick={onPassword}>Use your password</TextButton>
      </div>
    </>
  );
}

function UnlockForm({ notice, onForgot }: { notice?: string; onForgot: () => void }) {
  const { unlock } = useVaultActions();
  const { busy, error, onSubmit } = useForm((form) => unlock(readText(form, "password")));
  return (
    <>
      <Intro title="Welcome back">{notice ?? "Enter your password"}</Intro>
      <form onSubmit={onSubmit} className="space-y-4">
        <PasswordField autoFocus />
        <FormMessage error={error} />
        <SubmitButton busy={busy}>Unlock</SubmitButton>
        <TextButton onClick={onForgot}>Forgot your password?</TextButton>
      </form>
    </>
  );
}

function OfferPin({ raw }: { raw: Uint8Array<ArrayBuffer> }) {
  const { setPin, finishSetup } = useVaultActions();
  return (
    <>
      <Intro title="Open faster with a PIN">
        Only for this device. After five wrong tries it stops working and {appName} asks for your password.
      </Intro>
      <div className="space-y-4">
        <NewPin
          onSave={async (pin) => {
            await setPin({ raw }, pin);
            finishSetup();
            toast.success("PIN saved");
          }}
        />
        <TextButton onClick={finishSetup}>Not now</TextButton>
      </div>
    </>
  );
}

function SaveRecoveryKey({ recoveryKey }: { recoveryKey: string }) {
  const { recoveryKeySaved } = useVaultActions();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const copy = () =>
    navigator.clipboard.writeText(recoveryKey).then(
      () => toast.success("Recovery key copied"),
      () => toast.error("Couldn't copy. Select the key and copy it yourself."),
    );

  const download = () => {
    const url = URL.createObjectURL(new Blob([`${appName} recovery key\n\n${recoveryKey}\n`], { type: "text/plain" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: `${appName.toLowerCase()}-recovery-key.txt` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <Intro title="Save your recovery key">
        This is the only way back in if you forget your password. Without both, your notes are gone for good.
      </Intro>
      <div className="space-y-4">
        <p data-testid="recovery-key" className="grid grid-cols-4 gap-x-2 gap-y-3 rounded-xl border bg-card px-3 py-5 text-center font-mono text-lg sm:bg-background">
          {recoveryKey.split("-").map((group, index) => (
            <span key={index}>{group}</span>
          ))}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="lg" onClick={copy}>
            <Copy /> Copy
          </Button>
          <Button variant="outline" size="lg" onClick={download}>
            <Download /> Download
          </Button>
        </div>
        <Label className="flex items-start gap-3 leading-snug font-normal">
          <Checkbox
            checked={saved}
            onCheckedChange={(checked) => {
              setSaved(checked);
              setError(null);
            }}
          />
          I saved it somewhere safe, such as a password manager or on paper.
        </Label>
        <FormMessage error={error} />
        <Button
          size="lg"
          className="h-11 w-full"
          onClick={() => (saved ? recoveryKeySaved() : setError("Save the key first, then tick the box."))}
        >
          Continue
        </Button>
      </div>
    </>
  );
}
