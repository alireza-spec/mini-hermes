// docs.js — Mini-Hermes v3 document tools (Office + PDF).
// Real work only: every call shells out to docstool.py (python-docx,
// openpyxl, python-pptx, pypdf; LibreOffice headless for conversion)
// and the output file is verified on disk (exists, size, pages /
// sheets / slides) BEFORE the bot sends it or claims it is done.
// LibreOffice is installed by .devcontainer/setup-media-tools.sh;
// when soffice is missing, convert() refuses plainly instead of
// faking a conversion.
'use strict';

const { execFile } = require('node:child_process');
const path = require('node:path');
const { verifyFile, createReceipt } = require('./work');

const DOCSTOOL = path.join(__dirname, 'docstool.py');
const PYTHON = process.env.DOCSTOOL_PYTHON || 'python3';

function runDocstool(args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(PYTHON, [DOCSTOOL, ...args], { timeout: timeoutMs || 60000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && !stdout) {
        resolve({ ok: false, error: `سندساز اجرا نشد: ${(stderr || err.message).trim().slice(0, 300)}` });
        return;
      }
      try {
        const j = JSON.parse(stdout);
        resolve(j);
      } catch {
        resolve({ ok: false, error: `خروجی سندساز خوانا نبود: ${String(stdout).slice(0, 200)}` });
      }
    });
  });
}

async function createDoc(kind, outPath, title, lines) {
  const receipt = createReceipt(`create-${kind}`);
  receipt.markTool('docstool-create');
  const args = ['create', kind, outPath];
  if (title) args.push('--title', title);
  if (lines && lines.length) args.push('--lines', ...lines);
  const res = await runDocstool(args);
  if (!res.ok) return res;
  try {
    const v = await verifyFile(outPath);
    receipt.finish(outPath);
    return { ...res, verified: v, receipt };
  } catch (e) {
    return { ok: false, error: `فایل ساخته شد ولی تایید نشد: ${e.message}` };
  }
}

async function editDoc(kind, filePath, editArgs) {
  const receipt = createReceipt(`edit-${kind}`);
  receipt.markTool('docstool-edit');
  const res = await runDocstool(['edit', kind, filePath, ...editArgs]);
  if (!res.ok) return res;
  try {
    const v = await verifyFile(filePath);
    receipt.finish(filePath);
    return { ...res, verified: v, receipt };
  } catch (e) {
    return { ok: false, error: `فایل ویرایش شد ولی تایید نشد: ${e.message}` };
  }
}

async function docInfo(filePath) {
  return runDocstool(['info', filePath]);
}

async function docSearch(filePath, query) {
  return runDocstool(['search', filePath, query]);
}

async function convertDoc(filePath, outPath) {
  const receipt = createReceipt('convert-doc');
  receipt.markTool('docstool-convert');
  const res = await runDocstool(['convert', filePath, outPath], 120000);
  if (!res.ok) return res;
  try {
    const v = await verifyFile(outPath);
    receipt.finish(outPath);
    return { ...res, verified: v, receipt };
  } catch (e) {
    return { ok: false, error: `تبدیل انجام شد ولی فایل خروجی تایید نشد: ${e.message}` };
  }
}

module.exports = { createDoc, editDoc, docInfo, docSearch, convertDoc, runDocstool };
