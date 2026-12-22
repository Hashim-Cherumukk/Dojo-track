import React, { useState, useRef, useEffect } from "react";
import { RotateCw, Undo2, Search, X, Trash2 } from "lucide-react";
import { removeRecord } from "./api";

export function MasterPicker({ choices, initial = [] }) {
  const [selected, set] = useState(initial),
    [query, Q] = useState("");
  const matches = choices.filter(
    (x) =>
      (x.active || selected.includes(x.id)) &&
      [x.name, x.login]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  function toggle(id) {
    set((prev) =>
      prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id],
    );
  }
  return (
    <fieldset className="picker">
      <legend>Assigned Masters · {selected.length}</legend>
      <div className="tools">
        {selected.map((id) => (
          <React.Fragment key={id}>
            <input type="hidden" name="masters" value={id} />
            <button type="button" onClick={() => toggle(id)}>
              {choices.find((x) => x.id === id)?.name || "Unavailable"}
              <X size={13} />
            </button>
          </React.Fragment>
        ))}
      </div>
      <label className="lookup">
        <Search size={16} />
        <input
          placeholder="Search by name or username"
          value={query}
          onChange={(e) => Q(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
        />
      </label>
      <div className="matches">
        {matches.map((x) => (
          <label key={x.id}>
            <input
              type="checkbox"
              checked={selected.includes(x.id)}
              onChange={() => toggle(x.id)}
            />
            {x.name}
            <small>
              {x.login}
              {!x.active && " · inactive"}
            </small>
          </label>
        ))}
        {!matches.length && <p>No matching Masters in this branch.</p>}
      </div>
    </fieldset>
  );
}
export const team = (b, users) =>
  b.masters
    .map((id) => users.find((x) => x.id === id)?.name)
    .filter(Boolean)
    .join(", ");
const defaults = { zoom: 1, x: 0, y: 0, turn: 0 };
function draw(canvas, bitmap, pose, width) {
  const { zoom, x, y, turn } = pose;
  canvas.width = canvas.height = width;
  const ctx = canvas.getContext("2d");
  const scale = (width * zoom) / Math.min(bitmap.width, bitmap.height);
  const w = scale * bitmap.width,
    h = scale * bitmap.height;
  const dx = ((turn % 2 ? h : w) - width) / 2,
    dy = ((turn % 2 ? w : h) - width) / 2;
  ctx.imageSmoothingQuality = "high";
  ctx.translate(width / 2 + x * dx, width / 2 + y * dy);
  ctx.rotate((turn * Math.PI) / 2);
  ctx.drawImage(bitmap, -w / 2, -h / 2, w, h);
  return { dx, dy };
}
export function Crop({ bitmap, onApply, cancel }) {
  const [pose, set] = useState(defaults),
    canvas = useRef(),
    drag = useRef(),
    bounds = useRef();
  const [busy, B] = useState(false),
    [error, E] = useState("");
  useEffect(() => {
    bounds.current = draw(canvas.current, bitmap, pose, 320);
  }, [pose, bitmap]);
  const clamp = (v) => Math.max(-1, Math.min(1, v));
  function move(e) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const k = 320 / canvas.current.clientWidth,
      { dx, dy } = bounds.current;
    set({
      ...pose,
      x: dx ? clamp(d.x + (k * (e.clientX - d.left)) / dx) : 0,
      y: dy ? clamp(d.y + (k * (e.clientY - d.top)) / dy) : 0,
    });
  }
  async function apply() {
    B(true);
    try {
      const el = document.createElement("canvas");
      for (const width of [320, 240, 160]) {
        draw(el, bitmap, pose, width);
        for (const q of [0.83, 0.66, 0.48, 0.34]) {
          const blob = await new Promise((done) =>
            el.toBlob(done, "image/webp", q),
          );
          if (blob?.type === "image/webp" && blob.size <= 51200) {
            onApply(blob);
            return;
          }
        }
      }
      throw Error();
    } catch {
      E("Unable to compress. Try a different image.");
      B(false);
    }
  }
  return (
    <div className="cropper">
      <p>Drag to frame your photo</p>
      <canvas
        ref={canvas}
        aria-label="Circular profile preview"
        onPointerDown={(e) => {
          canvas.current.setPointerCapture(e.pointerId);
          drag.current = {
            ...pose,
            id: e.pointerId,
            left: e.clientX,
            top: e.clientY,
          };
        }}
        onLostPointerCapture={() => (drag.current = null)}
        onPointerMove={move}
      />
      <label>
        Zoom · {Math.round(pose.zoom * 100)}%
        <input
          type="range"
          min={1}
          max={4}
          step={0.05}
          value={pose.zoom}
          onChange={(e) => set({ ...pose, zoom: +e.target.value })}
        />
      </label>
      <div className="tools">
        <button
          type="button"
          onClick={() =>
            set({ ...pose, x: 0, y: 0, turn: (pose.turn + 1) % 4 })
          }
        >
          <RotateCw />
          Rotate
        </button>
        <button type="button" onClick={() => set(defaults)}>
          <Undo2 />
          Reset
        </button>
      </div>
      <div className="tools">
        <button type="button" onClick={cancel}>
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          className="primary"
          onClick={apply}
        >
          {busy ? "Compressing…" : "Use photo"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function DeleteControl({ kind, x, save }) {
  const [open, set] = useState(false),
    [text, T] = useState("");
  if (!open)
    return (
      <button type="button" className="danger" onClick={() => set(true)}>
        <Trash2 />
        Delete {kind.toLowerCase()}
      </button>
    );
  return (
    <div className="dangerZone">
      <p>
        {kind === "Batch"
          ? "Only empty batches without attendance, promotions or notices can be deleted."
          : "This removes the profile, login and photo. Archive students with attendance, grading or message history instead."}
      </p>
      <label>
        Type “{x.name}” to confirm
        <input
          autoComplete="off"
          value={text}
          onChange={(e) => T(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
        />
      </label>
      <div className="tools">
        <button
          type="button"
          onClick={() => {
            T("");
            set(false);
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          className="danger"
          disabled={text !== x.name}
          onClick={() =>
            save(kind + " deleted", () => removeRecord(kind, x.id, text))
          }
        >
          Delete permanently
        </button>
      </div>
    </div>
  );
}
