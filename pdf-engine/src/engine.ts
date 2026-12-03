// HTML → PDF mit puppeteer-core und dem System-Chromium (kein mitgeliefertes Chromium).
// Ein Browser pro Aufruf bzw. pro Serie, Dokumente einer Serie nacheinander (Speicher begrenzt).
// Kein Netz beim Rendern: alles außer data:/about:blank wird abgewiesen (SSRF-Sperre), JavaScript aus.
import puppeteer, { type Browser } from 'puppeteer-core';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'fs';
import { homedir, tmpdir } from 'os';
import { join } from 'path';

export type PdfOpts = {
  format?: 'A4' | 'A5' | 'A3' | 'Letter' | 'Legal'; width?: string; height?: string;
  landscape?: boolean; margin?: { top?: string; right?: string; bottom?: string; left?: string };
  waitUntil?: 'load' | 'domcontentloaded'; scale?: number;
};

const KANDIDATEN = [process.env.CHROMIUM_PATH, '/snap/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/chromium',
  '/usr/bin/google-chrome-stable'].filter(Boolean) as string[];
const ZEITLIMIT = 300_000;
const FORMATE = new Set(['A4', 'A5', 'A3', 'Letter', 'Legal']);
const MASS = /^\d{1,4}(\.\d{1,2})?(mm|cm|in|px)$/;

export const chromiumPfad = () => KANDIDATEN.find((p) => existsSync(p)) || null;

/** Profilordner: Snap-Chromium darf nur unter ~/snap/chromium/… schreiben, daher dort (überschreibbar). */
function profilBasis(): string {
  const kand = [process.env.PDF_PROFIL_DIR, join(homedir(), 'snap', 'chromium', 'common', 'kapbeni-pdf'), process.env.TMPDIR, tmpdir(), '/tmp'];
  for (const p of kand) {
    if (!p) continue;
    try { mkdirSync(p, { recursive: true }); if (existsSync(p)) return p; } catch { /* nächster Kandidat */ }
  }
  throw new Error('Kein beschreibbarer Profilordner');
}

async function starte(): Promise<{ b: Browser; dir: string }> {
  const exe = chromiumPfad();
  if (!exe) throw new Error('Kein Chromium gefunden (CHROMIUM_PATH setzen)');
  const dir = mkdtempSync(join(profilBasis(), 'p-'));
  try {
    const b = await puppeteer.launch({ executablePath: exe, headless: true, userDataDir: dir, timeout: 60_000,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-first-run',
        '--disable-extensions', '--disable-background-networking', '--disable-sync', '--metrics-recording-only', '--mute-audio'] });
    return { b, dir };
  } catch (e) { rmSync(dir, { recursive: true, force: true }); throw e; }
}

/** Optionen nur aus einer Positivliste übernehmen (Body kommt von außen). */
export function optionenPruefen(o: any): PdfOpts {
  const r: PdfOpts = {};
  if (o?.width && o?.height && MASS.test(String(o.width)) && MASS.test(String(o.height))) { r.width = String(o.width); r.height = String(o.height); }
  else r.format = FORMATE.has(o?.format) ? o.format : 'A4';
  r.landscape = o?.landscape === true;
  if (o?.margin && typeof o.margin === 'object') {
    r.margin = {};
    for (const k of ['top', 'right', 'bottom', 'left'] as const) if (MASS.test(String(o.margin[k] ?? ''))) r.margin[k] = String(o.margin[k]);
  }
  r.waitUntil = o?.waitUntil === 'domcontentloaded' ? 'domcontentloaded' : 'load';
  const s = Number(o?.scale); r.scale = s >= 0.1 && s <= 2 ? s : 1;
  return r;
}

async function render(b: Browser, html: string, o: PdfOpts): Promise<Buffer> {
  const p = await b.newPage();
  try {
    await p.setJavaScriptEnabled(false);
    await p.setRequestInterception(true);
    p.on('request', (r) => { const u = r.url(); (u.startsWith('data:') || u === 'about:blank') ? r.continue() : r.abort('blockedbyclient'); });
    await p.setContent(html, { waitUntil: o.waitUntil || 'load', timeout: ZEITLIMIT });
    const groesse = o.width && o.height ? { width: o.width, height: o.height } : { format: o.format || 'A4' };
    const pdf = Buffer.from(await p.pdf({ ...groesse, landscape: !!o.landscape, printBackground: true, preferCSSPageSize: !o.width,
      scale: o.scale ?? 1, margin: o.margin || { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' }, timeout: ZEITLIMIT }));
    if (!pdf.length) throw new Error('leeres PDF');
    return pdf;
  } finally { await p.close().catch(() => {}); }
}

export async function htmlZuPdf(html: string, o: PdfOpts = {}): Promise<Buffer> {
  const { b, dir } = await starte();
  try { return await render(b, html, o); }
  finally { await b.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); }
}

export async function htmlZuPdfSerie(items: { html: string; opts: PdfOpts }[], fort?: (n: number, t: number) => void): Promise<Buffer[]> {
  const { b, dir } = await starte();
  try {
    const out: Buffer[] = [];
    for (const it of items) { out.push(await render(b, it.html, it.opts)); fort?.(out.length, items.length); }
    return out;
  } finally { await b.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); }
}
