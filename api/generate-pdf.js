// api/generate-pdf.js
// One shared PDF engine for the five Management Ignition tools and the app, in the blue look
// (25 December 2026). Server-side PDFKit. Work Sans for headlines, Montserrat capitals for labels,
// Lato for reading, Oswald for the tool's name.
// Two readers, set apart: what the team member reads carries the tool's colour at the top of the
// page; what the manager keeps carries navy and says "For you, private".
// THIS FILE IS THE SOURCE. The ES module copies (Feedback and the app) are generated from it.
// Buffered pages: draw, then stamp.

const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");

// ── Per-tool identity ────────────────────────────────────────────
// bright: the tint used on navy only.
const TOOLS = {
  delegate: { name: "Delegate Ignite", tool: "#0369A1", bright: "#0EA5E9" },
  goal:     { name: "Goal Ignite",     tool: "#15803D", bright: "#22A05A" },
  feedback: { name: "Feedback Ignite", tool: "#7C3AED", bright: "#A78BFA" },
  coach:    { name: "Coach Ignite",    tool: "#C2410C", bright: "#FB923C" },
  meeting:  { name: "Meeting Ignite",  tool: "#475569", bright: "#94A3B8" },
};

// ── Design roles ─────────────────────────────────────────────────
const BRAND = "#1D4ED8";
const NAVY = "#0B1B33";
const NAVY_2 = "#13233D";
const ON_NAVY = "#D3DCEC";       // reading text on navy
const ON_NAVY_LABEL = "#8FB3FF"; // labels on navy
const INK = "#1A2233";           // headlines, names, the letter
const INK_2 = "#4A5568";         // body copy
const MUTED = "#5A6578";         // labels, dates, small print
const RULE = "#E3E8F0";          // hairlines
const CANVAS = "#F1F4F9";        // panels

// ── Fonts ────────────────────────────────────────────────────────
// Read with path.join(__dirname, ...) so Vercel bundles the files with the function.
// If a font cannot be read, say so in the log and fall back to the built-in faces:
// the download still works, and the log shows why it looks wrong.
const FONT_FILES = {
  text: "Lato-Regular.ttf", bold: "Lato-Bold.ttf", head: "WorkSans-ExtraBold.ttf",
  label: "Montserrat-Bold.ttf", name: "Oswald-SemiBold.ttf",
};
let FONT_DATA = null;
try {
  FONT_DATA = Object.fromEntries(Object.entries(FONT_FILES)
    .map(([k, f]) => [k, fs.readFileSync(path.join(__dirname, "_fonts", f))]));
} catch (e) {
  console.error("generate-pdf: brand fonts not found, falling back to Helvetica:", e.message);
}
const F = FONT_DATA
  ? { text: "Text", bold: "TextBold", head: "Head", label: "Label", name: "Name" }
  : { text: "Helvetica", bold: "Helvetica-Bold", head: "Helvetica-Bold", label: "Helvetica-Bold", name: "Helvetica-Bold" };
function registerFonts(doc) {
  if (!FONT_DATA) return;
  Object.keys(FONT_DATA).forEach(k => doc.registerFont(F[k], FONT_DATA[k]));
}

const PAGE = { size: "A4", margin: 56 };
const CONTENT_LEFT = 56;
const CONTENT_RIGHT = 539; // A4 width 595 - 56
const CONTENT_WIDTH = CONTENT_RIGHT - CONTENT_LEFT;
const PAGE_BOTTOM = 770;

// Names arrive as typed. "joyce adams" prints as "Joyce Adams".
function titleCase(s) {
  return String(s || "").trim().split(/\s+/).map(w => w ? w.charAt(0).toUpperCase() + w.slice(1) : w).join(" ");
}

// A line on its own, short, with no closing punctuation, is a heading the model wrote
// ("The task", "Why you"). Set it as a heading rather than as body text.
function isHeadingLine(line) {
  const l = line.trim();
  return l.length > 0 && l.length <= 70 && !/[.:;,!?]$/.test(l) && !/^\d+\./.test(l) && !/^[-•]/.test(l);
}

// Who the page is for: "share" (the team member) or "private" (the manager). Every page added
// while a mode is set belongs to that reader, and stamp() marks it at the top of the page.
function setReader(doc, mode) {
  doc._reader = mode;
  doc._readers[doc._readers.length - 1] = mode;
}
function newPage(doc, mode) {
  doc._reader = mode;
  doc.addPage();
}
const CAPS = { characterSpacing: 0.35 };
// A solid tag: white capitals on a block of colour. Returns its height.
function drawTag(doc, text, x, y, fill, color = "#FFFFFF") {
  const t = String(text).toUpperCase();
  doc.font(F.label).fontSize(8);
  const w = doc.widthOfString(t, CAPS) + 16;
  doc.rect(x, y, w, 17).fillColor(fill).fill();
  doc.fillColor(color).text(t, x + 8, y + 4, { lineBreak: false, ...CAPS });
  return 17;
}

