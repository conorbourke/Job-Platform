import JSZip from "jszip";

/**
 * Fill a Word (.docx) application form in place.
 *
 * 1. mapFormXml() numbers every paragraph in the document body and records
 *    where it sits (table / row / cell, nested tables too), its text, whether
 *    it is empty, and how many "____" blanks it has. Text boxes and drawings
 *    are skipped. formMapText() turns that into a compact listing for the AI.
 * 2. The AI answers with FillOps that point at paragraph numbers.
 * 3. applyFills() writes the answers into those exact paragraphs, never
 *    deleting or reordering anything in the form, so the layout is preserved.
 *    Answers take the form's font/size; anything still needed from the
 *    candidate ("[TO FILL: …]") is highlighted yellow.
 */

export interface MappedPara {
  index: number;
  start: number; // offset in document.xml
  end: number; // exclusive
  selfClosing: boolean;
  text: string;
  cell: string | null; // e.g. "T3.R2.C1", nested: "T9.R0.C1>T10.R3.C0"
  merged: boolean; // inside a vertically-merged continuation cell
  span: number; // columns the cell spans (1 = normal)
  blanks: number; // count of ___ blanks
}

export type FillMode = "set" | "append" | "blank" | "replace" | "after" | "signature";

export interface FillOp {
  p: number;
  mode: FillMode;
  text: string;
  label: string;
  status: "filled" | "needs_input";
  blank?: number; // 1-based, for modes "blank" and "signature"
  find?: string; // for mode "replace"
}

export interface FillResult {
  xml: string;
  applied: number;
  warnings: string[];
  signatureUsed: boolean;
}

const TAG_RE =
  /<(\/?)(w:p|w:tbl|w:tr|w:tc|w:drawing|w:pict|w:object|mc:AlternateContent)(?=[\s>/])[^>]*?(\/?)>/g;
const SKIP_TAGS = new Set(["w:drawing", "w:pict", "w:object", "mc:AlternateContent"]);
const BLANK_RE = /_{3,}/g;

export function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

/** Ranges of drawings / text boxes inside a chunk of XML (ignored for text). */
function skipRanges(xml: string): [number, number][] {
  const out: [number, number][] = [];
  const re = /<(\/?)(w:drawing|w:pict|w:object|mc:AlternateContent)(?=[\s>/])[^>]*?(\/?)>/g;
  let depth = 0;
  let tag = "";
  let from = 0;
  for (const m of xml.matchAll(re)) {
    const [, close, name, self] = m;
    if (self) continue;
    if (depth === 0) {
      if (close) continue;
      depth = 1;
      tag = name;
      from = m.index!;
    } else if (name === tag) {
      depth += close ? -1 : 1;
      if (depth === 0) out.push([from, m.index! + m[0].length]);
    }
  }
  return out;
}

interface TextNode {
  start: number; // offset of the whole <w:t …>…</w:t> element in the paragraph xml
  end: number;
  text: string; // unescaped
}

/** The paragraph's own <w:t> nodes (not those inside drawings / text boxes). */
function textNodes(paraXml: string): TextNode[] {
  const skips = skipRanges(paraXml);
  const nodes: TextNode[] = [];
  for (const m of paraXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t(?:\s[^>]*)?\/>/g)) {
    const at = m.index!;
    if (skips.some(([a, b]) => at >= a && at < b)) continue;
    nodes.push({ start: at, end: at + m[0].length, text: unescapeXml(m[1] ?? "") });
  }
  return nodes;
}

function paraText(paraXml: string): string {
  return textNodes(paraXml)
    .map((n) => n.text)
    .join("");
}

