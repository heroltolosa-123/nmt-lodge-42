/* A Members/Dues/Attendance tab in memory, and the Apps Script globals a
   one-off correction script expects around it.

   node --check parses a correction script; it does not run one. The only
   place these scripts have ever run is the Secretary's live spreadsheet,
   against real brethren, with no undo. This gives them somewhere else to
   run — enough of a sheet to append rows to, read back and compare.

   It earned itself immediately: the first run of the register import
   added two brethren a second time. The Grand Lodge writes a suffix
   where it falls in speech, in the middle of the name; the roll writes
   it at the end. So the row the import created did not match the entry
   that created it, and the next run created it again.

   The Apps Script source is not in this repository — it names members —
   so anything using this skips when it is not there. */
import fs from 'node:fs';
import { join } from 'node:path';
import { appsScriptDir } from './_appsscript.mjs';

export function makeEnv(members, dues, attendance){
  const grid = { Members: members, Dues: dues, Attendance: attendance };
  const col = n => n;
  function mkSheet(name){
    const rows = grid[name];
    const api = {
      getLastRow: () => rows.length,
      getLastColumn: () => rows.reduce((m,r)=>Math.max(m,r.length),0),
      getRange(r,c,nr,nc){
        nr = nr===undefined?1:nr; nc = nc===undefined?1:nc;
        const ensure=(rr)=>{ while(rows.length<rr) rows.push([]); const row=rows[rr-1]; while(row.length<c+nc-1) row.push(''); return row; };
        return {
          getValue: () => { const row=rows[r-1]||[]; const v=row[c-1]; return v===undefined?'':v; },
          getValues: () => { const out=[]; for(let i=0;i<nr;i++){ const row=rows[r-1+i]||[]; const line=[]; for(let j=0;j<nc;j++){ const v=row[c-1+j]; line.push(v===undefined?'':v);} out.push(line);} return out; },
          getFormula: () => { const row=rows[r-1]||[]; const v=row[c-1]; return typeof v==='string'&&v[0]==='='?v:''; },
          setValue: (v) => { ensure(r)[c-1]=v; },
          setValues: (vals) => { for(let i=0;i<vals.length;i++){ const row=ensure(r+i); for(let j=0;j<vals[i].length;j++) row[c-1+j]=vals[i][j]; } },
          setFormula: (f) => { ensure(r)[c-1]=f; },
          setFontWeight: () => {}, getFontWeight: () => 'normal'
        };
      },
      appendRow(vals){
        const row = vals.slice();
        // the FullName formula, computed the way the sheet would
        for(let i=0;i<row.length;i++){
          if(typeof row[i]==='string' && /^=TRIM\(C\d+/.test(row[i]))
            row[i] = [row[2], row[3], row[1]].filter(x=>String(x||'').trim()).join(' ');
        }
        rows.push(row);
      }
    };
    return api;
  }
  const SpreadsheetApp = {
    getActiveSpreadsheet: () => ({ getSheetByName: (n) => grid[n] ? mkSheet(n) : null }),
    flush: () => {}
  };
  return { SpreadsheetApp, grid };
}

export function load(files, extraShim){
  const dir = appsScriptDir();
  const src = files.map(f=>fs.readFileSync(join(dir, f),'utf8')).join('\n;\n');
  return new Function('ENV', `
    var out = [];
    var Logger = { log: (s) => out.push(String(s)) };
    var Utilities = { formatDate: (d,tz,fmt) => {
        const p = n => String(n).padStart(2,'0');
        if (fmt === 'yyyy-MM-dd') return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());
        const M = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        return M[d.getMonth()]+' '+d.getFullYear();
      } };
    var Session = { getScriptTimeZone: () => 'Asia/Manila' };
    var SpreadsheetApp = ENV.SpreadsheetApp;
    var PropertiesService = { getScriptProperties: () => ({ getProperty: () => '', setProperty: () => {} }) };
    var CacheService = { getScriptCache: () => ({ get: () => null, put: () => {} }) };
    var LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) };
    var ContentService = { createTextOutput: () => ({ setMimeType: () => ({}) }), MimeType: {} };
    var UrlFetchApp = { fetch: () => ({ getContentText: () => '{}' }) };
    ${extraShim||''}
    ${src}
    return { log: () => out.join('\\n'), reset: () => { out.length = 0; },
             run: (name, ...a) => this[name] ? this[name](...a) : eval(name)(...a),
             scope: (fn) => eval(fn) };
  `);
}
