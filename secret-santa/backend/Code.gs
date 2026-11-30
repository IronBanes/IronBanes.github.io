/**
 * Secret Santa backend. Paste into a Google Sheet: Extensions > Apps Script.
 * Full steps are in SETUP.md.
 *
 * Who drew whom is kept in Script Properties, never in the sheet, so the
 * organizer can play without seeing it by accident.
 */

var PEOPLE = 'People';
var SETTINGS = 'Settings';
var DRAWS = 'draws';
var SHEET_ID = 'sheetId';
var WISH = 'wish:';
var MAX_IDEAS = 3;
var MAX_IDEA_LENGTH = 150;
var DEFAULTS = [
  ['Event name', 'Secret Santa'],
  ['Gift exchange date', ''],
  ['Budget', ''],
  ['Page address', 'https://ironbanes.github.io/secret-santa/'],
  ['Drawing open?', 'NO'],
  ['Use exclusions?', 'NO']
];

/* ---------- Sheet menu ---------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Secret Santa')
    .addItem('1. Set up sheet', 'setUpSheet')
    .addItem('2. Make links and check list', 'makeLinks')
    .addSeparator()
    .addItem('Start over (erase all draws, keep wishlists)', 'resetDraws')
    .addToUi();
}

function setUpSheet() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty(SHEET_ID, book.getId());

  var people = book.getSheetByName(PEOPLE) || book.insertSheet(PEOPLE);
  if (people.getLastRow() === 0) {
    people.getRange(1, 1, 1, 5)
      .setValues([['Name', "Can't draw (comma separated)", 'Private link', 'Status', 'Key']])
      .setFontWeight('bold');
    people.setFrozenRows(1);
    people.hideColumns(5);
  }

  var settings = book.getSheetByName(SETTINGS) || book.insertSheet(SETTINGS);
  if (settings.getLastRow() === 0) {
    settings.getRange(1, 1, DEFAULTS.length, 2).setNumberFormat('@').setValues(DEFAULTS);
    var yesNo = SpreadsheetApp.newDataValidation().requireValueInList(['YES', 'NO'], true).build();
    settings.getRange(5, 2, 2, 1).setDataValidation(yesNo);
  }
  SpreadsheetApp.getUi().alert('Ready. Add names to the People tab, then run step 2.');
}

function makeLinks() {
  var ui = SpreadsheetApp.getUi();
  var lock = LockService.getScriptLock();
  var message;
  lock.waitLock(20000);
  try {
    var book = openBook_();
    var sheet = book.getSheetByName(PEOPLE);
    var settings = readSettings_(book);
    var last = sheet.getLastRow();
    for (var row = 2; row <= last; row++) {
      var cells = sheet.getRange(row, 1, 1, 5).getDisplayValues()[0];
      if (!cells[0].trim()) continue;
      var key = cells[4] || Utilities.getUuid();
      if (!cells[4]) sheet.getRange(row, 5).setValue(key);
      sheet.getRange(row, 3).setValue(settings['Page address'] + '#' + key);
    }
    SpreadsheetApp.flush();

    var people = readPeople_(book, settings);
    var draws = loadDraws_(people);
    people.forEach(function (p) {
      sheet.getRange(p.row, 4).setValue(draws[p.key] ? 'Drawn' : 'Waiting');
    });
    if (!canFinish_(people, draws)) {
      throw new Error(Object.keys(draws).length
        ? 'The remaining people cannot all be matched. Undo your last change, or start over.'
        : 'These exclusions make a full draw impossible. Remove some and try again.');
    }
    message = 'All good: ' + people.length + ' people. Send each person their own link.' +
      (isYes_(settings['Drawing open?']) ? '' : ' Set "Drawing open?" to YES when ready.');
  } catch (err) {
    message = err.message;
  } finally {
    lock.releaseLock();
  }
  ui.alert(message);
}

function resetDraws() {
  var ui = SpreadsheetApp.getUi();
  var answer = ui.alert('Erase every draw? Everyone will have to draw again.', ui.ButtonSet.YES_NO);
  if (answer !== ui.Button.YES) return;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    PropertiesService.getScriptProperties().deleteProperty(DRAWS);
    var sheet = openBook_().getSheetByName(PEOPLE);
    for (var row = 2; row <= sheet.getLastRow(); row++) {
      if (sheet.getRange(row, 1).getDisplayValue().trim()) sheet.getRange(row, 4).setValue('Waiting');
    }
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Web API ---------- */

function doGet() {
  return json_({ ok: true, message: 'Secret Santa backend is running.' });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var request = JSON.parse(e.postData.contents);
    lock.waitLock(20000);
    return json_(handle_(String(request.action), String(request.key || ''), request.ideas));
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'unavailable' });
  } finally {
    lock.releaseLock();
  }
}

function handle_(action, key, ideas) {
  var book = openBook_();
  var settings = readSettings_(book);
  var people = readPeople_(book, settings);
  var me = people.filter(function (p) { return p.key === key; })[0];
  if (!me) return { ok: false, error: 'bad-link' };

  var draws = loadDraws_(people);
  var open = isYes_(settings['Drawing open?']);

  if (action === 'draw') {
    if (!draws[me.key]) {
      if (!open) return { ok: false, error: 'closed' };
      var pick = choose_(people, draws, me, Math.random);
      if (!pick) return { ok: false, error: 'stuck' };
      draws[me.key] = pick.key;
      PropertiesService.getScriptProperties().setProperty(DRAWS, JSON.stringify(draws));
      book.getSheetByName(PEOPLE).getRange(me.row, 4).setValue('Drawn');
      SpreadsheetApp.flush();
    }
  } else if (action === 'wishlist') {
    var cleaned = cleanIdeas_(ideas);
    if (!cleaned) return { ok: false, error: 'bad-request' };
    PropertiesService.getScriptProperties().setProperty(WISH + me.key, JSON.stringify(cleaned));
  } else if (action !== 'status') {
    return { ok: false, error: 'bad-request' };
  }

  var result = {
    ok: true,
    name: me.name,
    event: settings['Event name'],
    date: settings['Gift exchange date'],
    budget: settings['Budget'],
    open: open,
    hasDrawn: !!draws[me.key],
    drawn: Object.keys(draws).length,
    total: people.length,
    myIdeas: loadIdeas_(me.key)
  };
  // Opening a link never reveals anything; only an explicit draw does.
  if (action === 'draw') {
    result.recipient = people.filter(function (p) { return p.key === draws[me.key]; })[0].name;
    result.recipientIdeas = loadIdeas_(draws[me.key]);
  }
  return result;
}