// ── Helper set (the house style) ─────────────────────────────────
function makeHelpers(doc) {
  const tool = doc._tool;
  function ensureSpace(h) {
    if (doc.y + h > PAGE_BOTTOM) doc.addPage();
  }
  // Labels: Montserrat capitals.
  function label(text, opts = {}) {
    ensureSpace(18);
    doc.font(F.label).fontSize(opts.size || 7.5).fillColor(opts.color || MUTED)
      .text(String(text).toUpperCase(), opts.x || CONTENT_LEFT, doc.y, { width: opts.width || CONTENT_WIDTH, ...CAPS });
    doc.moveDown(0.25);
  }
  // A title is a title. If a manager, or a sharpening step, hands us a
  // paragraph, clamp it rather than setting two pages in headline type.
  // The full text still appears under "What you told us".
  function clampTitle(text) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (t.length <= 90) return t;
    const cut = t.slice(0, 90);
    const lastSpace = cut.lastIndexOf(" ");
    return (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).replace(/[,;:.\-\s]+$/, "") + "...";
  }
  // A section opener: a 4pt rule in the tool's colour above a capitals heading.
  function h2(text) {
    ensureSpace(60);
    const t = String(text).toUpperCase();
    doc.font(F.head).fontSize(12.5);
    const w = Math.min(CONTENT_WIDTH, doc.widthOfString(t));
    doc.rect(CONTENT_LEFT, doc.y, w, 3).fillColor(tool.tool).fill();
    doc.fillColor(INK).text(t, CONTENT_LEFT, doc.y + 10, { width: CONTENT_WIDTH });
    doc.moveDown(0.6);
  }
  function h3(text, x = CONTENT_LEFT, width = CONTENT_WIDTH) {
    ensureSpace(44);
    doc.font(F.head).fontSize(12).fillColor(INK).text(text, x, doc.y, { width });
    doc.moveDown(0.25);
  }
  // Body text, paragraph by paragraph so page breaks land cleanly.
  // letter: true is what the team member reads: larger, darker, more air.
  function body(text, opts = {}) {
    if (!text) return;
    const letter = !!opts.letter;
    const font = F.text;
    const size = opts.size || (letter ? 12 : 11);
    const color = opts.color || (letter ? INK : INK_2);
    const lineGap = letter ? 4 : 3;
    // Paragraphs split on blank lines. In the manager's notes a numbered step also starts its own
    // paragraph, even when the model put it on the next line without a blank one.
    const paras = String(text).replace(/\r/g, "").split(letter ? /\n\s*\n/ : /\n\s*\n|\n(?=\d{1,2}\.\s)/);
    paras.forEach((para, at) => {
      const lines = para.replace(/[ \t]+\n/g, "\n").trim().split("\n");
      if (!lines[0]) return;
      // A heading line at the top of a paragraph becomes a heading.
      // A short line alone at the very end is a sign-off, not a heading.
      // headings: false for text that has none (the feedback letter).
      if (opts.headings !== false && lines.length >= 1 && isHeadingLine(lines[0]) && (lines.length > 1 || at < paras.length - 1)) {
        doc.moveDown(0.3);
        h3(lines.shift().trim());
      }
      const rest = lines.join("\n").trim();
      if (!rest) return;
      ensureSpace(24);
      // A numbered step with a title ("1. Define the task. Set out...") gets its title in bold.
      // Manager's notes only: the team member's letter is left as written.
      // Only where the caller asks (opts.steps): a numbered question list in the coaching guide has
      // the same shape, and bolding the first sentence of some questions and not others reads as noise.
      const step = (letter || !opts.steps) ? null : rest.match(/^(\d{1,2}\.\s+[^.:!?\n]{2,80}[.:])\s+([\s\S]+)$/);
      if (step) {
        doc.font(F.bold).fontSize(size).fillColor(INK)
          .text(step[1] + " ", CONTENT_LEFT, doc.y, { width: CONTENT_WIDTH, align: "left", lineGap, continued: true });
        doc.font(font).fontSize(size).fillColor(color).text(step[2], { width: CONTENT_WIDTH, align: "left", lineGap });
      } else {
        doc.font(font).fontSize(size).fillColor(color)
          .text(rest, CONTENT_LEFT, doc.y, { width: CONTENT_WIDTH, align: "left", lineGap });
      }
      doc.moveDown(0.6);
    });
    doc.moveDown(0.3);
  }
  function rule() {
    ensureSpace(14);
    const y = doc.y + 2;
    doc.moveTo(CONTENT_LEFT, y).lineTo(CONTENT_RIGHT, y).lineWidth(0.6).strokeColor(RULE).stroke();
    doc.y = y + 14;
  }
  // The level, on navy as in the tool: the words large, the ten steps with the chosen one lit.
  function levelMeter(level, levelLabel, levelDesc, levelReason) {
    const pad = 20, w = CONTENT_WIDTH - pad * 2, n = Number(level);
    const head = `${level}: ${levelLabel}`;
    let h = pad + 14;
    doc.font(F.head).fontSize(20); h += doc.heightOfString(head, { width: w }) + 2;
    doc.font(F.text).fontSize(11);
    if (levelDesc) h += doc.heightOfString(levelDesc, { width: w }) + 4;
    h += 12 + 22;
    if (levelReason) h += 14 + 12 + doc.heightOfString(String(levelReason).trim(), { width: w, lineGap: 3 });
    h += pad;
    ensureSpace(h);
    const y0 = doc.y, x = CONTENT_LEFT + pad;
    doc.rect(CONTENT_LEFT, y0, CONTENT_WIDTH, h).fillColor(NAVY).fill();
    doc.font(F.label).fontSize(7.5).fillColor(ON_NAVY_LABEL).text("LEVEL OF DELEGATION", x, y0 + pad, { width: w, ...CAPS });
    doc.font(F.head).fontSize(20).fillColor("#FFFFFF").text(head, x, y0 + pad + 14, { width: w });
    if (levelDesc) doc.font(F.text).fontSize(11).fillColor(ON_NAVY).text(levelDesc, x, doc.y + 2, { width: w });
    const cy = doc.y + 12, gap = 4, cw = (w - gap * 9) / 10;
    for (let i = 1; i <= 10; i++) {
      const cx = x + (i - 1) * (cw + gap), on = i === n;
      doc.rect(cx, cy, cw, 22).fillColor(on ? tool.bright : NAVY_2).fill();
      doc.font(F.label).fontSize(9).fillColor(on ? NAVY : ON_NAVY).text(String(i), cx, cy + 6, { width: cw, align: "center", lineBreak: false });
    }
    let ty = cy + 22 + 14;
    if (levelReason) {
      doc.font(F.label).fontSize(7.5).fillColor(ON_NAVY_LABEL).text("WHY THIS LEVEL", x, ty, { width: w, ...CAPS });
      doc.font(F.text).fontSize(11).fillColor("#FFFFFF").text(String(levelReason).trim(), x, ty + 12, { width: w, lineGap: 3 });
    }
    doc.y = y0 + h + 14;
    doc.x = CONTENT_LEFT;
  }
  return { label, clampTitle, h2, h3, body, rule, levelMeter, ensureSpace };
}

