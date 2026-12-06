// The Cut optimizer's PDF export, ported as it is from the design: the team's branded header (Karnivore title, Jura text, logo), one page per
// sheet with the layout drawn to scale and the cut order listed, or the bar plan. jsPDF draws it in the browser; nothing is uploaded.
import type { BarResult, NestResult } from "@team6220/cut-engine";

const COL = ["#c2410c", "#2563eb", "#059669", "#9333ea", "#ca8a04", "#db2777", "#0891b2", "#65a30d"];
export { COL };

type Doc = import("jspdf").jsPDF;

async function fontData(url: string): Promise<string> {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The logo as a PNG (a canvas draws the SVG), or null when it can't be drawn. */
function logoPng(): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = 512; c.height = 512;
        c.getContext("2d")!.drawImage(img, 0, 0, 512, 512);
        resolve(c.toDataURL("image/png"));
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = "/assets/shared/logos/6220PdfLogo.svg";
  });
}

async function newDoc(): Promise<{ doc: Doc; logo: string | null }> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const [karnivore, jura, logo] = await Promise.all([
    fontData("/assets/shared/fonts/pdf/Karnivore-Regular.ttf"),
    fontData("/assets/shared/fonts/pdf/Jura-Regular.ttf"),
    logoPng(),
  ]);
  doc.addFileToVFS("Karnivore-Regular.ttf", karnivore);
  doc.addFont("Karnivore-Regular.ttf", "Karnivore", "normal");
  doc.addFileToVFS("Jura-Regular.ttf", jura);
  doc.addFont("Jura-Regular.ttf", "Jura", "normal");
  return { doc, logo };
}

function header(doc: Doc, title: string, subtitle = "", logo: string | null = null): number {
  const w = doc.internal.pageSize.getWidth();
  doc.setDrawColor(255, 163, 0); doc.setLineWidth(2); doc.line(46, 14, 46, 65);
  doc.setFont("Jura", "normal"); doc.setFontSize(9); doc.setTextColor(78, 74, 91); doc.text("THE GOLDEN GRIFFINS  |  6220", 56, 22);
  doc.setFont("Karnivore", "normal"); doc.setFontSize(16); doc.setTextColor(0, 0, 0); doc.text(title.toUpperCase(), 56, 46);
  doc.setFont("Jura", "normal");
  if (subtitle) { doc.setFontSize(8); doc.setTextColor(78, 74, 91); doc.text(subtitle, 56, 63); }
  if (logo) doc.addImage(logo, "PNG", w - 92, 13, 46, 46);
  doc.setDrawColor(255, 163, 0); doc.setLineWidth(0.8); doc.line(46, 75, w - 46, 75);
  return 96;
}

