// Kap Beni PDF-Engine: kleiner HTTP-Dienst, nur 127.0.0.1, Bearer-Token, kein Framework.
//   GET  /health              → { ok, chromium, version, aktiv }        (ohne Token)
//   POST /v1/pdf              { html, format?, width?, height?, landscape?, margin?, waitUntil?, scale? } → application/pdf
//   POST /v1/pdf/batch        { items:[{ html, …Optionen }], merge?: true } → 202 { jobId }
//   GET  /v1/jobs/:id         → { status, progress, total, error? }
//   GET  /v1/jobs/:id/file    → application/pdf
// Token: Datei PDF_ENGINE_TOKEN_DATEI (von systemd aus /etc/kapbeni.env herausgezogen) oder Variable PDF_ENGINE_TOKEN.
import http from 'http';
import { timingSafeEqual, createHash } from 'crypto';
import { readFileSync, writeFileSync, createReadStream } from 'fs';
import { join } from 'path';
import { PDFDocument } from 'pdf-lib';
import { htmlZuPdf, htmlZuPdfSerie, optionenPruefen, chromiumPfad } from './engine.js';
import { neuerJob, job, setze, jobDir, anzahl } from './jobs.js';

const VERSION = '1.0.0';
const PORT = Number(process.env.PORT || 3920);
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BODY = 25 * 1024 * 1024;
const MAX_PARALLEL = Math.max(1, Number(process.env.MAX_PARALLEL || 2));
const MAX_ITEMS = 500;

function tokenLesen(): string {
  const datei = process.env.PDF_ENGINE_TOKEN_DATEI;
  if (datei) { try { const m = readFileSync(datei, 'utf8').match(/^(?:PDF_ENGINE_TOKEN=)?["']?([^"'\s]+)/m); if (m) return m[1]; } catch { /* unten */ } }
  return process.env.PDF_ENGINE_TOKEN || '';
}
const TOKEN = tokenLesen();
if (TOKEN.length < 32) { console.error('PDF_ENGINE_TOKEN fehlt oder zu kurz'); process.exit(1); }
if (!['127.0.0.1', '::1', 'localhost'].includes(HOST)) { console.error('HOST muss lokal sein'); process.exit(1); }
const TOKEN_HASH = createHash('sha256').update(TOKEN).digest();
const tokenOk = (h?: string) => { const t = (h || '').replace(/^Bearer /, ''); return timingSafeEqual(createHash('sha256').update(t).digest(), TOKEN_HASH); };

// Semaphor: höchstens MAX_PARALLEL Chromium-Instanzen gleichzeitig
let aktiv = 0; const warte: (() => void)[] = [];
async function slot<T>(f: () => Promise<T>): Promise<T> {
  while (aktiv >= MAX_PARALLEL) await new Promise<void>((r) => warte.push(r));
  aktiv++; try { return await f(); } finally { aktiv--; warte.shift()?.(); }
}

function body(req: http.IncomingMessage): Promise<any> {
  return new Promise((ok, err) => {
    let n = 0; const teile: Buffer[] = [];
    req.on('data', (c: Buffer) => { n += c.length; if (n > MAX_BODY) { err(Object.assign(new Error('zu groß'), { code: 413 })); req.destroy(); } else teile.push(c); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(teile).toString('utf8') || '{}')); } catch { err(Object.assign(new Error('kein JSON'), { code: 400 })); } });
    req.on('error', err);
  });
}
const json = (res: http.ServerResponse, code: number, d: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(d)); };

async function zusammenfuegen(teile: Buffer[]) {
  const ziel = await PDFDocument.create();
  for (const t of teile) { const d = await PDFDocument.load(t); (await ziel.copyPages(d, d.getPageIndices())).forEach((p) => ziel.addPage(p)); }
  return Buffer.from(await ziel.save());
}
const seiten = async (b: Buffer) => { try { return (await PDFDocument.load(b)).getPageCount(); } catch { return -1; } };

http.createServer(async (req, res) => {
  const t0 = Date.now();
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname === '/health') return json(res, 200, { ok: !!chromiumPfad(), chromium: chromiumPfad(), version: VERSION, aktiv, jobs: anzahl() });
    if (!tokenOk(req.headers.authorization)) return json(res, 401, { error: 'unauthorized' });

    if (req.method === 'POST' && url.pathname === '/v1/pdf') {
      const b = await body(req);
      if (typeof b.html !== 'string' || !b.html) return json(res, 400, { error: 'html fehlt' });
      const pdf = await slot(() => htmlZuPdf(b.html, optionenPruefen(b)));
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': pdf.length });
      res.end(pdf);
      console.log(`[pdf] ${pdf.length} B, ${await seiten(pdf)} Seiten, ${Date.now() - t0} ms`);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/pdf/batch') {
      const b = await body(req);
      const items = Array.isArray(b.items) ? b.items.filter((i: any) => typeof i?.html === 'string' && i.html) : [];
      if (!items.length) return json(res, 400, { error: 'items leer' });
      if (items.length > MAX_ITEMS) return json(res, 400, { error: `höchstens ${MAX_ITEMS} Dokumente` });
      const id = neuerJob(items.length);
      json(res, 202, { jobId: id });
      slot(() => htmlZuPdfSerie(items.map((i: any) => ({ html: i.html, opts: optionenPruefen(i) })), (n) => setze(id, { progress: n })))
        .then(async (teile) => {
          const datei = join(jobDir(), `${id}.pdf`);
          const pdf = b.merge === false && teile.length === 1 ? teile[0] : await zusammenfuegen(teile);
          writeFileSync(datei, pdf, { mode: 0o600 });
          setze(id, { status: 'ready', file: datei, contentType: 'application/pdf' });
          console.log(`[batch] ${id} ${teile.length} Dokumente → ${pdf.length} B, ${await seiten(pdf)} Seiten, ${Date.now() - t0} ms`);
        })
        .catch((e) => { setze(id, { status: 'error', error: 'pdf_failed' }); console.error('[batch] Fehler', id, e?.message || e); });
      return;
    }

    const m = url.pathname.match(/^\/v1\/jobs\/([0-9a-f-]{36})(\/file)?$/);
    if (req.method === 'GET' && m) {
      const j = job(m[1]); if (!j) return json(res, 404, { error: 'unbekannt' });
      if (!m[2]) return json(res, 200, { status: j.status, progress: j.progress, total: j.total, error: j.error });
      if (j.status !== 'ready' || !j.file) return json(res, 409, { error: 'nicht fertig' });
      res.writeHead(200, { 'Content-Type': j.contentType || 'application/octet-stream' });
      return void createReadStream(j.file).pipe(res);
    }
    json(res, 404, { error: 'not_found' });
  } catch (e: any) {
    console.error('[pdf] Fehler', e?.message || e);
    if (!res.headersSent) json(res, e?.code === 413 ? 413 : e?.code === 400 ? 400 : 500, { error: e?.code ? e.message : 'pdf_failed' });
  }
}).listen(PORT, HOST, () => console.log(`kapbeni-pdf ${VERSION} auf http://${HOST}:${PORT}, Chromium ${chromiumPfad() || 'FEHLT'}`));
