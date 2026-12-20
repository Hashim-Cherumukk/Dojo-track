import React, { useEffect, useRef, useState } from "react";
const reduced = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export function Count({ value }) {
  const ref = useRef();
  useEffect(() => {
    if (reduced() || !/^\d+%?$/.test(value)) return;
    const el = ref.current,
      start = performance.now(),
      target = parseInt(value),
      suffix = String(value).endsWith("%") ? "%" : "";
    let frame;
    function draw(time) {
      const progress = Math.min(1, Math.max(0, (time - start) / 420));
      el.textContent = Math.round(target * (1 - (1 - progress) ** 3)) + suffix;
      if (progress < 1) frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <strong aria-label={String(value)}>
      <span aria-hidden="true" ref={ref}>
        {value}
      </span>
    </strong>
  );
}
function Rows() {
  return (
    <section>
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="ghostRow">
          <i />
          <div>
            <i />
            <i />
          </div>
        </div>
      ))}
    </section>
  );
}
function Graph() {
  return (
    <section>
      <i className="ghostTitle" />
      <div className="ghostChart">
        {[66, 78, 55, 90, 69, 80, 96].map((n) => (
          <i key={n} style={{ height: n + "%" }} />
        ))}
      </div>
    </section>
  );
}
export function PageLoad({ page }) {
  return (
    <div className="skeleton" role="status" aria-label={"Loading " + page}>
      {page === "Dashboard" ? (
        <>
          <div className="stats">
            {[1, 2, 3, 4].map((i) => (
              <section key={i}>
                <i />
                <div>
                  <i />
                  <i />
                </div>
              </section>
            ))}
          </div>
          <div className="split">
            <Graph />
            <Rows />
          </div>
        </>
      ) : page === "Analytics" ? (
        <Graph />
      ) : (
        <Rows />
      )}
    </div>
  );
}
