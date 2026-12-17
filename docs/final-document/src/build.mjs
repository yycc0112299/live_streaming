// node build.mjs <outDir> → "Group 9 Final Report.docx" and "Group 9 Final Report.pdf" from content.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { title, byline, sections } from './content.mjs';
const require = createRequire(import.meta.url);
const d = require('docx');
const { chromium } = await import('file:///C:/g9/tools/pw/node_modules/playwright-core/index.mjs');
const out = process.argv[2];
const NAME = 'Group 9 Final Report';
const FONT = 'Arial'; const CJK = 'Microsoft JhengHei';
const ACCENT = '1F4E79'; const HEAD_FILL = 'DCE6F1'; const BORDER = 'B7C3D0';

// ---------- inline **bold** ----------
const parts = (text) => text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((s) => (s.startsWith('**') ? { bold: true, text: s.slice(2, -2) } : { text: s }));
const runs = (text, extra = {}) => parts(text).map((r) => new d.TextRun({ text: r.text, bold: r.bold || extra.bold, size: extra.size, color: extra.color, font: { ascii: FONT, hAnsi: FONT, eastAsia: CJK } }));
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const html = (text) => parts(text).map((r) => (r.bold ? `<b>${esc(r.text)}</b>` : esc(r.text))).join('').replace(/(https?:\/\/[^\s]+)/g, '<a href="$1">$1</a>');

