import React, { useState, useEffect } from "react";
import { Download, X } from "lucide-react";

const key = "dojotrack.installReminder";
const week = 7 * 24 * 60 * 60 * 1000;
const standalone = window.matchMedia(
  "(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)",
);
const apple =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let prompt, fallback;
let installed = standalone.matches || navigator.standalone;
function reminder() {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function remember(value) {
  fallback = value;
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Private browsing */
  }
  window.dispatchEvent(new Event("dojo-install"));
}
function complete() {
  installed = true;
  prompt = null;
  remember("installed");
}
if (installed) complete();
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  if (standalone.matches || navigator.standalone) return;
  prompt = event;
  // A new native offer can indicate that the app was uninstalled.
  installed = false;
  if (reminder() === "installed") remember("0");
  else window.dispatchEvent(new Event("dojo-install"));
});
window.addEventListener("appinstalled", complete);

export function Install({ profile = false, dashboard = false }) {
  const [ready, setReady] = useState(profile);
  const [help, show] = useState(false);
  const [native, setNative] = useState(!!prompt);
  const [hidden, hide] = useState(true);
  const [away, hideWhileEditing] = useState(false);
  useEffect(() => {
    let timer;
    function sync() {
      const saved = reminder();
      const remaining = Number(saved) - Date.now();
      hide(
        !!(
          installed ||
          standalone.matches ||
          navigator.standalone ||
          saved === "installed" ||
          (!profile && remaining > 0)
        ),
      );
      setNative(!!prompt);
      if (prompt) show(false);
      clearTimeout(timer);
      if (!profile && remaining > 0)
        timer = setTimeout(sync, Math.min(week, remaining + 1));
    }
    function position() {
      hideWhileEditing(
        dashboard
          ? window.scrollY > 5
          : document.activeElement?.matches("input,textarea"),
      );
    }
    sync();
    position();
    const delay = profile ? null : setTimeout(() => setReady(true), 2000);
    const events = { "dojo-install": sync, storage: sync, focus: sync };
    if (!profile)
      Object.assign(
        events,
        dashboard
          ? { scroll: position }
          : { focusin: position, focusout: position },
      );
    for (const [event, listener] of Object.entries(events))
      window.addEventListener(event, listener);
    standalone.addEventListener?.("change", sync);
    return () => {
      clearTimeout(delay);
      clearTimeout(timer);
      for (const [event, listener] of Object.entries(events))
        window.removeEventListener(event, listener);
      standalone.removeEventListener?.("change", sync);
    };
  }, [profile, dashboard]);
  if (
    !ready ||
    hidden ||
    away ||
    !window.isSecureContext ||
    !("serviceWorker" in navigator)
  )
    return null;
  function dismiss() {
    show(false);
    remember(String(Date.now() + week));
  }
  async function install() {
    if (!prompt) return show(!help);
    const offer = prompt;
    prompt = null;
    setNative(false);
    show(false);
    try {
      await offer.prompt();
      if ((await offer.userChoice).outcome === "accepted") complete();
      else dismiss();
    } catch {
      show(true);
    }
  }
  const steps = help && (
    <p className="installSteps" role="status">
      {apple ? (
        <>
          Open DojoTrack in Safari. Tap <b>Share</b>, choose{" "}
          <b>Add to Home Screen</b>, then tap <b>Add</b>.
        </>
      ) : (
        <>
          Open your browser menu and choose <b>Install app</b> or{" "}
          <b>Add to Home screen</b>. If neither appears, try Chrome or Edge, or
          check if DojoTrack is already installed.
        </>
      )}
    </p>
  );
  if (profile)
    return (
      <div className="installProfile">
        <button
          type="button"
          aria-expanded={!native ? help : undefined}
          onClick={install}
        >
          <Download />
          {help ? "Hide instructions" : "Install app"}
        </button>
        {steps}
      </div>
    );
  return (
    <div
      className={"installBanner" + (dashboard ? " dashboardInstall" : "")}
      role="region"
      aria-label="Install DojoTrack"
    >
      <img src="/emblem.svg" width="40" height="40" alt="" />
      <div className="installCopy">
        <strong>DojoTrack</strong>
        <span>Add to your home screen</span>
      </div>
      <button
        type="button"
        className="installAction"
        aria-expanded={!native ? help : undefined}
        onClick={install}
      >
        {help ? "Hide" : "Install"}
      </button>
      <button
        className="bare"
        type="button"
        aria-label="Dismiss install reminder for seven days"
        onClick={dismiss}
      >
        <X />
      </button>
      {steps}
    </div>
  );
}