// ── The cadence, on navy as in the tools ─────────────────────────
function drawCadenceCard(doc, H, cadence) {
  if (!cadence || !cadence.frequency) return;
  drawPanel(doc, H, {
    dark: true, label: "Check-ins", heading: cadence.frequency,
    text: [cadence.format, cadence.rationale].filter(Boolean).join("\n\n"),
  });
}

// ── Render the Delegate report ───────────────────────────────────
function renderDelegate(doc, data) {
  const H = makeHelpers(doc);
  const { form = {}, result = {} } = data;
  const manager = titleCase(result.managerName || form.managerName || "");
  const delegatee = titleCase(result.delegateeName || form.delegateeName || "");

  drawCover(doc, H, "Delegation guide", result.taskTitle || form.taskTitle || "Delegation guide",
    `Prepared for ${manager}${delegatee ? `. Delegating to ${delegatee}.` : ""}`);

  drawInputs(doc, H, [
    ["Task", form.taskTitle],
    ["Description", form.taskDescription],
    ["Outcomes", form.outcomes],
    ["Deadline", form.deadline],
    ["Complexity", form.complexity],
    ["Importance", form.importance],
    ["Their skill at this", form.skillLevel],
    ["Their confidence", form.confidenceLevel],
    ["Why this person", form.personalReason],
  ]);

  // Level meter
  const lvl = result.delegationLevel || "5";
  H.levelMeter(lvl, result.levelLabel || levelLabelFor(lvl), result.levelDesc || levelDescFor(lvl), result.levelReason);

  drawCadenceCard(doc, H, result.cadence);

  // Output one: the manager's advice
  H.ensureSpace(110);
  drawOutputHead(doc, H, PRIVATE, "Your coaching notes");
  H.body(result.delegationAdvice, { steps: true });

  // Output two: the briefing note, on its own page
  if (result.briefingNote) {
    newPage(doc, "share");
    drawOutputHead(doc, H, forName(delegatee), delegatee ? `Briefing note for ${delegatee}` : "Briefing note");
    H.body(result.briefingNote, { letter: true });
  }
}

// ── Shared pieces for the other four reports ─────────────────────
const todayLong = () => new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

const PRIVATE = "For you, private";
const forName = (name) => (name ? `For ${name}, ready to send` : "Ready to send");

// The cover: a band in the tool's colour with the document's kind, its title and who it is for.
function drawCover(doc, H, kind, title, preparedLine, note, reader = "private") {
  setReader(doc, reader);
  const tool = doc._tool, pad = 22, w = CONTENT_WIDTH - pad * 2, x = CONTENT_LEFT + pad;
  const t = H.clampTitle(title), size = t.length > 55 ? 20 : 25;
  const line = [preparedLine, todayLong()].filter(Boolean).join("  ");
  let h = pad + 17 + 12;
  doc.font(F.head).fontSize(size); h += doc.heightOfString(t, { width: w, characterSpacing: -0.3 }) + 8;
  doc.font(F.text).fontSize(11); h += doc.heightOfString(line, { width: w });
  if (note) h += 4 + doc.heightOfString(note, { width: w });
  h += pad;
  const y0 = 62;
  doc.rect(CONTENT_LEFT, y0, CONTENT_WIDTH, h).fillColor(tool.tool).fill();
  drawTag(doc, kind, x, y0 + pad, "#FFFFFF", tool.tool);
  doc.font(F.head).fontSize(size).fillColor("#FFFFFF").text(t, x, y0 + pad + 29, { width: w, characterSpacing: -0.3 });
  doc.font(F.text).fontSize(11).fillColor("#FFFFFF").text(line, x, doc.y + 8, { width: w });
  if (note) doc.text(note, x, doc.y + 4, { width: w });
  doc.y = y0 + h + 24;
  doc.x = CONTENT_LEFT;
}

