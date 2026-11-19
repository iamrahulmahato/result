/**
 * Results desk for the 6th Jharkhand State Masters Athletics Championship
 * and the 3rd Great Jharkhand Run.
 *
 * Setup
 * 1. Open the spreadsheet → Extensions → Apps Script.
 * 2. Replace the default file with this script. Leave SECRET empty unless you
 *    also set SHEETS_WEBHOOK_SECRET on the website.
 * 3. Deploy → New deployment → Web app.
 *    Execute as: Me
 *    Who has access: Anyone
 * 4. Copy the web app URL (it ends in /exec) into GOOGLE_APPS_SCRIPT_URL.
 * 5. Open that URL in a browser. You should see {"ok":true,...,"results":[...]}.
 *
 * Points
 * The Config tab sets the points for each place: 1, 2 and 3 in column A
 * (Position) and the points in column B (Points). Every Points cell in the
 * Results tab looks its place up there, so changing Config re-scores every
 * result, in the sheet and on the website. Without a Config tab, or without a
 * number for a place, that place scores 5, 3 or 1. To give one result its own
 * points, type a number in its Points cell.
 *
 * Dropdown lists
 * The LIST tab (a tab named List or Lists also works) holds the form's
 * dropdowns: Events (A), Age Groups (B), Districts (C), Entered By (D) and
 * Categories (E), with headings in row 1. The script sends the tab as shown in
 * the sheet; the website reads it. The website asks for it every few minutes
 * and on page load (lists=0 skips it otherwise).
 *
 * Two phones, one place
 * When the website asks for it (check=1), a save looks at the rows already in
 * the Results tab for that event and place, inside the lock, so it sees every
 * save that came first. The same athlete and district again adds no second
 * row. Someone else in that place is sent back as "taken" and nothing is
 * written, unless the official chose to save anyway (allowTaken=1).
 *
 * After changing this script: Deploy → Manage deployments → Edit (pencil) →
 * Version: New version → Deploy. Saving alone does not update the web app.
 */

