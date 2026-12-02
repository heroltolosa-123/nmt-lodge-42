/* How the roster draws, and how wide the page is allowed to be.

   Both were reported as faults by the Secretary on the same day: nine
   columns folded into three lines each, and the dashboard going sluggish
   under the hand. They have the same root — the page was capped at
   1020px whatever the screen, so the table had nowhere to go, and it was
   redrawing a hundred and thirty rows on every single keystroke.

   The measurable part of that was never the markup: building the rows
   costs well under a millisecond and laying them out costs tens. What
   can be fixed with certainty is how OFTEN it happens and how much
   bookkeeping rides along, so that is what is pinned here. These are
   structural assertions on purpose — a regression would restore the old
   behaviour silently and no output would change. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert';
const HERE = dirname(fileURLToPath(import.meta.url));

const html = readFileSync(join(HERE, '..', 'index.html'), 'utf8');
const js = html.match(/<script>([\s\S]*)<\/script>/)[1];
const grab = name => {
  const i = js.indexOf(name);
  assert.ok(i > -1, 'missing ' + name);
  let depth = 0, started = false;
  for (let p = i; p < js.length; p++) {
    if (js[p] === '{') { depth++; started = true; }
    else if (js[p] === '}') { depth--; if (started && depth === 0) return js.slice(i, p + 1); }
  }
  throw new Error('unbalanced ' + name);
};

/* ---------- the width ---------- */
assert.ok(/--shell:\s*min\(\s*\d+px/.test(html),
  'the page width belongs to one custom property, not to four rules that drift apart');
assert.ok(!/max-width:\s*1020px/.test(html),
  'no rule may still carry the old flat cap — that is what squeezed the roster');
const shellUsers = (html.match(/max-width:\s*var\(--shell\)/g) || []).length;
assert.ok(shellUsers >= 4,
  'main, the footer, the footer note and the configuration warning all take the same width; '
  + 'found ' + shellUsers);
assert.ok(/#admin-table\{ min-width:\d{3,4}px \}/.test(html),
  'the roster needs a floor width, or a narrow window folds the columns again '
  + 'instead of letting .table-wrap scroll');
assert.ok(/#admin-table td:first-child[^}]*white-space:nowrap/.test(html),
  "a brother's name must not be broken across three lines");

/* ---------- how often the table draws ---------- */
const render = grab('function renderTable()');
assert.ok(!/appendChild/.test(render),
  'the rows go in as one write. Appending them one at a time made the browser '
  + 'lay the table out once per row.');
assert.strictEqual((render.match(/tbody\.innerHTML\s*=/g) || []).length, 2,
  'exactly two assignments: the clear, and the one write that fills it');
assert.ok(!/addEventListener/.test(render),
  'no listener may be bound inside the render — that is a hundred and thirty of them '
  + 'per keystroke, discarded and rebuilt each time');

assert.ok(/#admin-table tbody'\)\.addEventListener\('click'/.test(js),
  'the edit button is handled by one delegated listener on the body that outlives '
  + 'every render');
assert.ok(/closest\('\[data-edit\]'\)/.test(js), 'and it finds the button by closest()');

/* ---------- typing ---------- */
assert.ok(/function debounced\(fn, ms\)/.test(js), 'there must be a debounce helper');
const wiring = js.slice(js.indexOf("getElementById('admin-search')"));
assert.match(wiring.slice(0, 200), /addEventListener\('input', debounced\(renderTable, \d+\)\)/,
  'the search box is the one input that fires per character, so it is the one that waits');
assert.ok(/admin-status-filter'\)\.addEventListener\('change', renderTable\)/.test(js),
  'a select fires once and must stay immediate — delaying it would feel broken');

/* ---------- the light observer ---------- */
const obs = js.slice(js.indexOf("if ('MutationObserver' in window)"), js.indexOf('kindle();\ncountUpAll();'));
assert.ok(/records\.forEach/.test(obs),
  'the observer must look at what changed');
assert.ok(/kindle\(node\)/.test(obs) && /countUpAll\(node\)/.test(obs),
  'and sweep those subtrees, not the whole document — the roster triggers this on '
  + 'every redraw');
assert.ok(/isConnected/.test(obs),
  'a node replaced again before the sweep ran is gone; sweeping it would throw or waste');

console.log('PASS  one shell width, one write per redraw, one delegated listener, '
  + 'a debounced search box and a scoped light sweep');
