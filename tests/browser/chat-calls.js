/* The LMS Chat voice and video call screens on a phone, in a real browser:
     NODE_PATH=/opt/node-tools/node_modules node tests/browser/chat-calls.js
   A video call stacked one tile per row: with four people on a phone the
   tiles ran past both ends of the screen, nothing scrolled, and Mute and Hang
   Up were below the bottom edge. Chromium's stand-in camera and microphone
   are used and the connection library is stood in for, so no call is placed;
   what is checked is the screen:
     - a voice call, and a video call with 1, 2, 4 and 7 people, upright and
       on its side: every button is on the screen and nothing is cut off;
     - three or more people go two to a row on an upright phone;
     - "camera blocked" (which adds a Retry button) still fits;
     - the incoming-call notice fits a 320px screen.
   Needs a browser, so it is kept out of the default npm test chain. */
'use strict';
const { chromium } = require('playwright-core');
const kit = require('./gate-kit');
const EXE = process.env.CESTIS_CHROME || '/opt/pw-browsers/chromium';
let passed = 0, failed = 0;
function ok(c, m) { if (c) passed++; else { failed++; console.log('  ✗ FAIL: ' + m); } }

(async () => {
  const srv = await kit.serve();
  const browser = await chromium.launch({ executablePath: EXE, args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const errors = []; const K = kit.make({ browser, base: srv.base, errors });
  const ctx = await K.computer({ drive: null, phone: true });
  await ctx.grantPermissions(['camera', 'microphone']);
  const page = await K.adminSignedIn(ctx, {});
  await page.evaluate(() => { showPage('lms-chat'); });
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    function StandIn() { this.on = function () {}; this.call = function () { return { on: function () {} }; }; this.connect = function () { return { on: function () {} }; }; this.destroy = function () {}; }
    window.Peer = StandIn; lmsChatSyncToDrive = function () {}; lmsChatOpenRoom('chat-class-1', 'admin');
  });
  const look = () => page.evaluate(() => {
    const o = document.getElementById('lmsChatCallOverlay'), inside = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; };
    const btns = [...o.querySelectorAll('.call-controls button')], tiles = [...o.querySelectorAll('.video-tile')], grid = o.querySelector('.lms-video-call-grid');
    const row = tiles.length ? tiles.filter(t => Math.abs(t.getBoundingClientRect().top - tiles[0].getBoundingClientRect().top) < 2).length : 0;
    return { btns: btns.length, btnsOn: btns.every(inside), others: [...o.children].filter(c => c !== grid && c.getBoundingClientRect().height > 0).every(inside), gridOn: !grid || inside(grid), tiles: tiles.length, perRow: row,
      gridScrolls: !!grid && grid.scrollHeight > grid.clientHeight + 1 };
  });
  const people = n => page.evaluate(async n => { const s = await navigator.mediaDevices.getUserMedia({ video: true }); for (let i = 0; i < n; i++) lmsChatAddRemoteStream('p' + Date.now() + '-' + i, s, 'Rushane Grant-Williamson ' + i, true); }, n);
  const upright = { width: 390, height: 760 }, side = { width: 760, height: 390 };

  console.log('A voice call');
  await page.setViewportSize(upright);
  await page.evaluate(() => lmsChatInitiateCall('voice')); await page.waitForTimeout(600);
  let v = await look();
  ok(v.btns === 2 && v.btnsOn && v.others, 'Mute and Hang Up are on the screen — got: ' + JSON.stringify(v));
  await page.setViewportSize(side); await page.waitForTimeout(300); v = await look();
  ok(v.btnsOn && v.others, 'and with the phone on its side — got: ' + JSON.stringify(v));
  await page.evaluate(() => lmsChatEndCall()); await page.waitForTimeout(400);

  console.log('A video call');
  await page.setViewportSize(upright);
  await page.evaluate(() => lmsChatInitiateCall('video')); await page.waitForTimeout(600);
  for (const [add, total] of [[0, 1], [1, 2], [2, 4], [3, 7]]) {
    if (add) await people(add);
    await page.setViewportSize(upright); await page.waitForTimeout(400); v = await look();
    ok(v.tiles === total && v.btns === 3 && v.btnsOn && v.others && v.gridOn, total + ' in the call: the three buttons and the names are on the screen — got: ' + JSON.stringify(v));
    ok(v.perRow === (total >= 3 ? 2 : 1), total + ' in the call: ' + (total >= 3 ? 'two' : 'one') + ' to a row — got ' + v.perRow);
    await page.setViewportSize(side); await page.waitForTimeout(400); v = await look();
    ok(v.btnsOn && v.others && v.gridOn, total + ' in the call, phone on its side: still on the screen — got: ' + JSON.stringify(v));
  }
  await page.setViewportSize(upright); await page.waitForTimeout(300);
  await page.evaluate(() => lmsChatShowPermissionHelp(document.getElementById('lmsChatCallOverlay'), 'video', null)); await page.waitForTimeout(300);
  v = await look();
  ok(v.btns === 4 && v.btnsOn && v.others && v.gridOn, 'camera blocked, with Retry added: everything is on the screen (the tiles scroll: ' + v.gridScrolls + ') — got: ' + JSON.stringify(v));
  await page.evaluate(() => lmsChatEndCall()); await page.waitForTimeout(400);
  ok(await page.evaluate(() => !document.querySelector('#lmsChatCallOverlay.active')), 'Hang Up closes the call screen');

  console.log('An incoming call on a 320px screen');
  await page.setViewportSize({ width: 320, height: 640 });
  const inc = await page.evaluate(async () => { const me = lmsChatGetCurrentUser(), room = lmsChatRooms.find(r => r.id === 'chat-class-1');
    room.activeCall = { type: 'video', startedBy: 'USR-trichards', startedAt: new Date().toISOString(), participants: ['USR-trichards'], seen: {}, left: {} };
    lmsChatShowIncomingCallNotif(room, { id: 'USR-trichards', name: 'Tameka Richards-Williamson of Welding and Fabrication' }, 'video', me.id);
    await new Promise(r => setTimeout(r, 700));                       // it slides in
    const n = document.getElementById('lmsIncomingCallNotif'), r = n.getBoundingClientRect();
    return { on: r.left >= 0 && r.right <= innerWidth, btns: [...n.querySelectorAll('button')].every(b => { const q = b.getBoundingClientRect(); return q.left >= r.left && q.right <= r.right && q.height >= 44; }) }; });
  ok(inc.on && inc.btns, 'the notice and its Decline and Join buttons fit — got: ' + JSON.stringify(inc));
  ok(errors.length === 0, 'no page errors — got: ' + errors.join(' | '));
  await browser.close(); if (srv.close) srv.close();
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
