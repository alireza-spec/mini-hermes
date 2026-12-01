// gate.js — approval gate for the per-format handlers (user order 2026-12-02 00:20).
//
// Rule: NOTHING consequential happens without his explicit approval.
// An action that changes something (delete, install, sending on his behalf)
// proposes first with تایید / لغو buttons and runs only on his tap.
// Approval is consumed once (no second confirmation round, no re-asking
// after he already said yes). Read-only checks and conversions of files
// he sent need NO approval.
//
// The v2 pending-action design lives in server.js (DO NOT re-implement):
// pendingActions Map + registerPendingAction (5-minute expiry) +
// createConfirm(msg, kind, detail) which sends the تایید/لغو card.
// A skill signals the gate by returning { ok:false, needsConfirm:true, ... }
// and server.js renders the card — TODAY only for kind 'file-delete'
// (server.js ~line 2836, name === 'server-file-management'). Any future
// consequential kind needs that branch extended in server.js (gap —
// server.js is owned by the server worker, not this module).
//
// This module is the single source of truth for what the per-format
// handlers do: every formats.js / fileintake.js function is classified.
// needsApproval() is fail-closed: an unknown function is treated as
// consequential, never silently allowed.
'use strict';

const GATE = {
  // read-only: inspect a file he sent, change nothing.
  pdfText: 'read-only', pdfTables: 'read-only',
  epubInfo: 'read-only', epubText: 'read-only',
  fontInfo: 'read-only', modelInfo: 'read-only',
  xlsRead: 'read-only', odfText: 'read-only', midiInfo: 'read-only',
  djvuText: 'read-only', torrentInfo: 'read-only', apkInfo: 'read-only',
  isoList: 'read-only', sqliteInfo: 'read-only', csvQuery: 'read-only',
  ocrImage: 'read-only', qrRead: 'read-only', gltfInspect: 'read-only',
  lintPython: 'read-only', checkShell: 'read-only', sceneDetect: 'read-only',
  // conversion: makes a NEW file from a file he sent, or a creation he
  // asked for. Deletes nothing, installs nothing, sends nothing to a
  // third party. Exempt by the rule itself.
  pdfToDocx: 'conversion', fontSubset: 'conversion',
  modelConvert: 'conversion', assimpConvert: 'conversion',
  docxHtml: 'conversion', htmlToPdf: 'conversion',
  removeBackground: 'conversion', traceImage: 'conversion',
  optimizeImage: 'conversion', svgToPng: 'conversion',
  svgOptimize: 'conversion', rawConvert: 'conversion',
  qrMake: 'conversion', diagram: 'conversion',
  normalizeAudio: 'conversion', formatJs: 'conversion',
  gltfOptimize: 'conversion', transcribe: 'conversion',
  syncSubtitles: 'conversion', speakPersian: 'conversion',
  // requested downloads: fetch exactly what he asked for (a link he
  // gave / subtitles for his video). No delete, no install, no send
  // on his behalf. Classed as conversion, not consequential.
  downloadDrive: 'conversion', downloadMega: 'conversion',
  findSubtitles: 'conversion',
  // fileintake: identification + parsing only, never writes.
  identifyFile: 'read-only', parseFile: 'read-only',
  // internal helpers: change nothing.
  emit: 'read-only', missing: 'read-only', which: 'read-only', needFile: 'read-only',
  familyOf: 'read-only', extOf: 'read-only',
};

// Installs are consequential and are NOT done by any handler: they run
// at deploy time from scripts/install-extra-tools.sh. The deploy gate:
// the deployer proposes the install list (tool + size) and runs the
// script only after his تایید. See docs/extra-tools.md section 10.
const DEPLOY_GATE = { kind: 'install', gate: 'deploy-time-proposal', script: 'scripts/install-extra-tools.sh' };

function classify(fnName) {
  return GATE[String(fnName || '')] || 'consequential';
}

function needsApproval(fnName) {
  return classify(fnName) === 'consequential';
}

// Shape matches what server.js understands for a gated skill result
// ({ ok:false, needsConfirm:true }); server.js today renders the card
// only for file-delete — other kinds are recorded here until that
// branch is extended (see header).
function gateCheck(fnName, detail) {
  const kind = classify(fnName);
  if (kind !== 'consequential') return { ok: true, gate: 'exempt', kind, fn: fnName };
  return { ok: false, needsConfirm: true, kind: 'consequential', fn: fnName, detail: detail || '' };
}

module.exports = { GATE, DEPLOY_GATE, classify, needsApproval, gateCheck };
