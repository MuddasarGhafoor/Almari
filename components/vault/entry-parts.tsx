"use client";

import { useState } from "react";
import { Copy, Download, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { BackButton } from "@/components/entry-screen";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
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
import { useVaultActions } from "@/components/vault/vault-provider";
import { appName } from "@/lib/site";

/** Parts of the screens before the notes and of the screen before the private notes. */

/** `error` takes the place of the text, so nothing on the screen moves. */
export function Intro({ title, error, children }: { title: string; error?: string | null; children?: React.ReactNode }) {
  return (
    <div className="space-y-2 text-center not-last:mb-6">
      <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
      {error ? (
        <p role="alert" className="text-sm text-pretty text-destructive">
          {error}
        </p>
      ) : (
        children && <p className="text-sm text-pretty text-muted-foreground">{children}</p>
      )}
    </div>
  );
}

/** A quiet second choice below the main button */
export const TextButton = (props: React.ComponentProps<typeof Button>) => (
  <Button type="button" variant="ghost" size="lg" className="w-full font-normal text-muted-foreground" {...props} />
);

/** The last line, below a rule: a few words and one thing to do */
export function Footer({ text, action, onClick }: { text: string; action: string; onClick: () => void }) {
  return (
    <div className="mt-4 flex items-center justify-center gap-0.5 border-t pt-4 text-sm">
      <p className="min-w-0 truncate text-muted-foreground">{text}</p>
      <Button variant="ghost" size="lg" onClick={onClick} className="px-2">
        {action}
      </Button>
    </div>
  );
}

export function UnlockForm({
  title,
  text,
  action = "Unlock",
  noAutofill,
  onPassword,
  children,
}: {
  title: string;
  text: string;
  action?: string;
  noAutofill?: boolean;
  onPassword: (password: string) => Promise<void>;
  /** Other choices, below the button */
  children: React.ReactNode;
}) {
  const { busy, error, onSubmit } = useForm((form) => onPassword(readText(form, "password")));
  return (
    <>
      <Intro title={title}>{text}</Intro>
      <form onSubmit={onSubmit} className="space-y-4">
        <PasswordField autoFocus noAutofill={noAutofill} />
        <FormMessage error={error} />
        <SubmitButton busy={busy}>{action}</SubmitButton>
        {children}
      </form>
    </>
  );
}

/** Forgot the password: the recovery key sets a new one. */
export function RecoverForm({ email, onBack, onDone }: { email?: string; onBack: () => void; onDone?: () => void }) {
  const { recover } = useVaultActions();
  const { busy, error, onSubmit } = useForm(async (form) => {
    await recover(readEmail(form), readText(form, "recovery-key"), readNewPassword(form));
    toast.success("New password saved");
    onDone?.();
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

export function SaveRecoveryKey({
  recoveryKey,
  title = "Save your recovery key",
  text = "This is the only way back in if you forget your password. Without both, your notes are gone for good.",
  onSaved,
}: {
  recoveryKey: string;
  title?: string;
  text?: string;
  onSaved: () => void | Promise<void>;
}) {
  const [saved, setSaved] = useState(false);
  const { busy, error, run, setError } = useWork();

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
      <Intro title={title}>{text}</Intro>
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
          disabled={busy}
          onClick={() => (saved ? run(async () => onSaved()) : setError("Save the key first, then tick the box."))}
        >
          {busy && <LoaderCircle className="animate-spin" />}
          Continue
        </Button>
      </div>
    </>
  );
}