/* ---------- Wishlists ---------- */

/** Up to three short ideas; blanks are dropped. Returns null if the input is malformed. */
function cleanIdeas_(ideas) {
  if (!Array.isArray(ideas) || ideas.length > MAX_IDEAS) return null;
  var out = [];
  for (var i = 0; i < ideas.length; i++) {
    if (typeof ideas[i] !== 'string') return null;
    var idea = ideas[i].replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_IDEA_LENGTH);
    if (idea) out.push(idea);
  }
  return out;
}

function loadIdeas_(key) {
  try {
    return cleanIdeas_(JSON.parse(PropertiesService.getScriptProperties().getProperty(WISH + key) || '[]')) || [];
  } catch (err) {
    return [];
  }
}

/* ---------- Draw rules ---------- */

/** Picks a random allowed person who still leaves everyone else a valid match. */
function choose_(people, draws, me, random) {
  var taken = takenKeys_(draws);
  var options = people.filter(function (p) { return !taken[p.key] && allowed_(me, p); });
  while (options.length) {
    var pick = options.splice(Math.floor(random() * options.length), 1)[0];
    var next = {};
    Object.keys(draws).forEach(function (k) { next[k] = draws[k]; });
    next[me.key] = pick.key;
    if (canFinish_(people, next)) return pick;
  }
  return null;
}

/** True if everyone left to draw can be matched with someone not yet drawn. */
function canFinish_(people, draws) {
  var taken = takenKeys_(draws);
  var receivers = people.filter(function (p) { return !taken[p.key]; });
  var givers = people.filter(function (p) { return !draws[p.key]; });
  var matchedTo = {};

  function place(giver, seen) {
    for (var i = 0; i < receivers.length; i++) {
      var r = receivers[i];
      if (seen[r.key] || !allowed_(giver, r)) continue;
      seen[r.key] = true;
      if (!matchedTo[r.key] || place(matchedTo[r.key], seen)) {
        matchedTo[r.key] = giver;
        return true;
      }
    }
    return false;
  }
  return givers.every(function (g) { return place(g, {}); });
}

/** Exclusions work both ways: listing Sam next to Alex blocks both directions. */
function allowed_(giver, receiver) {
  return giver.key !== receiver.key &&
    giver.blocked.indexOf(receiver.id) === -1 &&
    receiver.blocked.indexOf(giver.id) === -1;
}

function takenKeys_(draws) {
  var taken = {};
  Object.keys(draws).forEach(function (k) { taken[draws[k]] = true; });
  return taken;
}

/* ---------- Storage ---------- */

function openBook_() {
  var id = PropertiesService.getScriptProperties().getProperty(SHEET_ID);
  if (!id) throw new Error('Run "Set up sheet" first.');
  return SpreadsheetApp.openById(id);
}

function readSettings_(book) {
  var out = {};
  book.getSheetByName(SETTINGS).getDataRange().getDisplayValues().forEach(function (row) {
    out[row[0].trim()] = row[1].trim();
  });
  return out;
}

function readPeople_(book, settings) {
  var useExclusions = isYes_(settings['Use exclusions?']);
  var rows = book.getSheetByName(PEOPLE).getDataRange().getDisplayValues();
  var people = [], ids = {}, keys = {};
  rows.forEach(function (row, i) {
    var name = row[0].trim();
    if (i === 0 || !name) return;
    var id = name.toLowerCase();
    var key = row[4];
    if (ids[id]) throw new Error('"' + name + '" is listed twice. Give each person a unique name.');
    if (!key) throw new Error(name + ' has no link yet. Run "Make links and check list".');
    if (keys[key]) throw new Error(name + ' shares a link with ' + keys[key] + '. Delete that row and type it in again.');
    ids[id] = true;
    keys[key] = name;
    people.push({
      row: i + 1, name: name, id: id, key: key,
      blocked: useExclusions ? row[1].split(',').map(function (n) {
        return n.trim().toLowerCase();
      }).filter(String) : []
    });
  });
  people.forEach(function (p) {
    p.blocked.forEach(function (b) {
      if (!ids[b]) throw new Error('"' + b + '" in the exclusions for ' + p.name + ' is not on the list.');
    });
  });
  if (people.length < 2) throw new Error('Add at least two people.');
  return people;
}

/** Drops draws that involve someone who has been removed from the list. */
function loadDraws_(people) {
  var saved = JSON.parse(PropertiesService.getScriptProperties().getProperty(DRAWS) || '{}');
  var known = {}, draws = {};
  people.forEach(function (p) { known[p.key] = true; });
  Object.keys(saved).forEach(function (k) {
    if (known[k] && known[saved[k]]) draws[k] = saved[k];
  });
  return draws;
}

function isYes_(value) {
  return String(value).toUpperCase() === 'YES';
}

function json_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
