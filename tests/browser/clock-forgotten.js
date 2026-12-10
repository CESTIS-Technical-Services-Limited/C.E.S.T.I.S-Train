/* The time clock and a session nobody clocked out of, in a real browser:
     NODE_PATH=/opt/node-tools/node_modules node tests/browser/clock-forgotten.js
   A session left open since September read as 1,991 hours worked in December
   and went on counting. Past 16 hours the clock now stops and asks for the
   time the person actually finished. Checked on Staff.Clock.in.html with a
   made-up member of staff; the copy built into index.html carries the same
   code (checked here by comparing the source). Needs a browser, so it is
   kept out of the default npm test chain. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const ROOT = path.join(__dirname, '..', '..');
const EXE = process.env.CESTIS_CHROME || '/opt/pw-browsers/chromium';
let passed = 0, failed = 0;
function ok(c, m) { if (c) passed++; else { failed++; console.log('  ✗ FAIL: ' + m); } }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };

(async function main() {
  const srv = await new Promise(res => { const s = http.createServer((req, rs) => {
    const p = decodeURIComponent(req.url.split('?')[0]), file = path.normalize(path.join(ROOT, p));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { rs.writeHead(404); return rs.end('nope'); }
    rs.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(rs);
  }); s.listen(0, '127.0.0.1', () => res(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch({ executablePath: EXE, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ timezoneId: 'America/Jamaica', viewport: { width: 1366, height: 768 } });
  await ctx.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e))); page.on('dialog', d => d.accept());
  await page.goto(base + '/Staff.Clock.in.html'); await page.waitForTimeout(2500);

  const open = (hoursAgo, status) => page.evaluate(([h, status]) => {
    const inAt = new Date(Date.now() - h * 3600000);
    currentUser = { id: 'T1', fullName: 'Dana Lewis', role: 'Instructor', workType: 'Full-Time' };
    document.getElementById('mainDashboard').style.display = 'block';
    document.querySelectorAll('[id*="login" i],[id*="Login"]').forEach(e => { if (/screen|page|container|overlay/i.test(e.id)) e.style.display = 'none'; });
    silentCloudSync = function () {}; startAutoSync = function () {}; stopAutoSync = function () {};
    timeRecords = [{ id: 'R1', staffId: 'T1', staffName: 'Dana Lewis', date: clockLocalDate(inAt), clockIn: inAt.toISOString(), clockOut: null, breaks: [],
      status: status, currentBreakStart: status === 'break' ? new Date(inAt.getTime() + 3600000).toISOString() : null }];
    loadTodaysSession();
    return inAt.getTime();
  }, [hoursAgo, status]);
  const look = () => page.evaluate(() => ({ timer: document.getElementById('currentTimer').textContent, label: document.getElementById('timerLabel').textContent,
    form: !!document.getElementById('forgottenOutTime'), banner: document.getElementById('resumedSessionBanner').style.display,
    btns: ['clockInBtn', 'startBreakBtn', 'endBreakBtn', 'clockOutBtn'].map(i => document.getElementById(i).disabled ? 1 : 0).join(''), status: timeRecords[0].status }));

  console.log('A session from earlier today carries on');
  await open(3, 'working'); await page.waitForTimeout(1300);
  let v = await look();
  ok(/^0[23]:\d\d:\d\d$/.test(v.timer) && !v.form && v.btns === '1010', 'three hours in, the clock shows about three hours and Clock Out works — got: ' + JSON.stringify(v));

  console.log('A session left open for 83 days stops counting');
  const inMs = await open(83 * 24, 'working'); await page.waitForTimeout(1300);
  v = await look();
  ok(v.timer === '--:--:--' && v.label === 'Not clocked out' && v.form && v.banner === 'block' && v.btns === '1111' && v.status === 'working',
    'no hours are shown, the buttons are off and the finish time is asked for — got: ' + JSON.stringify(v));
  // A time that would mean more than 16 hours is refused; a sensible one is saved on the day of the clock-in.
  // (the hour is read in the page: its clock is Jamaica's, this script's is not)
  const tm = ms => page.evaluate(ms => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }, ms);
  const good = inMs + 5 * 3600000 + 60000, bad = inMs + 20 * 3600000;
  await page.fill('#forgottenOutTime', await tm(bad)); await page.click('#forgottenOutSave');
  ok((await look()).status === 'working', 'a finish time more than 16 hours after the clock-in is refused');
  await page.fill('#forgottenOutTime', await tm(good)); await page.click('#forgottenOutSave'); await page.waitForTimeout(300);
  const r = await page.evaluate(() => ({ status: timeRecords[0].status, hours: (new Date(timeRecords[0].clockOut) - new Date(timeRecords[0].clockIn)) / 3600000, later: timeRecords[0].clockOutEnteredLater,
    saved: JSON.parse(CESTISStore.getItem('cestisTimeRecords'))[0].status }));
  v = await look();
  ok(r.status === 'completed' && r.saved === 'completed' && r.later === true && r.hours > 4.9 && r.hours < 5.1, 'the record closes at the time given (about five hours), marked as entered later — got: ' + JSON.stringify(r));
  ok(v.banner === 'none' && v.btns === '0111', 'and the person can clock in again — got: ' + JSON.stringify(v));

  console.log('Left open while on a break');
  const bMs = await open(40, 'break'); await page.waitForTimeout(300);
  await page.fill('#forgottenOutTime', await tm(bMs + 3 * 3600000 + 60000)); await page.click('#forgottenOutSave'); await page.waitForTimeout(300);
  const b = await page.evaluate(() => ({ status: timeRecords[0].status, brk: timeRecords[0].breaks.length, dur: timeRecords[0].breaks[0] && timeRecords[0].breaks[0].duration / 3600, open: timeRecords[0].currentBreakStart }));
  ok(b.status === 'completed' && b.brk === 1 && b.dur > 1.9 && b.dur < 2.1 && b.open === null, 'the break ends at the finish time, not today — got: ' + JSON.stringify(b));

  console.log('A finish time before a break already taken is refused');
  const cMs = await open(40, 'working');
  await page.evaluate(ms => { timeRecords[0].breaks = [{ start: new Date(ms + 4 * 3600000).toISOString(), end: new Date(ms + 9 * 3600000).toISOString(), duration: 5 * 3600 }]; }, cMs);
  await page.fill('#forgottenOutTime', await tm(cMs + 3600000)); await page.click('#forgottenOutSave');
  ok((await look()).status === 'working', 'one hour in, with a break recorded from hour four to nine: refused');
  await page.fill('#forgottenOutTime', await tm(cMs + 10 * 3600000)); await page.click('#forgottenOutSave');
  ok((await look()).status === 'completed', 'after that break: saved');

  console.log('The dashboard\'s own copy of the time clock has the same rule');
  const cut = f => { const s = fs.readFileSync(path.join(ROOT, f), 'utf8'), i = s.indexOf('const CLOCK_FORGOTTEN_HOURS'), j = s.indexOf("// Load Today's Session", i); return i > 0 && j > i ? s.slice(i, j) : f; };
  ok(cut('index.html') === cut('Staff.Clock.in.html'), 'index.html carries the same code');
  ok(/if \(clockForgotten\(currentSession\)\) \{ showForgottenClockOut\(\); return; \}[\s\S]{0,200}?startTimer\(\)/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')), 'and checks it before starting the timer');
  ok(errs.length === 0, 'no page errors — got: ' + errs.join(' | '));

  await browser.close(); srv.close();
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