/** Number every body paragraph and record where it sits. */
export function mapFormXml(xml: string): MappedPara[] {
  const bodyAt = xml.indexOf("<w:body");
  const paras: MappedPara[] = [];
  const tables: { t: number; r: number; c: number; merged: boolean; span: number }[] = [];
  const open: { start: number; cell: string | null; merged: boolean; span: number }[] = [];
  let tableCount = 0;
  let skipTag = "";
  let skipDepth = 0;

  TAG_RE.lastIndex = bodyAt < 0 ? 0 : bodyAt;
  for (let m = TAG_RE.exec(xml); m; m = TAG_RE.exec(xml)) {
    const [whole, close, name, self] = m;
    const at = m.index;

    if (skipDepth > 0) {
      if (name === skipTag && !self) skipDepth += close ? -1 : 1;
      continue;
    }
    if (SKIP_TAGS.has(name)) {
      if (!close && !self) {
        skipTag = name;
        skipDepth = 1;
      }
      continue;
    }

    const cell = () =>
      tables.length ? tables.map((s) => `T${s.t}.R${s.r}.C${s.c}`).join(">") : null;
    const merged = () => tables.some((s) => s.merged);
    const span = () => (tables.length ? tables[tables.length - 1].span : 1);

    switch (name) {
      case "w:tbl":
        if (close) tables.pop();
        else if (!self) tables.push({ t: ++tableCount, r: -1, c: -1, merged: false, span: 1 });
        break;
      case "w:tr":
        if (!close && !self && tables.length) {
          const top = tables[tables.length - 1];
          top.r++;
          top.c = -1;
        }
        break;
      case "w:tc":
        if (!close && !self && tables.length) {
          const top = tables[tables.length - 1];
          top.c++;
          // Look at this cell's properties (before its first paragraph).
          const rest = xml.slice(at + whole.length, at + whole.length + 2000);
          const props = rest.slice(0, Math.max(0, rest.search(/<w:p[\s>/]|<\/w:tc>/)));
          top.merged = /<w:vMerge(?![^>]*w:val="restart")[^>]*\/>/.test(props);
          top.span = Number(props.match(/<w:gridSpan w:val="(\d+)"/)?.[1] ?? 1);
        } else if (close && tables.length) {
          tables[tables.length - 1].merged = false;
        }
        break;
      case "w:p":
        if (self) {
          paras.push({
            index: paras.length,
            start: at,
            end: at + whole.length,
            selfClosing: true,
            text: "",
            cell: cell(),
            merged: merged(),
            span: span(),
            blanks: 0,
          });
        } else if (!close) {
          open.push({ start: at, cell: cell(), merged: merged(), span: span() });
        } else {
          const o = open.pop();
          if (!o) break;
          const end = at + whole.length;
          const text = paraText(xml.slice(o.start, end));
          paras.push({
            index: paras.length,
            start: o.start,
            end,
            selfClosing: false,
            text,
            cell: o.cell,
            merged: o.merged,
            span: o.span,
            blanks: (text.match(BLANK_RE) ?? []).length,
          });
        }
        break;
    }
  }
  // Paragraphs close in document order, but sort to be safe and renumber.
  paras.sort((a, b) => a.start - b.start);
  paras.forEach((p, i) => (p.index = i));
  return paras;
}

/** Compact listing of the form for the AI. */
export function formMapText(paras: MappedPara[], maxText = 400): string {
  return paras
    .map((p) => {
      const where = p.cell ? ` [${p.cell}]` : "";
      const flags = [
        p.merged ? "(merged cell, do not use)" : "",
        p.span > 1 ? `(spans ${p.span} cols)` : "",
        p.blanks ? `(${p.blanks} blank${p.blanks > 1 ? "s" : ""})` : "",
      ]
        .filter(Boolean)
        .join(" ");
      const t = p.text.trim();
      const text = t ? (t.length > maxText ? `${t.slice(0, maxText)}…` : t) : "∅";
      return `#${p.index}${where} ${text}${flags ? ` ${flags}` : ""}`;
    })
    .join("\n");
}

/* ------------------------------- writing ------------------------------- */

const STRIP_RPR = /<w:(b|bCs|i|iCs|u|caps|smallCaps|strike|dstrike|vanish|highlight|shd|em|outline|shadow|emboss|imprint)\b[^>]*\/>/g;

