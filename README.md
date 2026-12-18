<p align="center">
  <img src="docs/brand/logo.svg" alt="Trackside" width="360">
</p>

<p align="center">
  <strong>Live results for athletics meets.</strong><br>
  Bib in, podium out: officials enter results on their phones, and every phone sees the results and district standings as they happen.
</p>

<p align="center">
  <a href="https://resultjsr.vercel.app"><strong>resultjsr.vercel.app</strong></a> ·
  First used at the 6th Jharkhand State Masters Athletics Championship and the 3rd Great Jharkhand Run, 21–22 November 2026, Jamshedpur
</p>

<p align="center">
  <img src="docs/screenshots/phone-start.png" alt="The results form on a phone" width="240">
  <img src="docs/screenshots/phone-bib-found.png" alt="A bib looked up and the athlete filled in" width="240">
  <img src="docs/screenshots/phone-points.png" alt="District points" width="240">
</p>

## Why Trackside

Masters athletics gives medals per event, per gender and per 5-year age group, and every podium place earns points for the athlete's district. A two-day meet means well over a hundred small medal events, a points table that has to stay correct, and officials entering results on phones at the trackside, often several at once.

Trackside replaces paper sheets and hand-totalled points with one shared, phone-first results desk:

- **Bib in, athlete out.** Type the bib and tap Find. Trackside fills in the name, district, age group and event from the registration sheet, and only shows the athlete of the category you chose.
- **Saving never waits.** The result is on screen at once. It goes to the Google Sheet in the background, with retry if the signal drops.
- **One live board.** Every phone shows the same results and district standings, refreshed every 15–20 seconds.
- **Safe with several officials.** Places already saved are marked. If two phones save the same place at once, the second is told who has it.
- **Run from a spreadsheet.** The organisers' Google Sheet is the database and the control panel: results, points per place and every dropdown list. There's nothing to install and no admin panel to learn.

## Proven at a live meet

Trackside ran the results desk for the 6th Jharkhand State Masters Athletics Championship and the 3rd Great Jharkhand Run on 21–22 November 2026, at JRD Tata Sports Complex, Jamshedpur.

| | |
|---|---|
| **337** | results entered over two days |
| **141** | medal events across 13 events, including the 3 km and 5 km run |
| **0.014 s** | from tapping Save to the result on screen |
| **0.28 s** | from tapping Find to the athlete filled in |
| **27 s** | median time between one official's entries |
| **7 a minute** | peak entry rate |
| **47 s** | median time to enter a full podium |
| **94%** | of saved names came exactly from the registration sheet |
| **≤ 360 an hour** | Google Sheet reads, however many phones are open |

<p align="center">
  <img src="docs/charts/entries-per-hour.svg" alt="Results saved per hour on 21 and 22 November 2026" width="720">
</p>

<p align="center">
  <img src="docs/charts/wait-times.svg" alt="How long an official waits: 0.014 s to save, 0.28 s to find a bib" width="720">
</p>

<details>
<summary>How these numbers were measured</summary>

- **Results, entry pace and podiums** are counted from the save times in the Results tab for 21–22 November 2026 (IST). The time between entries is per official, leaving out breaks of 5 minutes or more.
- **Response times** were timed on the live site in a phone-sized browser on 16 December 2026, without saving anything. They include the internet round trip from the test computer.
- **Sheet reads** follow from the settings: the server shares one copy of the sheet among all phones for 10 seconds, so it reads Google at most about 360 times an hour.
- **Names** count as from the registration sheet when the saved name matches the registered name for that bib exactly.

</details>

## Features

| | |
|---|---|
| **Bib lookup** | Fills name, district, age group and event; matches misspelt districts ("East singhbum" → East Singhbhum); shows only the chosen category's athlete when a man and a woman share a bib; adds missing events, age groups and districts to the dropdowns. |
| **Instant, safe saving** | Results appear at once and go to the sheet in the background. Failed saves are kept, retried and marked **Not saved** with **Retry**. A save sent twice makes one row. |
| **Live results** | Grouped by event, in podium order, with search by name, district, event or bib. |
| **District points** | Medal counts and points per district, with ties broken by 1st places, then 2nd. Points per place come from the sheet's Config tab. |
| **Guard rails** | Places already saved are ticked; a warning shows before a place is saved again; two phones can't both take one place without **Save anyway**. |
| **Phone first** | Category and bib at the top, a pinned Save button, 44 px tap targets, and layouts checked down to 320 px wide. |
| **Organiser controls** | The LIST tab sets events, age groups, districts, officials and categories. A password-locked Settings page shows what's in use. |

