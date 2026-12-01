'use strict';
// v6.1 contextual buttons — gate item 1 + umbrella order 00:12.
//
// Policy under test (buttons.js / presentation.js, pure functions):
//  - plain answer -> NO action grid at all
//  - proposal message -> تایید/لغو ONLY, and the pair is wired
//    (confirm proceeds, cancel aborts — the wiring itself is proven
//    in test/v6.1-gameloop.js + test/v6.1-approvalgate.js)
//  - processing state -> توقف present (the task control bar)
//  - short answer -> no buttons
//  - خلاصه/ترجمه/ایده appear ONLY when the content makes them
//    relevant (long text / foreign-language content / an idea asked
//    for), never by default.
// Run: node test/v6.1-buttons.js (exit 0 = all pass)
const buttons = require('../buttons');
const presentation = require('../presentation');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`FAIL - ${name}${detail ? `: ${detail}` : ''}`); }
}
const labels = (items) => items.map(([l]) => l);

(async () => {
  // --- plain answer -> no action grid ------------------------------------
  check('plain short answer -> no buttons at all',
    buttons.contextualItems({ text: 'سلام! چطوری؟', userText: 'سلام' }).length === 0);
  check('plain medium answer (<600 chars, Persian only) -> no buttons',
    buttons.contextualItems({ text: 'هوا امروز خوب است و فردا هم خوب می‌ماند. '.repeat(10), userText: 'هوا چطوره؟' }).length === 0);

  // --- proposal message -> تایید/لغو ONLY ----------------------------------
  const pair = buttons.contextualItems({ proposalId: 'p123' });
  check('proposal message -> exactly تایید + لغو, nothing else',
    pair.length === 2 && labels(pair).join('|') === '✓ تایید|✕ لغو',
    JSON.stringify(pair));
  check('proposal تایید callback is wired (confirm:<id>:yes)',
    pair[0][1] === 'confirm:p123:yes');
  check('proposal لغو callback is wired (confirm:<id>:no)',
    pair[1][1] === 'confirm:p123:no');

  // --- processing state -> توقف present ------------------------------------
  const stop = presentation.contextButtons({ stopTaskId: 't9' });
  check('processing state -> توقف button present, wired to task:<id>:stop',
    !!stop && JSON.stringify(stop).includes('■ توقف') && JSON.stringify(stop).includes('task:t9:stop'),
    JSON.stringify(stop));
  check('no task running -> contextButtons returns undefined (no keyboard)',
    presentation.contextButtons({}) === undefined);
  check('confirm card via presentation -> تایید/لغو pair only',
    (() => {
      const k = presentation.contextButtons({ confirmId: 'p7' });
      return !!k && k.inline_keyboard.length === 1
        && k.inline_keyboard[0].map((b) => b.text).join('|') === '✓ تایید|✗ لغو'
        && k.inline_keyboard[0][0].callback_data === 'confirm:p7:yes'
        && k.inline_keyboard[0][1].callback_data === 'confirm:p7:no';
    })());

  // --- short answer -> no buttons -------------------------------------------
  check('short answer (one line) -> no buttons',
    buttons.contextualItems({ text: 'باشه.', userText: 'باشه' }).length === 0);

  // --- خلاصه/ترجمه/ایده only when relevant ----------------------------------
  const longText = 'این یک متن طولانی است. '.repeat(40); // >600 chars
  const longItems = buttons.contextualItems({ text: longText, userText: 'بگو' });
  check('long text (>=600 chars) -> خلاصه کن appears',
    labels(longItems).includes('خلاصه کن'), JSON.stringify(longItems));
  check('long Persian-only text -> ترجمه کن does NOT appear',
    !labels(longItems).includes('ترجمه کن'));
  const latinText = 'This is an English paragraph with more than twenty latin letters in it for sure.';
  const latinItems = buttons.contextualItems({ text: latinText, userText: 'چی شد؟' });
  check('foreign-language content (>=20 latin chars) -> ترجمه کن appears',
    labels(latinItems).includes('ترجمه کن'), JSON.stringify(latinItems));
  check('short latin text (<20 latin chars) -> ترجمه کن does NOT appear',
    !labels(buttons.contextualItems({ text: 'Hi there', userText: 'سلام' })).includes('ترجمه کن'));
  const ideaItems = buttons.contextualItems({ text: 'چند تا ایده دارم.', userText: 'ایده بده' });
  check('idea asked for -> ایده بده appears',
    labels(ideaItems).includes('ایده بده'), JSON.stringify(ideaItems));
  check('no idea asked -> ایده بده does NOT appear',
    !labels(buttons.contextualItems({ text: 'هوا خوب است.', userText: 'هوا چطوره؟' })).includes('ایده بده'));

  // --- no close button on chat answers --------------------------------------
  const allItems = [
    ...buttons.contextualItems({ text: longText, userText: 'ایده بده' }),
    ...buttons.contextualItems({ proposalId: 'px' }),
  ];
  check('chat answers never carry a ✕ بستن button',
    !allItems.some(([l]) => /بستن/.test(l)), JSON.stringify(allItems));

  // --- proposal detection + approval / send-file phrases --------------------
  check('detectProposal: AI answer promising a game after approval -> game-build proposal',
    (() => {
      const p = buttons.detectProposal('بازی runner رو آماده کردم؛ اگه تایید کنی می‌سازمش.', 'بازی runner بساز');
      return !!p && p.kind === 'game-build' && p.genre === 'runner';
    })());
  check('detectProposal: answer with no approval ask -> null (no pair)',
    buttons.detectProposal('این هم بازی runner که خواستی.', 'بازی runner بساز') === null);
  check('detectProposal: approval ask for something unbuildable -> null (never promise what it cannot do)',
    buttons.detectProposal('اگه تایید کنی برات یک موشک می‌سازم.', 'موشک بساز') === null);
  check('isApprovalText: «بله درست کن» consumes the proposal (single-confirm)',
    buttons.isApprovalText('بله درست کن') === true);
  check('isApprovalText: plain chat is NOT an approval',
    buttons.isApprovalText('سلام چطوری؟') === false);
  check('isSendFileText: «فایلشو بفرست» routes to the file flow',
    buttons.isSendFileText('فایلشو بفرست') === true);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
