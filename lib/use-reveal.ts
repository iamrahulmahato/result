"use client";

import { useEffect, useRef } from "react";

/**
 * Sections that start below the fold rise and fade in once, the first time
 * they scroll into view. Anything already on screen, and users who prefer
 * reduced motion, see the section as rendered.
 */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (node.getBoundingClientRect().top < window.innerHeight) return;

    node.dataset.reveal = "hidden";
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        node.dataset.reveal = "shown";
        observer.disconnect();
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    observer.observe(node);

    return () => {
      observer.disconnect();
      if (node.dataset.reveal === "hidden") delete node.dataset.reveal;
    };
  }, []);

  return ref;
}
