"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { ApiError, OfflineError } from "@/lib/vault/api";
import { MIN_PASSWORD_LENGTH, WrongSecretError } from "@/lib/vault/crypto";

/** Parts shared by the forms for the account, password and PIN. */

export class FormError extends Error {}

/** Runs work once at a time and says what went wrong. */
export function useWork(wrongSecret = "That password isn't right. Try again.") {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (reason) {
      if (reason instanceof WrongSecretError) setError(wrongSecret);
      else if (reason instanceof FormError || reason instanceof ApiError || reason instanceof OfflineError) setError(reason.message);
      else {
        console.error("[vault]", reason);
        setError("Something went wrong. Try again.");
      }
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

export function useForm(work: (form: FormData) => Promise<void>, wrongSecret?: string) {
  const { run, ...rest } = useWork(wrongSecret);
  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(() => work(form));
  };
  return { ...rest, onSubmit };
}

export const readText = (form: FormData, name: string) => String(form.get(name) ?? "");
export const readEmail = (form: FormData) => readText(form, "email").trim().toLowerCase();

export function readNewPassword(form: FormData): string {
  const password = readText(form, "new-password");
  if (password.length < MIN_PASSWORD_LENGTH) throw new FormError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
  if (password !== form.get("repeat")) throw new FormError("The two passwords are different.");
  return password;
}

/** With `fixed`, for the account that is on this device. `initial` was typed before. */
export function EmailField({ fixed, initial }: { fixed?: string; initial?: string }) {
  return (
    <div className="space-y-2">
      <Label htmlFor="email">Email</Label>
      <Input
        id="email"
        name="email"
        type="email"
        className="h-10 in-data-entry:h-11"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={254}
        defaultValue={fixed ?? initial}
        readOnly={fixed !== undefined}
        required
        autoFocus={fixed === undefined}
      />
    </div>
  );
}

/**
 * `noAutofill` is for the private notes: a password saved in the browser would let anyone with this
 * device in. Browsers ignore "off" for passwords, but never fill a code field.
 */
export function PasswordField({ label = "Password", autoFocus, noAutofill }: { label?: string; autoFocus?: boolean; noAutofill?: boolean }) {
  return (
    <div className="space-y-2">
      <Label htmlFor="password">{label}</Label>
      <PasswordInput
        id="password"
        name="password"
        autoComplete={noAutofill ? "one-time-code" : "current-password"}
        required
        autoFocus={autoFocus}
      />
    </div>
  );
}

export function NewPasswordFields({ label = "New password" }: { label?: string }) {
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="new-password">{label}</Label>
        <PasswordInput id="new-password" name="new-password" autoComplete="new-password" required aria-describedby="password-hint" />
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

export function SubmitButton({ busy, children }: { busy: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" size="lg" className="h-10 w-full in-data-entry:h-11" disabled={busy}>
      {busy && <LoaderCircle className="animate-spin" />}
      {children}
    </Button>
  );
}

export const FormMessage = ({ error }: { error: string | null }) => (
  <p role="alert" className="text-sm text-destructive empty:hidden in-data-entry:text-center">
    {error}
  </p>
);

/** Boxes for a code or PIN. Calls `onDone` as soon as the last digit is typed. */
export function DigitsInput({
  length,
  label,
  masked,
  value,
  onChange,
  onDone,
  disabled,
}: {
  length: number;
  label: string;
  masked?: boolean;
  value: string;
  onChange: (value: string) => void;
  onDone: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <InputOTP
      maxLength={length}
      pattern="^[0-9]*$"
      inputMode="numeric"
      autoComplete={masked ? "off" : "one-time-code"}
      autoFocus
      value={value}
      // Not really disabled: that takes the focus away, which closes the keyboard on phones.
      onChange={(next) => !disabled && onChange(next)}
      onComplete={(next: string) => !disabled && onDone(next)}
      aria-disabled={disabled}
      containerClassName={cn("in-data-entry:justify-center", disabled && "opacity-50")}
      aria-label={label}
    >
      <InputOTPGroup className="gap-2">
        {Array.from({ length }, (_, index) => (
          <InputOTPSlot
            key={index}
            index={index}
            masked={masked}
            className="size-12 rounded-lg border bg-card text-lg first:rounded-lg last:rounded-lg max-[22rem]:size-10"
          />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}
