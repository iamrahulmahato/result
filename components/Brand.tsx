/** Trackside: the product's name, tagline and mark (a podium with a live dot). */
export const BRAND = {
  name: "Trackside",
  tagline: "Live results for athletics meets",
};

/** The Trackside mark. Same drawing as app/icon.svg and docs/brand/mark.svg. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="8" fill="#e4572e" />
      <rect x="7.25" y="16" width="5.5" height="9" rx="1.25" fill="#ffffff" fillOpacity="0.82" />
      <rect x="13.25" y="10" width="5.5" height="15" rx="1.25" fill="#ffffff" />
      <rect x="19.25" y="18.5" width="5.5" height="6.5" rx="1.25" fill="#ffffff" fillOpacity="0.68" />
      <circle cx="24.5" cy="8.5" r="2.5" fill="#ffd166" />
    </svg>
  );
}
