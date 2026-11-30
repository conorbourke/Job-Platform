import { describe, expect, it } from "vitest";
import { applyFills, formMapText, imageSize, mapFormXml, signatureRunXml, type FillOp } from "./docx-fill";
import { docxPdfHtml, pageMarginsMm } from "./docx-pdf";
import { completedFileName, isValidFormId, sanitiseFills } from "./form-fill";

// A tiny made-up form: a label/answer table, a merged cell, a YES/NO cell,
// a text box (must be ignored) and a declaration line with two blanks.
const DOC = `<?xml version="1.0"?><w:document xmlns:w="w"><w:body>
<w:p><w:r><w:t>Application form</w:t></w:r><w:r><w:drawing><w:txbxContent><w:p><w:r><w:t>LOGO TEXT</w:t></w:r></w:p></w:txbxContent></w:drawing></w:r></w:p>
<w:tbl><w:tblPr/>
 <w:tr><w:tc><w:tcPr/><w:p><w:pPr><w:rPr><w:b /></w:rPr></w:pPr><w:r><w:rPr><w:b /><w:sz w:val="18"/></w:rPr><w:t>Surname:</w:t></w:r></w:p></w:tc>
       <w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:pPr></w:p></w:tc></w:tr>
 <w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>
       <w:tc><w:p><w:r><w:t>YES</w:t></w:r><w:r><w:t>/NO</w:t></w:r></w:p></w:tc></w:tr>
</w:tbl>
<w:p><w:r><w:t>PRINT NAME_______ Date:_____</w:t></w:r></w:p>
<w:p/>
<w:sectPr/></w:body></w:document>`;

describe("mapFormXml", () => {
  const paras = mapFormXml(DOC);

  it("numbers body paragraphs and skips text boxes", () => {
    expect(paras.map((p) => p.text)).toEqual([
      "Application form",
      "Surname:",
      "",
      "",
      "YES/NO",
      "PRINT NAME_______ Date:_____",
      "",
    ]);
    expect(formMapText(paras)).not.toContain("LOGO TEXT");
  });

  it("records table position, spans, merged cells and blanks", () => {
    expect(paras[1].cell).toBe("T1.R0.C0");
    expect(paras[2].cell).toBe("T1.R0.C1");
    expect(paras[2].span).toBe(2);
    expect(paras[3].merged).toBe(true);
    expect(paras[4].cell).toBe("T1.R1.C1");
    expect(paras[5].blanks).toBe(2);
    const map = formMapText(paras);
    expect(map).toContain("#2 [T1.R0.C1] ∅ (spans 2 cols)");
    expect(map).toContain("#3 [T1.R1.C0] ∅ (merged cell, do not use)");
    expect(map).toContain("(2 blanks)");
  });
});

describe("applyFills", () => {
  const paras = mapFormXml(DOC);
  const fill = (f: Partial<FillOp> & Pick<FillOp, "p" | "mode" | "text">): FillOp => ({
    label: "x",
    status: "filled",
    ...f,
  });

  it("writes answers in place without touching the form's text", () => {
    const { xml, warnings } = applyFills(DOC, paras, [
      fill({ p: 2, mode: "set", text: "Doe" }),
      fill({ p: 4, mode: "replace", find: "YES/NO", text: "NO" }),
      fill({ p: 5, mode: "blank", blank: 1, text: "Jane Doe" }),
      fill({ p: 5, mode: "blank", blank: 2, text: "01/12/2026" }),
      fill({ p: 1, mode: "after", text: "Line 1\nLine 2" }),
    ]);
    expect(warnings).toEqual([]);
    const after = mapFormXml(xml).map((p) => p.text);
    expect(after).toContain("Surname:");
    expect(after).toContain("Line 1Line 2");
    expect(after).toContain("Doe");
    expect(after).toContain("NO");
    expect(after).toContain("PRINT NAME Jane Doe Date: 01/12/2026");
    expect(xml).toContain("LOGO TEXT"); // text box untouched
    expect(xml).toContain('<w:t xml:space="preserve">Line 1</w:t><w:br/><w:t xml:space="preserve">Line 2</w:t>');
  });

  it("keeps the font size but not the label's bold, and highlights what's missing", () => {
    const { xml } = applyFills(DOC, paras, [
      fill({ p: 1, mode: "append", text: "[TO FILL: surname]", status: "needs_input" }),
    ]);
    expect(xml).toContain(
      '<w:t>Surname:</w:t></w:r><w:r><w:rPr><w:sz w:val="18"/><w:highlight w:val="yellow"/></w:rPr><w:t xml:space="preserve"> [TO FILL: surname]</w:t></w:r>'
    );
  });

  it("fills an empty self-closing paragraph", () => {
    const { xml } = applyFills(DOC, paras, [fill({ p: 6, mode: "set", text: "Extra info" })]);
    expect(mapFormXml(xml)[6].text).toBe("Extra info");
  });

  it("refuses merged cells and unknown targets, and swaps em dashes", () => {
    const { xml, warnings, applied } = applyFills(DOC, paras, [
      fill({ p: 3, mode: "set", text: "nope", label: "Merged" }),
      fill({ p: 99, mode: "set", text: "nope", label: "Ghost" }),
      fill({ p: 2, mode: "set", text: "A — B" }),
    ]);
    expect(applied).toBe(1);
    expect(warnings).toHaveLength(2);
    expect(xml).not.toContain("nope");
    expect(xml).toContain("A, B");
  });

  it("falls back to appending when a blank or choice isn't there", () => {
    const { xml, warnings } = applyFills(DOC, paras, [
      fill({ p: 4, mode: "replace", find: "MAYBE", text: "YES", label: "Choice" }),
    ]);
    expect(warnings[0]).toMatch(/not found/);
    expect(mapFormXml(xml)[4].text).toBe("YES/NO YES");
  });
});