// "What you told us": label above value, in the order given. Long answers take the
// full width; a run of short ones sits two to a row. The same layout as Delegate's.
// What the manager typed, as typed, except a line break in the middle of a sentence
// ("the data was" / "clear.") is joined. Lists and new sentences keep their breaks.
function asTyped(v) {
  return String(v).trim().replace(/([^.!?:;\n])[ \t]*\n(?=[a-z])/g, "$1 ");
}

function drawInputs(doc, H, inputs) {
  const colW = (CONTENT_WIDTH - 24) / 2;
  const given = inputs.filter(([, v]) => v !== undefined && v !== null && String(v).trim());
  if (!given.length) return;
  H.h2("What you told us");
  let i = 0;
  while (i < given.length) {
    const [k, v] = given[i];
    if (String(v).length > 40) {
      H.ensureSpace(36);
      doc.font(F.label).fontSize(7.5).fillColor(MUTED).text(k.toUpperCase(), CONTENT_LEFT, doc.y, { width: CONTENT_WIDTH, ...CAPS });
      doc.moveDown(0.15);
      doc.font(F.text).fontSize(11).fillColor(INK).text(asTyped(v), CONTENT_LEFT, doc.y, { width: CONTENT_WIDTH, lineGap: 2.5 });
      doc.moveDown(0.7);
      i += 1;
      continue;
    }
    const pair = [given[i]];
    if (given[i + 1] && String(given[i + 1][1]).length <= 40) pair.push(given[i + 1]);
    H.ensureSpace(38);
    const rowY = doc.y;
    let bottom = rowY;
    pair.forEach(([pk, pv], j) => {
      const x = CONTENT_LEFT + j * (colW + 24);
      doc.font(F.label).fontSize(7.5).fillColor(MUTED).text(pk.toUpperCase(), x, rowY, { width: colW, ...CAPS });
      doc.font(F.text).fontSize(11).fillColor(INK).text(String(pv).trim(), x, doc.y + 2, { width: colW });
      bottom = Math.max(bottom, doc.y);
    });
    doc.y = bottom + 10;
    i += pair.length;
  }
  doc.x = CONTENT_LEFT;
  doc.y += 10;
}

// An info panel: a label, a heading, paragraphs. Light ground, or navy for what the method says
// to the manager. A zone's status colour never reaches the page: the zone is named in words.
function drawPanel(doc, H, { dark = false, label: lab, heading, text }) {
  const pad = 18;
  const w = CONTENT_WIDTH - pad * 2;
  const paras = String(text || "").replace(/\r/g, "").split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  let h = pad;
  if (lab) h += 13;
  doc.font(F.head).fontSize(14);
  if (heading) h += doc.heightOfString(heading, { width: w }) + 5;
  doc.font(F.text).fontSize(11);
  paras.forEach(p => { h += doc.heightOfString(p, { width: w, lineGap: 3 }) + 6; });
  h += pad - 6;

  // Too tall for any page: set it unboxed rather than let the panel run off the page.
  if (h > PAGE_BOTTOM - 72) {
    if (lab) H.label(lab);
    if (heading) H.h3(heading);
    H.body(paras.join("\n\n"), { headings: false });
    return;
  }
  if (doc.y + h > PAGE_BOTTOM + 10) doc.addPage();
  const y0 = doc.y;
  doc.rect(CONTENT_LEFT, y0, CONTENT_WIDTH, h).fillColor(dark ? NAVY_2 : CANVAS).fill();
  let ty = y0 + pad;
  if (lab) {
    doc.font(F.label).fontSize(7.5).fillColor(dark ? ON_NAVY_LABEL : MUTED).text(String(lab).toUpperCase(), CONTENT_LEFT + pad, ty, { width: w, ...CAPS });
    ty += 13;
  }
  if (heading) {
    doc.font(F.head).fontSize(14).fillColor(dark ? "#FFFFFF" : INK).text(heading, CONTENT_LEFT + pad, ty, { width: w });
    ty = doc.y + 5;
  }
  paras.forEach(p => {
    doc.font(F.text).fontSize(11).fillColor(dark ? ON_NAVY : INK_2).text(p, CONTENT_LEFT + pad, ty, { width: w, lineGap: 3 });
    ty = doc.y + 6;
  });
  doc.y = y0 + h + 14;
  doc.x = CONTENT_LEFT;
}

// The opener for an output: who it is for as a solid tag, then its title.
function drawOutputHead(doc, H, lab, heading) {
  const y = doc.y + drawTag(doc, lab, CONTENT_LEFT, doc.y, doc._reader === "share" ? doc._tool.tool : NAVY);
  doc.font(F.head).fontSize(19).fillColor(INK).text(heading, CONTENT_LEFT, y + 10, { width: CONTENT_WIDTH, characterSpacing: -0.2 });
  doc.moveDown(0.5);
}

