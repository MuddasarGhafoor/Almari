"use client";

import { Suspense, useState } from "react";
import { Copy, Download, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/logo";
import { PasswordInput } from "@/components/password-input";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NotesApp } from "@/components/vault/notes-app";
import { useVaultActions, useVaultState } from "@/components/vault/vault-provider";
import { appName } from "@/lib/site";
import { MIN_PASSWORD_LENGTH, WrongSecretError } from "@/lib/vault/crypto";

/** Decides what to show: set up, unlock, save the recovery key, or the notes. */
export function VaultGate() {
  const state = useVaultState();

  if (state.status === "loading") return null;
  if (state.status === "open" && !state.newRecoveryKey) {
    return (
      // For useSearchParams. Only around the notes: around this whole component, React would load
      // it later than the provider and find a different screen than the server sent.
      <Suspense fallback={null}>
        <NotesApp />
      </Suspense>
    );
  }

  return (
    <>
      <header className="flex h-16 items-center justify-between px-4 sm:px-6">
        <Logo />
        <ThemeToggle />
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-10 sm:py-16">
        {state.status === "unavailable" && (
          <Intro title="Your browser is blocking storage">
            Notes can&apos;t be saved in a private window or with storage turned off. Open {appName} in a normal window.
          </Intro>
        )}
        {state.status === "new" && <CreateForm />}
        {state.status === "locked" && <LockedScreen />}
        {state.status === "open" && state.newRecoveryKey && <SaveRecoveryKey recoveryKey={state.newRecoveryKey} />}
      </main>
    </>
  );
}

function Intro({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-8 space-y-2">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="text-pretty text-muted-foreground">{children}</p>
    </div>
  );
}

/** Runs a form's work once at a time and shows what went wrong. */
function useSubmit(work: (form: FormData) => Promise<void>, wrongSecret: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await work(form);
    } catch (reason) {
      if (reason instanceof WrongSecretError) setError(wrongSecret);
      else if (reason instanceof FormError) setError(reason.message);
      else {
        console.error("[vault]", reason);
        setError("Something went wrong. Try again.");
      }
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, onSubmit };
}

class FormError extends Error {}

function readNewPassword(form: FormData): string {
  const password = String(form.get("password"));
  if (password.length < MIN_PASSWORD_LENGTH) throw new FormError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
  if (password !== form.get("repeat")) throw new FormError("The two passwords are different.");
  return password;
}

function NewPasswordFields() {
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="password">New password</Label>
        <PasswordInput id="password" name="password" autoComplete="new-password" required aria-describedby="password-hint" />
        <p id="password-hint" className="text-sm text-muted-foreground">
          At least {MIN_PASSWORD_LENGTH} characters. A few random words work well.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="repeat">Repeat the password</Label>
        <PasswordInput id="repeat" name="repeat" autoComplete="new-password" required />
      </div>
    </>
  );
}

function SubmitButton({ busy, children }: { busy: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" size="lg" className="h-10 w-full" disabled={busy}>
      {busy && <LoaderCircle className="animate-spin" />}
      {children}
    </Button>
  );
}

const FormMessage = ({ error }: { error: string | null }) => (
  <p role="alert" className="text-sm text-destructive empty:hidden">
    {error}
  </p>
);

function CreateForm() {
  const { create } = useVaultActions();
  const { busy, error, onSubmit } = useSubmit((form) => create(readNewPassword(form)), "");
  return (
    <>
      <Intro title={`Set up ${appName}`}>Your password locks every note on this device. Nobody else can open them.</Intro>
      <form onSubmit={onSubmit} className="space-y-5">
        <NewPasswordFields />
        <FormMessage error={error} />
        <SubmitButton busy={busy}>Create</SubmitButton>
        <p className="rounded-lg border bg-card p-3 text-sm text-muted-foreground">
          Test version: notes are saved only in this browser, not online yet.
        </p>
      </form>
    </>
  );
}

function LockedScreen() {
  const [recovering, setRecovering] = useState(false);
  return recovering ? (
    <RecoverForm onBack={() => setRecovering(false)} />
  ) : (
    <UnlockForm onForgot={() => setRecovering(true)} />
  );
}

function UnlockForm({ onForgot }: { onForgot: () => void }) {
  const { unlock } = useVaultActions();
  const { busy, error, onSubmit } = useSubmit(
    (form) => unlock({ password: String(form.get("password")) }),
    "That password isn't right. Try again.",
  );
  return (
    <>
      <Intro title="Welcome back">Enter your password to unlock your notes.</Intro>
      <form onSubmit={onSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <PasswordInput id="password" name="password" autoComplete="current-password" required autoFocus />
        </div>
        <FormMessage error={error} />
        <SubmitButton busy={busy}>Unlock</SubmitButton>
        <Button type="button" variant="ghost" className="w-full" onClick={onForgot}>
          Forgot your password?
        </Button>
      </form>
    </>
  );
}

function RecoverForm({ onBack }: { onBack: () => void }) {
  const { recover } = useVaultActions();
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    await recover(String(form.get("recovery-key")), readNewPassword(form));
    toast.success("New password saved");
  }, "That recovery key isn't right. Check it and try again.");
  return (
    <>
      <Intro title="Use your recovery key">Enter the key you saved when you started, then choose a new password.</Intro>
      <form onSubmit={onSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="recovery-key">Recovery key</Label>
          <Input
            id="recovery-key"
            name="recovery-key"
            className="h-10 font-mono"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            required
            autoFocus
          />
        </div>
        <NewPasswordFields />
        <FormMessage error={error} />
        <SubmitButton busy={busy}>Save password and unlock</SubmitButton>
        <Button type="button" variant="ghost" className="w-full" onClick={onBack}>
          Back
        </Button>
      </form>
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
      <div className="space-y-5">
        <p data-testid="recovery-key" className="grid grid-cols-4 gap-x-2 gap-y-3 rounded-xl border bg-card p-5 text-center font-mono text-lg">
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
          className="h-10 w-full"
          onClick={() => (saved ? recoveryKeySaved() : setError("Save the key first, then tick the box."))}
        >
          Continue
        </Button>
      </div>
    </>
  );
}
