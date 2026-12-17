"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

function Chevron({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// One chart at a time, with tabs and previous/next buttons. Every panel is
// rendered in the same grid cell, so the box is always as tall as the
// tallest and nothing below it moves when the chart changes. It only moves
// when asked: no timer.
export function ChartCarousel({
  panels,
}: {
  panels: { id: string; label: string; content: ReactNode }[];
}) {
  const base = useId();
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const count = panels.length;

  function step(by: number) {
    setActive((active + by + count) % count);
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    let next: number;
    if (e.key === "ArrowRight") next = (active + 1) % count;
    else if (e.key === "ArrowLeft") next = (active - 1 + count) % count;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = count - 1;
    else return;
    e.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <section className="chart-panel" aria-label="Charts">
      <div className="chart-panel-head">
        <button
          type="button"
          className="chart-nav-btn"
          aria-label="Previous chart"
          onClick={() => step(-1)}
        >
          <Chevron d="M7.5 2.5 4 6l3.5 3.5" />
        </button>
        <div className="admin-tabs chart-tabs" role="tablist" aria-label="Charts">
          {panels.map((panel, i) => (
            <button
              key={panel.id}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${panel.id}`}
              className="admin-tab"
              aria-selected={i === active}
              aria-controls={`${base}-panel-${panel.id}`}
              tabIndex={i === active ? 0 : -1}
              onClick={() => setActive(i)}
              onKeyDown={onKeyDown}
            >
              {panel.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="chart-nav-btn"
          aria-label="Next chart"
          onClick={() => step(1)}
        >
          <Chevron d="M4.5 2.5 8 6 4.5 9.5" />
        </button>
      </div>
      <div className="chart-stack">
        {panels.map((panel, i) => (
          <div
            key={panel.id}
            role="tabpanel"
            id={`${base}-panel-${panel.id}`}
            aria-labelledby={`${base}-tab-${panel.id}`}
            className="chart-slot"
            data-active={i === active ? "" : undefined}
            aria-hidden={i === active ? undefined : true}
            inert={i !== active}
          >
            {panel.content}
          </div>
        ))}
      </div>
    </section>
  );
}
