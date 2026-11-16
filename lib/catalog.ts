import type { Gender } from "@/lib/types";

export type Family = "masters" | "run";

export type Discipline = {
  id: string;
  label: string;
  stored: string;
  family: Family;
};

/**
 * Program for the 6th Jharkhand State Masters Athletics Championship
 * and the 3rd Great Jharkhand Run, JRD Tata Sports Complex, 21–22 Nov 2026.
 * Track distances from this edition and the previous Jamshedpur timetable.
 *
 * These are the built-in lists for the results form (see lib/form-options.ts).
 * The form uses the LIST tab of the results sheet instead whenever it can be
 * read; a phone that has never read it uses these.
 */
export const DISCIPLINES: Discipline[] = [
  { id: "100m", label: "100m", stored: "100m", family: "masters" },
  { id: "200m", label: "200m", stored: "200m", family: "masters" },
  { id: "400m", label: "400m", stored: "400m", family: "masters" },
  { id: "800m", label: "800m", stored: "800m", family: "masters" },
  { id: "walk1", label: "1 km Race Walk", stored: "1 km Race Walk", family: "masters" },
  { id: "walk3", label: "3 km Race Walk", stored: "3 km Race Walk", family: "masters" },
  { id: "lj", label: "Long Jump", stored: "Long Jump", family: "masters" },
  { id: "tj", label: "Triple Jump", stored: "Triple Jump", family: "masters" },
  { id: "sp", label: "Shot Put", stored: "Shot Put", family: "masters" },
  { id: "dt", label: "Discus Throw", stored: "Discus Throw", family: "masters" },
  { id: "jt", label: "Javelin Throw", stored: "Javelin Throw", family: "masters" },
  { id: "run3", label: "3 km", stored: "Great Jharkhand Run · 3 km", family: "run" },
  { id: "run5", label: "5 km", stored: "Great Jharkhand Run · 5 km", family: "run" },
];

export const MASTERS_AGES = [
  "30–34",
  "35–39",
  "40–44",
  "45–49",
  "50–54",
  "55–59",
  "60–64",
  "65–69",
  "70–74",
  "75–79",
  "80+",
];

export const RUN_AGES: Record<Gender, string[]> = {
  Men: ["12–18", "18–30", "30–39", "40–49", "50–59", "60+"],
  Women: ["12–18", "18–30", "30–39", "40+"],
};

export const DISTRICTS = [
  "Bokaro",
  "Chatra",
  "Deoghar",
  "Dhanbad",
  "Dumka",
  "East Singhbhum",
  "Garhwa",
  "Giridih",
  "Godda",
  "Gumla",
  "Hazaribagh",
  "Jamtara",
  "Khunti",
  "Koderma",
  "Latehar",
  "Lohardaga",
  "Pakur",
  "Palamu",
  "Ramgarh",
  "Ranchi",
  "Sahibganj",
  "Seraikela-Kharsawan",
  "Simdega",
  "West Singhbhum",
];

export const POINTS: Record<1 | 2 | 3, number> = { 1: 5, 2: 3, 3: 1 };
