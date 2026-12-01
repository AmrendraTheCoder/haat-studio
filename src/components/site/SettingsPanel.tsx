"use client";

import { useEffect, useId, useState } from "react";
import { readPasscode, savePasscode } from "@/lib/client/passcode";
import { LanguageToggle, useI18n } from "@/lib/i18n/client";

type State = "idle" | "checking" | "ok" | "unneeded" | "wrong" | "offline" | "removed";

/**
 * Settings for this browser: the studio passcode and the language. The passcode is stored once here
 * and sent with every request that creates something, so the seller is not asked on every page.
 * Saving checks it with the server first: a wrong passcode is said now, not in the middle of a photo.
 */
export function SettingsPanel({ passcodeRequired }: { passcodeRequired: boolean }) {
  const { t } = useI18n();
  const S = t.settings;
  const id = useId();
  const [value, setValue] = useState("");
  const [stored, setStored] = useState(false);
  const [show, setShow] = useState(false);
  const [state, setState] = useState<State>("idle");

  // Browser storage only exists after hydration.
  useEffect(() => {
    const p = readPasscode();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of browser storage
    setValue(p);
    setStored(Boolean(p));
  }, []);

  async function save() {
    const next = value.trim();
    if (!next) return;
    setState("checking");
    try {
      const res = await fetch("/api/passcode", { method: "POST", headers: { "x-studio-passcode": next } });
      if (res.status === 401) return setState("wrong");
      if (!res.ok) return setState("offline");
      const body = (await res.json().catch(() => null)) as { required?: boolean } | null;
      savePasscode(next);
      setStored(true);
      // A studio with no passcode accepts anything: say that, rather than call the passcode "right".
      setState(body?.required === false ? "unneeded" : "ok");
    } catch {
      setState("offline");
    }
  }

  function remove() {
    savePasscode("");
    setValue("");
    setStored(false);
    setState("removed");
  }

  const message = { idle: "", checking: S.checking, ok: S.savedOk, unneeded: S.savedUnneeded, wrong: S.wrong, offline: S.offline, removed: S.removed }[state];
  const tone = state === "wrong" || state === "offline" ? "text-danger" : state === "ok" || state === "unneeded" ? "text-good" : "text-ink-3";

  return (
    <div className="space-y-8 px-5 pb-8">
      <section aria-labelledby={`${id}-p`}>
        <h3 id={`${id}-p`} className="section-title">
          {S.passcodeTitle}
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-ink-2">{passcodeRequired ? S.passcodeLead : S.notNeeded}</p>
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label htmlFor={`${id}-input`} className="mb-1.5 block text-sm font-medium">
            {t.passcode.label}
          </label>
          <div className="flex gap-2">
            <input
              id={`${id}-input`}
              type={show ? "text" : "password"}
              autoComplete="current-password"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setState("idle");
              }}
              aria-invalid={state === "wrong"}
              aria-describedby={`${id}-status`}
              className="input min-w-0 flex-1"
              placeholder={t.passcode.placeholder}
            />
            <button type="button" className="btn-ghost shrink-0 !px-3" aria-pressed={show} onClick={() => setShow((v) => !v)}>
              {show ? S.hide : S.show}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="submit" className="btn-primary" disabled={!value.trim() || state === "checking"}>
              {S.save}
            </button>
            {stored && (
              <button type="button" className="btn-ghost" onClick={remove}>
                {S.remove}
              </button>
            )}
          </div>
          <p id={`${id}-status`} role="status" aria-live="polite" className={`mt-3 min-h-5 text-sm ${tone}`}>
            {message || (!value.trim() ? S.needValue : stored ? S.stored : "")}
          </p>
        </form>
        <p className="mt-2 text-xs leading-relaxed text-ink-3">{S.note}</p>
      </section>

      <section aria-labelledby={`${id}-l`} className="border-t border-line pt-6">
        <h3 id={`${id}-l`} className="section-title">
          {S.language}
        </h3>
        <LanguageToggle className="mt-3" />
      </section>
    </div>
  );
}