function cleanRpr(inner: string, highlight: boolean): string {
  const kept = inner.replace(STRIP_RPR, "").replace(/<w:rStyle\b[^>]*\/>/g, "");
  const hi = highlight ? '<w:highlight w:val="yellow"/>' : "";
  const body = kept + hi;
  return body.trim() ? `<w:rPr>${body}</w:rPr>` : "";
}

/** Run properties to give an answer: the paragraph's last run, else its mark. */
function answerRpr(paraXml: string, highlight: boolean): string {
  const skips = skipRanges(paraXml);
  let last: string | null = null;
  for (const m of paraXml.matchAll(/<w:r(?:\s[^>]*)?>\s*<w:rPr>([\s\S]*?)<\/w:rPr>/g)) {
    if (!skips.some(([a, b]) => m.index! >= a && m.index! < b)) last = m[1];
  }
  if (last === null) {
    const mark = paraXml.match(/<w:pPr>[\s\S]*?<w:rPr>([\s\S]*?)<\/w:rPr>[\s\S]*?<\/w:pPr>/);
    last = mark?.[1] ?? "";
  }
  return cleanRpr(last, highlight);
}

function runXml(text: string, rPr: string): string {
  const parts = text
    .split("\n")
    .map((line) => `<w:t xml:space="preserve">${escapeXml(line)}</w:t>`);
  return `<w:r>${rPr}${parts.join("<w:br/>")}</w:r>`;
}

/** Insert a run just before the paragraph's own closing tag. */
function appendRun(paraXml: string, run: string): string {
  const closeAt = paraXml.lastIndexOf("</w:p>");
  return paraXml.slice(0, closeAt) + run + paraXml.slice(closeAt);
}

/**
 * Replace the concatenated-text range [from, to) of a paragraph with `insert`,
 * across runs if needed, keeping each run's formatting.
 */
function replaceTextRange(paraXml: string, from: number, to: number, insert: string): string {
  const nodes = textNodes(paraXml);
  let pos = 0;
  const edits: { start: number; end: number; xml: string }[] = [];
  let inserted = false;
  for (const n of nodes) {
    const a = pos;
    const b = pos + n.text.length;
    pos = b;
    if (b <= from || a >= to) continue;
    const keepBefore = n.text.slice(0, Math.max(0, from - a));
    const keepAfter = n.text.slice(Math.max(0, Math.min(n.text.length, to - a)));
    const middle = inserted ? "" : insert;
    inserted = true;
    edits.push({
      start: n.start,
      end: n.end,
      xml: `<w:t xml:space="preserve">${escapeXml(keepBefore + middle + keepAfter)}</w:t>`,
    });
  }
  let out = paraXml;
  for (const e of edits.sort((x, y) => y.start - x.start)) {
    out = out.slice(0, e.start) + e.xml + out.slice(e.end);
  }
  return out;
}

function stripPprForNewPara(paraXml: string): string {
  const pPr = paraXml.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? "";
  return pPr.replace(/<w:numPr>[\s\S]*?<\/w:numPr>/, "").replace(/<w:pStyle\b[^>]*\/>/, "");
}

const SIG_MARK = "\u0001SIGNATURE\u0001";

/** Swap the signature marker for the image, splitting the run it sits in. */
function placeSignatureAtMark(paraXml: string, signatureRun: string): string {
  const at = paraXml.indexOf(SIG_MARK);
  if (at < 0) return paraXml;
  const runOpen = Math.max(paraXml.lastIndexOf("<w:r>", at), paraXml.lastIndexOf("<w:r ", at));
  const rPr = runOpen >= 0 ? paraXml.slice(runOpen).match(/^<w:r[^>]*>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)?/)?.[1] ?? "" : "";
  return (
    paraXml.slice(0, at) +
    `</w:t></w:r>${signatureRun}<w:r>${rPr}<w:t xml:space="preserve">` +
    paraXml.slice(at + SIG_MARK.length)
  );
}

