"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { CheckIcon, CloudArrowUpIcon, CopyIcon } from "@phosphor-icons/react";
import type { Result } from "@/lib/types";
import { Callout, button, card, cx, fieldBase } from "@/components/ui";

type Props = {
  waiting: Result[];
  onConnected: (results: Result[]) => void;
};

export function SheetConnect({ waiting, onConnected }: Props) {
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "connecting">("idle");
  const [copyError, setCopyError] = useState("");
  const [error, setError] = useState("");
  const uid = useId();
  const connecting = status === "connecting";

  async function copyScript() {
    if (status === "copying" || connecting) return;
    setCopyError("");
    setStatus("copying");
    try {
      const text = await fetch("/api/connect", { cache: "no-store" }).then((response) => response.text());
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("idle");
      setCopyError("Could not copy the script. Open apps-script/Code.gs in this project and copy it from there.");
    }
  }

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (connecting) return;
    if (url.trim().length < 12) {
      setError("Paste the web app link that ends in /exec.");
      return;
    }
    setError("");
    setStatus("connecting");
    try {
      const response = await fetch("/api/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = (await response.json()) as { ok?: boolean; error?: string; results?: Result[] };
      if (!response.ok || !data.results) {
        throw new Error(data.error || "Could not reach the sheet.");
      }
      onConnected(data.results);
    } catch (caught) {
      setStatus("idle");
      setError(caught instanceof Error ? caught.message : "Could not reach the sheet.");
    }
  }

  const names = waiting.map((row) => row.athleteName).filter(Boolean);

  return (
    <form onSubmit={connect} aria-labelledby={`${uid}-title`} className={card} noValidate>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-800">
          <CloudArrowUpIcon className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 id={`${uid}-title`} className="text-lg font-semibold text-stone-900">
            Not in the Google Sheet yet
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            {names.length
              ? `${names.join(", ")} ${names.length === 1 ? "is" : "are"} saved on this computer only. The Results tab is still empty.`
              : "This page is in preview. New results stay on this computer until the sheet is connected."}
          </p>
        </div>
      </div>

      <ol className="mt-6 flex flex-col gap-4">
        <Step n={1}>In the spreadsheet, open Extensions › Apps Script.</Step>
        <Step n={2}>
          <p>Delete the sample code, paste this script, and save.</p>
          <button
            type="button"
            onClick={copyScript}
            aria-busy={status === "copying" || undefined}
            className={cx(button("secondary", "sm"), "mt-3")}
          >
            {status === "copied" ? (
              <>
                <CheckIcon className="size-4 animate-check-in text-emerald-600" />
                Script copied
              </>
            ) : (
              <>
                <CopyIcon className="size-4" />
                {status === "copying" ? "Copying…" : "Copy script"}
              </>
            )}
          </button>
          {copyError ? (
            <Callout tone="error" role="alert" className="mt-3 animate-enter">
              {copyError}
            </Callout>
          ) : null}
        </Step>
        <Step n={3}>Deploy › New deployment › Web app. Execute as Me. Who has access: Anyone.</Step>
        <Step n={4}>Copy the link that ends in /exec and paste it below.</Step>
      </ol>

      <div className="mt-6 flex flex-col gap-3 lg:max-w-2xl">
        <label htmlFor={`${uid}-url`} className="text-sm font-medium text-stone-700">
          Web app link
        </label>
        <input
          id={`${uid}-url`}
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
            if (error) setError("");
          }}
          placeholder="https://script.google.com/macros/s/…/exec"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${uid}-error` : undefined}
          className={fieldBase}
        />
        {error ? (
          <Callout id={`${uid}-error`} tone="error" role="alert" className="animate-enter">
            {error}
          </Callout>
        ) : null}
        <button
          type="submit"
          aria-busy={connecting || undefined}
          className={cx(button("primary"), "w-full", connecting && "cursor-wait")}
        >
          {connecting ? "Sending…" : "Send to sheet"}
        </button>
      </div>
    </form>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 text-sm text-stone-700">
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-stone-100 text-xs font-semibold text-stone-700 tabular-nums">
        {n}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}