// ── Feedback helpers: parse the guide + cadence the same way the UI does ──
const FB_HEADINGS = [
  "Before the conversation",
  "Tone and approach",
  "How much direction to give",
  "What to listen for",
  "Suggested opening",
];
function parseGuide(content) {
  if (!content) return [];
  const isHeading = (s) => FB_HEADINGS.some(h => s.trim().toLowerCase() === h.toLowerCase());
  const blocks = String(content).split("===SECTION===").map(s => s.trim()).filter(Boolean);
  const sections = [];
  for (let i = 0; i < blocks.length; i++) {
    if (isHeading(blocks[i])) {
      const heading = FB_HEADINGS.find(h => h.toLowerCase() === blocks[i].toLowerCase());
      const next = blocks[i + 1];
      if (next && !isHeading(next)) { sections.push({ heading, body: next }); i++; }
      else sections.push({ heading, body: "" });
    } else {
      sections.push({ heading: "", body: blocks[i] });
    }
  }
  return sections;
}
function parseCadence(content) {
  if (!content) return { prose: "", pills: [] };
  const pills = [];
  const re = /\[([^\]]+)\]/g;
  let m;
  while ((m = re.exec(content)) !== null) pills.push(m[1]);
  const prose = String(content).replace(re, "").replace(/\s+/g, " ").trim();
  return { prose, pills };
}
const SLIDER_LABELS = ["Very low", "Low", "Medium", "High", "Very high"];
function sliderLabel(v) { return SLIDER_LABELS[Number(v) - 1] || String(v || ""); }

// The feedback cadence, on navy: the words, then its short facts as square chips.
function drawCadencePills(doc, cad) {
  const pad = 18, w = CONTENT_WIDTH - pad * 2, chipH = 18, gap = 6;
  // lay out the chips first so the panel height is exact
  doc.font(F.label).fontSize(7.5);
  const chips = [];
  let cx = 0, row = 0;
  cad.pills.forEach(raw => {
    const p = raw.toUpperCase();
    const cw = Math.min(w, doc.widthOfString(p, CAPS) + 16);
    if (cx > 0 && cx + cw > w) { cx = 0; row += 1; }
    chips.push({ p, x: cx, row, w: cw });
    cx += cw + gap;
  });
  const rows = chips.length ? row + 1 : 0;
  doc.font(F.text).fontSize(11);
  let h = pad + 14;
  if (cad.prose) h += doc.heightOfString(cad.prose, { width: w, lineGap: 3 }) + (rows ? 8 : 0);
  if (rows) h += rows * chipH + (rows - 1) * gap;
  h += pad;
  if (doc.y + h > PAGE_BOTTOM + 10) doc.addPage();
  const y0 = doc.y;
  doc.rect(CONTENT_LEFT, y0, CONTENT_WIDTH, h).fillColor(NAVY_2).fill();
  doc.font(F.label).fontSize(7.5).fillColor(ON_NAVY_LABEL).text("CHECK-INS", CONTENT_LEFT + pad, y0 + pad, { width: w, ...CAPS });
  let ty = y0 + pad + 14;
  if (cad.prose) {
    doc.font(F.text).fontSize(11).fillColor("#FFFFFF").text(cad.prose, CONTENT_LEFT + pad, ty, { width: w, lineGap: 3 });
    ty = doc.y + 8;
  }
  chips.forEach(c => {
    const x = CONTENT_LEFT + pad + c.x, y = ty + c.row * (chipH + gap);
    doc.rect(x, y, c.w, chipH).fillColor("#FFFFFF").fill();
    doc.font(F.label).fontSize(7.5).fillColor(NAVY).text(c.p, x + 8, y + 5, { lineBreak: false, ...CAPS });
  });
  doc.y = y0 + h + 14;
  doc.x = CONTENT_LEFT;
}

// The feedback is a letter: a salutation, paragraphs, an optional list of
// suggestions, a sign-off. Since 19 September there are no headings in it.
// The beats it is written in are the writer's scaffold and never reach the
// page. Asterisk lines are set as bullets.
function drawFeedbackBody(doc, H, text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  let para = [];
  let afterList = false;
  const flush = () => {
    if (!para.length) return;
    // a list closes with the same gap a paragraph does
    if (afterList) { doc.moveDown(0.4); afterList = false; }
    H.body(para.join("\n"), { letter: true, headings: false });
    para = [];
  };
  lines.forEach((raw) => {
    const line = raw.trim();
    if (!line) { flush(); return; }
    const m = line.match(/^[*\-•]\s+(.*)$/);
    if (m) {
      flush();
      H.ensureSpace(22);
      const y = doc.y;
      doc.rect(CONTENT_LEFT + 2, y + 5, 5, 5).fillColor(doc._tool.tool).fill();
      doc.font(F.text).fontSize(12).fillColor(INK)
        .text(m[1], CONTENT_LEFT + 18, y, { width: CONTENT_WIDTH - 18, lineGap: 4 });
      doc.moveDown(0.35);
      afterList = true;
      return;
    }
    para.push(line);
  });
  flush();
}

