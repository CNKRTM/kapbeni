// P5-Testharness: echter Admin-Code (server.js) auf 127.0.0.1:13913, Anmeldung durch festen
// Testkontext ersetzt (Bearer p5-super → Test-Admin id 3, p5-muhasebe → Test-Muhasebe id 5).
// Ändert keine Konten; läuft nur während des Tests und wird danach gelöscht.
const fs = require('fs'), path = require('path');
let src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const a = src.indexOf('const adminAuth = async (req, res, next) => {');
const b = src.indexOf('\n};', a) + 3;
if (a < 0 || b < 3) throw new Error('adminAuth nicht gefunden');
src = src.slice(0, a) + `const adminAuth = async (req, res, next) => {
  const t = req.headers.authorization?.split(' ')[1];
  const id = t === 'p5-super' ? 3 : t === 'p5-muhasebe' ? 5 : null;
  if (!id) return res.status(401).json({ hata: 'Giriş gerekli' });
  req.admin = { id, email: 'p5-harness', kaynak: 'admin', sid: null }; req.oturum = { id: null };
  await Y.pruefen(req, res, next);
};` + src.slice(b);
src = src.replace("app.listen(PORT, () =>", "app.listen(13913, '127.0.0.1', () =>");
const Module = require('module');
const m = new Module(path.join(__dirname, 'server.js'), module);
m.filename = path.join(__dirname, 'server.js'); m.paths = Module._nodeModulePaths(__dirname);
m._compile(src, m.filename);