<p align="center">
  <img src="docs/screenshots/desktop.png" alt="Trackside on a laptop: the results form beside the live results" width="820">
</p>

<p align="center">
  <img src="docs/screenshots/phone-saved.png" alt="Saved: the result is listed while it goes to the sheet" width="240">
  <img src="docs/screenshots/phone-results.png" alt="Live results grouped by event" width="240">
</p>

_Screenshots use made-up athletes._

## How it works

```
Phone browser   ->  Next.js on Vercel   ->  Apps Script web app   ->  Results sheet
form, results,      /api/results            place check in a lock     Results, Config, LIST tabs
district points     /api/participants   ->  Registration sheet (read only)
```

Built with Next.js 16, React 19, TypeScript and Tailwind CSS 4, hosted on Vercel. Results are stored in Google Sheets through a Google Apps Script web app (`apps-script/Code.gs`), so no Google Cloud project or database is needed.

---

# Setup and operations

The rest of this README is the operations guide: connecting the sheets, deploying, and running a meet.

## Run it on this computer

```bash
npm install
npm run dev
```

Open http://localhost:3000. Without Google credentials this is a **preview**: rows stay in `.data/results.json` on this machine and are not written to the spreadsheet. Connect the sheet before the meet.

## Connect the Google Sheet

Use one option. If both are set, the service account is used.

Sheet: https://docs.google.com/spreadsheets/d/1Sn3g0cJP90ToVHRrmufkuRYNJlgw_XMIbFASMIDIZGo

The `Results` tab is created if it is missing. Columns, in order:

`Timestamp, Event, Position, Athlete Name, District, Bib Number, Points, Entered By`

### Option A — Apps Script (no Google Cloud project)

1. Open the spreadsheet → **Extensions → Apps Script**.
2. Replace the sample file with `apps-script/Code.gs` from this project.
3. **Deploy → New deployment → Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Copy the URL that ends in `/exec`.
5. Put it in `.env.local` for local use, and in the Vercel project settings for the live site:

```
GOOGLE_SHEET_ID=1Sn3g0cJP90ToVHRrmufkuRYNJlgw_XMIbFASMIDIZGo
GOOGLE_APPS_SCRIPT_URL=https://script.google.com/macros/s/…/exec
```

6. Open that `/exec` URL in a browser. You should see `{"ok":true,"results":[...]}`.

If you change the script later, deploy a **new version**: **Deploy → Manage deployments → Edit → Version: New version → Deploy**. Saving the script does not update the web app, and **New deployment** makes a new URL. Opening the `/exec` URL shows `"version":3` once the current script is live.

### Option B — service account