/** Write the fills into document.xml. Never removes or reorders form content. */
export function applyFills(
  xml: string,
  paras: MappedPara[],
  fills: FillOp[],
  opts: { signatureRun?: string | null } = {}
): FillResult {
  const warnings: string[] = [];
  let signatureUsed = false;
  const byPara = new Map<number, FillOp[]>();
  for (const raw of fills) {
    const f = { ...raw };
    if (f.mode === "signature" && !opts.signatureRun) {
      warnings.push(`"${f.label}": no signature image uploaded (Settings → Signature), so it's marked to fill.`);
      f.text = "[TO FILL: signature]";
      f.status = "needs_input";
      f.mode = paras[f.p]?.blanks && (f.blank ?? 1) <= paras[f.p].blanks ? "blank" : "append";
    }
    const p = paras[f.p];
    const text = (String(f.text ?? "") || (f.mode === "signature" ? "Signature" : ""))
      .replace(/\r/g, "")
      .replace(/\s*—\s*/g, ", ");
    if (!p || !text.trim()) {
      if (!p) warnings.push(`Skipped "${f.label}": it pointed at a part of the form that doesn't exist.`);
      continue;
    }
    if (p.merged && f.mode !== "blank" && f.mode !== "replace") {
      warnings.push(`Skipped "${f.label}": it pointed at a merged cell.`);
      continue;
    }
    const list = byPara.get(f.p) ?? [];
    list.push({ ...f, text });
    byPara.set(f.p, list);
  }

  const edits: { start: number; end: number; xml: string }[] = [];
  let applied = 0;

  for (const [index, ops] of byPara) {
    const p = paras[index];
    let px = xml.slice(p.start, p.end);
    if (p.selfClosing) px = px.replace(/\/>$/, "></w:p>");
    const after: string[] = [];

    // Blanks and replacements first (they work on the original text), highest
    // position first so earlier positions stay valid.
    const inline: { from: number; to: number; text: string; label: string }[] = [];
    const text = paraText(px);
    const blanks = [...text.matchAll(BLANK_RE)].map((m) => [m.index!, m.index! + m[0].length]);
    // Space the answer from neighbouring text, without doubling existing spaces.
    const padded = (from: number, to: number, value: string) =>
      `${from > 0 && !/\s/.test(text[from - 1]) ? " " : ""}${value}${to < text.length && !/\s/.test(text[to]) ? " " : ""}`;
    for (const op of ops) {
      if (op.mode === "blank") {
        const b = blanks[(op.blank ?? 1) - 1];
        if (b) inline.push({ from: b[0], to: b[1], text: padded(b[0], b[1], op.text.replace(/\n/g, " ")), label: op.label });
        else {
          warnings.push(`"${op.label}": blank not found, added at the end of the line instead.`);
          op.mode = "append";
        }
      } else if (op.mode === "signature") {
        const b = op.blank ? blanks[op.blank - 1] : undefined;
        if (b) {
          inline.push({ from: b[0], to: b[1], text: padded(b[0], b[1], SIG_MARK), label: op.label });
          op.blank = -1; // placed inline
        }
      } else if (op.mode === "replace") {
        const find = (op.find ?? "").trim();
        const at = find ? text.indexOf(find) : -1;
        if (at >= 0) inline.push({ from: at, to: at + find.length, text: op.text.replace(/\n/g, " "), label: op.label });
        else {
          warnings.push(`"${op.label}": "${find}" not found, added at the end of the line instead.`);
          op.mode = "append";
        }
      }
    }
    const overlaps = (x: { from: number; to: number }, y: { from: number; to: number }) =>
      x.from < y.to && y.from < x.to;
    inline
      .sort((a, b) => b.from - a.from)
      .filter((e, i, all) => !all.slice(0, i).some((o) => overlaps(o, e)))
      .forEach((e) => {
        px = replaceTextRange(px, e.from, e.to, e.text);
        applied++;
      });
    if (opts.signatureRun && px.includes(SIG_MARK)) {
      px = placeSignatureAtMark(px, opts.signatureRun);
      signatureUsed = true;
    }

    for (const op of ops) {
      const needs = op.status === "needs_input";
      if (op.mode === "set" || op.mode === "append") {
        const hasText = paraText(px).trim().length > 0;
        const sep = hasText ? " " : "";
        px = appendRun(px, runXml(sep + op.text, answerRpr(px, needs)));
        applied++;
      } else if (op.mode === "after") {
        after.push(`<w:p>${stripPprForNewPara(px)}${runXml(op.text, answerRpr(px, needs))}</w:p>`);
        applied++;
      } else if (op.mode === "signature" && op.blank !== -1 && opts.signatureRun) {
        const hasText = paraText(px).trim().length > 0;
        px = appendRun(px, (hasText ? runXml(" ", "") : "") + opts.signatureRun);
        signatureUsed = true;
        applied++;
      }
    }

    edits.push({ start: p.start, end: p.end, xml: px + after.join("") });
  }

  let out = xml;
  for (const e of edits.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, e.start) + e.xml + out.slice(e.end);
  }
  return { xml: out, applied, warnings, signatureUsed };
}

