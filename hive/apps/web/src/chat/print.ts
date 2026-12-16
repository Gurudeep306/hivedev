// Print to PDF through the browser's own print dialog: no PDF library, works offline.
// ---------- print (PDF) ----------
const PRINT_CSS = `@page{margin:18mm}body{font:12pt/1.55 Georgia,'Iowan Old Style',serif;color:#111;max-width:720px;margin:0 auto}h1,h2,h3{font-family:system-ui,sans-serif;line-height:1.2}h1{font-size:24pt}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4px 8px}pre{white-space:pre-wrap;background:#f4f4f4;padding:8px;border-radius:4px}.s{page-break-after:always;aspect-ratio:16/9;border:1px solid #ddd;border-radius:6px;padding:28px 36px;margin:0 0 12px;font-family:system-ui,sans-serif;display:flex;flex-direction:column;justify-content:center}.s h2{font-size:22pt;margin:0 0 10px}.s.t h2{font-size:30pt}`;
export function printHtml(title: string, body: string, slides = false) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.append(f);
  const d = f.contentDocument!;
  d.open(); d.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/</g, '')}</title><style>${PRINT_CSS}${slides ? '@page{size:landscape;margin:10mm}body{max-width:none}' : ''}</style></head><body>${body}</body></html>`); d.close();
  setTimeout(() => { f.contentWindow?.focus(); f.contentWindow?.print(); setTimeout(() => f.remove(), 1000); }, 250);
}

