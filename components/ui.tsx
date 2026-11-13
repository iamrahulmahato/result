import type { ComponentProps, ReactNode } from "react";
import {
  CaretDownIcon,
  CheckCircleIcon,
  InfoIcon,
  WarningCircleIcon,
  WarningIcon,
  type Icon,
  type IconProps,
} from "@phosphor-icons/react";
import { placeLabel } from "@/lib/standings";
import type { Position } from "@/lib/types";

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

/** Icon look for every page: bold strokes, hidden from screen readers. */
export const ICON_DEFAULTS: IconProps = { weight: "bold", "aria-hidden": true };

/** White surface shared by every section. */
export const card = "rounded-2xl bg-white p-4 shadow-card ring-1 ring-stone-900/5 sm:p-6";

/** Text colour is inherited so callers can mute a placeholder option without class conflicts. */
export const fieldBase =
  "block h-12 w-full min-w-0 appearance-none rounded-xl border border-stone-300 bg-white px-4 text-base placeholder:text-stone-400 hover:border-stone-400 focus:border-accent focus:ring-4 focus:ring-accent/15 focus:outline-hidden aria-invalid:border-red-600 aria-invalid:ring-4 aria-invalid:ring-red-600/10 disabled:cursor-not-allowed disabled:bg-stone-50 disabled:text-stone-500";

const BUTTON_VARIANTS = {
  primary:
    "relative overflow-hidden bg-accent-strong font-semibold text-white shadow-sm hover:bg-accent-deep disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-600 disabled:shadow-none",
  secondary:
    "border border-stone-300 bg-white font-medium text-stone-900 hover:border-stone-400 hover:bg-stone-50 disabled:cursor-not-allowed disabled:text-stone-500",
  quiet: "bg-stone-100 font-medium text-stone-800 hover:bg-stone-200",
  danger:
    "border border-red-200 bg-white font-medium text-red-700 hover:border-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50",
};

/** Both sizes stay at or above a 44px touch target. */
const BUTTON_SIZES = {
  md: "h-12 px-6 text-base",
  sm: "h-11 px-4 text-sm",
};

/** Button classes. Size and variant are kept apart so classes never fight. */
export function button(variant: keyof typeof BUTTON_VARIANTS, size: keyof typeof BUTTON_SIZES = "md") {
  return cx(
    "pressable inline-flex items-center justify-center gap-2 rounded-xl",
    BUTTON_SIZES[size],
    BUTTON_VARIANTS[variant],
  );
}

export const MEDAL: Record<Position, { dot: string; badge: string }> = {
  1: { dot: "bg-gold", badge: "bg-gold-soft text-gold-ink" },
  2: { dot: "bg-silver", badge: "bg-silver-soft text-silver-ink" },
  3: { dot: "bg-bronze", badge: "bg-bronze-soft text-bronze-ink" },
};

export function MedalDot({ place, className }: { place: Position; className?: string }) {
  return <span aria-hidden="true" className={cx("inline-block size-2 shrink-0 rounded-full", MEDAL[place].dot, className)} />;
}

export function MedalBadge({ place }: { place: Position }) {
  return (
    <span
      className={cx(
        "grid size-10 shrink-0 place-items-center rounded-xl text-base font-semibold tabular-nums",
        MEDAL[place].badge,
      )}
    >
      <span aria-hidden="true">{place}</span>
      <span className="sr-only">{placeLabel(place)} place</span>
    </span>
  );
}

type CardHeaderProps = {
  id: string;
  icon: Icon;
  title: string;
  description?: ReactNode;
  aside?: ReactNode;
};

export function CardHeader({ id, icon: Glyph, title, description, aside }: CardHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-stone-100 text-stone-700">
          <Glyph className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 id={id} tabIndex={-1} className="text-lg font-semibold text-stone-900">
            {title}
          </h2>
          {description ? <p className="text-sm text-stone-500">{description}</p> : null}
        </div>
      </div>
      {aside ? <div className="flex shrink-0 items-center">{aside}</div> : null}
    </div>
  );
}

type Tone = "info" | "warning" | "error" | "success";

const TONES: Record<Tone, { box: string; icon: Icon; glyph: string }> = {
  info: { box: "bg-stone-50 text-stone-700 ring-stone-200", icon: InfoIcon, glyph: "text-stone-500" },
  warning: { box: "bg-amber-50 text-amber-950 ring-amber-200", icon: WarningIcon, glyph: "text-amber-600" },
  error: { box: "bg-red-50 text-red-900 ring-red-200", icon: WarningCircleIcon, glyph: "text-red-600" },
  success: { box: "bg-emerald-50 text-emerald-950 ring-emerald-200", icon: CheckCircleIcon, glyph: "text-emerald-600" },
};

type CalloutProps = Omit<ComponentProps<"div">, "children"> & {
  tone: Tone;
  /** "md" sits inside a card; "lg" stands alone on the page like a card. */
  size?: "md" | "lg";
  children: ReactNode;
};

export function Callout({ tone, size = "md", children, className, ...rest }: CalloutProps) {
  const style = TONES[tone];
  const Glyph = style.icon;
  return (
    <div
      {...rest}
      className={cx(
        "flex items-start gap-3 text-sm ring-1",
        size === "lg" ? "rounded-2xl p-4" : "rounded-xl px-4 py-3",
        style.box,
        className,
      )}
    >
      <Glyph weight="fill" className={cx("size-5 shrink-0", style.glyph)} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <div className="relative min-w-0">
      <select {...props} className={cx(fieldBase, "pr-12", className)}>
        {children}
      </select>
      <CaretDownIcon className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-stone-500" />
    </div>
  );
}

type FieldProps = {
  id: string;
  label: string;
  optional?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  children: ReactNode;
};

export function Field({ id, label, optional, hint, error, className, children }: FieldProps) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-2", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-stone-700">
          {label}
        </label>
        {optional ? <span className="text-xs text-stone-500">Optional</span> : null}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} className="flex animate-enter items-start gap-2 text-sm text-red-700">
          <WarningCircleIcon weight="fill" className="size-5 shrink-0" />
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-stone-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function describedBy(id: string, error?: string, hint?: string) {
  if (error) return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
}

type EmptyStateProps = {
  icon: Icon;
  title: string;
  children: ReactNode;
  action?: ReactNode;
};

export function EmptyState({ icon: Glyph, title, children, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center px-4 py-8 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-stone-100 text-stone-500">
        <Glyph className="size-6" />
      </span>
      <p className="mt-4 text-base font-semibold text-stone-900">{title}</p>
      <p className="mt-1 max-w-xs text-sm text-stone-500">{children}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function SkeletonRows({ rows = 3, round = false }: { rows?: number; round?: boolean }) {
  return (
    <div aria-hidden="true" className="mt-2 flex flex-col">
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="flex animate-breathe items-center gap-3 py-3"
          style={{ animationDelay: `${index * 120}ms` }}
        >
          <span className={cx("size-10 shrink-0 bg-stone-200", round ? "rounded-full" : "rounded-xl")} />
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="h-4 w-2/3 rounded-md bg-stone-200" />
            <span className="h-3 w-1/2 rounded-md bg-stone-200" />
          </span>
          <span className="h-6 w-8 rounded-md bg-stone-200" />
        </div>
      ))}
    </div>
  );
}