/* ------------------------------ docx level ------------------------------ */

export async function readFormDocx(bytes: Uint8Array): Promise<{ zip: JSZip; xml: string }> {
  const zip = await JSZip.loadAsync(bytes);
  const file = zip.file("word/document.xml");
  if (!file) throw new Error("That isn't a valid Word (.docx) file.");
  return { zip, xml: await file.async("string") };
}

export async function writeFormDocx(zip: JSZip, xml: string): Promise<Uint8Array> {
  zip.file("word/document.xml", xml);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/* ------------------------------- signature ------------------------------- */

const SIGNATURE_REL_ID = "rIdFormFillSignature";
const EMU_PER_CM = 360000;

/** Pixel size of a PNG or JPEG (null if it isn't one). */
export function imageSize(bytes: Uint8Array): { width: number; height: number; ext: "png" | "jpeg" } | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: dv.getUint32(16), height: dv.getUint32(20), ext: "png" };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8], ext: "jpeg" };
      }
      i += 2 + len;
    }
  }
  return null;
}

/** An inline picture run showing the signature, about 1.3 cm tall. */
export function signatureRunXml(width: number, height: number): string {
  let cy = Math.round(1.3 * EMU_PER_CM);
  let cx = Math.round((cy * width) / Math.max(1, height));
  const maxCx = 6 * EMU_PER_CM;
  if (cx > maxCx) {
    cy = Math.round((cy * maxCx) / cx);
    cx = maxCx;
  }
  return (
    `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="90901" name="Signature"/>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="90901" name="signature"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${SIGNATURE_REL_ID}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  );
}

/** Add the signature image to the package (media file, relationship, content type). */
export async function addSignatureToDocx(zip: JSZip, bytes: Uint8Array, ext: "png" | "jpeg"): Promise<void> {
  const fileExt = ext === "png" ? "png" : "jpeg";
  zip.file(`word/media/form-fill-signature.${fileExt}`, bytes);

  const relsPath = "word/_rels/document.xml.rels";
  let rels =
    (await zip.file(relsPath)?.async("string")) ??
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  if (!rels.includes(`Id="${SIGNATURE_REL_ID}"`)) {
    rels = rels.replace(
      "</Relationships>",
      `<Relationship Id="${SIGNATURE_REL_ID}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/form-fill-signature.${fileExt}"/></Relationships>`
    );
    zip.file(relsPath, rels);
  }

  const ctPath = "[Content_Types].xml";
  let ct = (await zip.file(ctPath)?.async("string")) ?? "";
  if (ct && !new RegExp(`Extension="${fileExt}"`, "i").test(ct)) {
    ct = ct.replace("</Types>", `<Default Extension="${fileExt}" ContentType="image/${ext}"/></Types>`);
    zip.file(ctPath, ct);
  }
}
