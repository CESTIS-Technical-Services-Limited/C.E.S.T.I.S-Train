/* Bringing a certificate to its course end date never undoes somebody's
   newer work, never depends on the computer's time zone, and never borrows
   another intake's date. And the sign-in page links to the Privacy Policy
   page itself.

   What went wrong (the three review findings left open on the certificate
   date work, and the sign-in footer):
     - The date correction runs by itself whenever the dashboard loads. It
       re-dated the WHOLE trainee record (lastModified = now). A computer
       holding an old copy of a trainee therefore looked like the one edited
       last, and at the next sync its old details replaced newer ones saved
       elsewhere: a stage moved from Certified to Collected and a corrected
       phone number were both put back.
     - "Is the certificate already dated that day?" was asked with
       Date.parse. A date stored as 2026-07-31 is read as midnight UTC, which
       in Jamaica is the evening of the 30th — so a certificate already right
       was re-dated (and its signature made void), and one dated 2026-08-01
       against a course that ended on 31 July was left wrong.
     - Student Progress looked up a trainee's centre by the programme NAME as
       of today. A trainee of the 2025 intake (intake key 01) of a programme
       running again was given the end date of the intake still open, and
       their certificate that date.
     - The sign-in page's "Privacy Policy" was a pop-up with no address
       (href="#"). Google's check of the sign-in app looks for a link to the
       policy page on the home page.

   Pinned here against the real cestis-core.js, index.html and
   Student-Progress.html, in both builds.

   Run: node tests/cert-date-keeps-newer-edits.test.js */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

