'use strict';
// v6.1 presentation — gate item 13.
//
//  - /stop returns a SHORT reply + a menu keyboard, never the
//    ~35-command wall (there is no /stop command: it falls through
//    to the unknown-command path, which must stay short + menu);
//  - /help returns a SHORT tidy reply + a menu keyboard, never a wall;
//  - an unknown command (/foobar) returns a short reply + menu;
//  - the FULL command list appears ONLY behind the «§ همه‌ی دستورها»
//    submenu (menu:commands callback), never dumped into chat.
// Module part: presentation.helpOverviewText / helpSectionText are
// short and grouped; groupCommands never loses a command.
// Harness part: the real server over test/v6.1-harness.js.
// Run: node test/v6.1-presentation.js (exit 0 = all pass)
const presentation = require('../presentation');
const H = require('./v6.1-harness');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`FAIL - ${name}${detail ? `: ${detail}` : ''}`); }
}

const WALL_MARKERS = ['/scores', 'نتیجه‌ی زنده‌ی فوتبال', '/readiness', '/userbot'];

(async () => {
  // --- module part ----------------------------------------------------------
  const fakeCommands = [
    { name: 'scores', desc: 'نتیجه‌ی زنده‌ی فوتبال: /scores <لیگ یا تیم>' },
    { name: 'help', desc: 'همین راهنما' },
    { name: 'disk', desc: 'وضعیت دیسک' },
    { name: 'weirdcmd', desc: 'دستور عجیب' },
  ];
  const grouped = presentation.groupCommands(fakeCommands);
  check('groupCommands keeps every command exactly once (none lost, none a wall)',
    grouped.flatMap((s) => s.commands).length === fakeCommands.length
    && grouped.some((s) => s.key === 'other' && s.commands.some((c) => c.name === 'weirdcmd')));
  const overview = presentation.helpOverviewText(grouped);
  check('/help overview text is SHORT (no command list in it)',
    overview.length < 400 && !overview.includes('/scores'), overview.slice(0, 200));
  const sec = presentation.helpSectionText(grouped.find((s) => s.key === 'live'));
  check('one help section lists ONLY its own commands',
    sec.ok === true && sec.text.includes('/scores') && !sec.text.includes('/disk'), sec.text.slice(0, 200));
  check('help overview keyboard has one button per section + nav (no wall)',
    (() => {
      const k = presentation.helpOverviewKeyboard(grouped);
      return k.inline_keyboard.flat().some((b) => b.callback_data === 'help:sec:live');
    })());

  // --- harness part -----------------------------------------------------------
  const h = await H.start({ port: 18086, tag: 'presentation' });
  try {
    const started = await h.waitForStartup();
    check('bot starts for the presentation run', started);

    const sendAndRead = async (updateId, text) => {
      const sBefore = h.calls.sendMessage.length;
      h.enqueueUpdate(H.dmMsg(updateId, text));
      const ok = await h.waitFor(() => h.calls.sendMessage.length > sBefore, 10000);
      if (!ok) return null;
      return h.calls.sendMessage[h.calls.sendMessage.length - 1];
    };

    const helpMsg = await sendAndRead(1, '/help');
    check('/help returns a short reply (not the ~35-command wall)',
      !!helpMsg && helpMsg.text.length < 600 && !WALL_MARKERS.some((m) => helpMsg.text.includes(m)),
      helpMsg ? helpMsg.text.slice(0, 200) : 'no reply');
    check('/help carries a menu keyboard (incl. «§ همه‌ی دستورها»)',
      !!helpMsg && !!helpMsg.reply_markup
      && JSON.stringify(helpMsg.reply_markup).includes('menu:commands'),
      helpMsg ? JSON.stringify(helpMsg.reply_markup).slice(0, 200) : 'no keyboard');

    const stopMsg = await sendAndRead(2, '/stop');
    check('/stop returns a short reply + menu (never the wall)',
      !!stopMsg && stopMsg.text.length < 400 && !WALL_MARKERS.some((m) => stopMsg.text.includes(m))
      && !!stopMsg.reply_markup,
      stopMsg ? stopMsg.text.slice(0, 200) : 'no reply');
    check('/stop says plainly the command is unknown (no fake /stop feature)',
      !!stopMsg && /نمی‌شناسم/.test(stopMsg.text), stopMsg ? stopMsg.text.slice(0, 160) : '');

    const foobarMsg = await sendAndRead(3, '/foobar');
    check('unknown command /foobar -> short reply + menu, never the wall',
      !!foobarMsg && foobarMsg.text.length < 400 && !WALL_MARKERS.some((m) => foobarMsg.text.includes(m))
      && !!foobarMsg.reply_markup,
      foobarMsg ? foobarMsg.text.slice(0, 200) : 'no reply');

    // Full list ONLY behind the submenu: menu:commands shows the
    // section overview (no command list in it); one more tap on a
    // section (help:sec:live) shows ONLY that section's commands.
    const sBefore = h.calls.sendMessage.length;
    const eBefore = h.calls.editMessageText.length;
    h.enqueueUpdate(H.callbackUpdate(4, 'menu:commands'));
    const overviewShown = await h.waitFor(() =>
      h.calls.editMessageText.slice(eBefore).some((c) => (c.text || '').includes('بخش'))
      || h.calls.sendMessage.slice(sBefore).some((c) => (c.text || '').includes('بخش')), 10000);
    check('«§ همه‌ی دستورها» opens the section overview (still no wall)',
      overviewShown);
    const overviewMsg = [...h.calls.editMessageText].reverse()
      .find((c) => c.reply_markup && JSON.stringify(c.reply_markup).includes('help:sec:'));
    const secCb = overviewMsg ? (overviewMsg.reply_markup.inline_keyboard.flat()
      .find((b) => b.callback_data === 'help:sec:live') || {}).callback_data : null;
    check('overview keyboard offers the live section (help:sec:live)', !!secCb);
    if (secCb) {
      const e2 = h.calls.editMessageText.length;
      h.enqueueUpdate(H.callbackUpdate(5, secCb));
      const secShown = await h.waitFor(() =>
        h.calls.editMessageText.slice(e2).some((c) => (c.text || '').includes('/scores')), 10000);
      check('section tap shows ONLY that section’s commands (incl. /scores)',
        secShown);
      const secText = (h.calls.editMessageText[h.calls.editMessageText.length - 1] || {}).text || '';
      check('a section view never dumps the whole list (no /disk in the live section)',
        !secText.includes('/disk'), secText.slice(0, 200));
    } else {
      check('section tap shows ONLY that section’s commands (incl. /scores)', false, 'no section button found');
      check('a section view never dumps the whole list (no /disk in the live section)', false, 'no section button found');
    }
  } finally {
    try { h.child.kill('SIGKILL'); } catch { /* ignore */ }
    await new Promise((res) => setTimeout(res, 300));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
