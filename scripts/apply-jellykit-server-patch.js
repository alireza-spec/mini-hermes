// apply-jellykit-server-patch.js — v6.2 (JellyKit wiring into server.js).
//
// Idempotent: each insertion is applied only if its marker is not already
// present. Anchor-based, so it can be re-applied onto a NEWER server.js
// (e.g. after the parallel v6.1 buttons build lands) as long as the
// anchors still exist. If an anchor is MISSING it exits non-zero and
// changes nothing — merge by hand instead of silently skipping.
//
// Usage: node scripts/apply-jellykit-server-patch.js [path/to/server.js]
// Default target: server.js next to this script's parent directory.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const target = process.argv[2] || path.join(__dirname, '..', 'server.js');
let src = fs.readFileSync(target, 'utf8');

function insertOnce(name, anchor, insertion, marker, pos) {
  if (src.includes(marker)) {
    console.log(`skip ${name}: already applied`);
    return;
  }
  if (!src.includes(anchor)) {
    console.error(`FATAL: anchor for ${name} not found in ${target} — refusing to patch`);
    process.exit(1);
  }
  src = pos === 'before'
    ? src.replace(anchor, insertion + anchor)
    : src.replace(anchor, anchor + insertion);
  console.log(`applied ${name}`);
}

// (1) require — after the alerts require (v6).
insertOnce(
  'require',
  "const alerts = require('./alerts'); // v6: sports alerts driven by the live feed",
  "\nconst jellykit = require('./jellykit'); // v6.2: JellyKit tools (native first, real page in browser for the long tail)",
  "require('./jellykit')",
);

// (2) /jellykit command — right before the 'skill' case in handleLocalCommand.
insertOnce(
  'command-case',
  "    case 'skill': {",
  `    case 'jellykit': {
      // v6.2: JellyKit tools — list categories, or run one tool.
      // File tools use the DM working file (lastFile); text tools use
      // the rest of the command line as input.
      const jkParts = (args || '').trim().split(/\\s+/).filter(Boolean);
      if (!jkParts.length) {
        await sendHtml(chatId, { text: jellykit.jellykitCategoriesText() });
        return true;
      }
      const jkToolName = jkParts[0];
      const jkRest = jkParts.slice(1).join(' ');
      const jkFile = lastFile.get(userId);
      const jkResult = await jellykit.runJellykitTool(jkToolName, { text: jkRest, file: jkFile ? jkFile.path : undefined }, { userId, chatId });
      if (!jkResult.ok) {
        await sendHtml(chatId, { text: jkResult.notWired ? jkResult.error : 'جلی‌کیت: ' + (jkResult.error || 'انجام نشد.') });
        return true;
      }
      if (jkResult.kind === 'file' && jkResult.out) {
        await sendTelegramFile('sendDocument', chatId, jkResult.out, path.basename(jkResult.out), jkResult.detailFa || undefined);
      } else {
        await sendHtml(chatId, { text: jkResult.output || jkResult.detailFa || 'انجام شد.' });
      }
      return true;
    }
`,
  "case 'jellykit': {",
  'before',
);

// (3) smart-mode intercept — right after the in-chat install block (d),
// still inside the non-command branch. File tools are DM/owner only
// (same rule as installs); text tools are open to any allowed user.
insertOnce(
  'smart-mode',
  `    if (isPrivate || hit.isOwner) {
      const installReq = installer.parseInstallRequest(cleanText);
      if (installReq) {
        const r = await installer.installTool(installReq);
        await sendHtml(chatId, { text: installer.installResultText(r), reply_to_message_id: msg.message_id });
        return;
      }
    }`,
  `
    // (e) v6.2 — JellyKit tool request ("عکس رو به webp تبدیل کن",
    // "هش sha256 این متن رو بده", "۵ کیلومتر به متر چنده؟"): a real
    // tool run, never a chat-only promise. File tools use the DM
    // working file (lastFile) or the replied-to message; text tools use
    // the replied-to text first, then the remainder of the message.
    const jkReq = jellykit.parseJellykitRequest(cleanText);
    if (jkReq) {
      const jkTool = jellykit.TOOLS[jkReq.tool];
      const jkIsFileTool = jkTool && jkTool.kind === 'file';
      if (jkIsFileTool && !isPrivate && !hit.isOwner) {
        await sendHtml(chatId, { text: 'این کار با فایل در گروه انجام نمی‌شود؛ در دایرکت بگو.', reply_to_message_id: msg.message_id });
        return;
      }
      const jkRepliedText = msg.reply_to_message && msg.reply_to_message.text ? msg.reply_to_message.text : '';
      const jkLastFile = lastFile.get(userId);
      const jkArgs = { ...jkReq.args };
      if (!jkArgs.text && jkRepliedText) jkArgs.text = jkRepliedText;
      if (!jkArgs.file && jkLastFile) jkArgs.file = jkLastFile.path;
      if (jkIsFileTool && !jkArgs.file) {
        await sendHtml(chatId, { text: 'برای «' + jkTool.labelFa + '» اول فایل را بفرست، بعد همین دستور را بگو.', reply_to_message_id: msg.message_id });
        return;
      }
      const jkResult = await jellykit.runJellykitTool(jkReq.tool, jkArgs, { userId, chatId });
      if (!jkResult.ok) {
        await sendHtml(chatId, { text: jkResult.notWired ? jkResult.error : 'جلی‌کیت: ' + (jkResult.error || 'انجام نشد.'), reply_to_message_id: msg.message_id });
        return;
      }
      if (jkResult.kind === 'file' && jkResult.out) {
        await sendTelegramFile('sendDocument', chatId, jkResult.out, path.basename(jkResult.out), jkResult.detailFa || undefined);
      } else {
        await sendHtml(chatId, { text: jkResult.output || jkResult.detailFa || 'انجام شد.', reply_to_message_id: msg.message_id });
      }
      return;
    }`,
  "const jkReq = jellykit.parseJellykitRequest(cleanText);",
);

fs.writeFileSync(target, src);
console.log(`patched ${target}`);