1. In [Google Cloud Console](https://console.cloud.google.com), create a project and enable the **Google Sheets API**.
2. Create a service account, then **Keys → Add key → JSON**.
3. Share the spreadsheet with the service account email (`client_email` in the JSON) as **Editor**.
4. Set:

```
GOOGLE_SHEET_ID=1Sn3g0cJP90ToVHRrmufkuRYNJlgw_XMIbFASMIDIZGo
GOOGLE_SERVICE_ACCOUNT_EMAIL=the-service-account@project.iam.gserviceaccount.com
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

Keep the key on one line, with `\n` where the line breaks were. The site does not need the sheet to be public.

### Optional entry code

Set `ENTRY_PIN` to a short code. Phones can still view the list. Saving asks for the code. It stops casual edits; it is not a private login. Tell the code only to officials.

```
ENTRY_PIN=2148
```

## Deploy on Vercel

1. Push this folder to a Git host, or import it with the Vercel CLI.
2. In Vercel, import the project. Framework preset: **Next.js**. No extra build settings.
3. Add the environment variables from Option A or Option B. Add `ENTRY_PIN` if you want one.
4. Deploy, then open the Vercel URL on a phone.

Every phone that opens that URL shares one list. Each phone refreshes it every 15 to 20 seconds, so a new row shows up on the other phones within about 20 seconds.

## During the meet

- The event, category, and age stay selected. After a save, the place moves from 1st to 2nd to 3rd, and the name, district, and bib clear.
- The form starts with **Category** (Men or Women), then **Bib number**, so the bib can be typed without scrolling. Then come the fields the lookup fills in (athlete name, district, age group, event), the place, **Entered by** and **Save**.
- Start each finisher with the category and the bib: **Find** fills in the athlete from the participant list (see below).
- "Entered by" is a dropdown. The phone remembers the last name chosen.
- Points come from the `Config` tab (see below). Ties on points go to the district with more first places, then more second places.

### Saving

**Save** doesn't wait for Google. The result goes into the list and the district points at once, the form clears for the next finisher, and the phone sends the row to the sheet in the background. The button says **Saving…** until it's there, or until you start typing the next result.

- If the sheet doesn't take a row (no connection, Google down, a wrong entry code), the phone tries twice more, then marks the row **Not saved** in the list and under the button, with **Retry** and **Remove**. A row that isn't saved doesn't count for points.
- Unsent rows stay on the phone. After a reload they're sent again, unless the sheet already has them.
- Two phones saving the same place in the same event: the first one is saved. The second is told who already has the place and isn't saved; tap **Save anyway** if both are right (a tie). The same athlete saved twice, from one phone or two, gives one row.
- If the "already saved" warning was showing when you tapped Save, the save goes through as before.
- **District** is optional, since many athletes have none in the participant list. A result without one shows in Results as **No district** and adds no district points. This needs the current `apps-script/Code.gs` (version 3); with an older script the form still asks for a district, because the old script refuses a row without one.
- The check for two phones needs the current `apps-script/Code.gs` (version 2 or later). With an older script, the website still checks what it has read in the last minute.

## Points: the Config tab

The `Config` tab in the spreadsheet sets the points: **Position** (1, 2, 3) in column A and **Points** in column B. Change a number there and every result is re-scored, in the `Results` tab and on the website, within about half a minute.

- Each Points cell in `Results` is a formula that looks its place up in `Config`. The first time the updated script runs, it switches older rows to this formula and adds a note to the Points header.
- A place with no number in `Config` scores 5, 3 or 1.
- To give one result its own points, type a number in its Points cell.
- This needs the Apps Script connection. The service-account option and the local preview use 5, 3 and 1.

## Bib lookup: the participant list

Choose Men or Women first, then type a bib and tap **Find**, press Enter, or move on to the next field. The site looks the bib up in the participant list, a Google Sheet it reads but never changes, and shows and fills in only the athlete with that bib in the chosen category (from the Gender column: Male → Men, Female → Women). It never shows or fills in an athlete of the other category, and never changes Men or Women. It fills in:

- **Name** and **District**. A district spelled differently, such as "East singhbum", "Purvi singhbum", "Jamshedpur" or "Saraikela kharswan", is matched to the district list. One it can't place, such as "Jharkhand", or one the list doesn't have, is left blank; choose it if you know it.
- **Event**. The selected event stays if the athlete is registered for it; otherwise their only registered event is chosen. With several, the selected event stays.
- **Age group**, from the "Age as on…" column, or from the road race entry for the run ("40 to 49 years; 5km"). A group that sits inside one of the event's groups counts: 35–39 is 30–39 for the run, 85+ is 80+.

If the LIST tab doesn't have the athlete's district, event or age group, the form adds it to that dropdown and selects it, as before the LIST tab. Districts are added only if they are one of Jharkhand's 24, and events only if they are one of the meet's. Added options stay in the dropdowns on that phone until the tab is closed. The card under the bib stays green, without warnings. The registered events are shown there as buttons; tap one to save under it. Every field stays editable. If the bib isn't in the list, the form says **Bib not found — enter manually**, and you type the details as before.

If nobody with the bib is in the chosen category, the form says **Not found — enter manually** and leaves the fields for typing. Switching Men/Women after a lookup matches again from the same answer, without looking the bib up again, so the form never keeps an athlete of the other category.

In the participant list, a man and a woman often share a bib number. With Men selected only the man shows and is filled in; with Women, only the woman. Two athletes of the same category with one bib are both listed; tap the right one. An athlete with no gender in the participant list is shown only when nobody of the chosen category has the bib, and is filled in under that category.

The form has no **All** option. Categories come from column E of the LIST tab, so typing **All** there adds one. With All selected, a bib shared by a man and a woman lists both; tap one to fill them in, and the category switches to theirs. A bib with one athlete is filled in straight away, under that athlete's category. If you save without picking anyone while All is selected, the result is saved under All.

The site reads the list when the page opens and again every 5 minutes, or sooner when a bib isn't found. Each phone also remembers the bibs it looked up (5 minutes; 30 seconds for a bib that wasn't found), so looking one up again is instant. Anyone with the site's link can look up a bib. The lookup sends only the name, district, gender, age group and events, never registration IDs.

### Switching to another participant sheet

1. In Google Sheets: **Share → General access → Anyone with the link → Viewer**.
2. Set `PARTICIPANTS_SHEET_ID` to the sheet's ID or its whole link, in `.env.local` and in the Vercel project settings. If the participants aren't on a tab called `Master`, also set `PARTICIPANTS_TAB`.
3. Redeploy on Vercel (**Deployments → ⋯ → Redeploy**), or restart `npm run dev`.

```
PARTICIPANTS_SHEET_ID=https://docs.google.com/spreadsheets/d/…/edit
PARTICIPANTS_TAB=Master
```

Columns are found by their headings, in any order: one with "Bib", one with "Name", and, if the sheet has them, "District", "Gender", "Age" and any with "event". With nothing set, the site uses the participant sheet whose ID is at the top of `lib/participants.ts`. `PARTICIPANTS_SHEET_ID=off` turns the lookup off.

## Dropdown lists: the LIST tab

The form's dropdowns come from the `LIST` tab of the results spreadsheet (a tab named `List` or `Lists` works too), so every phone shows the same options. The form offers only what the tab lists. Row 1 holds the headings:

| Column | Heading | Fills |
|---|---|---|
| A | Events | Event |
| B | Age Groups | Age group (every event offers the same list) |
| C | Districts | District |
| D | Entered By | Entered by |
| E | Categories | Category (Men, Women…) |

- **To add an option**, type it in the first empty cell of its column. **To remove one**, clear its cell. Empty cells, placeholders such as `...`, and repeats are skipped.
- Phones pick up a change within 5 minutes, or straight away when the page is reloaded. **Check the sheet again** in Settings reads it at once. Results already saved keep the names they were saved with.
- Age groups typed as `30-34` show as `30–34`, the way saved results write them.
- A column left empty keeps the site's built-in list for it (in `lib/catalog.ts`); Entered by then has no names.
- The tab comes through the Apps Script, so the script must be the current `apps-script/Code.gs`: paste it in, then **Deploy → Manage deployments → Edit → Version: New version → Deploy**. Saving alone doesn't change what the website gets, and **New deployment** makes a new URL that the website doesn't call.
- If the sheet can't be read, each phone keeps using the last LIST tab it read. A phone that has never read it uses the built-in lists.

### Settings page

The gear at the top right opens Settings, behind a password. It shows the lists in use, where they came from and when they were read, with a **Check the sheet again** button. The lists are changed in the sheet, not here.

The default password is `12345gym`. To change it, set `SETTINGS_PASSWORD` in `.env.local`, and in the Vercel project settings for the live site. Set it if the code is in a public repository, because the default can be read there. The server checks the password, so it is never sent to phones. A tab stays unlocked until you tap **Lock** or close the tab.

```
SETTINGS_PASSWORD=choose-your-own
```

Do not run the meet off `npm run dev` on one laptop if other phones need the same board. Deploy it, then everyone uses the Vercel link.
