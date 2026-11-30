import { renderHtmlToPdf, type PdfMargin } from "../pdf/render";

/**
 * Turn a completed .docx into a PDF that keeps the form's layout.
 *
 * The Word file is drawn in Cloudflare's headless browser by docx-preview
 * (tables, borders, fonts, highlights, images), shrunk slightly if a table is
 * wider than the page, then printed to A4 with the document's own margins.
 * If that fails for any reason, a simpler text rendering is used instead.
 */

// Pinned versions loaded inside the rendering browser.
export const JSZIP_URL = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
export const DOCX_PREVIEW_URL = "https://cdn.jsdelivr.net/npm/docx-preview@0.3.7/dist/docx-preview.min.js";

const A4_WIDTH_MM = 210;

/** The document's page margins in mm (from its first section), sensibly clamped. */
export function pageMarginsMm(documentXml: string): { top: number; right: number; bottom: number; left: number } {
  const tag = documentXml.match(/<w:pgMar\b[^>]*\/>/)?.[0] ?? "";
  const twips = (name: string, fallback: number) => {
    const v = Number(tag.match(new RegExp(`w:${name}="(-?\\d+)"`))?.[1]);
    const mm = Number.isFinite(v) && tag ? (Math.abs(v) / 1440) * 25.4 : fallback;
    return Math.min(30, Math.max(5, Math.round(mm * 10) / 10));
  };
  return { top: twips("top", 20), right: twips("right", 20), bottom: twips("bottom", 20), left: twips("left", 20) };
}

/** HTML page that renders the .docx and marks itself ready with #done. */
export function docxPdfHtml(
  base64Docx: string,
  contentWidthMm: number,
  scripts: { jszip: string; docxPreview: string } = { jszip: JSZIP_URL, docxPreview: DOCX_PREVIEW_URL }
): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#fff}
#c{width:${contentWidthMm}mm;overflow:visible}
.docx-wrapper{background:#fff!important;padding:0!important;display:block!important}
section.docx{overflow:visible!important;padding:0!important;width:auto!important;min-height:0!important;box-shadow:none!important;margin:0!important}
section.docx + section.docx{break-before:page}
</style>
<script src="${scripts.jszip}"></script>
<script src="${scripts.docxPreview}"></script>
</head><body><div id="c"></div><script>
(async () => {
  const bytes = Uint8Array.from(atob("${base64Docx}"), (ch) => ch.charCodeAt(0));
  const c = document.getElementById("c");
  await docx.renderAsync(bytes, c, null, {
    inWrapper: false, ignoreLastRenderedPageBreak: true, breakPages: true,
    renderHeaders: true, renderFooters: false, useBase64URL: true
  });
  const left = c.getBoundingClientRect().left;
  const need = Math.max(c.clientWidth, ...[...c.querySelectorAll("*")].map((e) => e.getBoundingClientRect().right - left));
  if (need > c.clientWidth + 1) c.style.zoom = (c.clientWidth / need * 0.98).toFixed(4);
  document.body.insertAdjacentHTML("beforeend", '<i id="done"></i>');
})();
</script></body></html>`;
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

/** Simple fallback: Word → HTML (mammoth) → PDF. Loses some layout, never fails silently. */
async function fallbackPdf(docxBytes: Uint8Array, margin: PdfMargin): Promise<Uint8Array> {
  const mammoth = await import("mammoth");
  const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(docxBytes) });
  return renderHtmlToPdf(
    `<!doctype html><html><head><meta charset="utf-8"><style>
      body{font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;line-height:1.4}
      table{border-collapse:collapse;width:100%} td,th{border:1px solid #777;padding:4pt;vertical-align:top}
    </style></head><body>${value}</body></html>`,
    { margin }
  );
}

export async function docxToPdf(
  docxBytes: Uint8Array,
  documentXml: string
): Promise<{ pdf: Uint8Array; exactLayout: boolean }> {
  const m = pageMarginsMm(documentXml);
  const margin: PdfMargin = { top: `${m.top}mm`, right: `${m.right}mm`, bottom: `${m.bottom}mm`, left: `${m.left}mm` };
  try {
    const html = docxPdfHtml(toBase64(docxBytes), A4_WIDTH_MM - m.left - m.right);
    return { pdf: await renderHtmlToPdf(html, { margin, waitForSelector: "#done" }), exactLayout: true };
  } catch {
    return { pdf: await fallbackPdf(docxBytes, margin), exactLayout: false };
  }
}
