import React, { useState, useId, useRef } from "react";
import {
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  TrendingUp,
  TrendingDown,
} from "lucide-react";
import { today, iso, offset } from "./data";

export const dateOf = (d) => new Date(d + "T12:00");
export function step(d, n) {
  const x = dateOf(d);
  x.setDate(x.getDate() + n);
  return iso(x);
}
export const dayName = (d) =>
  dateOf(d).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "2-digit",
  });
export const total = (x) => x.present + x.absent + x.excused;
export function sum(rows) {
  const a = { present: 0, absent: 0, excused: 0 };
  for (const x of rows)
    for (const k of ["present", "absent", "excused"]) a[k] += x[k];
  return a;
}
export const percent = (x) => (total(x) ? (100 * x.present) / total(x) : null);
export const pct = (x) => (total(x) ? +percent(x).toFixed(1) + "%" : "—");
const palette = [
  "#d82c48",
  "#3788e8",
  "#11a479",
  "#9464db",
  "#e29b1a",
  "#0ba3bf",
];
const ranges = { "7D": 7, "1M": 30, "3M": 90, "6M": 180, "1Y": 365, All: 0 };
export function usePeriod() {
  const [range, set] = useState("1M"),
    [from, F] = useState(offset(-29)),
    [to, T] = useState(today);
  const previous =
    range === "All" || !from || !to || from > to
      ? null
      : step(from, -Math.round((dateOf(to) - dateOf(from)) / 86400000) - 1);
  return {
    from,
    to,
    previous,
    valid: from && to && from <= to,
    controls: (
      <div className="periods">
        {Object.entries(ranges).map(([k, n]) => (
          <button
            key={k}
            aria-pressed={range === k}
            onClick={() => {
              set(k);
              F(n ? offset(1 - n) : "1900-01-01");
              T(today);
            }}
          >
            {k}
          </button>
        ))}
      </div>
    ),
    dates: (
      <>
        <label>
          From
          <input
            type="date"
            value={from}
            onChange={(e) => {
              set("");
              F(e.target.value);
            }}
          />
        </label>
        <label>
          Through
          <input
            type="date"
            value={to}
            onChange={(e) => {
              set("");
              T(e.target.value);
            }}
          />
        </label>
      </>
    ),
  };
}
export function Filters({ period, children }) {
  const [open, S] = useState(false);
  return (
    <div className="filters">
      <div className="between">
        {period.controls}
        <button
          aria-label="Filters"
          aria-expanded={open}
          onClick={() => S(!open)}
        >
          <SlidersHorizontal />
          <span>Filters</span>
        </button>
      </div>
      {open && (
        <div className="fields">
          {children}
          {period.dates}
        </div>
      )}
      {!period.valid && <p>Choose a valid date range.</p>}
    </div>
  );
}
export function Delta({ rows, prior }) {
  const x = percent(sum(rows)),
    y = percent(sum(prior));
  if (x == null || y == null) return null;
  const d = +(x - y).toFixed(1),
    I = d >= 0 ? TrendingUp : TrendingDown;
  return (
    <span
      className={d < 0 ? "loss" : "gain"}
      title="Percentage point change from the previous period"
    >
      <I />
      {d > 0 ? "+" : ""}
      {d} pp
    </span>
  );
}
function series(rows, rolling) {
  const grouped = new Map();
  const data = rows.filter(total);
  data.forEach((x, i) => {
    const row = rolling
      ? sum(data.slice(Math.max(0, i - 9), i + 1))
      : sum([grouped.get(x.day) || sum([]), x]);
    grouped.set(x.day, { ...row, day: x.day });
  });
  return [...grouped.values()].sort((a, b) => a.day.localeCompare(b.day));
}
export function Line({
  rows,
  prior = [],
  title = "Attendance",
  rolling = false,
  groups,
  groupBy,
  history = [],
}) {
  const id = useId().replace(/[^a-z0-9]/gi, ""),
    [idx, hover] = useState(null),
    [hidden, hide] = useState([]),
    [counts, C] = useState(false),
    [big, B] = useState(false);
  const all = groups || [{ name: title, id: "all" }];
  const lines = all.map((g, i) => ({
    ...g,
    color: groups ? palette[i % palette.length] : "var(--red)",
    data: series(
      groups ? rows.filter((x) => x[groupBy] === g.id) : [...history, ...rows],
      rolling,
    ).filter((p) => !rolling || p.day >= rows[0]?.day),
  }));
  const active = lines.filter((l) => !hidden.includes(l.id));
  const dates = [
    ...new Set(active.flatMap((l) => l.data.map((p) => p.day))),
  ].sort();
  const first = Date.parse(dates[0]),
    last = Date.parse(dates.at(-1));
  const x = (d) =>
    dates.length === 1
      ? 500
      : 12 + (976 * (Date.parse(d) - first)) / (last - first);
  const max = counts
    ? Math.max(2, ...active.flatMap((l) => l.data.map((p) => p.present)))
    : 100;
  const y = (p) => 192 - (182 * (counts ? p.present : percent(p))) / max;
  function draw(data) {
    let prev;
    return data
      .map((p) => {
        const a = x(p.day),
          b = y(p),
          mid = prev ? (prev.a + a) / 2 : 0;
        const segment = prev
          ? "C" + mid + " " + prev.b + " " + mid + " " + b + " " + a + " " + b
          : "M" + a + " " + b;
        prev = { a, b };
        return segment;
      })
      .join(" ");
  }
  function point(e) {
    const box = e.currentTarget.getBoundingClientRect(),
      cursor = ((e.clientX - box.left) * 1000) / box.width;
    let near = 0;
    dates.forEach((d, i) => {
      if (Math.abs(x(d) - cursor) < Math.abs(x(dates[near]) - cursor)) near = i;
    });
    hover(near);
  }
  const focus = idx === null ? null : dates[idx];
  const body = (
    <>
      <div className="between">
        <h2>{title}</h2>
        <div className="chartActions">
          {groups && (
            <button onClick={() => C(!counts)}>{counts ? "Count" : "%"}</button>
          )}
          <button
            aria-label={big ? "Exit fullscreen" : "Fullscreen"}
            onClick={() => B(!big)}
          >
            {big ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </div>
      {!groups && (
        <div className="metric">
          <strong>{pct(sum(rows))}</strong>
          <Delta {...{ rows, prior }} />
          <small>
            {sum(rows).present} of {total(sum(rows))} attended
          </small>
        </div>
      )}
      {rolling && (
        <p>
          Line shows the last 10 counted classes at each date, or fewer when
          starting.
        </p>
      )}
      {groups && (
        <div className="legend">
          {lines.map((l) => (
            <button
              key={l.id}
              aria-pressed={!hidden.includes(l.id)}
              onClick={() => {
                hover(null);
                hide(
                  hidden.includes(l.id)
                    ? hidden.filter((a) => a !== l.id)
                    : [...hidden, l.id],
                );
              }}
            >
              <i style={{ background: l.color }} />
              {l.name}
            </button>
          ))}
        </div>
      )}
      {!dates.length ? (
        <p className="noChart">
          {active.length
            ? "No counted classes in this period."
            : "Select a line to compare."}
        </p>
      ) : (
        <>
          <div
            className="linePlot"
            tabIndex={0}
            role="slider"
            aria-label={title + " by date"}
            aria-valuemin={1}
            aria-valuemax={dates.length}
            aria-valuenow={Math.min(
              dates.length,
              (idx ?? dates.length - 1) + 1,
            )}
            aria-valuetext={focus || dates.at(-1)}
            onKeyDown={(e) => {
              if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
                e.preventDefault();
                hover(
                  Math.min(
                    dates.length - 1,
                    Math.max(
                      0,
                      (idx ?? dates.length - 1) +
                        (e.key === "ArrowRight" ? 1 : -1),
                    ),
                  ),
                );
              }
            }}
            onPointerMove={point}
            onPointerDown={point}
            onPointerLeave={() => hover(null)}
            onBlur={() => hover(null)}
          >
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                className="tick"
                key={i}
                style={{ top: 5 + i * 22.75 + "%" }}
              >
                <small>
                  {+((max * (4 - i)) / 4).toFixed(1)}
                  {counts ? "" : "%"}
                </small>
              </div>
            ))}
            <svg
              key={active.map((l) => l.id + draw(l.data)).join("|")}
              viewBox="0 0 1000 200"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor="var(--red)" stopOpacity=".28" />
                  <stop offset="1" stopColor="var(--red)" stopOpacity=".01" />
                </linearGradient>
              </defs>
              {active.map(
                (l) =>
                  l.data.length > 1 && (
                    <g key={l.id}>
                      {!groups && (
                        <path
                          d={
                            draw(l.data) +
                            " L" +
                            x(l.data.at(-1).day) +
                            " 192 L" +
                            x(l.data[0].day) +
                            " 192 Z"
                          }
                          fill={"url(#" + id + ")"}
                        />
                      )}
                      <path
                        className="trace"
                        d={draw(l.data)}
                        fill="none"
                        stroke={l.color}
                        vectorEffect="non-scaling-stroke"
                        strokeWidth="2.6"
                        strokeLinecap="round"
                      />
                    </g>
                  ),
              )}
            </svg>
            {active.map((l) => {
              const p = focus
                ? l.data.find((a) => a.day === focus)
                : l.data.at(-1);
              return (
                p && (
                  <i
                    key={l.id}
                    className="pin"
                    style={{
                      left: x(p.day) / 10 + "%",
                      top: y(p) / 2 + "%",
                      background: l.color,
                    }}
                  />
                )
              );
            })}
            {focus && (
              <>
                {dates.length > 1 && (
                  <span
                    aria-hidden="true"
                    className="guide"
                    style={{ left: x(focus) / 10 + "%" }}
                  />
                )}
                <div
                  className="readout"
                  style={x(focus) > 500 ? { left: 0 } : { right: 0 }}
                >
                  {dayName(focus)}
                  {active.map((l) => {
                    const p = l.data.find((p) => p.day === focus);
                    return (
                      p && (
                        <div key={l.id}>
                          {groups && l.name + " · "}
                          {p.present}/{total(p)} · {pct(p)}
                        </div>
                      )
                    );
                  })}
                </div>
              </>
            )}
          </div>
          <div className="axis">
            <span>{dayName(dates[0])}</span>
            {dates.length > 2 && (
              <span>{dayName(dates[Math.floor(dates.length / 2)])}</span>
            )}
            {dates.length > 1 && <span>{dayName(dates.at(-1))}</span>}
          </div>
        </>
      )}
    </>
  );
  return big ? (
    <Expanded close={() => B(false)}>{body}</Expanded>
  ) : (
    <section className="linePanel">{body}</section>
  );
}
function Expanded({ children, close }) {
  const ref = useRef();
  React.useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog className="linePanel enlarged" ref={ref} onCancel={close}>
      {children}
    </dialog>
  );
}
export function Ring({ items, label }) {
  const [selected, S] = useState(null);
  const n = items.reduce((a, x) => a + x.value, 0);
  let start = 0;
  const item = items[selected];
  return (
    <div className="attendanceRing" onPointerLeave={() => S(null)}>
      <svg viewBox="0 0 120 120" aria-label={label}>
        <circle
          cx="60"
          cy="60"
          r="47"
          stroke="var(--line)"
          fill="none"
          strokeWidth="14"
        />
        {items.map(({ value, color, name }, i) => {
          const size = (value / n) * 100,
            at = start;
          start += size;
          return (
            value > 0 && (
              <circle
                key={name}
                fill="none"
                cx="60"
                cy="60"
                r="47"
                pathLength="100"
                stroke={color}
                strokeWidth={i === selected ? 19 : 14}
                strokeDasharray={size + " " + (100 - size)}
                strokeDashoffset={-at}
                transform="rotate(-90 60 60)"
                tabIndex="0"
                onFocus={() => S(i)}
                onPointerEnter={() => S(i)}
                onClick={() => S(i)}
                onBlur={() => S(null)}
              >
                <title>{name + " · " + value}</title>
              </circle>
            )
          );
        })}
      </svg>
      <div>
        <strong>{item ? item.value : n}</strong>
        <small>{item?.name || label}</small>
      </div>
    </div>
  );
}
export function Breakdown({ rows }) {
  const a = sum(rows);
  const items = ["Present", "Absent", "Excused"].map((name, i) => ({
    name,
    color: ["#12a579", "#e03951", "#f7b332"][i],
    value: a[name.toLowerCase()],
  }));
  return (
    <section>
      <h2>Attendance breakdown</h2>
      <div className="breakdown">
        <Ring items={items} label="Total" />
        <div>
          {items.map((x) => (
            <div key={x.name}>
              <i style={{ background: x.color }} />
              {x.name}
              <b>{x.value}</b>
              <small>
                {total(a) ? Math.round((x.value * 100) / total(a)) + "%" : "—"}
              </small>
            </div>
          ))}
        </div>
      </div>
      <p>
        Optional classes count only when attended. Cancelled classes are
        excluded.
      </p>
    </section>
  );
}
export function Heat({ rows, period }) {
  const [d, set] = useState("");
  const grouped = new Map(series(rows).map((p) => [p.day, p]));
  const start = period.from === "1900-01-01" ? rows[0]?.day : period.from;
  if (!start) return null;
  const a = dateOf(start),
    count = Math.round((dateOf(period.to) - a) / 86400000) + 1;
  const key = grouped.get(d);
  return (
    <section className="heat">
      <h2>Attendance calendar</h2>
      <div
        className="weeks"
        ref={(el) => {
          if (el && el.dataset.range !== start + period.to) {
            el.scrollLeft = el.scrollWidth;
            el.dataset.range = start + period.to;
          }
        }}
      >
        {Array.from({ length: Math.min(3660, count) }, (_, i) => {
          const day = step(start, i + Math.max(0, count - 3660)),
            entry = grouped.get(day),
            p = entry && percent(entry);
          return (
            <button
              key={day}
              title={dayName(day) + " · " + (entry ? pct(entry) : "No records")}
              onClick={() => set(day)}
              onPointerEnter={() => set(day)}
              aria-label={day}
              style={{
                gridRow:
                  i === 0 ? ((dateOf(day).getDay() + 6) % 7) + 1 : undefined,
                background: entry
                  ? "color-mix(in srgb,var(--red) " +
                    (18 + 0.82 * p) +
                    "%,var(--line))"
                  : undefined,
              }}
            />
          );
        })}
      </div>
      <div className="between">
        <small>
          {d
            ? dayName(d) + " · " + (key ? pct(key) : "No records")
            : "Select a day"}
        </small>
        <small>Low ░ ▒ ▓ High</small>
      </div>
    </section>
  );
}
