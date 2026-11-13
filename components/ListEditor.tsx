"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { cleanText, FORMULA_RULE, looksLikeFormula } from "@/lib/text";
import { button, cx, fieldBase } from "@/components/ui";

export type ListChange<T> =
  | { type: "add"; item: T }
  | { type: "update"; before: T; after: T }
  | { type: "remove"; item: T }
  | { type: "move"; item: T };

type Props<T> = {
  /** Label of the text field in the edit panel, e.g. "Event name". */
  fieldLabel: string;
  /** Screen-reader label of the add field, e.g. "New event". */
  addLabel: string;
  addPlaceholder: string;
  items: T[];
  textOf: (item: T) => string;
  /** Stable React key. Defaults to the text, which is unique in the list. */
  keyOf?: (item: T) => string;
  create: (text: string) => T;
  withText: (item: T, text: string) => T;
  /** Grey line under an item, such as "Women only". */
  metaOf?: (item: T) => ReactNode;
  /** Extra fields in the edit panel. They change the draft and save with it. */
  renderExtra?: (draft: T, setDraft: (next: T) => void, idPrefix: string) => ReactNode;
  /** Extra check when saving an edit. Returns a message if the draft can't be saved. */
  checkDraft?: (draft: T) => string;
  max: number;
  /** The list keeps at least this many entries. */
  min?: number;
  /** Shown when the list is empty. */
  empty?: ReactNode;
  /** Stores the new list. Returns false if it could not be stored. */
  onChange: (next: T[], change: ListChange<T>) => boolean;
};

const ICON_BUTTON =
  "pressable grid size-11 shrink-0 place-items-center rounded-xl border border-stone-300 bg-white text-stone-700 hover:border-stone-400 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-40";

