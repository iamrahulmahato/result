"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { ListBulletsIcon, PencilSimpleIcon, TrophyIcon } from "@phosphor-icons/react";
import { cx } from "@/components/ui";

const SECTIONS = [
  { id: "enter", label: "Enter", icon: PencilSimpleIcon },
  { id: "results", label: "Results", icon: ListBulletsIcon },
  { id: "points", label: "Points", icon: TrophyIcon },
] as const;

/** Sticky jump bar for phones. Hidden on wide screens, where every section is visible. */
export function SectionNav() {
  const navRef = useRef<HTMLElement>(null);
  const holdUntil = useRef(0);
  const [active, setActive] = useState(0);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    let frame = 0;

    const measure = () => {
      frame = 0;
      const nav = navRef.current;
      if (!nav || nav.offsetParent === null) return;
      const box = nav.getBoundingClientRect();
      setStuck(window.scrollY > 0 && box.top <= 0);
      if (performance.now() < holdUntil.current) return;

      const line = box.bottom + 32;
      let next = 0;
      SECTIONS.forEach((section, index) => {
        const target = document.getElementById(section.id);
        if (target && target.getBoundingClientRect().top <= line) next = index;
      });
      const atEnd =
        window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      setActive(atEnd ? SECTIONS.length - 1 : next);
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  function jump(event: MouseEvent<HTMLAnchorElement>, index: number) {
    const target = document.getElementById(SECTIONS[index].id);
    if (!target) return;
    event.preventDefault();
    setActive(index);
    holdUntil.current = performance.now() + 800;
    target.scrollIntoView({ block: "start" });
    target.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }

  return (
    <nav
      ref={navRef}
      aria-label="Sections"
      data-stuck={stuck ? "" : undefined}
      className="sticky top-0 z-30 -mx-4 bg-stone-100 px-4 py-2 after:pointer-events-none after:absolute after:inset-0 after:opacity-0 after:shadow-card after:transition-opacity data-stuck:after:opacity-100 sm:-mx-6 sm:px-6 lg:hidden"
    >
      {/* Each tab fills its whole 48px cell; the thumb is inset so the track still shows around it. */}
      <div className="relative grid grid-cols-3 rounded-2xl bg-stone-200/70">
        <span
          aria-hidden="true"
          className="absolute inset-y-1 left-1 w-[calc(100%/3_-_0.5rem)] rounded-xl bg-white shadow-sm ring-1 ring-stone-900/5 transition-transform"
          style={{ transform: `translateX(calc(${active} * (100% + 0.5rem)))` }}
        />
        {SECTIONS.map(({ id, label, icon: Glyph }, index) => (
          <a
            key={id}
            href={`#${id}`}
            onClick={(event) => jump(event, index)}
            aria-current={active === index ? "true" : undefined}
            className={cx(
              "pressable relative flex h-12 items-center justify-center gap-2 rounded-2xl text-sm font-medium",
              active === index ? "text-stone-900" : "text-stone-600 hover:text-stone-900",
            )}
          >
            <Glyph className={cx("size-4 transition-colors", active === index && "text-accent-strong")} />
            {label}
          </a>
        ))}
      </div>
    </nav>
  );
}