let passed = 0, failed = 0;
function assert(cond, msg) { if (cond) passed++; else { failed++; console.error('  ✗ FAIL: ' + msg); } }
function assertEq(a, b, msg) { assert(a === b, msg + ' — expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); }

const ROOT = path.join(__dirname, '..');
const BUILDS = [
  { where: '', name: 'root', core: require('../cestis-core.js') },
  { where: 'Offline System/', name: 'offline', core: require('../Offline System/cestis-core.js') }
];
const clone = o => JSON.parse(JSON.stringify(o));
function extractFunction(src, name, where) {
  const m = new RegExp('function ' + name + '\\(').exec(src);
  if (!m) throw new Error(where + ' no longer defines ' + name + '()');
  let depth = 0;
  for (let i = src.indexOf('{', m.index); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (!depth) return src.slice(m.index, i + 1); }
  }
  throw new Error('unbalanced braces reading ' + name + '()');
}

const END = '2025-07-31';
const T_OLD = '2025-08-20T10:00:00.000Z';     // when this computer's copy was last edited
const T_NEW = '2025-09-01T09:00:00.000Z';     // a later edit, made elsewhere
function staleCopy() {
  return { id: 'STU-jane', name: 'Jane Doe', course: 'Cosmetology', stage: 'certified', progress: 90,
    phone: '876-000-0000', certNo: 'CO-2025-0001-AB', certDate: 'August 20, 2025', courseEnd: END,
    lastModified: T_OLD };
}
/* The office's later work on the same trainee: collected, and the phone put right. */
function newerCopy(stamped, Core) {
  const c = staleCopy();
  c.stage = 'collected'; c.progress = 100; c.certCollected = true; c.phone = '876-555-1234';
  c.lastModified = T_NEW;
  if (stamped) {
    const F = Core.sync.fields, t = Date.parse(T_NEW);
    c._fs = {};
    ['stage', 'progress', 'certCollected', 'phone'].forEach(f => { c._fs[f] = F.format(t, F.valueHash(c[f])); });
    c._fs[F.FLOOR] = F.format(Date.parse(T_OLD), F.restHash(c, { skip: Core.STUDENT_FIELD_RULES.skip }));
  }
  return c;
}

/* ---------- 1. The correction is not an edit of the trainee ---------- */
console.log('Correcting a certificate date does not make an old copy of the trainee look newly edited');
BUILDS.forEach(function (b) {
  const Core = b.core, K = Core.certs, w = b.name;

  let s = staleCopy();
  const r = K.redateToCourseEnd(s, { courseEnd: END, approvals: [], by: 'Course Duration' });
  assert(r && s.certDate === 'July 31, 2025', w + ': the certificate comes to bear the course end date');
  assertEq(s.lastModified, T_OLD, w + ': the trainee record is not re-dated by it');
  assert(!s._fs, w + ': and a record with no detail stamps is given none');

  [false, true].forEach(function (stamped) {
    const how = w + (stamped ? ' (newer copy stamps its details)' : ' (newer copy from an older build)');
    const local = [staleCopy()];
    K.redateToCourseEnd(local[0], { courseEnd: END, approvals: [], by: 'Course Duration' });
    // ...then the sync brings the copy that was edited since.
    assertEq(Core.cloudMerge.applyStudent(local, newerCopy(stamped, Core)), 'merged', how + ': the two copies are merged');
    assertEq(local[0].stage, 'collected', how + ': the stage set since stands (was put back to Certified)');
    assertEq(local[0].phone, '876-555-1234', how + ': the corrected phone number stands (was put back)');
    assertEq(local[0].certCollected, true, how + ': collected stays collected');
    assertEq(local[0].certNo, 'CO-2025-0001-AB', how + ': the number is the same one');
    // The pass that follows every merge puts the date right on the merged record.
    K.redateToCourseEnd(local[0], { courseEnd: END, approvals: [], by: 'Course Duration' });
    assertEq(local[0].certDate, 'July 31, 2025', how + ': and the certificate bears the course end date');
    assertEq(local[0].stage, 'collected', how + ': with the newer stage still in place');
    assertEq((local[0].certHistory || []).filter(h => h.event === 'redated').length, 1,
      how + ': the same correction made twice is one entry in the history');
    assertEq(K.redateToCourseEnd(local[0], { courseEnd: END, approvals: [] }), null, how + ': nothing more to do');
  });

  // The other way round: this computer holds the corrected date, the backup
  // still the old one, neither edited since — the correction is not undone.
  const mine = [staleCopy()];
  K.redateToCourseEnd(mine[0], { courseEnd: END, approvals: [] });
  Core.cloudMerge.applyStudent(mine, staleCopy());
  assertEq(mine[0].certDate, 'July 31, 2025', w + ': a backup still holding the old date does not put it back');

  // Two computers each correct the same certificate before either syncs.
  const pcA = staleCopy(), pcB = staleCopy();
  K.redateToCourseEnd(pcA, { courseEnd: END, approvals: [], now: '2025-09-02T08:00:00.000Z' });
  K.redateToCourseEnd(pcB, { courseEnd: END, approvals: [], now: '2025-09-02T08:05:00.000Z' });
  const both = Core.mergeStudentRecords(pcA, pcB);
  assertEq(both.certDate, 'July 31, 2025', w + ': two computers correcting the same certificate agree');
  assertEq(both.lastModified, T_OLD, w + ': and neither claims to have edited the trainee');
});

/* ---------- 2. The detail stamps keep their ages ---------- */
console.log('The detail stamps go on describing the record after its date is corrected');
BUILDS.forEach(function (b) {
  const Core = b.core, K = Core.certs, F = Core.sync.fields, w = b.name;
  const rules = { skip: Core.STUDENT_FIELD_RULES.skip, stamp: 'lastModified' };
  const nowMs = Date.parse('2025-10-01T00:00:00.000Z');

  // The certificate date carries its own stamp (set when the stage was saved).
  let s = { id: 'STU-a', name: 'Ann Brown', course: 'Welding', stage: 'training', progress: 70, phone: '1', lastModified: '2025-08-01T10:00:00.000Z' };
  let base = Core.stampStudentFields([s], null, '', true);
  K.applyStage(s, 'certified', { roll: [s], approvals: [], now: '2025-08-20T10:00:00.000Z', courseEnd: '' });
  s.certDate = 'August 20, 2025';
  s.lastModified = '2025-08-20T10:00:00.000Z';
  Core.stampStudentFields([s], base, '2025-08-20T10:00:00.000Z', false);
  const dateAt = F.stampFor(s, 'certDate', nowMs), floorAt = F.floorOf(s, rules, nowMs);
  assert(dateAt > 0 && floorAt === Date.parse('2025-08-01T10:00:00.000Z'), w + ': (the record is stamped: date ' + dateAt + ', floor ' + floorAt + ')');
  K.redateToCourseEnd(s, { courseEnd: END, approvals: [] });
  assertEq(s.certDate, 'July 31, 2025', w + ': the date is corrected');
  assertEq(F.stampFor(s, 'certDate', nowMs), dateAt, w + ': its stamp still describes it, at the age it had');
  assertEq(F.stampFor(s, 'stage', nowMs), F.stampFor(s, 'progress', nowMs), w + ': the stage stamps are untouched');
  assertEq(F.floorOf(s, rules, nowMs), floorAt, w + ': and the floor under the unstamped details has not moved');

  // The certificate date sits under the floor (never stamped itself).
  s = { id: 'STU-b', name: 'Bob Gray', course: 'Welding', stage: 'certified', progress: 90, phone: '1',
        certNo: 'WE-2025-0002-CD', certDate: 'August 20, 2025', lastModified: '2025-08-20T10:00:00.000Z' };
  base = Core.stampStudentFields([s], null, '', true);
  s.phone = '2'; s.lastModified = '2025-09-05T10:00:00.000Z';
  Core.stampStudentFields([s], base, '2025-09-05T10:00:00.000Z', false);
  const floorB = F.floorOf(s, rules, nowMs);
  assertEq(floorB, Date.parse('2025-08-20T10:00:00.000Z'), w + ': (a phone edit stamps the phone; the rest sits under the floor)');
  K.redateToCourseEnd(s, { courseEnd: END, approvals: [] });
  assertEq(F.floorOf(s, rules, nowMs), floorB, w + ': correcting the date leaves that floor believable, at the same age');
  assert(!F.stampFor(s, 'certDate', nowMs), w + ': and the date is not given a stamp of its own');
  // ...so a detail changed elsewhere after that floor still wins over this copy.
  const other = clone(s);
  other.certDate = 'August 20, 2025'; delete other._fs; other.phone = '1';
  other.address = '12 Hope Road'; other.lastModified = '2025-08-28T10:00:00.000Z';
  other._fs = { address: F.format(Date.parse('2025-08-28T10:00:00.000Z'), F.valueHash(other.address)) };
  other._fs[F.FLOOR] = F.format(Date.parse('2025-08-20T10:00:00.000Z'), F.restHash(other, rules));
  const m = Core.mergeStudentRecords(s, other);
  assertEq(m.address, '12 Hope Road', w + ': an address added elsewhere in between is kept');
  assertEq(m.phone, '2', w + ': beside the phone number edited here');
});

/* ---------- 3. The dashboard's own pass, in the order loadState runs it ---------- */
console.log('The dashboard: load, correct the dates, then sync — nothing newer is lost');
BUILDS.forEach(function (b) {
  const src = fs.readFileSync(path.join(ROOT, b.where + 'index.html'), 'utf8');
  const sb = {
    CESTISCore: b.core,
    students: [staleCopy()],
    approvals: [{ studentId: 'STU-jane', certNo: 'CO-2025-0001-AB', certDate: 'August 20, 2025', approved: true }],
    studentCentreRecord: () => ({ id: 'C1', endDate: END })
  };
  sb._certApprovalList = () => sb.approvals;
  vm.createContext(sb);
  vm.runInContext(extractFunction(src, 'certAlignDatesToCourseEnd', b.where + 'index.html'), sb);
  assertEq(vm.runInContext('certAlignDatesToCourseEnd()', sb), 1, b.name + ': the load-time pass corrects the one certificate');
  assertEq(sb.students[0].lastModified, T_OLD, b.name + ': without re-dating the trainee');
  assertEq(sb.approvals[0].certDate, 'July 31, 2025', b.name + ': the download approval follows');
  b.core.cloudMerge.applyStudent(sb.students, newerCopy(true, b.core));
  vm.runInContext('certAlignDatesToCourseEnd()', sb);
  const s = sb.students[0];
  assert(s.stage === 'collected' && s.phone === '876-555-1234' && s.certDate === 'July 31, 2025',
    b.name + ': after the sync the trainee is Collected, with the new phone number and the course end date — got ' +
    JSON.stringify({ stage: s.stage, phone: s.phone, certDate: s.certDate }));
});

/* ---------- 4. The same answer in every time zone ---------- */
console.log('A certificate date is compared as a calendar day, whatever the computer\'s time zone');
(function () {
  const probe = [
    'const Core = require(process.argv[1]);',
    'const mk = d => ({ id: "s", name: "J", course: "X", stage: "certified", certNo: "X-1", certDate: d, lastModified: "2025-08-20T10:00:00.000Z" });',
    'const out = {};',
    '["2025-07-31", "2025-08-01", "2025-07-30", "July 31, 2025", "August 01, 2025", ""].forEach(d => {',
    '  const s = mk(d); const r = Core.certs.redateToCourseEnd(s, { courseEnd: "2025-07-31", approvals: [] });',
    '  out[d] = r ? s.certDate : null;',
    '});',
    'process.stdout.write(JSON.stringify(out));'
  ].join('\n');
  BUILDS.forEach(function (b) {
    ['America/Jamaica', 'UTC', 'Pacific/Auckland', 'Pacific/Honolulu'].forEach(function (tz) {
      const run = spawnSync(process.execPath, ['-e', probe, path.join(ROOT, b.where + 'cestis-core.js')],
        { env: Object.assign({}, process.env, { TZ: tz }), encoding: 'utf8' });
      let out = null;
      try { out = JSON.parse(run.stdout); } catch (e) {}
      const w = b.name + ' in ' + tz;
      if (!out) { assert(false, w + ': the probe ran — ' + (run.stderr || '').slice(0, 200)); return; }
      assertEq(out['2025-07-31'], null, w + ': already the course end date (stored as 2025-07-31) is left alone, signature and all');
      assertEq(out['July 31, 2025'], null, w + ': already that day, written out, is left alone');
      assertEq(out['2025-08-01'], 'July 31, 2025', w + ': the day after (stored as 2025-08-01) is corrected');
      assertEq(out['2025-07-30'], 'July 31, 2025', w + ': the day before is corrected');
      assertEq(out['August 01, 2025'], 'July 31, 2025', w + ': the day after, written out, is corrected');
      assertEq(out[''], 'July 31, 2025', w + ': a certificate with no date is given the course end date');
    });
  });
})();

/* ---------- 5. A trainee's certificate follows THEIR intake ---------- */
console.log('Student Progress dates a certificate by the trainee\'s own intake, not the one open today');
BUILDS.forEach(function (b) {
  const Core = b.core, E = Core.enrolment, w = b.name;
  const year = new Date().getFullYear();
  // The same programme run twice: the 2025 intake has finished, the next is running now.
  const areas = [
    { id: 'c-old', centreKey: '01', name: 'Welding and Fabrication', startDate: '2024-09-02', endDate: '2025-06-30' },
    { id: 'c-new', centreKey: '02', name: 'Welding and Fabrication', startDate: (year - 1) + '-09-01', endDate: (year + 1) + '-06-30' },
    { id: 'c-plumb', centreKey: '03', name: 'Plumbing', startDate: '2024-09-02', endDate: '2025-06-30' }
  ];
  assert(typeof E.centreOfTrainee === 'function', w + ': the core has the trainee-to-centre rule');
  const byName = E.findCentre(areas, 'Welding and Fabrication', { nowMs: Date.now() });
  assertEq(byName && byName.id, 'c-new', w + ': (asked by name as of today, the programme is the intake still open)');

  const keyed = { id: 'STU-k', name: 'Kay Lee', course: 'Welding and Fabrication', centreKey: '01', courseEnd: '2025-06-30', stage: 'training' };
  assertEq((E.centreOfTrainee(areas, keyed) || {}).id, 'c-old', w + ': a trainee stamped with intake 01 belongs to intake 01');
  assertEq((E.centreOfTrainee(areas, { course: 'Welding and Fabrication', centreKey: 1 }) || {}).id, 'c-old', w + ': the key written 1 is the same intake');
  assertEq((E.centreOfTrainee(areas, { course: 'Welding and Fabrication', centreId: 'c-new', centreKey: '01' }) || {}).id, 'c-new', w + ': the centre id on the record comes first');
  assertEq((E.centreOfTrainee(areas, { course: 'Welding and Fabrication', enrollDate: '2024-09-10' }) || {}).id, 'c-old',
    w + ': with neither, the programme as of the day they enrolled');
  assertEq((E.centreOfTrainee(areas, { course: 'Welding and Fabrication' }) || {}).id, 'c-new', w + ': with nothing to go on, the intake open now (as before)');
  assertEq((E.centreOfTrainee(areas, { course: 'Welding and Fabrication', centreKey: '  ' }) || {}).id, 'c-new', w + ': a blank key matches nothing by itself');
  assertEq(E.centreOfTrainee(areas, { course: 'Masonry', centreKey: '09' }), null, w + ': a programme the Centre does not run: no centre');
  assertEq(E.centreOfTrainee(null, keyed), null, w + ': no roster: no centre');

  // The REAL lookups from Student Progress, and a certificate issued through them.
  const src = fs.readFileSync(path.join(ROOT, b.where + 'Student-Progress.html'), 'utf8');
  const sb = { CESTISCore: Core, skillAreas: areas, Date: Date };
  vm.createContext(sb);
  vm.runInContext(extractFunction(src, 'spCourseEndOf', b.where + 'Student-Progress.html'), sb);
  vm.runInContext(extractFunction(src, 'spMarkStageSetByUser', b.where + 'Student-Progress.html'), sb);
  sb.s = keyed;
  assertEq(vm.runInContext('spCourseEndOf(s)', sb), '2025-06-30', w + ': Student Progress reads the end date of the trainee\'s own intake');
  Core.certs.applyStage(keyed, 'certified', { roll: [keyed], approvals: [], by: 'Admin', courseEnd: vm.runInContext('spCourseEndOf(s)', sb) });
  assertEq(keyed.certDate, 'June 30, 2025', w + ': so the certificate is dated the day THEIR course ended');
  vm.runInContext('spMarkStageSetByUser(s)', sb);
  assertEq(keyed.stageSetByUser, true, w + ': and the person\'s decision is recorded against that ended intake');
  sb.s = { id: 'STU-n', name: 'New Trainee', course: 'Welding and Fabrication', centreKey: '02' };
  assertEq(vm.runInContext('spCourseEndOf(s)', sb), (year + 1) + '-06-30', w + ': a trainee of the running intake still gets that intake\'s date');
  assert(!/findCentre\(skillAreas, s\.(?:centreName \|\| s\.)?course, \{ nowMs/.test(src),
    w + ': Student Progress no longer looks a trainee\'s centre up by programme name as of today');
});

/* ---------- 6. The sign-in page links to the Privacy Policy page ---------- */
console.log('The sign-in page\'s Privacy Policy is a link to the policy page');
BUILDS.forEach(function (b) {
  const w = b.name;
  const html = fs.readFileSync(path.join(ROOT, b.where + 'index.html'), 'utf8');
  assert(fs.existsSync(path.join(ROOT, b.where + 'privacy.html')), w + ': privacy.html is there');
  const footer = (/<div class="landing-footer">[\s\S]*?<\/div>/.exec(html) || [''])[0];
  const link = (/<a\b[^>]*>Privacy Policy<\/a>/.exec(footer) || [''])[0];
  assert(!!link, w + ': the sign-in footer has a Privacy Policy link');
  assertEq((/\bhref="([^"]*)"/.exec(link) || [])[1], 'privacy.html', w + ': it goes to the policy page (was href="#", a pop-up with no address)');
  assert(!/target=/.test(link), w + ': in the same window, so the page\'s Back link returns to the sign-in page');
  const click = (/\bonclick="([^"]*)"/.exec(link) || [])[1] || '';
  assert(/navigator\.onLine===false/.test(click) && /openModal\('privacyPolicyModal'\)/.test(click),
    w + ': with no connection it still opens the copy built into the page');
  assert(/id="privacyPolicyModal"/.test(html), w + ': which is still in the page');
  // Online the link is followed; offline the built-in copy opens instead.
  [[true, false], [false, true]].forEach(function (c) {
    let prevented = false, opened = null;
    new Function('navigator', 'event', 'openModal', click)({ onLine: c[0] }, { preventDefault() { prevented = true; } }, id => { opened = id; });
    assertEq(prevented, c[1], w + ': ' + (c[0] ? 'online, the link is followed' : 'offline, the link is not followed'));
    assertEq(opened, c[1] ? 'privacyPolicyModal' : null, w + ': ' + (c[0] ? 'and no pop-up opens' : 'and the built-in policy opens'));
  });
  const page = fs.readFileSync(path.join(ROOT, b.where + 'privacy.html'), 'utf8');
  assert(/<a class="back" href="\.\/">/.test(page), w + ': the policy page links back to the sign-in page');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
