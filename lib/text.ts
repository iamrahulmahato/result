/**
 * Text rules shared by the browser (results form, settings) and the server,
 * so a value the page accepts is never rejected when it is saved.
 */

/** Removes control characters, joins runs of whitespace and trims. */
export function cleanText(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trimEnd();
}

/**
 * Apps Script writes a cell that starts with one of these as a formula, so
 * names and list entries may not start with them.
 */
const FORMULA_LEAD = /^[=+\-@]/;

export function looksLikeFormula(value: string) {
  return FORMULA_LEAD.test(value);
}

export const FORMULA_RULE = "can't start with =, +, - or @";
