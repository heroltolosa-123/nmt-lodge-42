/* The Grand Lodge register's own facts, and the one of them that costs money.

   Six columns were added to the Members tab in December 2026 from the Grand
   Lodge's register: the member number the Grand Lodge itself uses, the dates
   of the three degrees, the lodge a brother is registered at, his place of
   birth and his civil status.

   The lodge of registration is the one with a price on it. The Grand Lodge
   charges a reduced per-head rate for a dual member, so a column nobody has
   filled must be read as "not known", never as "Lodge 42" and never as
   "dual" — one reading overstates the bill and the other understates it.
   This pins that, and pins the plumbing either side of it, because a field
   that is displayed but never saved looks exactly like a field that works.

   The Apps Script source is not in this repository — it names members — so
   the half of this that reads it skips when it is not there. */
import assert from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { appsScriptDir } from './_appsscript.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(join(HERE, '..', 'index.html'), 'utf8');

/* ---------- the page ---------- */
const FIELDS = [
  ['edit-glid',        'glMemberId'],
  ['edit-motherlodge', 'motherLodge'],
  ['edit-initiated',   'dateInitiated'],
  ['edit-passed',      'datePassed'],
  ['edit-pob',         'placeOfBirth'],
  ['edit-civil',       'civilStatus']
];

FIELDS.forEach(([id, key]) => {
  assert.ok(page.includes(`id="${id}"`), `the edit form has no input ${id}`);
  assert.ok(page.includes(`getElementById('${id}').value = m.${key}`),
    `${id} is never filled from the member record, so it always opens blank`);
  assert.ok(new RegExp(`${key}:\\s*document\\.getElementById\\('${id}'\\)\\.value`).test(page),
    `${key} is shown but never sent, so an edit to it is silently lost`);
});

// The register number is what the Grand Lodge calls a brother in an
// assessment, so it has to come out of the roster export too.
assert.ok(/\['GL Member No\.',\s*m => m\.glMemberId/.test(page),
  'the roster export does not carry the Grand Lodge member number');
assert.ok(/\['Lodge of Reg\.',\s*m => m\.motherLodge/.test(page),
  'the roster export does not carry the lodge of registration');

/* ---------- the money ---------- */
const grab = (name) => {
  const at = page.indexOf(name);
  assert.ok(at > 0, name + ' is gone from index.html');
  let i = page.indexOf('{', at), depth = 0;
  for (let j = i; j < page.length; j++) {
    if (page[j] === '{') depth++;
    else if (page[j] === '}' && --depth === 0) return page.slice(at, j + 1);
  }
  throw new Error('unbalanced braces after ' + name);
};

const dualCount = grab('const dualActive = active.filter');
assert.ok(dualCount.includes("!== ''"),
  'a blank lodge of registration must not be counted as dual');
assert.ok(dualCount.includes("!== '42'"),
  'Lodge 42 is this Lodge, so it is not a dual membership');
assert.ok(dualCount.includes("!== 'Y'"),
  'a life member is billed at the life rate, not the dual rate, so he is not counted twice');

const figures = new Function('return ' + grab('function anMoneyFigures('))();
const roll = { active: 100, nonLmlActive: 76, lmlActive: 24 };
const rates = { dues: 6200, glFull: 2850, glLife: 400, glDual: 1200 };

// Nobody recorded as dual, so nobody charged as dual.
assert.strictEqual(figures(roll, rates, null, 2027).glBill, 76 * 2850 + 24 * 400);
assert.strictEqual(figures({ ...roll, dualActive: 0 }, rates, null, 2027).glBill, 226200);

// Ten dual members, and the saving is exactly ten times the difference.
const ten = figures({ ...roll, dualActive: 10 }, rates, null, 2027);
assert.strictEqual(ten.glBill, 226200 - 10 * (2850 - 1200));
assert.strictEqual(ten.dual, 10);

// Each brother is billed once, whichever tier he falls in.
[0, 1, 10, 76].forEach(dual => {
  const f = figures({ ...roll, dualActive: dual }, rates, null, 2027);
  assert.strictEqual(f.glBill, (76 - dual) * 2850 + dual * 1200 + 24 * 400,
    'the bill must be one head, one charge, at ' + dual + ' dual members');
});

// A dual rate higher than the full rate is the Secretary's to type, and the
// arithmetic must follow it rather than quietly take the cheaper one.
assert.ok(figures({ ...roll, dualActive: 10 }, { ...rates, glDual: 4000 }, null, 2027).glBill
  > 226200, 'the typed rate decides the bill, not an assumption about which is lower');

/* ---------- the sheet, where it is present ---------- */
let read = 'skipped';
if (existsSync(join(appsScriptDir(), 'apps-script.js'))) {
  const src = readFileSync(join(appsScriptDir(), 'apps-script.js'), 'utf8');
  assert.ok(/var MEMBER_LAST_COLUMN_ = 28;/.test(src),
    'the Members read must reach column AB or the six columns come back undefined');
  assert.ok(src.includes('lastRow - 1, MEMBER_LAST_COLUMN_'),
    'loadMembers_ still reads the old, narrower range');
  FIELDS.forEach(([, key]) => {
    assert.ok(new RegExp('\\b' + key + ':').test(src), key + ' is never read off the sheet');
  });
  // Writable, or the edit form posts into a void.
  const cols = src.slice(src.indexOf('var MEMBER_FIELD_COLUMNS_'));
  FIELDS.forEach(([, key]) => {
    assert.ok(new RegExp('\\b' + key + ':\\s*\\d+').test(cols.slice(0, 600)),
      key + ' has no column number, so updateMember_ drops it');
  });
  read = 'checked';
}

console.log(`glregister: ok (six fields plumbed, dual rate billed once each, sheet ${read})`);