const SHEET_ID = "1Sn3g0cJP90ToVHRrmufkuRYNJlgw_XMIbFASMIDIZGo";
const SECRET = "";
const DEFAULT_POINTS = { 1: 5, 2: 3, 3: 1 };
// Sent with every reply, so the website can tell which version is deployed.
// 2: place check, row numbers in save replies, lists=0.
// 3: District may be empty; such a result counts for no district.
const API_VERSION = 3;
// Note on the Points header. Once it is there, results saved before this
// version have been switched to the Config formula, and that never runs again.
const POINTS_NOTE =
  "Points come from the Config tab. Typing a number in one result's Points cell sets that result by hand.";

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function sheet_(ss) {
  ss = ss || SpreadsheetApp.openById(SHEET_ID);
  let sh = ss.getSheetByName("Results");
  if (!sh) sh = ss.insertSheet("Results");
  if (sh.getLastRow() === 0) {
    sh.appendRow([
      "Timestamp",
      "Event",
      "Position",
      "Athlete Name",
      "District",
      "Bib Number",
      "Points",
      "Entered By",
    ]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function doGet(e) {
  var params = (e && e.parameter) || {};
  if (params.action === "append") return append_(params);
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = sheet_(ss);
  if (upgradeNeeded_(sh)) {
    var lock = LockService.getScriptLock();
    if (lock.tryLock(5000)) {
      try {
        upgradePointCells_(sh);
      } finally {
        lock.releaseLock();
      }
    }
  }
  const values = sh.getDataRange().getValues();
  const results = values.slice(1).map(function (row, index) {
    return {
      timestamp: row[0] instanceof Date ? row[0].toISOString() : String(row[0] || ""),
      event: String(row[1] || ""),
      position: positionOf_(row[2]),
      athleteName: String(row[3] || ""),
      district: String(row[4] || ""),
      bib: String(row[5] || ""),
      // What the Points cell works out to. null when it isn't a number.
      points: typeof row[6] === "number" && isFinite(row[6]) ? row[6] : null,
      enteredBy: String(row[7] || ""),
      sheetRow: index + 2,
    };
  }).filter(function (row) {
    // District may be empty: many athletes have none in the participant list.
    return row.event && row.athleteName && row.position >= 1 && row.position <= 3;
  });
  var reply = { ok: true, version: API_VERSION, points: readPoints_(ss), results: results };
  if (params.lists !== "0") {
    // A problem in the LIST tab must never stop the results from loading.
    var lists = null;
    try {
      lists = readLists_(ss);
    } catch (error) {
      lists = null;
    }
    reply.lists = lists;
  }
  return json_(reply);
}

function doPost(e) {
  try {
    var body = JSON.parse((e.postData && e.postData.contents) || "{}");
    return append_(body);
  } catch (error) {
    return json_({ ok: false, error: String(error) });
  }
}

function append_(body) {
  try {
    if (SECRET && body.secret !== SECRET) {
      return json_({ ok: false, error: "Unauthorized" });
    }
    var position = Number(body.position);
    if (!body.event || !body.athleteName || [1, 2, 3].indexOf(position) === -1) {
      return json_({ ok: false, error: "Incomplete entry" });
    }
    // Text starting with one of these would be stored as a formula.
    var texts = [body.event, body.athleteName, body.district || "", body.enteredBy || ""];
    if (texts.some(function (value) { return /^[=+\-@]/.test(String(value)); })) {
      return json_({ ok: false, error: "Entries can't start with =, +, - or @" });
    }
    var checkPlace = flag_(body.check);
    var allowTaken = flag_(body.allowTaken);
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var sh = sheet_();
      upgradePointCells_(sh);
      var rows = resultRows_(sh);
      if (checkPlace) {
        var clash = placeClash_(rows, body.event, position, body.athleteName, body.district);
        if (clash.same) return json_({ ok: true, version: API_VERSION, duplicate: true, row: clash.same.row });
        if (clash.other && !allowTaken) {
          return json_({
            ok: false,
            version: API_VERSION,
            error: "That place in this event is already saved for " + clash.other.athleteName + ".",
            taken: clash.other,
          });
        }
      }
      var row = nextRowIn_(rows);
      if (row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), row - sh.getMaxRows());
      sh.getRange(row, 1, 1, 8).setValues([[
        body.timestamp || new Date().toISOString(),
        body.event,
        position,
        body.athleteName,
        body.district || "",
        body.bib || "",
        pointsFormula_(row),
        body.enteredBy || "",
      ]]);
      // Commit before releasing the lock so the next save sees this row.
      SpreadsheetApp.flush();
      return json_({ ok: true, version: API_VERSION, row: row });
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    return json_({ ok: false, error: String(error) });
  }
}

function flag_(value) {
  return value === true || value === "1" || value === "true";
}

/** Every row under the header, columns A to H (Timestamp to Entered By). */
function resultRows_(sh) {
  var last = sh.getLastRow();
  return last >= 2 ? sh.getRange(2, 1, last - 1, 8).getValues() : [];
}

/**
 * What the Results tab already has for this event and place: the same athlete
 * (same name and district), or someone else. Text is compared without case
 * or extra spaces.
 */
function placeClash_(rows, event, position, athleteName, district) {
  var clash = { same: null, other: null };
  var key = same_(event);
  for (var i = 0; i < rows.length; i += 1) {
    var cells = rows[i];
    if (isBlankRow_(cells) || same_(cells[1]) !== key || positionOf_(cells[2]) !== position) continue;
    if (same_(cells[3]) === same_(athleteName) && same_(cells[4]) === same_(district)) {
      clash.same = { row: i + 2 };
      return clash;
    }
    if (!clash.other) {
      clash.other = {
        row: i + 2,
        timestamp: cells[0] instanceof Date ? cells[0].toISOString() : String(cells[0] || ""),
        athleteName: String(cells[3] || ""),
        district: String(cells[4] || ""),
        enteredBy: String(cells[7] || ""),
      };
    }
  }
  return clash;
}

function same_(value) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Points cell for a row: its place's points from the Config tab, or 5, 3 or 1
 * when Config has no number for that place.
 */
function pointsFormula_(row) {
  var lookup = "VLOOKUP(C" + row + ",Config!$A:$B,2,FALSE)";
  return "=IF(ISNUMBER(" + lookup + ")," + lookup + ",CHOOSE(C" + row + ",5,3,1))";
}

/**
 * Points per place, worked out the same way as pointsFormula_: the first
 * Config row for a place wins, and only a number counts.
 */
function readPoints_(ss) {
  var points = { 1: DEFAULT_POINTS[1], 2: DEFAULT_POINTS[2], 3: DEFAULT_POINTS[3] };
  var config = ss.getSheetByName("Config");
  if (!config || config.getLastRow() === 0) return points;
  var seen = {};
  config.getRange(1, 1, config.getLastRow(), 2).getValues().forEach(function (row) {
    var place = row[0];
    if (typeof place !== "number" || [1, 2, 3].indexOf(place) === -1 || seen[place]) return;
    seen[place] = true;
    if (typeof row[1] === "number" && isFinite(row[1])) points[place] = row[1];
  });
  return points;
}

/**
 * The tab with the dropdown lists: LIST, or a tab named List or Lists in any
 * capitals, with or without spaces around the name. null when there is none.
 */
function listSheet_(ss) {
  var exact = ss.getSheetByName("LIST");
  if (exact) return exact;
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i += 1) {
    var name = String(sheets[i].getName()).trim().toLowerCase();
    if (name === "list" || name === "lists") return sheets[i];
  }
  return null;
}

/**
 * The LIST tab as shown in the sheet (so "30-34" stays text), up to 1000 rows
 * and 10 columns. null when there is no LIST tab.
 */
function readLists_(ss) {
  var sh = listSheet_(ss);
  if (!sh) return null;
  var rows = Math.min(sh.getLastRow(), 1000);
  var columns = Math.min(Math.max(sh.getLastColumn(), 1), 10);
  if (rows < 1) return [];
  return sh.getRange(1, 1, rows, columns).getDisplayValues();
}

function upgradeNeeded_(sh) {
  return sh.getRange(1, 7).getNote() !== POINTS_NOTE;
}

/**
 * Runs once. Every result row's Points cell gets the Config formula, replacing
 * the plain numbers older versions saved. Rows that aren't results are left
 * alone. After this, a number typed into a Points cell by hand stays. Call
 * with the script lock held.
 */
function upgradePointCells_(sh) {
  if (!upgradeNeeded_(sh)) return;
  var last = sh.getLastRow();
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, 5).getValues().forEach(function (row, index) {
      var position = positionOf_(row[2]);
      if (isBlankRow_(row) || position < 1 || position > 3) return;
      sh.getRange(index + 2, 7).setFormula(pointsFormula_(index + 2));
    });
  }
  sh.getRange(1, 7).setNote(POINTS_NOTE);
  SpreadsheetApp.flush();
}

function positionOf_(value) {
  return Number(String(value).replace(/[^0-9]/g, "")) || 0;
}

/**
 * Row for the next result: straight under the last row that has a timestamp,
 * event, athlete name or district. appendRow would also skip past formulas or
 * other content further down the tab and put the result hundreds of rows below
 * the visible data.
 */
function nextRowIn_(rows) {
  var count = rows.length;
  while (count > 0 && isBlankRow_(rows[count - 1])) count -= 1;
  return count + 2;
}

function isBlankRow_(cells) {
  // Columns A, B, D and E: Timestamp, Event, Athlete Name, District.
  return [0, 1, 3, 4].every(function (index) {
    return String(cells[index]).trim() === "";
  });
}
