// 把 report/report.html 打印成 PDF：node tools/pdf.mjs <out.pdf>
import { launch } from './cdp.mjs';
import { writeFileSync } from 'node:fs';
const out = process.argv[2];
const page = await launch({ width: 1240, height: 1754 });
try {
  await page.send('Page.navigate', { url: 'file:///C:/Users/pc/muyu-meadow/report/report.html' });
  for (let i = 0; i < 100; i++) {
    await page.wait(200);
    try { if (await page.evalJs('document.readyState === "complete" && document.fonts.status === "loaded" && [...document.images].every(i => i.complete)')) break; } catch (e) {}
  }
  await page.wait(500);
  const r = await page.send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="width:100%;font:8px Figtree,sans-serif;color:#8a8698;padding:0 16mm;display:flex;justify-content:space-between"><span>Merit Meadow — Progress Report</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>', marginBottom: 0.7 });
  writeFileSync(out, Buffer.from(r.data, 'base64'));
  console.log('wrote', out);
} finally {
  await page.close();
}
