// Job-Store für Serien: sofort jobId zurück, Arbeit läuft im Prozess weiter, Ergebnis als Datei.
// Zustand nur im Speicher (ein Prozess, systemd); TTL 1 h, Aufräumen beim Start jedes neuen Jobs.
import { randomUUID } from 'crypto';
import { mkdirSync, existsSync, readdirSync, statSync, rmSync } from 'fs';
import { join } from 'path';

export type Job = { status: 'processing' | 'ready' | 'error'; progress: number; total: number;
  file?: string; contentType?: string; error?: string; createdAt: number };

const DIR = process.env.JOB_DIR || '/var/lib/kapbeni-pdf/jobs';
const TTL = 60 * 60 * 1000;
const store = new Map<string, Job>();

export function jobDir() { if (!existsSync(DIR)) mkdirSync(DIR, { recursive: true, mode: 0o700 }); return DIR; }
export function neuerJob(total: number) { aufraeumen(); const id = randomUUID(); store.set(id, { status: 'processing', progress: 0, total, createdAt: Date.now() }); return id; }
export const job = (id: string) => store.get(id);
export function setze(id: string, p: Partial<Job>) { const j = store.get(id); if (j) store.set(id, { ...j, ...p }); }
export const anzahl = () => store.size;

function aufraeumen() {
  const jetzt = Date.now();
  for (const [id, j] of store) if (jetzt - j.createdAt > TTL) { if (j.file) rmSync(j.file, { force: true }); store.delete(id); }
  for (const f of readdirSync(jobDir())) { const p = join(DIR, f); try { if (jetzt - statSync(p).mtimeMs > TTL) rmSync(p, { force: true }); } catch { /* weg */ } }
}
