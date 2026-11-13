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
 * 5. Open that URL in a browser. You should see {"results":[...]}.
 */

const SHEET_ID = "1Sn3g0cJP90ToVHRrmufkuRYNJlgw_XMIbFASMIDIZGo";
const SECRET = "";

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function sheet_() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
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
  const values = sheet_().getDataRange().getValues();
  const results = values.slice(1).map(function (row, index) {
    return {
      timestamp: row[0] instanceof Date ? row[0].toISOString() : String(row[0] || ""),
      event: String(row[1] || ""),
      position: Number(String(row[2]).replace(/[^0-9]/g, "")) || 0,
      athleteName: String(row[3] || ""),
      district: String(row[4] || ""),
      bib: String(row[5] || ""),
      points: Number(row[6]) || 0,
      enteredBy: String(row[7] || ""),
      sheetRow: index + 2,
    };
  }).filter(function (row) {
    return row.event && row.athleteName && row.district && row.position >= 1 && row.position <= 3;
  });
  return json_({ ok: true, results: results });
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
    if (!body.event || !body.athleteName || !body.district || [1, 2, 3].indexOf(position) === -1) {
      return json_({ ok: false, error: "Incomplete entry" });
    }
    var points = Number(body.points);
    if (points !== 5 && points !== 3 && points !== 1) {
      points = position === 1 ? 5 : position === 2 ? 3 : 1;
    }
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var sh = sheet_();
      var row = nextRow_(sh);
      if (row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), row - sh.getMaxRows());
      sh.getRange(row, 1, 1, 8).setValues([[
        body.timestamp || new Date().toISOString(),
        body.event,
        position,
        body.athleteName,
        body.district,
        body.bib || "",
        points,
        body.enteredBy || "",
      ]]);
      // Commit before releasing the lock so the next save sees this row.
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
    return json_({ ok: true });
  } catch (error) {
    return json_({ ok: false, error: String(error) });
  }
}

/**
 * Row for the next result: straight under the last row that has a timestamp,
 * event, athlete name or district. appendRow would also skip past formulas or
 * other content further down the tab and put the result hundreds of rows below
 * the visible data.
 */
function nextRow_(sh) {
  var last = sh.getLastRow();
  if (last < 2) return 2;
  var rows = sh.getRange(2, 1, last - 1, 5).getValues();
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
