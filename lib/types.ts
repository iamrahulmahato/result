export type Mode = "service-account" | "apps-script" | "local" | "unconfigured";

export type Gender = "Men" | "Women";

export type Position = 1 | 2 | 3;

export type Result = {
  id: string;
  sheetRow: number;
  timestamp: string;
  event: string;
  position: Position;
  athleteName: string;
  district: string;
  bib: string;
  points: number;
  enteredBy: string;
};

export type EntryInput = {
  event: string;
  position: Position;
  athleteName: string;
  district: string;
  bib: string;
  enteredBy: string;
  pin?: string;
  /**
   * Save even if someone else already has this place in this event: the
   * official saw the place was taken, or chose "Save anyway".
   */
  allowTaken?: boolean;
  /** The phone's key for this save, the same on every retry, so a retry is never written twice. */
  saveKey?: string;
};

/** The result already saved in a place someone else tried to save. */
export type TakenPlace = {
  athleteName: string;
  district: string;
  enteredBy: string;
  timestamp: string;
};

/** One athlete from the participant list, as the bib lookup returns it. */
export type RegisteredAthlete = {
  /** As written in the list. */
  bib: string;
  name: string;
  /** As written in the list. The phone matches it to its own district list. */
  district: string;
  /** From the Gender column, or from which events columns are filled. */
  gender: Gender | null;
  /** The Gender cell as written, shown when it can't be read as Men or Women. */
  genderText: string;
  /** Registered age group, written like the form's: "40–44", "12–30", "85+". Empty when not given. */
  age: string;
  /** Registered events; a road race entry carries its age group ("Run 5 km · 40–49"). */
  events: string[];
};

export type Standing = {
  district: string;
  points: number;
  first: number;
  second: number;
  third: number;
};
