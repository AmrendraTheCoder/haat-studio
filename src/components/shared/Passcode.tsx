"use client";

import { useEffect, useState } from "react";
import { PASSCODE_EVENT, readPasscode, savePasscode } from "@/lib/client/passcode";
import { useI18n } from "@/lib/i18n/client";

/**
 * Shown only on servers with STUDIO_PASSCODE set. The passcode is kept in
 * this browser and sent with every request that creates something.
 */
export function PasscodeField({ required }: { required: boolean }) {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  const [saved, setSaved] = useState(false);
  // Browser storage only exists after hydration; reading it during render would mismatch the server HTML.
  useEffect(() => {
    // Also when Settings (or another passcode field on the page) saves or removes it.
    const sync = () => {
      const stored = readPasscode();
      setValue(stored);
      setSaved(Boolean(stored));
    };
    sync();
    window.addEventListener(PASSCODE_EVENT, sync);
    return () => window.removeEventListener(PASSCODE_EVENT, sync);
  }, []);
  if (!required) return null;
  return (
    <form
      className="flex flex-wrap items-center gap-2 card px-4 py-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        savePasscode(value.trim());
        setSaved(Boolean(value.trim()));
      }}
    >
      <label htmlFor="passcode" className="font-semibold">
        {t.passcode.label}
      </label>
      <input
        id="passcode"
        type="password"
        autoComplete="current-password"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setSaved(false);
        }}
        className="input min-w-0 flex-1"
        placeholder={t.passcode.placeholder}
      />
      <button type="submit" className="btn-primary !px-4">
        {saved ? t.passcode.saved : t.passcode.save}
      </button>
      <p className="w-full text-xs text-ink-3">{t.passcode.note}</p>
    </form>
  );
}
