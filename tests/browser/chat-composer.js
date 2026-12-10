/* The LMS Chat message box, in a real browser:
     NODE_PATH=/opt/node-tools/node_modules node tests/browser/chat-composer.js
   In a narrow conversation (a phone, or a laptop window with the menu and the
   room list open) the box shared its row with four buttons and was about
   150px wide. Checked here, as the administrator, at a wide window, a 1,037px
   laptop window and a phone:
     - narrow: the box has the conversation's full width and the buttons sit
       on a row under it; wide: one row, as before;
     - the box grows with pasted text (no keydown) and returns to one line
       when emptied; long text scrolls inside it, not out of the chat;
     - a course that has ended shows its read-only notice on one line with no
       buttons beside it;
     - nothing scrolls sideways; no page errors.
   Needs a browser, so it is kept out of the default npm test chain. */
'use strict';
const { chromium } = require('playwright-core');
const kit = require('./gate-kit');
const EXE = process.env.CESTIS_CHROME || '/opt/pw-browsers/chromium';
let passed = 0, failed = 0;
function ok(c, m) { if (c) passed++; else { failed++; console.log('  ✗ FAIL: ' + m); } }

(async () => {
  const srv = await kit.serve();
  const browser = await chromium.launch({ executablePath: EXE, args: ['--no-sandbox'] });
  const errors = []; const K = kit.make({ browser, base: srv.base, errors });
  for (const [name, w, h, phone] of [['a wide window', 1500, 900], ['a 1,037px laptop window', 1037, 907], ['a phone', 390, 844, true]]) {
    console.log('On ' + name);
    const ctx = await K.computer({ drive: null, phone: !!phone });
    const page = await K.adminSignedIn(ctx, {});
    if (!phone) await page.setViewportSize({ width: w, height: h });
    await page.evaluate(() => { showPage('lms-chat'); });
    await page.waitForTimeout(1500);
    await page.evaluate(() => { const o = lmsChatRoomCourseEnded; lmsChatRoomCourseEnded = id => id === 'chat-class-1' || o(id); lmsChatOpenRoom('chat-admin', 'admin'); });
    await page.waitForTimeout(400);
    const m = () => page.evaluate(() => {
      const box = document.getElementById('adminChatInput'), area = box.closest('.lms-chat-input-area'), b = box.getBoundingClientRect(), a = area.getBoundingClientRect();
      const btns = [...area.querySelectorAll('button')].filter(x => getComputedStyle(x).display !== 'none').map(x => x.getBoundingClientRect());
      return { boxW: Math.round(b.width), boxH: Math.round(b.height), areaW: Math.round(a.width), under: btns.length > 0 && btns.every(r => r.top >= b.bottom - 1), beside: btns.every(r => r.bottom > b.top && r.top < b.bottom),
        btns: btns.length, inside: b.left >= a.left && b.right <= a.right + 1 && btns.every(r => r.left >= a.left - 1 && r.right <= a.right + 1),
        sideways: document.documentElement.scrollWidth > window.innerWidth + 1, placeholder: box.placeholder, disabled: box.disabled, scrolls: box.scrollHeight > box.clientHeight + 1, overflow: getComputedStyle(box).overflowY };
    });
    let v = await m();
    if (name === 'a wide window') ok(v.beside && v.boxW > 300 && v.inside, 'the box and its buttons share one row — got: ' + JSON.stringify(v));
    else ok(v.under && v.boxW >= v.areaW - 40 && v.inside, 'the box has the full width and the buttons sit under it — got: ' + JSON.stringify(v));
    ok(v.boxH <= 50 && v.overflow === 'hidden' && !v.sideways, 'empty, it is one line with no scrollbar, and nothing scrolls sideways — got: ' + JSON.stringify(v));
    // Pasted text (an input event, no key pressed).
    const paste = t => page.evaluate(t => { const box = document.getElementById('adminChatInput'); box.value = t; box.dispatchEvent(new Event('input', { bubbles: true })); }, t);
    await paste('Please bring the workshop record book and your safety goggles on Monday.\nSecond line\nThird line');
    const grown = await m();
    ok(grown.boxH > v.boxH + 30 && !grown.scrolls, 'pasted text makes it taller, all of it in view — got: ' + JSON.stringify(grown));
    await paste(Array.from({ length: 30 }, (_, i) => 'line ' + i).join('\n'));
    const full = await m();
    ok(full.boxH <= 135 && full.scrolls && full.overflow === 'auto' && full.inside, 'a long message stops growing and scrolls inside the box — got: ' + JSON.stringify(full));
    await paste('');
    ok((await m()).boxH === v.boxH, 'emptied, it is one line again');
    await page.evaluate(() => lmsChatOpenRoom('chat-class-1', 'admin')); await page.waitForTimeout(300);
    const ro = await m();
    ok(ro.disabled && ro.btns === 0 && /read-only/.test(ro.placeholder) && ro.boxH <= 50 && !ro.scrolls && ro.boxW >= ro.areaW - 40, 'a course that has ended: the notice on one line, no buttons — got: ' + JSON.stringify(ro));
    await page.evaluate(() => lmsChatOpenRoom('chat-admin', 'admin')); await page.waitForTimeout(300);
    const back = await m();
    ok(!back.disabled && back.btns >= 4, 'and an open chat has its buttons back — got: ' + JSON.stringify(back));
    if (phone) {
      console.log('The rest of the chat on a phone');
      const inView = sel => page.evaluate(sel => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), ok: r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1 }; }, sel);
      // A wide message of one's own: a tap shows Edit and Delete, on the screen.
      await page.evaluate(() => { const me = lmsChatGetCurrentUser(); lmsChatMessages['chat-admin'] = [{ id: 'W1', type: 'text', senderId: me.id, senderName: me.name, text: 'Please bring the workshop record book and your safety goggles on Monday morning — the practical starts at nine sharp.', timestamp: new Date().toISOString() }]; lmsChatRenderMessages('admin'); });
      await page.tap('.lms-chat-msg.sent .msg-text'); await page.waitForTimeout(200);
      const act = await page.evaluate(() => [...document.querySelectorAll('.lms-chat-msg.sent .msg-actions button')].map(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth; }));
      ok(act.length > 0 && act.every(Boolean), 'a tap on a message shows its buttons, on the screen — got: ' + JSON.stringify(act));
      await page.tap('.lms-chat-main-header h4'); await page.waitForTimeout(150);
      ok(await page.evaluate(() => !document.querySelector('.lms-chat-msg.show-actions')), 'and a tap elsewhere puts them away');
      const head = await page.evaluate(() => { const h = document.querySelector('#adminChatHeaderName'); return { text: h.textContent, cut: h.scrollWidth > h.clientWidth + 1 }; });
      ok(!head.cut, 'the room name "' + head.text + '" is shown whole in the header');
      await page.evaluate(() => lmsChatToggleEmojiPicker('admin')); await page.waitForTimeout(300);
      const pick = await inView('#lmsEmojiPicker'), areaTop = await page.evaluate(() => Math.round(document.querySelector('#adminChatActive .lms-chat-input-area').getBoundingClientRect().top));
      ok(pick && pick.ok && pick.b <= areaTop, 'the emoji picker is on the screen, above the message area — got: ' + JSON.stringify(pick) + ' / ' + areaTop);
      await page.evaluate(() => lmsChatToggleEmojiPicker('admin'));
      await page.evaluate(() => lmsChatOpenMembersDirectory()); await page.waitForTimeout(400);
      const cols = await page.evaluate(() => { const c = [...document.querySelectorAll('.lms-members-grid')][0]; const k = c ? [...c.children].slice(0, 2).map(x => Math.round(x.getBoundingClientRect().top)) : []; return k.length === 2 && k[0] === k[1]; });
      ok(cols, 'Members shows two people a row');
      await page.evaluate(() => lmsChatCloseMembersDirectory());
      await page.evaluate(() => lmsChatManageMembers()); await page.waitForTimeout(400);
      const rows = await page.evaluate(() => [...document.querySelectorAll('.lms-manage-user-item')].map(r => { const n = r.querySelector('label span'); return n.getBoundingClientRect().height < 30 && r.getBoundingClientRect().right <= innerWidth; }));
      ok(rows.length > 3 && rows.every(Boolean), 'Manage Members keeps each name on one line, inside the screen (' + rows.length + ' rows)');
      await page.evaluate(() => lmsChatCloseManageModal());
      ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'nothing scrolls sideways');
    }
    await ctx.close();
  }
  ok(errors.length === 0, 'no page errors — got: ' + errors.join(' | '));
  await browser.close(); if (srv.close) srv.close();
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