// ── Render the Feedback report ───────────────────────────────────
// Two readers, two documents. "recipient" is the clean copy the person gets:
// the feedback and nothing else. Anything else is the manager's pack: notes,
// cadence, the feedback, and the conversation guide.
function renderFeedback(doc, data) {
  const H = makeHelpers(doc);
  const { inputText = "", tone = "", skill, confidence, output = "", guide = "", cadence = "", managerName = "", recipientName = "", variant = "manager" } = data;
  const manager = titleCase(managerName);
  const recipient = titleCase(recipientName);
  const title = recipient ? `Feedback for ${recipient}` : "Development feedback";

  if (variant === "recipient") {
    drawCover(doc, H, "Development feedback", title, manager ? `From ${manager}.` : "", "", "share");
    drawFeedbackBody(doc, H, output);
    return;
  }

  drawCover(doc, H, "Manager's pack", title,
    manager ? `Prepared by ${manager}.` : "",
    "For you, not for sharing. Your notes, the cadence and the conversation guide are in here.");

  drawInputs(doc, H, [
    ["Your notes", inputText],
    ["Feedback style", tone],
    ["Their skill", sliderLabel(skill)],
    ["Their confidence", sliderLabel(confidence)],
  ]);

  const cad = parseCadence(cadence);
  if (cad.prose || cad.pills.length) drawCadencePills(doc, cad);

  // The feedback message, own page. The recipient's copy is the separate download.
  if (output) {
    newPage(doc, "share");
    drawOutputHead(doc, H, forName(recipient), title);
    drawFeedbackBody(doc, H, output);
  }

  // The conversation guide, own page (manager only), in sans
  const sections = parseGuide(guide);
  if (sections.length) {
    newPage(doc, "private");
    drawOutputHead(doc, H, PRIVATE, "How to have this conversation");
    sections.forEach(sec => {
      if (sec.heading) { doc.moveDown(0.2); H.h3(sec.heading); }
      if (sec.body) H.body(sec.body);
    });
  }
}

// ── Render the Meeting report (two-stage: prep always, close if present) ──
// Display names for the select values the app sends (as on screen).
const MEETING_TYPE_LABELS = { oneToOne: "1-1", team: "Team meeting", kickoff: "Project kick-off", problemsolving: "Problem-solving" };
const GROUP_EXPERIENCE_LABELS = { new: "New", developing: "Developing", experienced: "Experienced" };
const FREQUENCY_LABELS = { "one-off": "One-off", weekly: "Weekly", fortnightly: "Fortnightly", monthly: "Monthly" };
const shown = (map, v) => (v && map[v]) || v;

function renderMeeting(doc, data) {
  const H = makeHelpers(doc);
  const { prepForm = {}, prepResult = {}, closeResult = null } = data;
  const manager = titleCase(prepResult.managerName || prepForm.managerName || "");
  const type = shown(MEETING_TYPE_LABELS, prepResult.meetingType || prepForm.meetingType);
  const oneToOne = prepForm.meetingType === "oneToOne";
  const who = titleCase(prepForm.oneToOneWith || prepResult.oneToOneWith || "");

  drawCover(doc, H, "Meeting guide", prepResult.meetingTitle || prepForm.meetingTitle || "Meeting guide",
    `Prepared for ${manager}.${type ? ` ${type}.` : ""}`);

  drawInputs(doc, H, [
    ["Meeting", prepForm.meetingTitle],
    ["Type", shown(MEETING_TYPE_LABELS, prepForm.meetingType)],
    ["Desired outcome", prepForm.desiredOutcome],
    ["Attendees", prepForm.attendees],
    ["Duration", prepForm.duration],
    ["Group experience", shown(GROUP_EXPERIENCE_LABELS, prepForm.groupExperience)],
    ["Frequency", shown(FREQUENCY_LABELS, prepForm.frequency)],
  ]);

  if (prepResult.facilitatorNote) {
    drawPanel(doc, H, { dark: true, label: "Before you walk in", text: prepResult.facilitatorNote });
  }
  if (prepResult.facilitationMode) {
    drawPanel(doc, H, {
      label: "How to run it", heading: prepResult.facilitationMode.mode,
      text: [
        prepResult.facilitationMode.summary,
        prepResult.cadence && prepResult.cadence.recommendation ? `How often: ${prepResult.cadence.recommendation}` : "",
      ].filter(Boolean).join("\n\n"),
    });
  }

  // Each part has its own page and appears only if it was written: a meeting saved at its close,
  // with no guide prepared, has no agenda to print.
  const part = (reader, lab, heading, text) => {
    if (!text) return;
    newPage(doc, reader);
    drawOutputHead(doc, H, lab, heading);
    H.body(text, { letter: reader === "share" });
  };
  part("share", oneToOne ? forName(who) : "Send before the meeting", oneToOne ? "Agenda for the 1-1" : "Meeting agenda", prepResult.agenda);
  part("private", PRIVATE, "Facilitation guide", prepResult.guide);
  if (closeResult) {
    part("share", oneToOne ? forName(who) : "For everyone who came", "Actions summary", closeResult.actions);
    part("share", oneToOne ? forName(who) : "Send to the group", "Follow-up note", closeResult.followup);
    part("private", PRIVATE, "How the meeting ran", closeResult.review);
  }
}

