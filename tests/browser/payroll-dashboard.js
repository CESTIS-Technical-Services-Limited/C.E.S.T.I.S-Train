/* The Payroll Dashboard, in a real browser (run manually / CI with a browser):
     NODE_PATH=/opt/node-tools/node_modules node tests/browser/payroll-dashboard.js
   Drives the real Staff.Payslip.html in headless Chromium with the outside
   world cut off, on made-up staff, and checks:
     - a payroll history file (seed.replaceMonths) replaces the months it
       carries — an entry here under another spelling of a name is not counted
       beside the file's — keeps the other months, keeps staff details already
       entered, and asks before it does so;
     - the dashboard's figures for the financial year are the sums of the
       month's entries, the year buttons move it, and the chart, the statutory
       table, the runs and the staff list are drawn;
     - an Administrator signed in to the dashboard opens Payroll and the
       Cashbook without a second sign-in; Admin Staff and a signed-out
       computer still meet each page's sign-in;
     - Dark and Light, a desktop and a phone: no page errors, no sideways
       scrolling.
   CESTIS_PAYROLL_FILE (a history file) and CESTIS_SHOTS (a folder) are for
   looking at the result: the file is imported instead of the made-up one and
   screenshots are written. Kept out of the default npm test chain because it
   needs a browser. */
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
const EXE = process.env.CESTIS_CHROME || '/opt/pw-browsers/chromium';
const SHOTS = process.env.CESTIS_SHOTS || '';
let passed = 0, failed = 0;
function ok(cond, msg) { if (cond) passed++; else { failed++; console.log('  ✗ FAIL: ' + msg); } return !!cond; }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const p = decodeURIComponent(req.url.split('?')[0]);
      const file = path.normalize(path.join(ROOT, p === '/' ? 'index.html' : p));
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('nope'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

/* A made-up history file: two staff, April and May 2026. */
const entry = (name, gross, ded, er) => ({ empName: name, empType: 'FT', designation: 'Instructor', gross, nisEmp: ded, nhtEmp: 0, edTaxEmp: 0, incomeTax: 0,
  totalEmpDeductions: ded, netPay: gross - ded, nisEr: er, nhtEr: 0, edTaxEr: 0, heartEr: 0, totalErContributions: er });
const HISTORY = { version: '1.1', seed: { replaceMonths: true }, data: {
  employees: [{ name: 'Marcia Thompson', designation: 'Coordinator', type: 'FT', salary: 200000, trn: '' }, { name: 'Kemar Gordon', designation: 'Instructor', type: 'PT', salary: 100000 }],
  payrollRuns: [{ date: '2026-04-30', results: [entry('Marcia Thompson', 200000, 20000, 24000), entry('Kemar Gordon', 100000, 8000, 12000)] },
    { date: '2026-05-31', results: [entry('Marcia Thompson', 200000, 20000, 24000)] }] } };

(async function main() {
  const srv = await serve();
  const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch({ executablePath: EXE, args: ['--no-sandbox'] });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'payroll-'));
  const file = process.env.CESTIS_PAYROLL_FILE || path.join(tmp, 'history.json');
  if (!process.env.CESTIS_PAYROLL_FILE) fs.writeFileSync(file, JSON.stringify(HISTORY));
  const own = !process.env.CESTIS_PAYROLL_FILE;

  for (const theme of ['dark', 'light']) {
    console.log('Payroll Dashboard (' + theme + ')');
    const ctx = await browser.newContext({ timezoneId: 'America/Jamaica', viewport: { width: 1440, height: 950 }, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true });
    await ctx.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    await ctx.addInitScript(t => { try { localStorage.setItem('cestisTheme', t); } catch (e) {} }, theme);
    await ctx.route('**/Staff.Payslip.html', async r => {   // these checks are on made-up staff alone
      const res = await r.fetch();
      r.fulfill({ response: res, body: (await res.text()).replace('    applyBuiltInPayrollHistory();\n', '') });
    });
    const page = await ctx.newPage();
    const errors = [], asked = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('dialog', d => { asked.push(d.message()); d.accept(); });
    await page.goto(base + '/Staff.Payslip.html');
    await page.waitForTimeout(2000);
    await page.evaluate(() => { const a = users.find(u => isAdminRole(u.role)); completeLogin(Object.assign({}, a)); });
    // What this computer holds before the file: May entered twice over under
    // another spelling, an earlier year, and a staff member's TRN.
    await page.evaluate(() => {
      const e = (n, g) => ({ empName: n, gross: g, netPay: g, nisEmp: 0, nhtEmp: 0, edTaxEmp: 0, incomeTax: 0, totalEmpDeductions: 0, nisEr: 0, nhtEr: 0, edTaxEr: 0, heartEr: 0, totalErContributions: 0 });
      DATA.employees = [{ name: 'Marcia Thompson', designation: 'Coordinator', type: 'FT', salary: 200000, trn: '111-222-333' }];
      DATA.payrollRuns = [{ date: '2026-05-31', results: [e('Marcia Thompson (Payment)', 360000), e('Marcia Thompson', 360000)] },
        { date: '2026-05-01', cashbookSynced: true, results: [e('Marcia Thompson', 5)] },
        { date: '2025-12-31', results: [e('Marcia Thompson', 150000)] }];
      markDataDirty(); saveStore();
    });
    await page.setInputFiles('#importFile', file);
    await page.waitForTimeout(3500);
    await page.evaluate(() => { const a = users.find(u => isAdminRole(u.role)); if (sessionStorage.getItem('isLoggedIn') !== 'true') completeLogin(Object.assign({}, a)); });
    await page.waitForTimeout(400);
    ok(asked.some(m => /will replace/.test(m) && /May 2026/.test(m)), 'the import names the months it replaces and asks first');
    let r = await page.evaluate(() => ({
      runs: DATA.payrollRuns.map(x => x.date + ':' + x.results.map(y => y.empName + '=' + y.netPay).join(',')).sort(),
      emp: DATA.employees.map(x => x.name + '/' + (x.trn || '')), fy: dashFY, t: dashFigures(2026).total,
      months: dashFigures(2026).paidMonths, prev: dashFigures(2025).total.gross,
      kpi: document.getElementById('dashStats').innerText, bars: document.querySelectorAll('#dashChart .pd-bar').length,
      runsRows: document.querySelectorAll('#dashHistory tbody tr').length, staffRows: document.querySelectorAll('#dashEmployees tbody tr').length,
      stat: document.getElementById('dashStatutory').innerText, label: document.getElementById('dashFYLabel').textContent,
      sideways: document.documentElement.scrollWidth > window.innerWidth + 1
    }));
    if (own) {
      ok(r.runs.join(' | ') === '2025-12-31:Marcia Thompson=150000 | 2026-04-30:Marcia Thompson=180000,Kemar Gordon=92000 | 2026-05-31:Marcia Thompson=180000',
        'the file\'s months are replaced whole, the other year is kept — got: ' + r.runs.join(' | '));
      ok(r.emp.join(' ') === 'Marcia Thompson/111-222-333 Kemar Gordon/', 'staff details already entered are kept, new staff are added — got: ' + r.emp.join(' '));
      ok(r.t.gross === 500000 && r.t.netPay === 452000 && r.t.totalEmpDeductions === 48000 && r.t.totalErContributions === 60000 && r.prev === 150000,
        'the year\'s figures are the sums of its entries — got: ' + JSON.stringify(r.t));
      ok(r.months.join(',') === '0,1' && r.bars === 2 && r.runsRows === 2 && r.staffRows === 2, 'two months drawn, two runs listed, two staff listed');
      ok(/\$452,000\.00/.test(r.kpi) && /\$500,000\.00/.test(r.kpi) && /\$108,000\.00/.test(r.stat), 'the cards and the statutory table show them');
    } else console.log('  figures: ' + JSON.stringify(r.t) + '\n  runs: ' + r.runs.map(x => x.split(':')[0] + ' (' + x.split(',').length + ')').join(', '));
    ok(r.fy === 2026 && r.label === 'FY 2026/27', 'it opens on the year of the latest payroll');
    ok(!r.sideways, 'no sideways scrolling on a desktop');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'dashboard-' + theme + '.png'), fullPage: true });

    await page.hover('#dashChart .pd-hit[data-i="0"]');
    ok(await page.evaluate(() => { const t = document.getElementById('dashTip'); return !t.hidden && /Apr 2026/.test(t.innerText) && /Net pay/.test(t.innerText); }), 'a month\'s figures show when it is pointed at');
    if (SHOTS && theme === 'dark') await page.screenshot({ path: path.join(SHOTS, 'tooltip.png'), clip: { x: 0, y: 180, width: 1440, height: 520 } });
    await page.fill('#dashEmpSearch', 'zzzz');
    ok(await page.evaluate(() => /No staff match/.test(document.getElementById('dashEmployees').innerText)), 'a search with no match says so');
    await page.fill('#dashEmpSearch', '');
    await page.click('.pd-fy-btn >> nth=0');
    ok(await page.evaluate(() => document.getElementById('dashFYLabel').textContent === 'FY 2025/26' && document.querySelectorAll('#dashChart .pd-bar').length === 1), 'the year buttons move to the year before');
    await page.click('.pd-fy-btn >> nth=1'); await page.click('.pd-fy-btn >> nth=1');
    ok(await page.evaluate(() => /No payroll recorded/.test(document.getElementById('dashChart').innerText) && /No payroll recorded/.test(document.getElementById('dashHistory').innerText)), 'a year with nothing in it says so');
    await page.click('.pd-fy-btn >> nth=0');

    if (SHOTS && theme === 'dark') for (const pg of ['employees', 'payroll', 'salaryrecords', 'deductions']) {
      await page.evaluate(n => showPage(n), pg); await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOTS, 'page-' + pg + '.png') });
    }
    await page.evaluate(() => showPage('dashboard'));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no sideways scrolling on a phone');
    if (SHOTS && theme === 'dark') await page.screenshot({ path: path.join(SHOTS, 'phone.png'), fullPage: true });
    ok(errors.length === 0, 'no page errors — got: ' + errors.join(' | '));
    await ctx.close();
  }

  console.log('The salaries paid April to November 2026 are in the page');
  {
    const src = fs.readFileSync(path.join(ROOT, 'Staff.Payslip.html'), 'utf8');
    const blob = /const PAYROLL_HISTORY=(\{.*\});\n/.exec(src)[1], H = JSON.parse(blob);
    ok(!/"(trn|nis)":"[^"]/.test(blob) && !/"(mobile|dob|startDate)"/.test(blob) && !/\d{3}-\d{3}-\d{3,4}/.test(blob), 'with no TRN, NIS, date of birth or telephone number (the page is public)');
    const net = H.payrollRuns.reduce((s, r) => s + r.results.reduce((a, x) => a + x.netPay, 0), 0);
    ok(Math.abs(net - 4755195.21) < 0.005 && H.employees.length === 11 && H.payrollRuns.length === 5, 'eleven staff, five months, net pay J$4,755,195.21 as the Budget vs Actual report has it — got ' + net.toFixed(2));
    const onPayroll = H.payrollRuns.reduce((s, r) => s + r.results.reduce((a, x) => a + (x.offPayroll ? 0 : x.gross), 0), 0);
    ok(Math.abs(onPayroll - 4832715.45) < 0.005, 'gross payroll before deductions is J$4,832,715.45, as the report has it — got ' + onPayroll.toFixed(2));
    ok(H.payrollRuns.every(r => r.results.every(x => Math.abs(x.gross - x.totalEmpDeductions - x.netPay) < 0.005 && Math.abs(x.nisEmp + x.nhtEmp + x.edTaxEmp + x.incomeTax - x.totalEmpDeductions) < 0.005)), 'every entry adds up: gross less its deductions is its net pay');
    const ctx = await browser.newContext({ timezoneId: 'America/Jamaica', viewport: { width: 1366, height: 768 } });
    await ctx.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    const page = await ctx.newPage(); const errs = [];
    page.on('pageerror', e => errs.push(String(e))); page.on('dialog', d => d.accept());
    await page.goto(base + '/Staff.Payslip.html'); await page.waitForTimeout(2500);
    let r = await page.evaluate(() => ({ emps: DATA.employees.length, runs: DATA.payrollRuns.length, net: dashFigures(2026).total.netPay, gross: dashFigures(2026).total.gross, other: dashFigures(2026).total.other, applied: DATA.seedsApplied }));
    ok(Math.abs(r.gross - 4832715.45) < 0.005 && Math.abs(r.other - 305059.5) < 0.005, 'the dashboard shows that gross, and the three payments made without deductions beside it — got: ' + r.gross + ' / ' + r.other);
    ok(r.emps === 11 && r.runs === 5 && Math.abs(r.net - 4755195.21) < 0.005 && r.applied.join() === 'fy2026-apr-nov', 'a computer with no payroll records opens with them — got: ' + JSON.stringify(r));
    // Entered since: a month deleted, an entry corrected, a TRN typed. A reload changes none of it.
    await page.evaluate(() => {
      const i = DATA.payrollRuns.findIndex(x => x.date === '2026-07-31'); _psRecordDeleted(_psKeyRun(DATA.payrollRuns[i])); DATA.payrollRuns.splice(i, 1);
      DATA.payrollRuns.find(x => x.date === '2026-10-31').results[0].netPay = 123;
      DATA.employees[0].trn = '111-222-333';
      markDataDirty(); saveStore();
    });
    await page.waitForTimeout(500); await page.reload(); await page.waitForTimeout(2500);
    r = await page.evaluate(() => ({ runs: DATA.payrollRuns.map(x => x.date).sort().join(), net: DATA.payrollRuns.find(x => x.date === '2026-10-31').results[0].netPay, trn: DATA.employees[0].trn }));
    ok(r.runs === '2026-04-30,2026-05-31,2026-06-30,2026-10-31' && r.net === 123 && r.trn === '111-222-333', 'what is deleted, corrected or added afterwards stays so on the next visit — got: ' + JSON.stringify(r));
    // Even where the "already applied" note is lost (records brought from another computer).
    await page.evaluate(() => { delete DATA.seedsApplied; markDataDirty(); saveStore(); });
    await page.waitForTimeout(500); await page.reload(); await page.waitForTimeout(2500);
    const r2 = await page.evaluate(() => ({ runs: DATA.payrollRuns.map(x => x.date).sort().join(), net: DATA.payrollRuns.find(x => x.date === '2026-10-31').results[0].netPay, trn: DATA.employees[0].trn }));
    ok(JSON.stringify(r2) === JSON.stringify(r), 'and applying it a second time changes nothing — got: ' + JSON.stringify(r2));
    // The financial year runs 1 April to 31 March, and each year has its own income tax threshold.
    await page.evaluate(() => { const a = users.find(u => isAdminRole(u.role)); completeLogin(Object.assign({}, a)); });
    const th = await page.evaluate(() => {
      DATA.settings.annualThreshold = 1799376;                     // a computer still holding last year's Settings
      const tax = (date, gross) => { DATA.employees = [{ name: 'T', type: 'FT', salary: gross }]; renderPayrollInput(); document.getElementById('payCycleDate').value = date; document.getElementById('grossInput_0').value = gross;
        _adminPayrollUnlockedUntil = new Date(Date.now() + 600000); calculatePayroll(); return window._pendingPayroll.results[0]; };
      return { mar: incomeTaxThresholdFor('2026-03-31'), apr: incomeTaxThresholdFor('2026-04-01'), nextMar: incomeTaxThresholdFor('2027-03-31'),
        r26: tax('2026-04-30', 200000), r25: tax('2026-03-31', 200000), fyOfMarch: (() => { DATA.payrollRuns = [{ date: '2027-03-31', results: [] }]; return dashDefaultFY(); })() };
    });
    ok(th.mar === 1799376 && th.apr === 1902360 && th.nextMar === 1902360 && th.fyOfMarch === 2026, 'April to March: 31 March 2026 is still 2025/26 ($1,799,376), 1 April 2026 to 31 March 2027 is 2026/27 ($1,902,360) — got: ' + JSON.stringify([th.mar, th.apr, th.nextMar, th.fyOfMarch]));
    ok(th.r26.incomeTax === 8867.5 && th.r26.netPay === 176767.5, 'a $200,000 salary in 2026/27 pays $8,867.50 income tax and takes home $176,767.50, as the Budget vs Actual report has it — got: ' + th.r26.incomeTax + ' / ' + th.r26.netPay);
    ok(th.r25.incomeTax === 11013, 'and the same salary dated March 2026 is taxed at the 2025/26 threshold — got: ' + th.r25.incomeTax);
    // A computer that already worked out a payroll for one of its months keeps that month as it is.
    await page.evaluate(() => {
      DATA = defaultData();
      DATA.employees = [{ name: 'Steve Barrett', designation: 'Coordinator', type: 'FT', salary: 1 }];
      DATA.payrollRuns = [{ date: '2026-07-25', results: [{ empName: 'Steve Barrett', gross: 500, netPay: 450, nisEmp: 50, nhtEmp: 0, edTaxEmp: 0, incomeTax: 0, totalEmpDeductions: 50, totalErContributions: 0 }] },
        { date: '2026-10-31', results: [{ empName: 'Steve Barrett (Payment)', gross: 100000, netPay: 100000, totalEmpDeductions: 0, totalErContributions: 0 }] }];
      applyBuiltInPayrollHistory();
    });
    const r3 = await page.evaluate(() => ({ runs: DATA.payrollRuns.map(x => x.date + ':' + x.results.length).sort().join(), july: DATA.payrollRuns.find(x => x.date === '2026-07-25').results[0].netPay }));
    ok(r3.runs === '2026-04-30:10,2026-05-31:10,2026-06-30:10,2026-07-25:1,2026-10-31:11' && r3.july === 450, 'a worked-out payroll already here is left alone; bare cheque totals give way — got: ' + JSON.stringify(r3));
    // The cloud copy arrives after the built-in history. A July payroll worked out there (and
    // saved before the history's own date) must stand, on whichever side it sits.
    const r4 = await page.evaluate(() => {
      const worked = () => ({ payrollRuns: [{ date: '2026-07-31', updatedAt: '2026-12-09T10:00:00.000Z', results: [{ empName: 'Steve Barrett', empType: 'FT', gross: 250000, netPay: 215000, nisEmp: 5000, nhtEmp: 5000, edTaxEmp: 5000, incomeTax: 20000,
        totalEmpDeductions: 35000, totalErContributions: 20000, updatedAt: '2026-12-09T10:00:00.000Z' }] }] });
      const july = () => { const run = DATA.payrollRuns.find(x => x.date === '2026-07-31'); return run ? run.results.map(x => x.empName + ':' + x.gross).join() : 'none'; };
      const out = {};
      DATA = defaultData(); applyBuiltInPayrollHistory();
      out.before = DATA.payrollRuns.find(x => x.date === '2026-07-31').results.length;
      _mergeDataIntoLocal(worked()); out.cloudAfter = july();
      out.others = DATA.payrollRuns.map(x => x.date + ':' + x.results.length).sort().join();
      const built = JSON.parse(JSON.stringify({ employees: DATA.employees, payrollRuns: (() => { const d = DATA; DATA = defaultData(); applyBuiltInPayrollHistory(); const b = DATA.payrollRuns; DATA = d; return b; })() }));
      _mergeDataIntoLocal(built); out.builtInAfter = july();                  // another computer's built-in copy comes back
      return out;
    });
    ok(r4.before === 4 && r4.cloudAfter === 'Steve Barrett:250000' && r4.builtInAfter === 'Steve Barrett:250000' && r4.others === '2026-04-30:10,2026-05-31:10,2026-06-30:10,2026-07-31:1,2026-10-31:11',
      'a payroll worked out on another computer is not overridden by the built-in history, in either order — got: ' + JSON.stringify(r4));
    // An entry paid without deductions, once its deductions are worked out, counts as payroll.
    const r5 = await page.evaluate(() => {
      DATA = defaultData(); applyBuiltInPayrollHistory();
      const before = dashFigures(2026).total, i = DATA.payrollRuns.findIndex(x => x.date === '2026-10-31'), j = DATA.payrollRuns[i].results.findIndex(x => x.offPayroll && x.empName === 'Steve Barrett');
      editPayrollEntryGross(i, j, 200000);
      const after = dashFigures(2026).total, e = DATA.payrollRuns[i].results[j];
      return { flag: !!e.offPayroll, ded: e.totalEmpDeductions, gross: after.gross - before.gross, other: before.other - after.other };
    });
    ok(!r5.flag && r5.ded > 0 && Math.abs(r5.gross - 200000) < 0.005 && Math.abs(r5.other - 100000) < 0.005, 'editing a payment made without deductions puts its gross and deductions in the totals — got: ' + JSON.stringify(r5));
    // The same person under the Cashbook's cheque-line wording is one person, not two.
    const r6 = await page.evaluate(() => {
      DATA = defaultData(); applyBuiltInPayrollHistory();
      const alias = 'Steve Barrett (Programme Coordinator/Centre Manager)';
      DATA.employees.push({ name: alias, designation: 'Coordinator Salary', type: 'FT', salary: 0, trn: '123-456-789' });
      DATA.payrollRuns.push({ date: '2026-08-01', cashbookSynced: true, results: [{ empName: alias, designation: 'Coordinator Salary', gross: 150000, netPay: 150000, totalEmpDeductions: 0, totalErContributions: 0, cashbookSynced: true, cashbookTxns: { a: 150000 } }] });
      DATA.payrollRuns.find(x => x.date === '2026-10-31').results.push({ empName: alias, gross: 100000, netPay: 100000, totalEmpDeductions: 0, totalErContributions: 0, cashbookSynced: true, cashbookTxns: { b: 100000 } });
      const netBefore = dashFigures(2026).total.netPay, first = pyFoldAliasNames(), again = pyFoldAliasNames();
      const steves = DATA.employees.filter(e => /Steve Barrett/.test(e.name)), aug = DATA.payrollRuns.find(x => x.date === '2026-08-01').results, oct = DATA.payrollRuns.find(x => x.date === '2026-10-31').results.filter(x => /Steve Barrett/.test(x.empName));
      return { first, again, steves: steves.map(e => e.name + '/' + e.designation + '/' + e.trn).join(), aug: aug.map(x => x.empName + ':' + x.gross).join(), oct: oct.map(x => x.empName + ':' + x.gross).join(), added: dashFigures(2026).total.netPay - netBefore, tomb: !!DATA.deleted['emp:' + alias.toLowerCase()] };
    });
    ok(r6.first && !r6.again && r6.steves === 'Steve Barrett/Programme Coordinator/123-456-789' && r6.aug === 'Steve Barrett:150000' && r6.oct === 'Steve Barrett:100000' && r6.tomb && Math.abs(r6.added + 100000) < 0.005,   // October's cheque was counted twice before
      '"Steve Barrett (Programme Coordinator/Centre Manager)" and "Steve Barrett" become one member of staff, with one entry a month — got: ' + JSON.stringify(r6));
    ok(errs.length === 0, 'no page errors — got: ' + errs.join(' | '));
    await ctx.close();
  }

  console.log('One sign-in: the dashboard\'s Administrator is not asked again');
  for (const role of ['admin', 'adminstaff', '']) {
    const ctx = await browser.newContext({ timezoneId: 'America/Jamaica', viewport: { width: 1366, height: 768 } });
    await ctx.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    await ctx.addInitScript(role => {
      if (!role || localStorage.getItem('pd_signedOut')) return;
      const now = Date.now();
      let users = [];
      try { users = JSON.parse(localStorage.getItem('voctrain_users') || '[]'); } catch (e) { users = []; }
      if (!users.some(u => u && u.id === 'USR-pd')) {
        users.push({ id: 'USR-pd', name: 'Lena Pages', role: role, username: 'lpages', status: 'active', password: 'pbkdf2$1000$00$00' });
        localStorage.setItem('voctrain_users', JSON.stringify(users));
      }
      localStorage.setItem('voctrain_sessionRole', role);
      localStorage.setItem('voctrain_sessionUserId', 'USR-pd');
      localStorage.setItem('voctrain_sessionExpiry', String(now + 3600e3));
      localStorage.setItem('voctrain_sessionSeenAt', String(now));
    }, role);
    const who = role === 'admin' ? 'an Administrator signed in to the dashboard' : role ? 'Admin Staff' : 'nobody signed in';
    const pay = await ctx.newPage(); const errs = [];
    pay.on('pageerror', e => errs.push(String(e))); pay.on('dialog', d => d.dismiss());
    await pay.goto(base + '/Staff.Payslip.html'); await pay.waitForTimeout(2500);
    let v = await pay.evaluate(() => ({ login: getComputedStyle(document.getElementById('loginPage')).display !== 'none', app: getComputedStyle(document.getElementById('dashboardContainer')).display !== 'none',
      name: document.getElementById('sidebarUserName').textContent, admin: !!(currentUser && currentUser.isAdmin) }));
    if (role === 'admin') ok(!v.login && v.app && v.name === 'Lena Pages' && v.admin, 'Payroll opens for ' + who + ', under their name — got: ' + JSON.stringify(v));
    else ok(v.login && !v.app, 'Payroll still asks ' + who + ' to sign in — got: ' + JSON.stringify(v));
    const cb = await ctx.newPage();
    cb.on('pageerror', e => errs.push(String(e))); cb.on('dialog', d => d.dismiss());
    await cb.goto(base + '/CESTIS.Cashbook.html'); await cb.waitForTimeout(2500);
    v = await cb.evaluate(() => ({ login: !document.getElementById('loginOverlay').classList.contains('hidden'), app: !document.getElementById('appContainer').classList.contains('app-hidden') }));
    if (role === 'admin') ok(!v.login && v.app, 'the Cashbook opens for ' + who + ' — got: ' + JSON.stringify(v));
    else ok(v.login && !v.app, 'the Cashbook still asks ' + who + ' to sign in — got: ' + JSON.stringify(v));
    if (role === 'admin') {
      // The dashboard signs out. Payroll's borrowed sign-in must end with it, in this same tab.
      await pay.evaluate(() => { localStorage.setItem('pd_signedOut', '1'); ['voctrain_sessionRole', 'voctrain_sessionUserId', 'voctrain_sessionExpiry', 'voctrain_sessionSeenAt'].forEach(k => { localStorage.removeItem(k); try { CESTISStore.removeItem(k); } catch (e) {} }); });
      await pay.waitForTimeout(500); await pay.reload(); await pay.waitForTimeout(2500);
      v = await pay.evaluate(() => ({ login: getComputedStyle(document.getElementById('loginPage')).display !== 'none', app: getComputedStyle(document.getElementById('dashboardContainer')).display !== 'none', kept: sessionStorage.getItem('isLoggedIn') }));
      ok(v.login && !v.app && v.kept !== 'true', 'once the dashboard is signed out, Payroll asks for a sign-in again in the same tab — got: ' + JSON.stringify(v));
    }
    ok(errs.length === 0, 'no page errors (' + who + ') — got: ' + errs.join(' | '));
    await ctx.close();
  }

  console.log('The main dashboard opens it from its own menu');
  {
    const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), cb = fs.readFileSync(path.join(ROOT, 'CESTIS.Cashbook.html'), 'utf8');
    ok(/data-page="payroll" onclick="showPage\('payroll'\)">[\s\S]{0,400}?Payroll Dashboard<\/div>/.test(idx) && /'payroll':\s*\{id:'payrollFrame',\s*src:'Staff\.Payslip\.html'\}/.test(idx) && /<iframe id="payrollFrame"/.test(idx),
      'index.html has a Payroll Dashboard menu item that loads the page in its own frame');
    ok(!/Staff\.Payslip\.html/.test(cb.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')) && !/page-staff-payslip/.test(cb), 'the Cashbook no longer nests it');
  }

  await browser.close(); srv.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
