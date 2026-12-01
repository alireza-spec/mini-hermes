// charts.js — Mini-Hermes v6.3 charts + statistics graphics.
//
// Free tools only: matplotlib (bar/line/pie/trend charts from
// numbers he gives) + Pillow (stats cards). No paid image service
// anywhere. Every output is a real PNG on disk, verified with
// verifyFile before the bot sends or claims it.
//
// PERSIAN-LABEL RULE (proven 2026-11-29, do NOT relearn it): Noto
// Naskh has NO Latin glyphs — a mixed Persian/Latin string drawn
// with one font renders the Latin runs as tofu boxes. So every
// label is split into Persian vs Latin runs; Persian runs are drawn
// with Noto Naskh Arabic Bold, Latin/digit runs with DejaVu Sans
// Bold, and the runs are laid out RIGHT-TO-LEFT (first logical run
// at the right, each next run to its left). The same rule as
// Pillow's ptext() in gen_v2_common.py, applied here to matplotlib
// text as well. A label that is only Persian or only Latin takes
// the single-font fast path.
'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const { verifyFile, createReceipt } = require('./work');

const NASKH = '/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf';
const DEJAVU = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';

// Split a string into runs: { text, fa: true/false }. Persian runs
// cover Arabic-script letters + ZWNJ; everything else (Latin,
// digits, punctuation, spaces) is a Latin run. Spaces attach to
// the run before them so word gaps survive the split.
function splitRuns(text) {
  const s = String(text || '');
  const isFa = (ch) => /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF\u200C]/.test(ch);
  const runs = [];
  for (const ch of s) {
    const fa = isFa(ch);
    const last = runs[runs.length - 1];
    if (last && last.fa === fa) last.text += ch;
    else runs.push({ text: ch, fa });
  }
  return runs.filter((r) => r.text.length);
}

