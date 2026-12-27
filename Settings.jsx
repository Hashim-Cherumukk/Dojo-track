import React, { useState } from "react";
import { KeyRound } from "lucide-react";
import { accounts } from "./api";
import "./night.css";
const media = matchMedia("(prefers-color-scheme: dark)");
function theme() {
  const value = localStorage.getItem("dojo-theme") || "Light";
  document.documentElement.dataset.theme =
    value === "Dark" || (value === "System" && media.matches)
      ? "dark"
      : "light";
}
theme();
media.addEventListener?.("change", theme);
export function Settings({ user, save }) {
  const [edit, E] = useState(false);
  return (
    <>
      <label>
        Appearance
        <select
          defaultValue={localStorage.getItem("dojo-theme") || "Light"}
          onChange={(e) => {
            localStorage.setItem("dojo-theme", e.target.value);
            theme();
          }}
        >
          {["Light", "Dark", "System"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <button onClick={() => E(!edit)} aria-expanded={edit}>
        <KeyRound />
        Username & password
      </button>
      {edit && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const { login, password, current } = Object.fromEntries(
              new FormData(e.currentTarget),
            );
            save("Login updated", async () => {
              await accounts({
                action: "personal",
                kind: "Credential",
                values: { login, current, password: password || undefined },
              });
            });
          }}
        >
          <label>
            Username
            <input
              name="login"
              autoComplete="username"
              required
              minLength={2}
              maxLength={40}
              defaultValue={user.login}
            />
          </label>
          <label>
            Current password
            <input
              name="current"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          <label>
            New password (optional)
            <input
              type="password"
              name="password"
              autoComplete="new-password"
            />
          </label>
          <button className="primary passwordAction">Change password</button>
        </form>
      )}
    </>
  );
}
