import React, { useState, useEffect } from "react";
import { Download, Smartphone, X } from "lucide-react";

let prompt;
const standalone = window.matchMedia("(display-mode: standalone)");
const apple =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let installed = standalone.matches || navigator.standalone;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  prompt = event;
  window.dispatchEvent(new Event("dojo-install"));
});
window.addEventListener("appinstalled", () => {
  installed = true;
  prompt = null;
  window.dispatchEvent(new Event("dojo-install"));
});
let dismissed = false;
export function Install() {
  const [hidden, hide] = useState(installed || dismissed);
  const [help, show] = useState(false);
  const [native, ready] = useState(!!prompt);
  useEffect(() => {
    function sync() {
      hide(installed || dismissed || standalone.matches);
      ready(!!prompt);
    }
    sync();
    window.addEventListener("dojo-install", sync);
    standalone.addEventListener?.("change", sync);
    return () => {
      window.removeEventListener("dojo-install", sync);
      standalone.removeEventListener?.("change", sync);
    };
  }, []);
  if (hidden || !window.isSecureContext || !("serviceWorker" in navigator))
    return null;
  async function install() {
    if (!prompt) return show(!help);
    const choice = prompt;
    prompt = null;
    ready(false);
    try {
      await choice.prompt();
      if ((await choice.userChoice).outcome === "accepted") hide(true);
    } catch {
      show(true);
    }
  }
  return (
    <div className="installHint">
      <Smartphone size={19} aria-hidden="true" />
      <span>DojoTrack on your home screen</span>
      <button type="button" onClick={install} className="link">
        <Download size={15} />
        {native ? "Install" : help ? "Hide" : "How to install"}
      </button>
      <button
        type="button"
        className="bare"
        aria-label="Dismiss install tip"
        onClick={() => {
          dismissed = true;
          hide(true);
        }}
      >
        <X size={15} />
      </button>
      {help && (
        <p>
          {apple
            ? "In Safari, tap Share, then Add to Home Screen and Add."
            : "Open your browser menu and choose Install app or Add to Home screen. If neither appears, try Chrome or Edge, or check whether DojoTrack is already installed."}
        </p>
      )}
    </div>
  );
}
