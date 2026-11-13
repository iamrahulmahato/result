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
};

export type Standing = {
  district: string;
  points: number;
  first: number;
  second: number;
  third: number;
};
