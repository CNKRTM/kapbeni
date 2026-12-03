// Client für die lokale PDF-Engine (Dienst kapbeni-pdf, 127.0.0.1:3920). Auch vom Admin genutzt.
// Token und Adresse aus /etc/kapbeni.env: PDF_ENGINE_TOKEN, PDF_ENGINE_URL. Das HTML muss vollständig
// eingebettet sein (Bilder/Schriften als data:-URI): die Engine lädt nichts aus dem Netz und führt kein JS aus.
const ADRES = () => (process.env.PDF_ENGINE_URL || 'http://127.0.0.1:3920').replace(/\/$/, '');
const basliklar = () => {
  const t = process.env.PDF_ENGINE_TOKEN;
  if (!t) { const e = new Error('PDF motoru yapılandırılmamış (PDF_ENGINE_TOKEN yok)'); e.status = 503; throw e; }
  return { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' };
};
async function hataAt(r, wo) {
  const d = await r.json().catch(() => ({}));
  const e = new Error(`PDF motoru ${wo}: ${r.status} ${d.error || ''}`.trim()); e.status = r.status >= 500 ? 502 : r.status; throw e;
}

/** HTML-Text für Vorlagen sicher machen. */
const kac = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Ein Dokument → Buffer (application/pdf). opts: format, width/height, landscape, margin, scale */
async function htmlPdf(html, opts = {}, { zaman = 120000 } = {}) {
  const r = await fetch(ADRES() + '/v1/pdf', { method: 'POST', headers: basliklar(), body: JSON.stringify({ ...opts, html }), signal: AbortSignal.timeout(zaman) });
  if (!r.ok) await hataAt(r, 'pdf');
  return Buffer.from(await r.arrayBuffer());
}

/** Serie starten → jobId. items: [{ html, ...opts }], merge (Standard true) */
async function seriBaslat(items, { merge = true } = {}) {
  const r = await fetch(ADRES() + '/v1/pdf/batch', { method: 'POST', headers: basliklar(), body: JSON.stringify({ items, merge }), signal: AbortSignal.timeout(30000) });
  if (r.status !== 202) await hataAt(r, 'batch');
  return (await r.json()).jobId;
}
async function isDurum(id) {
  const r = await fetch(`${ADRES()}/v1/jobs/${encodeURIComponent(id)}`, { headers: basliklar(), signal: AbortSignal.timeout(10000) });
  if (!r.ok) await hataAt(r, 'job');
  return r.json();
}
async function isDosya(id) {
  const r = await fetch(`${ADRES()}/v1/jobs/${encodeURIComponent(id)}/file`, { headers: basliklar(), signal: AbortSignal.timeout(120000) });
  if (!r.ok) await hataAt(r, 'job-file');
  return Buffer.from(await r.arrayBuffer());
}
/** Serie rendern, warten, zusammengeführtes PDF zurück. */
async function seriPdf(items, { merge = true, azamiMs = 300000 } = {}) {
  const id = await seriBaslat(items, { merge });
  const son = Date.now() + azamiMs;
  for (;;) {
    const d = await isDurum(id);
    if (d.status === 'ready') return isDosya(id);
    if (d.status === 'error') { const e = new Error('PDF motoru: seri başarısız'); e.status = 502; throw e; }
    if (Date.now() > son) { const e = new Error('PDF motoru: zaman aşımı'); e.status = 504; throw e; }
    await new Promise((ok) => setTimeout(ok, 700));
  }
}
async function saglik() {
  try { const r = await fetch(ADRES() + '/health', { signal: AbortSignal.timeout(3000) }); return r.ok ? await r.json() : { ok: false }; }
  catch { return { ok: false }; }
}

module.exports = { htmlPdf, seriBaslat, isDurum, isDosya, seriPdf, saglik, kac };