// ---------- Word ----------
const PAGE_W = 11906; const MARGIN = 1134; const CONTENT_W = PAGE_W - 2 * MARGIN; // A4, 2 cm margins
const border = { style: d.BorderStyle.SINGLE, size: 4, color: BORDER };
const borders = { top: border, bottom: border, left: border, right: border };
let listRef = 0; const numberingConfigs = [{ reference: 'bullets', levels: [{ level: 0, format: d.LevelFormat.BULLET, text: '•', alignment: d.AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 260 } } } }] }];
function docxBlocks(block) {
  switch (block.type) {
    case 'p': return [new d.Paragraph({ children: runs(block.text), spacing: { after: 140, line: 288 } })];
    case 'h3': return [new d.Paragraph({ heading: d.HeadingLevel.HEADING_3, children: runs(block.text) })];
    case 'ul': return block.items.map((it) => new d.Paragraph({ numbering: { reference: 'bullets', level: 0 }, children: runs(it), spacing: { after: 70, line: 276 } }));
    case 'ol': {
      const ref = `ol${++listRef}`;
      numberingConfigs.push({ reference: ref, levels: [{ level: 0, format: d.LevelFormat.DECIMAL, text: '%1.', alignment: d.AlignmentType.LEFT, style: { paragraph: { indent: { left: 400, hanging: 300 } } } }] });
      return block.items.map((it) => new d.Paragraph({ numbering: { reference: ref, level: 0 }, children: runs(it), spacing: { after: 70, line: 276 } }));
    }
    case 'img': {
      const data = readFileSync(new URL(block.src, import.meta.url));
      const w = Math.round(640 * (block.scale || 1)); const h = Math.round(w * block.h / block.w);
      return [new d.Paragraph({ alignment: d.AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 60 }, children: [new d.ImageRun({ type: block.src.endsWith('.jpg') ? 'jpg' : 'png', data, transformation: { width: w, height: h }, altText: { title: block.caption.split(':')[0], description: block.caption, name: block.src } })] }),
        new d.Paragraph({ alignment: d.AlignmentType.CENTER, spacing: { after: 200 }, children: runs(block.caption, { size: 18, color: '555555' }) })];
    }
    case 'pair': { // two images side by side, each with its own caption (borderless two-column table)
      const none = { style: d.BorderStyle.NONE, size: 0, color: 'FFFFFF' };
      const nob = { top: none, bottom: none, left: none, right: none };
      const half = Math.floor(CONTENT_W / 2);
      const cell = (im) => { const w = Math.round(300 * (im.scale || 1)); const h = Math.round(w * im.h / im.w);
        return new d.TableCell({ width: { size: half, type: d.WidthType.DXA }, borders: nob, children: [
          new d.Paragraph({ alignment: d.AlignmentType.CENTER, spacing: { before: 120, after: 60 }, children: [new d.ImageRun({ type: im.src.endsWith('.jpg') ? 'jpg' : 'png', data: readFileSync(new URL(im.src, import.meta.url)), transformation: { width: w, height: h }, altText: { title: im.caption.split(':')[0], description: im.caption, name: im.src } })] }),
          new d.Paragraph({ alignment: d.AlignmentType.CENTER, spacing: { after: 160 }, children: runs(im.caption, { size: 18, color: '555555' }) })] }); };
      return [new d.Table({ width: { size: CONTENT_W, type: d.WidthType.DXA }, columnWidths: [half, CONTENT_W - half], borders: { ...nob, insideHorizontal: none, insideVertical: none },
        rows: [new d.TableRow({ cantSplit: true, children: block.images.map(cell) })] }), new d.Paragraph({ children: [], spacing: { after: 60 } })];
    }
    case 'table': {
      const total = block.widths.reduce((a, b) => a + b, 0);
      const cols = block.widths.map((w) => Math.floor(CONTENT_W * w / total)); cols[cols.length - 1] += CONTENT_W - cols.reduce((a, b) => a + b, 0);
      const cell = (text, i, head) => new d.TableCell({ width: { size: cols[i], type: d.WidthType.DXA }, borders, margins: { top: 60, bottom: 60, left: 90, right: 90 },
        shading: head ? { fill: HEAD_FILL, type: d.ShadingType.CLEAR, color: 'auto' } : undefined,
        children: [new d.Paragraph({ children: runs(text, { size: 18, bold: head }), spacing: { after: 0, line: 252 } })] });
      return [new d.Table({ width: { size: CONTENT_W, type: d.WidthType.DXA }, columnWidths: cols,
        rows: [new d.TableRow({ tableHeader: true, cantSplit: true, children: block.header.map((t, i) => cell(t, i, true)) }), ...block.rows.map((r) => new d.TableRow({ cantSplit: true, children: r.map((t, i) => cell(t, i, false)) }))] }),
        new d.Paragraph({ children: [], spacing: { after: 120 } })];
    }
    default: throw new Error(block.type);
  }
}
const children = [
  new d.Paragraph({ heading: d.HeadingLevel.TITLE, children: runs(title) }),
  new d.Paragraph({ children: runs(byline, { color: '555555' }), spacing: { after: 240 }, border: { bottom: { style: d.BorderStyle.SINGLE, size: 6, color: ACCENT, space: 6 } } }),
];
sections.forEach((s, i) => { children.push(new d.Paragraph({ heading: d.HeadingLevel.HEADING_1, children: runs(`${i + 1}. ${s.title}`) })); for (const b of s.body) children.push(...docxBlocks(b)); });
const doc = new d.Document({
  creator: 'Group 9', title: NAME, description: title,
  styles: {
    default: { document: { run: { font: { ascii: FONT, hAnsi: FONT, eastAsia: CJK }, size: 21 } } },
    paragraphStyles: [
      { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', run: { font: FONT, size: 40, bold: true, color: ACCENT }, paragraph: { spacing: { before: 0, after: 120 }, keepNext: true } },
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 30, bold: true, color: ACCENT }, paragraph: { spacing: { before: 360, after: 140 }, keepNext: true, outlineLevel: 0 } },
      { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 23, bold: true, color: '333333' }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true, outlineLevel: 2 } },
    ],
  },
  numbering: { config: numberingConfigs },
  sections: [{
    properties: { page: { size: { width: PAGE_W, height: 16838 }, margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN } } },
    footers: { default: new d.Footer({ children: [new d.Paragraph({ alignment: d.AlignmentType.CENTER, children: [new d.TextRun({ text: 'Group 9 Final Report · ', size: 16, color: '777777' }), new d.TextRun({ children: [d.PageNumber.CURRENT], size: 16, color: '777777' })] })] }) },
    children,
  }],
});
writeFileSync(`${out}/${NAME}.docx`, await d.Packer.toBuffer(doc));

