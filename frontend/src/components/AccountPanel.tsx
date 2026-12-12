"use client";

import { useEffect, useState } from "react";
import { Eyebrow, Sheet, SheetHeader, ghostBtn, primaryBtn } from "./ui";

export type AccountMode = "save" | "login";

/**
 * Save your progress to an account, log in on another device, or log out.
 * The profile id never changes when you save: everything you've logged comes along.
 */
export default function AccountPanel({
  open,
  account,
  initialMode = "save",
  expired = false,
  onCreate,
  onLogin,
  onLogout,
  onClose,
}: {
  open: boolean;
  account: string | null;
  initialMode?: AccountMode;
  /** This device's login expired (or the profile was saved on another device). */
  expired?: boolean;
  onCreate: (username: string, password: string) => Promise<string | null>;
  onLogin: (username: string, password: string) => Promise<string | null>;
  onLogout: () => Promise<void>;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<AccountMode>(initialMode);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setMode(expired ? "login" : initialMode);
      setPassword("");
      setError(null);
    }
  }, [open, initialMode, expired]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = mode === "save" ? await onCreate(username.trim(), password) : await onLogin(username.trim(), password);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  }

  if (account) {
    return (
      <Sheet open={open} onClose={onClose} label="Your account">
        <SheetHeader kicker="Account" title={`Logged in as ${account}`} onClose={onClose} />
        <div className="space-y-5 px-6 pt-2 pb-6">
          <p className="text-[15px] leading-relaxed text-paper/80">
            Your vapes, answers, craving times and to-dos are saved to your account. Log in with the same username on any other laptop or phone to
            pick up where you left off.
          </p>
          <button
            className={ghostBtn}
            onClick={async () => {
              await onLogout();
              onClose();
            }}
          >
            Log out of this device
          </button>
          <p className="text-[13px] text-mute">Logging out keeps your data in your account. This device starts fresh until you log in again.</p>
        </div>
      </Sheet>
    );
  }

  const saving = mode === "save";
  return (
    <Sheet open={open} onClose={onClose} label={saving ? "Save your progress" : "Log in"} dismissable={!expired}>
      <SheetHeader
        kicker={expired ? "Please log in again" : "Account"}
        title={saving ? "Save your progress" : "Log in"}
        onClose={expired ? undefined : onClose}
      />
      <form onSubmit={submit} className="space-y-4 px-6 pt-2 pb-6">
        <p className="text-[15px] leading-relaxed text-paper/80">
          {expired
            ? "This profile is saved to an account. Log in to keep going."
            : saving
              ? "Right now your data is tied to this browser. Pick a username and password so you can log in on any device and never lose it."
              : "Log in to load your saved vapes, answers and to-dos on this device."}
        </p>
        <label className="block">
          <Eyebrow>Username</Eyebrow>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={32}
            required
            placeholder="e.g. madhav_quits"
            className="field mt-2"
          />
        </label>
        <label className="block">
          <Eyebrow>Password</Eyebrow>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={saving ? "new-password" : "current-password"}
            minLength={saving ? 8 : 1}
            required
            placeholder={saving ? "At least 8 characters" : ""}
            className="field mt-2"
          />
        </label>
        {error && (
          <p role="alert" className="text-[14px] text-signal">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className={primaryBtn}>
          {busy ? "One moment…" : saving ? "Save my progress" : "Log in"}
        </button>
        {!expired && (
        <button
          type="button"
          onClick={() => {
            setMode(saving ? "login" : "save");
            setError(null);
          }}
          className="w-full font-mono text-[11.5px] tracking-[0.1em] text-mute uppercase hover:text-paper"
        >
          {saving ? "Already have an account? Log in" : "New here? Save this device's progress instead"}
        </button>
        )}
        {!saving && !expired && (
          <p className="text-[13px] text-mute">Logging in replaces what&apos;s on this device with your account&apos;s data.</p>
        )}
      </form>
    </Sheet>
  );
}