describe("form-fill helpers", () => {
  it("sanitises AI fills", () => {
    const out = sanitiseFills([
      { p: 2, mode: "set", text: "ok", label: "Name", status: "filled" },
      { p: "x", mode: "set", text: "bad p" },
      { p: 3, mode: "explode", text: "bad mode" },
      { p: 4, mode: "set", text: "  " },
      { p: 5, mode: "append", text: "[TO FILL: Eircode]" },
      { p: 6, mode: "blank", text: "Jane" },
    ]);
    expect(out.map((f) => f.p)).toEqual([2, 5, 6]);
    expect(out[1].status).toBe("needs_input");
    expect(out[1].label).toBe("Field #5");
    expect(out[2].blank).toBe(1);
    expect(sanitiseFills("nope")).toEqual([]);
  });

  it("validates ids and names downloads", () => {
    expect(isValidFormId("2026-11-30T14-05-09-123Z-abc123")).toBe(true);
    expect(isValidFormId("../etc")).toBe(false);
    expect(completedFileName("Application Form - Marine Officer.docx", 2, true)).toBe(
      "Application Form - Marine Officer - completed.docx"
    );
    expect(completedFileName("form.docx", 1, false)).toBe("form - completed v1.docx");
  });
});

describe("signature", () => {
  const SIGDOC = `<w:document xmlns:w="w"><w:body>
<w:p><w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:t>Signed: ________ Date: ______</w:t></w:r></w:p>
<w:p><w:r><w:t>Applicant signature:</w:t></w:r></w:p>
</w:body></w:document>`;
  const paras = mapFormXml(SIGDOC);
  const sig = signatureRunXml(400, 100);

  it("sizes the image about 1.3cm tall and keeps the aspect ratio", () => {
    expect(sig).toContain('cy="468000"');
    expect(sig).toContain('cx="1872000"');
    expect(sig).toContain('r:embed="rIdFormFillSignature"');
  });

  it("puts the signature on a blank, splitting the run and keeping the rest of the line", () => {
    const { xml, signatureUsed } = applyFills(SIGDOC, paras, [
      { p: 0, mode: "signature", blank: 1, text: "Signature", label: "Signed", status: "filled" },
      { p: 0, mode: "blank", blank: 2, text: "01/12/2026", label: "Date", status: "filled" },
    ], { signatureRun: sig });
    expect(signatureUsed).toBe(true);
    expect(xml).toMatch(/Signed: <\/w:t><\/w:r><w:r><w:drawing>/);
    expect(xml).toContain('</w:drawing></w:r><w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:t xml:space="preserve"> Date: 01/12/2026</w:t>');
    expect(xml).not.toContain("\u0001");
  });

  it("appends after a label, or marks it to fill when there's no signature", () => {
    const withSig = applyFills(SIGDOC, paras, [
      { p: 1, mode: "signature", text: "Signature", label: "Signature", status: "filled" },
    ], { signatureRun: sig });
    expect(withSig.xml).toMatch(/Applicant signature:<\/w:t><\/w:r><w:r><w:t xml:space="preserve"> <\/w:t><\/w:r><w:r><w:drawing>/);

    const without = applyFills(SIGDOC, paras, [
      { p: 1, mode: "signature", text: "Signature", label: "Signature", status: "filled" },
    ]);
    expect(without.signatureUsed).toBe(false);
    expect(without.warnings[0]).toMatch(/no signature image/);
    expect(mapFormXml(without.xml)[1].text).toBe("Applicant signature: [TO FILL: signature]");
  });

  it("reads PNG and JPEG sizes", () => {
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47]);
    new DataView(png.buffer).setUint32(16, 640);
    new DataView(png.buffer).setUint32(20, 200);
    expect(imageSize(png)).toEqual({ width: 640, height: 200, ext: "png" });
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x64, 0x01, 0x2c, 0, 0, 0]);
    expect(imageSize(jpg)).toEqual({ width: 300, height: 100, ext: "jpeg" });
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe("docx → pdf page", () => {
  it("reads page margins and builds the render page", () => {
    expect(pageMarginsMm('<w:pgMar w:top="720" w:right="1440" w:bottom="720" w:left="1440" w:header="709"/>')).toEqual({
      top: 12.7,
      right: 25.4,
      bottom: 12.7,
      left: 25.4,
    });
    expect(pageMarginsMm("")).toEqual({ top: 20, right: 20, bottom: 20, left: 20 });
    const html = docxPdfHtml("QUJD", 184.6);
    expect(html).toContain("jszip@3.10.1");
    expect(html).toContain("docx-preview@0.3.7");
    expect(html).toContain('atob("QUJD")');
    expect(html).toContain("#c{width:184.6mm");
    expect(html).toContain('id="done"');
  });
});