/** A list with add, rename, reorder and remove. Tap a row to edit it. */
export function ListEditor<T>({
  fieldLabel,
  addLabel,
  addPlaceholder,
  items,
  textOf,
  keyOf,
  create,
  withText,
  metaOf,
  renderExtra,
  checkDraft,
  max,
  min = 0,
  empty,
  onChange,
}: Props<T>) {
  const keyFor = keyOf ?? textOf;
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<T | null>(null);
  const [editError, setEditError] = useState("");
  const [addText, setAddText] = useState("");
  const [addError, setAddError] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const addRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLFormElement>(null);
  const upRef = useRef<HTMLButtonElement>(null);
  const downRef = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<{
    row?: string;
    move?: "up" | "down";
    panel?: "input" | "panel";
    add?: boolean;
  } | null>(null);
  const uid = useId();

  const editingIndex = editingKey === null ? -1 : items.findIndex((item) => keyFor(item) === editingKey);
  const editing = editingIndex >= 0 && draft !== null;
  const canRemove = items.length > min;

  // Focus moves after the DOM has changed: back to a row after save or cancel,
  // into the panel when it opens, and back to the arrow after a move.
  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    if (target.row) rowRefs.current.get(target.row)?.focus();
    if (target.add) addRef.current?.focus();
    if (target.panel === "input") inputRef.current?.focus();
    // A tap focuses the panel itself, which keeps the phone keyboard closed
    // until the name field is tapped. The panel scrolls fully into view.
    if (target.panel === "panel") {
      panelRef.current?.focus({ preventScroll: true });
      panelRef.current?.scrollIntoView({ block: "nearest" });
    }
    if (target.move) {
      const preferred = target.move === "up" ? upRef.current : downRef.current;
      const other = target.move === "up" ? downRef.current : upRef.current;
      (preferred && !preferred.disabled ? preferred : other)?.focus();
    }
  });

  function problemFor(text: string, except: number) {
    if (!text) return "Type something first.";
    if (looksLikeFormula(text)) return `Entries ${FORMULA_RULE}.`;
    const lower = text.toLowerCase();
    if (items.some((item, index) => index !== except && textOf(item).toLowerCase() === lower)) {
      return `“${text}” is already in the list.`;
    }
    return "";
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = cleanText(addText, max);
    const problem = problemFor(text, -1);
    if (problem) {
      setAddError(problem);
      addRef.current?.focus();
      return;
    }
    const item = create(text);
    if (!onChange([...items, item], { type: "add", item })) return;
    setAddText("");
    setAddError("");
    setFresh(keyFor(item));
    setStatus(`Added ${text}.`);
    // Stay in the field so several entries can be typed in a row.
    addRef.current?.focus();
  }

  function startEdit(item: T, event: MouseEvent<HTMLButtonElement>) {
    setEditingKey(keyFor(item));
    setDraft(item);
    setEditError("");
    // detail is 0 when the row was opened from the keyboard.
    focusAfter.current = { panel: event.detail === 0 ? "input" : "panel" };
  }

  function close(focusRow: string | null) {
    setEditingKey(null);
    setDraft(null);
    setEditError("");
    focusAfter.current = focusRow ? { row: focusRow } : null;
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || draft === null) return;
    const before = items[editingIndex];
    const text = cleanText(textOf(draft), max);
    const problem = problemFor(text, editingIndex) || (checkDraft ? checkDraft(draft) : "");
    if (problem) {
      setEditError(problem);
      return;
    }
    const after = withText(draft, text);
    const next = items.map((item, index) => (index === editingIndex ? after : item));
    if (!onChange(next, { type: "update", before, after })) return;
    setStatus(`Saved ${text}.`);
    close(keyFor(after));
  }

  function move(step: -1 | 1) {
    const to = editingIndex + step;
    if (!editing || to < 0 || to >= items.length) return;
    const next = [...items];
    const [item] = next.splice(editingIndex, 1);
    next.splice(to, 0, item);
    if (!onChange(next, { type: "move", item })) return;
    setStatus(`Moved ${textOf(item)} ${step < 0 ? "up" : "down"}.`);
    focusAfter.current = { move: step < 0 ? "up" : "down" };
  }

  function remove() {
    if (!editing || !canRemove) return;
    const item = items[editingIndex];
    const next = items.filter((_, index) => index !== editingIndex);
    if (!onChange(next, { type: "remove", item })) return;
    setStatus(`Removed ${textOf(item)}.`);
    const neighbour = next[editingIndex] ?? next[editingIndex - 1];
    close(neighbour === undefined ? null : keyFor(neighbour));
    if (neighbour === undefined) focusAfter.current = { add: true };
  }

  return (
    <div>
      {items.length ? (
        <ul className="flex flex-col divide-y divide-stone-100">
          {items.map((item, index) => {
            const key = keyFor(item);
            const text = textOf(item);

            if (editing && draft !== null && index === editingIndex) {
              return (
                <li key={key} className="py-2">
                  <form
                    ref={panelRef}
                    tabIndex={-1}
                    onSubmit={save}
                    noValidate
                    aria-label={`Edit ${text}`}
                    className="animate-enter rounded-xl bg-stone-50 p-3 ring-1 ring-stone-200"
                  >
                    <label htmlFor={`${uid}-edit`} className="text-sm font-medium text-stone-700">
                      {fieldLabel}
                    </label>
                    <input
                      ref={inputRef}
                      id={`${uid}-edit`}
                      className={cx(fieldBase, "mt-2")}
                      value={textOf(draft)}
                      onChange={(event) => {
                        setDraft(withText(draft, event.target.value));
                        if (editError) setEditError("");
                      }}
                      maxLength={max}
                      aria-invalid={editError ? true : undefined}
                      aria-describedby={editError ? `${uid}-edit-error` : undefined}
                      enterKeyHint="done"
                      autoCapitalize="words"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                    />
                    {renderExtra ? (
                      <div className="mt-4">
                        {renderExtra(
                          draft,
                          (next) => {
                            setDraft(next);
                            if (editError) setEditError("");
                          },
                          uid,
                        )}
                      </div>
                    ) : null}
                    {editError ? (
                      <p
                        id={`${uid}-edit-error`}
                        className="mt-3 flex animate-enter items-start gap-2 text-sm text-red-700"
                      >
                        <WarningCircleIcon weight="fill" className="size-5 shrink-0" />
                        {editError}
                      </p>
                    ) : null}

                    <div className="mt-4 flex items-center gap-2">
                      <button
                        ref={upRef}
                        type="button"
                        onClick={() => move(-1)}
                        disabled={index === 0}
                        aria-label={`Move ${text} up`}
                        className={ICON_BUTTON}
                      >
                        <ArrowUpIcon className="size-5" />
                      </button>
                      <button
                        ref={downRef}
                        type="button"
                        onClick={() => move(1)}
                        disabled={index === items.length - 1}
                        aria-label={`Move ${text} down`}
                        className={ICON_BUTTON}
                      >
                        <ArrowDownIcon className="size-5" />
                      </button>
                      <button
                        type="button"
                        onClick={remove}
                        disabled={!canRemove}
                        aria-label={`Remove ${text}`}
                        className={cx(button("danger", "sm"), "ml-auto")}
                      >
                        <TrashIcon className="size-4" />
                        Remove
                      </button>
                    </div>
                    {!canRemove ? (
                      <p className="mt-2 text-xs text-stone-500">The list needs at least one entry.</p>
                    ) : null}
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => close(key)} className={button("quiet", "sm")}>
                        Cancel
                      </button>
                      <button type="submit" className={button("primary", "sm")}>
                        Save
                      </button>
                    </div>
                  </form>
                </li>
              );
            }

            const meta = metaOf?.(item);
            return (
              <li key={key} className={cx(fresh === key && "animate-enter")}>
                <button
                  ref={(node) => {
                    if (node) rowRefs.current.set(key, node);
                    else rowRefs.current.delete(key);
                  }}
                  type="button"
                  onClick={(event) => startEdit(item, event)}
                  className="pressable -mx-2 flex min-h-12 w-[calc(100%_+_1rem)] items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-stone-50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-medium text-stone-900 wrap-break-word">
                      <span className="sr-only">Edit </span>
                      {text}
                    </span>
                    {meta ? <span className="block text-sm text-stone-500">{meta}</span> : null}
                  </span>
                  <PencilSimpleIcon className="size-5 shrink-0 text-stone-400" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : empty ? (
        <p className="pb-1 text-sm text-stone-500">{empty}</p>
      ) : null}

      <form onSubmit={add} noValidate className="mt-3">
        <label htmlFor={`${uid}-add`} className="sr-only">
          {addLabel}
        </label>
        <div className="flex gap-2">
          <input
            ref={addRef}
            id={`${uid}-add`}
            className={fieldBase}
            value={addText}
            onChange={(event) => {
              setAddText(event.target.value);
              if (addError) setAddError("");
            }}
            placeholder={addPlaceholder}
            maxLength={max}
            aria-invalid={addError ? true : undefined}
            aria-describedby={addError ? `${uid}-add-error` : undefined}
            enterKeyHint="done"
            autoCapitalize="words"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <button type="submit" className={cx(button("secondary"), "shrink-0")}>
            <PlusIcon className="size-5" />
            Add
          </button>
        </div>
        {addError ? (
          <p id={`${uid}-add-error`} className="mt-2 flex animate-enter items-start gap-2 text-sm text-red-700">
            <WarningCircleIcon weight="fill" className="size-5 shrink-0" />
            {addError}
          </p>
        ) : null}
      </form>
      <p role="status" className="sr-only">
        {status}
      </p>
    </div>
  );
}
