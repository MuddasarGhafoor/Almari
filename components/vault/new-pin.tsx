"use client";

import { useState } from "react";
import { BackButton } from "@/components/entry-screen";
import { DigitsInput, FormMessage, useWork } from "@/components/vault/form";
import { PIN_LENGTH } from "@/lib/vault/crypto";

/** Asks for a new PIN twice, then saves it. */
export function NewPin({ onSave }: { onSave: (pin: string) => Promise<void> }) {
  const [first, setFirst] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const { busy, error, run, setError } = useWork();

  const onDone = (pin: string) => {
    setValue("");
    if (first === null) return setFirst(pin);
    setFirst(null);
    if (first !== pin) return setError("The two PINs are different. Start again.");
    void run(() => onSave(pin));
  };

  return (
    <div className="space-y-3">
      {first !== null && <BackButton onClick={() => setFirst(null)} />}
      <p className="text-sm font-medium in-data-entry:text-center">{first === null ? `Choose ${PIN_LENGTH} digits` : "Type the same PIN again"}</p>
      <DigitsInput
        // A fresh field for the second time, so it has the focus again.
        key={first === null ? "first" : "second"}
        length={PIN_LENGTH}
        label={first === null ? "New PIN" : "Repeat the PIN"}
        masked
        value={value}
        onChange={(next) => {
          setValue(next);
          if (next) setError(null);
        }}
        onDone={onDone}
        disabled={busy}
      />
      <FormMessage error={error} />
    </div>
  );
}