// ── Render the Coach report ──────────────────────────────────────
function renderCoach(doc, data) {
  const H = makeHelpers(doc);
  const { form = {}, result = {} } = data;
  const manager = titleCase(result.managerName || form.managerName || "");
  const person = titleCase(result.personName || form.personName || "");

  drawCover(doc, H, "Coaching guide", result.coachingTopic || form.coachingTopic || "Coaching guide",
    `Prepared for ${manager}${person ? `. Coaching ${person}.` : ""}`);

  drawInputs(doc, H, [
    ["Topic", form.coachingTopic],
    ["Their role", form.personRole],
    ["Context", form.context],
    ["Coaching goal", form.coachingGoal],
    ["Their skill", form.skillLevel],
    ["Their confidence", form.confidenceLevel],
  ]);

  if (result.challengeZone) {
    drawPanel(doc, H, {
      label: "Coaching situation", heading: result.challengeZone.zone,
      text: [result.challengeZone.summary, result.challengeZone.managerGuidance].filter(Boolean).join("\n\n"),
    });
  }

  drawCadenceCard(doc, H, result.cadence);

  if (result.approach) {
    drawPanel(doc, H, { dark: true, label: "Hold this in mind", text: result.approach });
  }

  // The GROW conversation guide, manager only. It follows on when the page has room: the
  // approach is one sentence, and a page break after it left most of a page empty.
  doc.y += 6;
  H.ensureSpace(220);
  drawOutputHead(doc, H, PRIVATE, "Your conversation guide");
  H.body(result.guide);

  // The development summary (with intentional blanks), own page, set as the letter
  if (!result.summary) return;
  newPage(doc, "share");
  drawOutputHead(doc, H, person ? `For ${person}, after the session` : "To send after the session", person ? `Development summary for ${person}` : "Development summary");
  doc.font(F.text).fontSize(10).fillColor(MUTED)
    .text("Complete the bracketed fields after your conversation.", CONTENT_LEFT, doc.y, { width: CONTENT_WIDTH });
  doc.moveDown(0.9);
  H.body(result.summary, { letter: true });
}

// ── Render the Goal report ───────────────────────────────────────
function renderGoal(doc, data) {
  const H = makeHelpers(doc);
  const { form = {}, result = {} } = data;
  const manager = titleCase(result.managerName || form.managerName || "");
  const person = titleCase(result.personName || form.personName || "");

  drawCover(doc, H, "Goal-setting guide", result.goalTitle || form.goalTitle || "Goal-setting guide",
    `Prepared for ${manager}${person ? `. Goal for ${person}.` : ""}`);

  drawInputs(doc, H, [
    ["Goal", form.goalTitle],
    ["Description", form.goalDescription],
    ["Success criteria", form.successCriteria],
    ["Deadline", form.deadline],
    ["Timeframe", form.goalTimeframe],
    ["Stretch level", form.stretchLevel],
    ["Their skill", form.skillLevel],
    ["Their confidence", form.confidenceLevel],
  ]);

  // Goal type + coaching mode
  if (result.goalType || result.coachingMode) {
    drawPanel(doc, H, {
      label: "Recommended approach", heading: goalTypeLabel(result.goalType),
      text: result.coachingMode ? `Coaching mode: ${result.coachingMode}` : "",
    });
  }

  if (result.challengeZone) {
    drawPanel(doc, H, {
      label: "Challenge zone", heading: result.challengeZone.zone,
      text: [result.challengeZone.summary, result.challengeZone.managerGuidance].filter(Boolean).join("\n\n"),
    });
  }

  drawCadenceCard(doc, H, result.cadence);

  // Output one: advice, manager only, in sans
  H.ensureSpace(110);
  drawOutputHead(doc, H, PRIVATE, "Your coaching notes");
  H.body(result.advice, { steps: true });

  // Output two: the brief, own page, set as the letter
  if (result.brief) {
    newPage(doc, "share");
    drawOutputHead(doc, H, forName(person), person ? `Goal brief for ${person}` : "Goal brief");
    H.body(result.brief, { letter: true });
  }

  // Output three: the working template, own page, set as the letter
  if (result.goalTemplate) {
    newPage(doc, "share");
    drawOutputHead(doc, H, "To fill in together", "Goal template");
    H.body(result.goalTemplate, { letter: true });
  }
}
function goalTypeLabel(t) {
  const map = { SMART: "SMART Goal", Descriptive: "Descriptive Goal", NLP: "NLP Outcome" };
  return map[t] || t || "Goal";
}

// level lookups (mirror the app's LEVELS table)
const LEVELS = {
  1: ["Follow precisely", "Do exactly what I say"],
  2: ["Report back", "Look into this, I'll decide"],
  3: ["Decide together", "We'll assess the situation jointly"],
  4: ["Tell me what help you need", "Assess and we'll decide together"],
  5: ["Recommend a course of action", "Give me options, I'll approve"],
  6: ["Decide and wait", "Decide, tell me, wait for go-ahead"],
  7: ["Decide and act unless told no", "Proceed unless I intervene"],
  8: ["Act and report", "Do it, then tell me what happened"],
  9: ["Act independently", "Decide and act, no check-in needed"],
  10: ["Full ownership", "This is your area of responsibility"],
};
function levelLabelFor(l) { return (LEVELS[Number(l)] || ["",""])[0]; }
function levelDescFor(l) { return (LEVELS[Number(l)] || ["",""])[1]; }