// Python side of the chart builder. The run-splitting + RTL layout
// live here (matplotlib), mirroring the JS splitRuns above so the
// rule is enforced in exactly one place per renderer.
function chartScript(spec) {
  return `
import json, math
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager as fm
from matplotlib.font_manager import FontProperties

spec = json.loads(${JSON.stringify(JSON.stringify(spec))})
NASKH = ${JSON.stringify(NASKH)}
DEJAVU = ${JSON.stringify(DEJAVU)}
FP_FA = FontProperties(fname=NASKH)
FP_LA = FontProperties(fname=DEJAVU)

def is_fa(ch):
    o = ord(ch)
    return (0x0600 <= o <= 0x06FF) or (0xFB50 <= o <= 0xFDFF) or (0xFE70 <= o <= 0xFEFF) or o == 0x200C

def split_runs(text):
    runs = []
    for ch in str(text or ''):
        fa = is_fa(ch)
        if runs and runs[-1][1] == fa:
            runs[-1][0] += ch
        else:
            runs.append([ch, fa])
    return [(t, fa) for t, fa in runs if t]

def run_width(fig, text, size, fa):
    t = fig.text(0, 0, text, fontproperties=FP_FA if fa else FP_LA, fontsize=size)
    fig.canvas.draw()
    bb = t.get_window_extent()
    t.remove()
    return bb.width / fig.get_size_inches()[0] / fig.dpi  # fraction of fig width

def draw_rtl(fig, x_center_frac, y_frac, text, size, color='#111827'):
    # Draw mixed runs right-to-left in figure-fraction coords,
    # centred on x_center_frac. Single-run fast path included.
    runs = split_runs(text)
    if len(runs) <= 1:
        fig.text(x_center_frac, y_frac, text, fontproperties=FP_FA if (runs and runs[0][1]) else FP_LA,
                 fontsize=size, ha='center', va='center', color=color)
        return
    widths = [run_width(fig, t, size, fa) for t, fa in runs]
    total = sum(widths)
    x = x_center_frac + total / 2.0  # right edge of the first logical run
    for (t, fa), w in zip(runs, widths):
        fig.text(x - w, y_frac, t, fontproperties=FP_FA if fa else FP_LA,
                 fontsize=size, ha='left', va='center', color=color)
        x -= w

def draw_rtl_data(ax, fig, x_data, y_data, text, size, color='#111827', va='center'):
    # Same RTL layout in DATA coords (for tick labels / pie labels).
    runs = split_runs(text)
    if len(runs) <= 1:
        ax.text(x_data, y_data, text, fontproperties=FP_FA if (runs and runs[0][1]) else FP_LA,
                fontsize=size, ha='center', va=va, color=color)
        return
    # Widths in data units: measure in display px, convert via transform.
    inv = ax.transData.inverted()
    widths = []
    for t, fa in runs:
        tmp = ax.text(0, 0, t, fontproperties=FP_FA if fa else FP_LA, fontsize=size)
        fig.canvas.draw()
        bb = tmp.get_window_extent()
        x0, _ = inv.transform((bb.x0, bb.y0))
        x1, _ = inv.transform((bb.x1, bb.y0))
        widths.append(abs(x1 - x0))
        tmp.remove()
    total = sum(widths)
    x = x_data + total / 2.0
    for (t, fa), w in zip(runs, widths):
        ax.text(x - w, y_data, t, fontproperties=FP_FA if fa else FP_LA,
                fontsize=size, ha='left', va=va, color=color)
        x -= w

kind = spec.get('kind', 'bar')
labels = [str(x) for x in spec.get('labels', [])]
values = [float(x) for x in spec.get('values', [])]
title = spec.get('title', '')
out = spec['out']
fig, ax = plt.subplots(figsize=(10, 6))
fig.patch.set_facecolor('white')
ax.set_facecolor('white')
COLORS = ['#2563eb', '#dc2626', '#059669', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#65a30d']
if kind == 'pie':
    if not values:
        raise SystemExit('pie needs values')
    wedges, _ = ax.pie(values, colors=[COLORS[i % len(COLORS)] for i in range(len(values))],
                       startangle=90, counterclock=False, wedgeprops=dict(width=0.55))
    ax.set_aspect('equal')
    for w, lab, v in zip(wedges, labels, values):
        ang = (w.theta1 + w.theta2) / 2.0
        x = 0.82 * math.cos(math.radians(ang))
        y = 0.82 * math.sin(math.radians(ang))
        pct = 100.0 * v / sum(values) if sum(values) else 0
        draw_rtl_data(ax, fig, x, y, f"{lab} {pct:.0f}%", 12)
elif kind in ('line', 'trend'):
    xs = list(range(len(values)))
    ax.plot(xs, values, marker='o', color=COLORS[0], linewidth=2)
    if kind == 'trend' and len(values) >= 2:
        n = len(values)
        mx = sum(xs) / n
        my = sum(values) / n
        den = sum((x - mx) ** 2 for x in xs) or 1
        slope = sum((x - mx) * (y - my) for x, y in zip(xs, values)) / den
        inter = my - slope * mx
        ax.plot(xs, [slope * x + inter for x in xs], linestyle='--', color=COLORS[1], linewidth=1.5,
                label='trend')
    ax.set_xticks(xs)
    ax.set_xticklabels([''] * len(labels))
    for x, lab in zip(xs, labels):
        draw_rtl_data(ax, fig, x, min(values) - (max(values) - min(values)) * 0.12 if values else 0, lab, 11, va='top')
    ax.grid(True, alpha=0.3)
else:  # bar
    xs = list(range(len(values)))
    ax.bar(xs, values, color=[COLORS[i % len(COLORS)] for i in range(len(values))])
    ax.set_xticks(xs)
    ax.set_xticklabels([''] * len(labels))
    for x, lab, v in zip(xs, labels, values):
        draw_rtl_data(ax, fig, x, -max(values) * 0.06 if values else 0, lab, 11, va='top')
        ax.text(x, v + (max(values) * 0.02 if values else 0.1), f"{v:g}", ha='center', va='bottom',
                fontproperties=FP_LA, fontsize=11, color='#111827')
    ax.grid(axis='y', alpha=0.3)
ax.set_xlim(-0.6, max(len(values) - 0.4, 0.6))
if kind != 'pie':
    ax.tick_params(axis='y', labelsize=11)
    for lbl in ax.get_yticklabels():
        lbl.set_fontproperties(FP_LA)
if spec.get('ylabel'):
    draw_rtl(fig, 0.02, 0.5, spec['ylabel'], 12)
fig.tight_layout(rect=[0.03, 0.08, 1, 0.92])
if title:
    draw_rtl(fig, 0.5, 0.96, title, 15)
fig.savefig(out, dpi=150)
print('chart ok')
`;
}

function runPython(script, outPath, label) {
  const receipt = createReceipt(label);
  receipt.markTool('matplotlib');
  const r = spawnSync('python3', ['-c', script], { encoding: 'utf8', timeout: 120000 });
  if (r.status !== 0) return { ok: false, error: `${label} نشد: ${(r.stderr || '').trim().slice(-400)}` };
  try {
    const v = verifyFile(outPath);
    receipt.finish(outPath);
    return { ok: true, out: outPath, verified: v, receipt };
  } catch (e) { return { ok: false, error: e.message }; }
}

