# Jharkhand Masters results desk

Phone-first results entry for the 6th Jharkhand State Masters Athletics Championship and the 3rd Great Jharkhand Run, 21–22 November 2026, JRD Tata Sports Complex, Jamshedpur.

Officials save 1st, 2nd, and 3rd. Every open phone polls the same list. Points per place come from the sheet's `Config` tab (5, 3, and 1 if it has none) and are totaled by district. Each save adds one row to the `Results` tab.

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

If you change the script later, deploy a **new version**. Saving the script does not update the web app.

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

Every phone that opens that URL shares one list. A new row shows up on the other phones within about 15 seconds.

## During the meet

- The event, category, and age stay selected. After a save, the place moves from 1st to 2nd to 3rd, and the name, district, and bib clear.
- "Entered by" is a dropdown. The phone remembers the last name chosen.
- Points come from the `Config` tab (see below). Ties on points go to the district with more first places, then more second places.

## Points: the Config tab

The `Config` tab in the spreadsheet sets the points: **Position** (1, 2, 3) in column A and **Points** in column B. Change a number there and every result is re-scored, in the `Results` tab and on the website, within about 20 seconds.

- Each Points cell in `Results` is a formula that looks its place up in `Config`. The first time the updated script runs, it switches older rows to this formula and adds a note to the Points header.
- A place with no number in `Config` scores 5, 3 or 1.
- To give one result its own points, type a number in its Points cell.
- This needs the Apps Script connection. The service-account option and the local preview use 5, 3 and 1.

## Settings: the dropdown lists

Tap the gear at the top right of the page and enter the Settings password. Settings has one section each for events, categories, age groups, districts and the "Entered by" names. Tap a section to open it, type in the box at the bottom and press **Add**, or tap an entry to rename it, move it up or down, or remove it.

The default password is `12345gym`. To change it, set `SETTINGS_PASSWORD` in `.env.local`, and in the Vercel project settings for the live site. Set it if the code is in a public repository, because the default can be read there. The server checks the password, so it is never sent to phones. A tab stays unlocked until you tap **Lock** or close the tab. Like the entry code, this stops casual changes; it is not a private login.

```
SETTINGS_PASSWORD=choose-your-own
```

- Changes save on that phone straight away and show on the form at once.
- Each phone keeps its own lists, in the browser's site data. Set them up on every phone used for entry. Clearing the browser's site data brings back the defaults.
- Each event uses the Masters or the Great Jharkhand Run age groups. An age group can be limited to some categories, such as "40+" for Women only.
- Renaming an entry doesn't change results already in the sheet.
- **Reset all lists** returns to the defaults in `lib/catalog.ts`.

Do not run the meet off `npm run dev` on one laptop if other phones need the same board. Deploy it, then everyone uses the Vercel link.