// ── Stamp the frame on every page (one pass) ─────────────────────
const FLAME = "M13.5 2c.5 3-1.2 4.6-2.6 6.1C9.4 9.7 8 11.2 8 13.6 8 16.6 10.2 19 13 19c2.9 0 5-2.3 5-5.3 0-1.9-.8-3.3-1.7-4.4-.2 1.4-.9 2.4-2 2.9.4-3.4-.3-6.6-.8-8.2z";
function stamp(doc, tool) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const oldBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    // the reader's edge: the tool's colour for the team member, navy for the manager
    const share = doc._readers[i] === "share";
    doc.rect(0, 0, 595.28, 8).fillColor(share ? tool.tool : NAVY).fill();
    // header: the flame and the name, then the tool
    doc.circle(CONTENT_LEFT + 9, 33, 9).fillColor(BRAND).fill();
    doc.save().translate(CONTENT_LEFT + 2.6, 27.3).scale(0.5).path(FLAME).fillColor("#FFFFFF").fill().restore();
    doc.font(F.name).fontSize(11).fillColor(INK).text("MANAGEMENT ", CONTENT_LEFT + 24, 25.5, { lineBreak: false, continued: true })
      .fillColor(BRAND).text("IGNITION", { lineBreak: false });
    doc.font(F.name).fontSize(11).fillColor(tool.tool)
      .text(tool.name.toUpperCase(), CONTENT_LEFT, 25.5, { width: CONTENT_WIDTH, align: "right", lineBreak: false });
    // footer
    doc.moveTo(CONTENT_LEFT, 798).lineTo(CONTENT_RIGHT, 798).lineWidth(0.6).strokeColor(RULE).stroke();
    doc.font(F.text).fontSize(8.5).fillColor(MUTED)
      .text(share ? "management-ignition.com" : "Your private notes. Not for sharing.", CONTENT_LEFT, 807, { width: CONTENT_WIDTH, lineBreak: false });
    doc.text(`Page ${i - range.start + 1} of ${range.count}`, CONTENT_LEFT, 807, { width: CONTENT_WIDTH, align: "right", lineBreak: false });
    doc.page.margins.bottom = oldBottom;
  }
}

// ── A saved session, from the app's History ──────────────────────
// The app sends every tool's work as { form: inputs, result: outputs }. Feedback and Meeting are
// written for the shape their own pages send, so a saved one is put into that shape first.
// Without this their History PDFs came out with a cover and nothing else.
function fromSavedSession(tool, body) {
  const f = body.form, o = body.result;
  if (!f || !o) return body;
  if (tool === "feedback" && !body.output) {
    return { ...body, ...f, output: o.output, guide: o.guide, cadence: o.cadence };
  }
  if (tool === "meeting" && !body.prepForm) {
    const closed = o.actionsList || o.followUp || o.processReview;
    return {
      ...body, prepForm: f,
      prepResult: {
        meetingTitle: f.meetingTitle, managerName: f.managerName, meetingType: f.meetingType,
        facilitatorNote: o.facilitatorNote, facilitationMode: o.facilitationMode, cadence: o.meetingCadence,
        agenda: o.agenda, guide: o.facilitationGuide,
      },
      closeResult: closed ? { actions: o.actionsList, followup: o.followUp, review: o.processReview } : null,
    };
  }
  return body;
}

// ── Handler ──────────────────────────────────────────────────────
const RENDERERS = { delegate: renderDelegate, goal: renderGoal, coach: renderCoach, meeting: renderMeeting, feedback: renderFeedback };

module.exports = async (req, res) => {
  if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};
  const toolKey = body.tool || "delegate";
  body = fromSavedSession(toolKey, body);
  const tool = TOOLS[toolKey] || TOOLS.delegate;
  // An unknown key falls back to delegate, as before.
  const render = RENDERERS[toolKey] || renderDelegate;

  const docTitle =
    (body.result && (body.result.taskTitle || body.result.goalTitle || body.result.coachingTopic)) ||
    (body.prepResult && body.prepResult.meetingTitle) ||
    (body.form && (body.form.taskTitle || body.form.goalTitle || body.form.coachingTopic)) ||
    (body.prepForm && body.prepForm.meetingTitle) ||
    (toolKey === "feedback" ? (body.recipientName ? `Feedback for ${titleCase(body.recipientName)}` : "Development feedback") : "report");

  const doc = new PDFDocument({
    size: PAGE.size,
    margins: { top: 64, bottom: 56, left: 56, right: 56 },
    bufferPages: true,
    info: { Title: `${tool.name}: ${docTitle}`, Author: "Jim Harvey | The Message Business" },
  });
  registerFonts(doc);
  doc._tool = tool;
  doc._reader = "private";
  doc._readers = ["private"];
  doc.on("pageAdded", () => doc._readers.push(doc._reader));

  const safeTitle = String(docTitle).replace(/[^\w \-]/g, "").slice(0, 60).trim() || tool.name;
  const filename = `${tool.name} - ${safeTitle}.pdf`;
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  doc.pipe(res);

  try {
    // start body below the header furniture
    doc.y = 72;
    render(doc, body);
  } catch (e) {
    // Say so in the log and in the document; never hand over a silently empty file.
    console.error("generate-pdf: render failed:", e && e.stack || e);
    doc.font(F.text).fontSize(11).fillColor(INK)
      .text("This document could not be fully generated. Please copy your results from the tool.", CONTENT_LEFT, 120, { width: CONTENT_WIDTH });
  }

  stamp(doc, tool);
  doc.end();
};

// allow local sandbox testing without a server
module.exports._render = { renderDelegate, renderGoal, renderCoach, renderMeeting, renderFeedback, stamp, TOOLS, makeHelpers, drawCadenceCard };