// Build a chart PNG from numbers. kind: bar | line | pie | trend.
// labels/values are parallel arrays; title/ylabel may mix Persian
// and Latin (run-split RTL rule applies).
async function makeChart(opts) {
  const labels = Array.isArray(opts.labels) ? opts.labels : [];
  const values = Array.isArray(opts.values) ? opts.values.map(Number) : [];
  const kind = ['bar', 'line', 'pie', 'trend'].includes(opts.kind) ? opts.kind : 'bar';
  if (!values.length || values.some((v) => Number.isNaN(v))) {
    return { ok: false, error: 'برای نمودار عدد بده (values) — بدون عدد نمودار ساخته نمی‌شود.' };
  }
  if (labels.length && labels.length !== values.length) {
    return { ok: false, error: 'تعداد برچسب‌ها با تعداد عددها نمی‌خواند.' };
  }
  const spec = {
    kind, labels: labels.length ? labels : values.map((_, i) => String(i + 1)),
    values, title: opts.title || '', ylabel: opts.ylabel || '', out: opts.outFile,
  };
  const r = runPython(chartScript(spec), opts.outFile, `chart-${kind}`);
  if (!r.ok) return r;
  return { ...r, kind, points: values.length };
}

// Stats graphic: a Pillow card with a title + big stat rows
// (label + value), Persian labels via the same RTL run rule
// (Pillow Raqm: direction='rtl' per run, laid out right-to-left).
async function makeStatsGraphic(opts) {
  const stats = Array.isArray(opts.stats) ? opts.stats : [];
  if (!stats.length) return { ok: false, error: 'برای کارت آمار دست‌کم یک آمار (label + value) بده.' };
  const receipt = createReceipt('stats-graphic');
  receipt.markTool('pillow-stats');
  const script = `
import json
from PIL import Image, ImageDraw, ImageFont
spec = json.loads(${JSON.stringify(JSON.stringify({ title: opts.title || '', stats, out: opts.outFile }))})
NASKH = ${JSON.stringify(NASKH)}
DEJAVU = ${JSON.stringify(DEJAVU)}
W, H = 1080, 300 + 110 * len(spec['stats'])
im = Image.new('RGB', (W, H), (15, 23, 42))
d = ImageDraw.Draw(im)
def font(path, size):
    return ImageFont.truetype(path, size)
def is_fa(ch):
    o = ord(ch)
    return (0x0600 <= o <= 0x06FF) or (0xFB50 <= o <= 0xFDFF) or (0xFE70 <= o <= 0xFEFF) or o == 0x200C
def split_runs(text):
    runs = []
    for ch in str(text or ''):
        fa = is_fa(ch)
        if runs and runs[-1][1] == fa:
            runs[-1][0] += ch
        else:
            runs.append([ch, fa])
    return [(t, fa) for t, fa in runs if t]
def draw_rtl(x_right, y, text, size, fill):
    # Lays runs out right-to-left: first logical run at the right.
    runs = split_runs(text)
    x = x_right
    for t, fa in runs:
        f = font(NASKH if fa else DEJAVU, size)
        w = d.textlength(t, font=f, direction='rtl' if fa else 'ltr', language='fa' if fa else 'en')
        d.text((x - w, y), t, font=f, fill=fill, direction='rtl' if fa else 'ltr', language='fa' if fa else 'en')
        x -= w
    return x
if spec['title']:
    draw_rtl(W - 60, 50, spec['title'], 56, (255, 255, 255))
y = 170
for row in spec['stats']:
    draw_rtl(W - 60, y, str(row.get('label', '')), 40, (203, 213, 225))
    draw_rtl(W - 60, y + 52, str(row.get('value', '')), 52, (255, 255, 255))
    y += 110
im.save(spec['out'])
print('stats ok')
`;
  const r = spawnSync('python3', ['-c', script], { encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) return { ok: false, error: `کارت آمار نشد: ${(r.stderr || '').trim().slice(-400)}` };
  try {
    const v = verifyFile(opts.outFile);
    receipt.finish(opts.outFile);
    return { ok: true, out: opts.outFile, verified: v, rows: stats.length, receipt };
  } catch (e) { return { ok: false, error: e.message }; }
}

function chartsAvailable() {
  const mpl = spawnSync('python3', ['-c', 'import matplotlib; print(matplotlib.__version__)'], { encoding: 'utf8', timeout: 30000 });
  const pil = spawnSync('python3', ['-c', 'import PIL; print(PIL.__version__)'], { encoding: 'utf8', timeout: 30000 });
  return {
    matplotlib: mpl.status === 0 ? (mpl.stdout || '').trim() : false,
    pillow: pil.status === 0,
    naskhFont: fs.existsSync(NASKH),
    dejavuFont: fs.existsSync(DEJAVU),
  };
}

module.exports = { splitRuns, makeChart, makeStatsGraphic, chartsAvailable, NASKH, DEJAVU };