function download(doc: Doc, filename: string): void {
  const url = URL.createObjectURL(doc.output("blob"));
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

const f3 = (v: number) => +(+v).toFixed(3);

export async function exportNestPdf(last: NestResult, unit: string, show: { ord: boolean; len: boolean; part: boolean }): Promise<void> {
  const { r, k } = last;
  const { doc, logo } = await newDoc();
  r.sheets.forEach((s, si) => {
    if (si) doc.addPage();
    header(doc, "2D Sheet Optimizer", `SHEET ${si + 1} OF ${r.sheets.length}  |  ${s.w} x ${s.h} ${unit}  |  ${s.placed.length} PARTS  |  KERF ${k} ${unit}`, logo);
    const sc = Math.min(500 / s.w, 540 / s.h), ox = 62, oy = 112, X = (x: number) => ox + x * sc, Y = (y: number) => oy + (s.h - y) * sc;
    doc.setFontSize(8); doc.setTextColor(100);
    doc.text(`${s.w} ${unit}`, X(s.w / 2) - doc.getTextWidth(`${s.w} ${unit}`) / 2, oy - 8);
    const hl = `${s.h} ${unit}`;
    doc.text(hl, ox - 8, Y(s.h / 2) + doc.getTextWidth(hl) / 2, { angle: 90 });
    doc.setDrawColor(90); doc.setLineWidth(1); doc.rect(X(0), Y(s.h), s.w * sc, s.h * sc);
    s.placed.forEach((pl) => {
      const P = pl.it.p, gs = P.groups || [{ polys: P.polys, pi: pl.it.pi }];
      doc.setDrawColor("#bbbbbb"); doc.setLineWidth(0.4); doc.setLineDashPattern([2, 2], 0); doc.rect(X(pl.x), Y(pl.y + pl.h), pl.w * sc, pl.h * sc); doc.setLineDashPattern([], 0);
      doc.setLineWidth(0.9);
      gs.forEach((G) => {
        doc.setDrawColor(COL[G.pi % 8]);
        G.polys.forEach((poly) => {
          for (let i = 0; i < poly.length - 1; i++) {
            const t = (q: number[]) => [X(pl.x + (pl.r ? P.h - q[1] : q[0])), Y(pl.y + (pl.r ? q[0] : q[1]))];
            const A = t(poly[i]), B = t(poly[i + 1]);
            doc.line(A[0], A[1], B[0], B[1]);
          }
        });
      });
      if (show.part && pl.w * sc > 40) { doc.setFontSize(7); doc.setTextColor(60); doc.text(`${f3(pl.w)}x${f3(pl.h)}`, X(pl.x + pl.w / 2) - 12, Y(pl.y + pl.h / 2)); }
    });
    s.cuts.forEach((c, ci) => {
      const h = c.o === "h", x1 = h ? c.x0 : c.pos - k / 2, x2 = h ? c.x0 + c.len : x1, y1 = h ? c.pos - k / 2 : c.y0, y2 = h ? y1 : c.y0 + c.len;
      doc.setDrawColor("#dc2626"); doc.setLineWidth(Math.max(0.8, k * sc)); doc.line(X(x1), Y(y1), X(x2), Y(y2));
      if (show.ord) {
        const bx = h ? X(x1) + 8 : X(x1), by = h ? Y(y1) : Y(y1) - 8;
        doc.setFillColor("#dc2626"); doc.circle(bx, by, 6, "F"); doc.setTextColor(255); doc.setFontSize(7);
        doc.text(String(ci + 1), bx - doc.getTextWidth(String(ci + 1)) / 2, by + 2.4);
      }
      if (show.len && c.len * sc > 30) {
        const t = String(f3(c.len));
        doc.setFontSize(8); doc.setTextColor("#b45309");
        if (h) doc.text(t, (X(x1) + X(x2)) / 2 - doc.getTextWidth(t) / 2, Y(y1) - 3);
        else doc.text(t, X(x1) + 4, (Y(y1) + Y(y2)) / 2 + 3);
      }
    });
    let y = oy + s.h * sc + 26;
    doc.setFont("Karnivore", "normal"); doc.setFontSize(9); doc.setTextColor(255, 163, 0);
    doc.text(`CUT ORDER  |  LENGTHS IN ${unit}`, 56, y); y += 14;
    doc.setFont("Jura", "normal"); doc.setFontSize(8); doc.setTextColor(51, 51, 63);
    s.cuts.forEach((c, ci) => {
      if (y > 760) { doc.addPage(); y = header(doc, "2D Sheet Optimizer", "CUT ORDER  |  CONTINUED", logo) + 12; doc.setFont("Jura", "normal"); doc.setFontSize(8); doc.setTextColor(51, 51, 63); }
      doc.text(`${ci + 1}. ${c.o === "h" ? "Horizontal" : "Vertical"} - ${f3(c.len)} ${unit}`, 56, y); y += 11;
    });
  });
  download(doc, "nest-layout.pdf");
}

export async function exportBarsPdf(R: BarResult, k: number, unit: string): Promise<void> {
  const { doc, logo } = await newDoc();
  const sx = 500 / R.maxLen;
  let y = header(doc, "1D Bar Optimizer", "CUT PLAN  |  STOCK USAGE AND PART PLACEMENT", logo) + 8;
  doc.setFont("Jura", "normal"); doc.setFontSize(9); doc.setTextColor(78, 74, 91);
  doc.text(`PARTS ${R.placed}/${R.nparts}   BARS ${R.bars.length}   WASTE ${R.waste}%   CUTS ${R.cuts}   KERF ${k} ${unit}`, 50, y); y += 22;
  R.bars.forEach((b, bi) => {
    if (y + 60 + b.items.length * 10 > 760) { doc.addPage(); y = header(doc, "1D Bar Optimizer", "CUT PLAN  |  CONTINUED", logo) + 12; }
    doc.setFont("Karnivore", "normal"); doc.setFontSize(10); doc.setTextColor(255, 163, 0); doc.text(`BAR ${bi + 1}  |  ${f3(b.len)} ${unit}`, 50, y); y += 6;
    b.segs.forEach((s) => {
      doc.setFillColor(s.type === "p" ? s.c! : s.type === "k" ? "#000000" : s.type === "reusable" ? "#69db7c" : "#e03131");
      doc.rect(50 + s.x * sx, y, Math.max(0.7, s.w * sx), 20, "F");
      if (s.type === "p" && s.w * sx > 34) {
        const t = String(f3(s.l!));
        doc.setFont("Jura", "normal"); doc.setFontSize(7); doc.setTextColor(0);
        doc.text(t, 50 + (s.x + s.w / 2) * sx - doc.getTextWidth(t) / 2, y + 13);
      }
    });
    y += 32; doc.setFont("Jura", "normal"); doc.setFontSize(8); doc.setTextColor(51, 51, 63);
    b.items.forEach((it, j) => { doc.text(`${it.cut ? "Cut " + (j + 1) : "Part " + (j + 1)}: ${it.n}  ->  ${f3(it.l)} ${unit}${it.cut ? "   (cut at " + f3(it.at) + ")" : "   (end of bar)"}`, 60, y); y += 10; });
    doc.text(`Leftover: ${b.kind === "none" ? "none" : b.kind + " " + f3(b.left) + " " + unit}`, 60, y); y += 18;
  });
  download(doc, "cut-plan-1d.pdf");
}
