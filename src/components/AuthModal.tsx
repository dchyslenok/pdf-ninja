import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { CloseIcon } from "./icons";

/** The local player identity shown in the modal — a guest nickname stored in
 *  this browser only (there is no account system). */
export interface Identity {
  kind: "guest";
  name: string;
  tag: string;
}

interface AuthModalProps {
  open: boolean;
  identity: Identity | null;
  onClose: () => void;
  /** Saves the guest nickname; resolves to an error message to show in-modal
   *  (e.g. an invalid nick), or null on success (parent closes). */
  onCreateGuest: (nick: string) => Promise<string | null>;
  onSignOut: () => void;
}

// One window: pick a ninja name. The name is stored locally (localStorage) and
// only personalizes this browser — there is no server or cross-device account.
// Ported from the prototype's auth modal (art-tmp): open/close transition,
// focus trap, Esc, Tab cycling, guest validation (2–16 chars).
export default function AuthModal({
  open,
  identity,
  onClose,
  onCreateGuest,
  onSignOut,
}: AuthModalProps) {
  const [rendered, setRendered] = useState(open);
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); // save in flight
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const nickRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  // mount → transition in; unmount is deferred until the fade-out ends
  useEffect(() => {
    if (open) {
      openerRef.current = document.activeElement as HTMLElement | null;
      setError(null);
      setRendered(true);
      const raf = requestAnimationFrame(() => setIsOpen(true));
      const focusT = setTimeout(() => {
        const first = rootRef.current?.querySelector<HTMLElement>(
          ".auth__body:not([hidden]) button, .auth__body:not([hidden]) input"
        );
        (first || panelRef.current)?.focus();
      }, 120);
      return () => {
        cancelAnimationFrame(raf);
        clearTimeout(focusT);
      };
    }
    if (rendered) {
      setIsOpen(false);
      const t = setTimeout(() => {
        setRendered(false);
        openerRef.current?.focus?.();
      }, 300);
      return () => clearTimeout(t);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Esc to close, Tab trapped inside the dialog
  useEffect(() => {
    if (!rendered) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key === "Tab") {
        const focusables = [
          ...(rootRef.current?.querySelectorAll<HTMLElement>("button, input") ??
            []),
        ].filter((el) => !el.hidden && el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          last.focus();
          e.preventDefault();
        } else if (!e.shiftKey && document.activeElement === last) {
          first.focus();
          e.preventDefault();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rendered, onClose]);

  if (!rendered) return null;

  const submitGuest = async (e: FormEvent) => {
    e.preventDefault();
    const input = nickRef.current;
    if (!input || busy) return;
    const nick = input.value.trim().replace(/\s+/g, " ");
    if (nick.length < 2 || nick.length > 16) {
      setError("A ninja name needs 2–16 characters.");
      input.focus();
      return;
    }
    setError(null);
    setBusy(true);
    const err = await onCreateGuest(nick);
    setBusy(false);
    if (err) {
      setError(err);
      input.focus();
      return;
    }
    input.value = ""; // success — the parent closes the modal
  };

  return (
    <div
      className={`auth${isOpen ? " is-open" : ""}`}
      id="auth"
      role="dialog"
      aria-modal="true"
      aria-labelledby="authTitle"
      ref={rootRef}
    >
      <div className="auth__backdrop" onClick={onClose} />
      <div className="auth__panel" tabIndex={-1} ref={panelRef}>
        <span className="auth__slash" aria-hidden="true" />
        <button
          className="auth__close"
          type="button"
          aria-label="Close"
          onClick={onClose}
        >
          <CloseIcon />
        </button>

        <h2 className="auth__title" id="authTitle">
          Choose your name
        </h2>

        {!identity ? (
          <div className="auth__body" id="authSignin">
            <p className="auth__sub">A ninja name for your runs and records</p>

            <form className="auth__guest" onSubmit={submitGuest} noValidate>
              <input
                className="auth__input"
                ref={nickRef}
                name="nickname"
                type="text"
                maxLength={16}
                placeholder="Nickname"
                autoComplete="off"
                spellCheck={false}
                aria-label="Nickname"
                aria-describedby="authNote"
              />
              <button className="btn-guest" type="submit" disabled={busy}>
                <span>{busy ? "Entering…" : "Play"}</span>
              </button>
            </form>
            {error && (
              <p className="auth__error" role="alert">
                {error}
              </p>
            )}

            <p className="auth__note" id="authNote">
              Your name and progress live only in this browser — nothing is sent
              anywhere. Clearing your browser data forgets them.
            </p>
          </div>
        ) : (
          <div className="auth__body" id="authProfile">
            <p className="auth__sub">Playing as</p>
            <div className="auth__whoami">
              <span className="hud-profile__avatar auth__avatar" aria-hidden="true">
                {identity.name[0].toUpperCase()}
              </span>
              <span className="auth__whoami-nick">{identity.name}</span>
              <span className="auth__whoami-tag">{identity.tag}</span>
            </div>
            <div className="auth__profile-actions">
              <button className="btn-provider" type="button" onClick={onClose}>
                <span>Back to the menu</span>
              </button>
              <button
                className="btn-provider btn-provider--danger"
                type="button"
                onClick={onSignOut}
              >
                <span>Forget my name</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