// ---------- PDF (same content, HTML printed by Chrome) ----------
const img = (src) => `data:image/${src.endsWith('.jpg') ? 'jpeg' : 'png'};base64,${readFileSync(new URL(src, import.meta.url)).toString('base64')}`;
const htmlBlock = (b) => {
  switch (b.type) {
    case 'p': return `<p>${html(b.text)}</p>`;
    case 'h3': return `<h3>${html(b.text)}</h3>`;
    case 'ul': return `<ul${b.cols ? ' class="cols"' : ''}>${b.items.map((i) => `<li>${html(i)}</li>`).join('')}</ul>`;
    case 'ol': return `<ol>${b.items.map((i) => `<li>${html(i)}</li>`).join('')}</ol>`;
    case 'img': return `<figure><img style="width:${(b.scale || 1) * 100}%" src="${img(b.src)}" alt="${esc(b.caption)}"><figcaption>${esc(b.caption)}</figcaption></figure>`;
    case 'pair': return `<div class="pair">${b.images.map((im) => `<figure><img style="width:${(im.scale || 1) * 100}%" src="${img(im.src)}" alt="${esc(im.caption)}"><figcaption>${esc(im.caption)}</figcaption></figure>`).join('')}</div>`;
    case 'table': { const t = b.widths.reduce((a, c) => a + c, 0); return `<table><colgroup>${b.widths.map((w) => `<col style="width:${(100 * w / t).toFixed(1)}%">`).join('')}</colgroup><thead><tr>${b.header.map((h) => `<th>${html(h)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${html(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`; }
    default: throw new Error(b.type);
  }
};
const page = `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(NAME)}</title><style>
body{font-family:Arial,"Microsoft JhengHei",sans-serif;font-size:10.5pt;line-height:1.45;color:#1f1f1f;margin:0}
h1.title{font-size:20pt;color:#${ACCENT};margin:0 0 6pt}
.byline{color:#555;border-bottom:1.5pt solid #${ACCENT};padding-bottom:8pt;margin-bottom:12pt}
h2{font-size:15pt;color:#${ACCENT};margin:18pt 0 7pt;break-after:avoid}
h3{font-size:11.5pt;margin:10pt 0 4pt;color:#333;break-after:avoid}
p{margin:0 0 7pt}ul,ol{margin:0 0 8pt;padding-left:20pt}li{margin:0 0 3.5pt}
table{width:100%;border-collapse:collapse;margin:4pt 0 10pt;font-size:9pt;line-height:1.35}
th,td{border:0.75pt solid #${BORDER};padding:3pt 4.5pt;vertical-align:top;text-align:left}
th{background:#${HEAD_FILL}}tr{break-inside:avoid}thead{display:table-header-group}
figure{margin:6pt 0 12pt;text-align:center;break-inside:avoid}figure img{max-width:100%}figcaption{font-size:9pt;color:#555;margin-top:3pt}
.pair{display:flex;gap:14pt;align-items:flex-end;break-inside:avoid}.pair figure{flex:1 1 0;margin:6pt 0 10pt}
ul.cols{columns:2;column-gap:18pt}ul.cols li{break-inside:avoid}
a{color:#1f4e79;text-decoration:none;word-break:break-all}
</style><body><h1 class="title">${esc(title)}</h1><div class="byline">${esc(byline)}</div>
${sections.map((s, i) => `<h2>${i + 1}. ${esc(s.title)}</h2>${s.body.map(htmlBlock).join('\n')}`).join('\n')}
</body></html>`;
writeFileSync(`${out}/${NAME}.html`, page);
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const tab = await browser.newPage();
await tab.setContent(page, { waitUntil: 'load' });
await tab.pdf({ path: `${out}/${NAME}.pdf`, format: 'A4', margin: { top: '2cm', bottom: '2cm', left: '2cm', right: '2cm' }, displayHeaderFooter: true,
  headerTemplate: '<span></span>', footerTemplate: '<div style="font-size:8pt;color:#777;width:100%;text-align:center;font-family:Arial">Group 9 Final Report · <span class="pageNumber"></span> / <span class="totalPages"></span></div>' });
await browser.close();
console.log('built', NAME);
