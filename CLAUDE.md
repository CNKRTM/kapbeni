# KapBeni — Projekt- und Arbeitsstand

Diese Datei ist das Gedächtnis des Projekts. **Sie wird bei jedem Auftrag gepflegt, nicht nur
einmal angelegt.** Nach jedem Feature und jedem Fix kommt ein Eintrag dazu — ergänzen, niemals
überschreiben. Wer hier liest, soll ohne Rückfragen weiterarbeiten können.

---

## 1. Architektur

Marktplatz-SPA (React 18 + TypeScript + Vite), gebaut als statisches Bundle, ausgeliefert von
nginx. Backend: drei Node-Dienste unter PM2 plus Postgres, Redis und Meilisearch.

| Dienst | Port | Pfad | PM2-Name |
|---|---|---|---|
| Frontend (Build) | — | `/opt/kapbeni/Kapbeni_Prod/src/dist` | — |
| API | 3001 | `/opt/kapbeni/api` | `kapbeni-api` |
| Express-Admin | 3002 | `/opt/kapbeni/admin` | `kapbeni-admin` |
| KYC (FastAPI) | 8001 | `/opt/kapbeni/kyc` | `kapbeni-kyc` |
| Medya Motoru (seit v1.28) | 3901 (nur 127.0.0.1) | `/opt/kapbeni/api/src/medyaMotoru.js` | `kapbeni-media` |
| Sammel-Upload (seit v1.139) | 3903 (nur 127.0.0.1) | `/opt/kapbeni/api/src/aktarimMotoru.js` | `kapbeni-aktarim` |
| Postgres | 5432 (nur localhost) | DB `sattigitti_db` | — |
| Redis | 6379 (nur localhost) | — | — |
| Meilisearch | 7700 (nur localhost) | `/opt/meilisearch` | — |

**Server** (seit 03.12.2026): Staging läuft auf der Proxmox-VM **102 „kapbeni.com“** (Holland, Tailscale
`100.96.249.76`, `ssh root@100.96.249.76`). Öffentlich nur über **Cloudflare Tunnel** `kapbeni` (Zone kapbeni.com,
Free); nginx dort nur auf Port 80, TLS endet bei Cloudflare, kein Certbot, keine offenen Ports. Die alte Hyper-V-VM
`192.168.50.100` ist Rückfallebene (Dienste gestoppt). Einzelheiten in der Chronik „2026-12-03 — Umzug/Umschaltung“.
Die Vhost-Liste unten beschreibt noch den alten Server; auf der neuen VM gibt es nur `kapbeni.com` (:80, inkl. :3003 lokal).

**nginx-Vhosts** (`/etc/nginx/sites-available/`):
- `kapbeni.com` — öffentlich (443), proxyt `/api/` → 3001 und `/kapbeniadmin/` → 3002
  (Admin unter `/kapbeniadmin/admin`, seit v1.7.1; `/admin` → 404)
- `kapbeni-prod` — Port 3003, gleicher `root` wie kapbeni.com (Test/LAN)
- `kapbeni-live-ref` — Port 3004, **temporär**, liefert den Live-Stand vom 22.07. aus
  (`/opt/_vergleich/live-20260722`) für 1:1-Vergleiche
- `00-catchall` — weist unbekannte Hosts ab (444)

**Wichtige Pfade**
```
/opt/kapbeni/CLAUDE.md              diese Datei — Projektgedächtnis
/opt/kapbeni/Kapbeni_Prod/src/      Frontend-Quelle (src/) + Build (dist/)
/opt/kapbeni/api/src/routes/        API-Endpunkte
/opt/kapbeni/admin/server.js        Express-Admin (eigene Identitätsebene!)
/etc/kapbeni.env                    Secrets (JWT_SECRET, DATABASE_URL, …)
/var/www/kapbeni/uploads/           Upload-Verzeichnis
/opt/_archiv/kapbeni-freeze-*       Vollsicherungen (kapbeni-freeze.sh)
```

**Bauen und ausrollen**
```bash
cd /opt/kapbeni && ./deploy.sh patch "Kurzbeschreibung"   # der übliche Weg
```
Erhöht `VERSION`, schreibt den CHANGELOG-Eintrag, prüft Typen, baut, lädt die Dienste neu,
committet, taggt und pusht. Siehe `DEPLOY.md`. Nur bauen, ohne Version und Commit:
```bash
cd /opt/kapbeni/Kapbeni_Prod/src && npx tsc --noEmit && npm run build   # → dist/
pm2 reload kapbeni-api --update-env                                      # nach API-Änderungen
```
Immer absolute `/opt/kapbeni`-Pfade verwenden. `dist/` wird von **drei** Vhosts ausgeliefert,
ein Build geht also sofort auf kapbeni.com live.

**Versionierung** — `/opt/kapbeni/VERSION` ist die **einzige** Quelle. Von dort liest
`Kapbeni_Prod/src/vite.config.ts` beim Bauen (Fußzeile der Website) und `admin/server.js`
beim Start (Fußzeile der Admin-Seitenleiste). Die Nummer wird nie von Hand in eine
Quelldatei geschrieben. Fehlt die Datei, steht an beiden Stellen `dev`.

**Git** — Repository `CNKRTM/kapbeni`, Wurzel ist `/opt/kapbeni` (Frontend, API, Admin und
KYC-Quelle zusammen). Zugang über einen Deploy-Key unter `~/.ssh/kapbeni_deploy` (0600),
eingebunden als Host-Alias `github-kapbeni` in `~/.ssh/config`. Der private Schlüssel
verlässt den Server nicht. Ausgeschlossen sind `node_modules/`, `venv/`, `dist/`,
Sicherungskopien — und sämtliche Zugangsdaten; die stehen ausschließlich in
`/etc/kapbeni.env` und sind in `.gitignore` gesperrt.

### Zwei getrennte Admin-Ebenen — häufige Fehlerquelle
- **SPA-AdminPanel** (in der App): prüft `users.rol === 'admin'`, nutzt `/api/admin/*`
- **Express-Admin** (`:3002/admin`): eigene Tabelle **`admin_users`**, eigenes Passwort.
  Ein `rol='admin'` in `users` öffnet `:3002` **nicht**.

### Authentifizierung — harte Regel
Die API kennt **nur Bearer-Token**. Es gibt keinen Cookie-Pfad (kein `cookie-parser`, kein
`Set-Cookie`); der Login legt den JWT nur in `localStorage['sg_token']` ab.
**`fetch(..., { credentials: 'include' })` authentifiziert dort nie.** Jeder auth-pflichtige
Aufruf läuft über den zentralen Client `ve` aus `src/api/index.ts` — der setzt den Header und
wirft bei 401/!ok. `ve` hängt `BASE='/api'` selbst an, der Pfad darf also kein `/api` enthalten.

---

## 2. Styleguide — verbindlich für alles Neue

### Ab v1.37 (02.12.2026): Entwurf A „Pazar“
Vorlage: `docs/ui_entwurf/entwurf-a*.html` + `assets/kb.css` im Kap-Beni-Hauptordner. Hell, Handy first.
- **Schrift:** Plus Jakarta Sans, **selbst gehostet** unter `public/fonts/` (`plus-jakarta-sans-latin.woff2`,
  `-latin-ext.woff2`, `OFL.txt`), `@font-face` in `styles/kb.css`, Preload in `index.html`. Kein Google Fonts.
- **Design-Grundlage:** `src/styles/kb.css` (Import in `main.tsx` nach `index.css`). Alle Klassen mit
  Präfix `kb-` (sonst Kollision mit Tailwind/Tabler bei `.grid/.card/.btn/.badge/.ti`). Tokens:
  `--kb-red`/`--red` `#E53935`, `--bg`, `--ink`, `--line`, `--kb-font` … Tailwind `primary` = `#E53935`.
  **Keine eigenen Farben** — nur Tokens aus kb.css.
- **Klassen (Auswahl):** Knöpfe `kb-btn` + `-red/-ghost/-white/-sm`; Chips `kb-chip`, `kb-kchip`, `kb-yeni`;
  Karte `kb-grid(.list)`, `kb-card`, `kb-badge`, `kb-fav`; Sheet `kb-ov`, `kb-sheet`, `kb-x`; Rahmen `kb-top`,
  `kb-search`, `kb-bnav`, `kb-ft`; Gezgin `kb-kgz*`; İlan-ver-Maske `.kb-ivm`/`iv-*`; Hilfen `kb-wrap`, `kb-sec`,
  `kb-hscroll`, `kb-bos`. Blöcke für Ergebnisseite, Detail, Anmeldung und Konto-Seiten am Ende von kb.css.
- **Bausteine `components/kb/`:** `KatIcon` (+ `KatEtiket`: Yakında/Yeni, ab v1.57), `KategoriLeiste`, `KategoriGezgini`, `CanliArama`,
  `KbHero`, `NasilCalisirAkis`, `UygulamaBlok`, `KimlikKart`. Dazu `ProductCard` (kb-card, `formatFiyat`,
  `super`, `favGizle`), `SellModal` (5-Schritt-Maske, auch Bearbeiten), `AuthModal`.
- Icons wie bisher (Tabler lokal, lucide-react). Login-Animation (`girisEfekt`) seit v1.40.0 entfernt.

### Neue Bausteine ab v1.50 (Stufe E, E-Fix, G) — für alles Neue benutzen
| Zweck | Name / Pfad (`src/src/…`) |
|---|---|
| Jede waagerechte Reihe (Süper, Trend, Benzer, Satıcının diğer ilanları, Chips, Hesabım-Reiter) | `components/kb/KbSlider.tsx` — nur ganze Karten (Breite aus Reihenbreite, `min`, `gap`), Auto-Slide 4,5 s (`auto`, `intervall`), Pause bei Hover/Fokus/Finger/Tab versteckt, kein Auto bei `prefers-reduced-motion`; Pfeile rund rot mit weißem Pfeil nur bei `hover:hover` ab 700 px; Modus `chips` mit Fade-Kante (72 px). Nie eine eigene Scroll-Reihe bauen. |
| Scrollbereich mit Hinweis (Gezgin Rail/Hauptbereich) | `components/kb/KbScrollHint.tsx` (default `KbScrollHint`: Fade oben/unten + „Daha fazla ↓“, verschwindet nach erstem Scroll), Hook `useScrollHint` |
| Fenster, die selbst scrollen (AuthModal, SellModal, Teklif, Şikayet, CanliArama, Filter-Sheet, Cookie) | `KbMehrHinweis` aus `KbScrollHint.tsx` (Sticky-Zeile mit 0 px Höhe) |
| Schließen-Knopf überall | `.kb-x` (roter Punkt `--kb-red`, schwarzes ×, 34 px, Tippziel ≥ 44 px über `::after`), Varianten `.kb-x-sm`, `.kb-x-xs`; Admin `.kp-x`. Zurück-Knöpfe sind `kb-iconbtn`, kein ×. |
| Schatten | Tokens `--kb-shadow-sm` (Chips, weiße/Ghost-Knöpfe, Felder, innere Blöcke) und `--kb-shadow-md` (= `--sh`, Blöcke/Karten). Keine eigenen Schatten. |
| Scroll-Sperre bei offenem Fenster | zentral `html:has([aria-modal="true"]){overflow:hidden}` (body-Sperre greift wegen `html{overflow-x:clip}` nicht). Jedes Fenster braucht `role="dialog"` + `aria-modal="true"`. Admin: `.modal-backdrop`. Sheet-Griff nur < 700 px. |
| Chatbot-/Nach-oben-Knopf | `lib/fabAusweichen.ts` (`useFabAusweichen`), Klassen `.kb-fab` / `.weg`, `data-fest`; Elemente, die frei bleiben müssen, bekommen `.kb-fab-meiden` |
| Bestätigung von Aktionen | `components/OnayModal.tsx` (kein `alert()`/`confirm()`; Fehler im Fenster bzw. als Hinweis) |
| Hesabım | `.kb-hs-ilan` (İlan-Karte + Aktionsleiste, Container-Query ≤ 260 px → „…“ aufs Bild), `.kb-hs-navgrid` (Kachelmenü Desktop 2 Spalten / Handy 3), `.kb-hs-mobil` |
| Sterne | `components/kb/Puan.tsx`: `Yildizlar`, `PuanKisa` (Karte, Preiszeile rechts, nur ab 1 Bewertung), `PuanRoller` (Satıcı/Alıcı getrennt), `puanText`; CSS `.kb-puan`, `.kb-puan-rol` |
| Rozet / Mitgliedsdatum | `components/kb/GuvenRozeti.tsx` (default; `uyelikTarihi`, `yeniUyeMi` 30 Tage). Stufen: „Kayıtlı satıcı“ grün, „T.C. kimlik doğrulandı“ nur bei echtem Abgleich, „T.C. kimlik girildi“ grau (`.kb-rozet.neutral`). Tooltip `.kb-rozet .tip` (wird beim Einhängen/Resize ins Fenster geschoben), „Yeni üye“ `.kb-yeniuye` |
| Künye „Satıcı bilgileri“ | `.kb-kunye` (dl/dt/dd) im Satıcı-Profil |
| Weitere Reihen | `SaticiDigerIlanlar` in `components/BenzerIlanlar.tsx`; Fallback-Titel „Diğer ilanlar“ ohne Kategorie |
| Sonstiges | `.kb-fspan` (Spanne unter Fiyat-Feldern), `.kb-badge.orn` (Etikett „Örnek“ für `test_verisi`), `.kb-hukuk-not` (Taslak-Hinweis in Rechtstexten), `lib/tcDurum.ts` (T.C.-Statustexte) |

### Bis v1.36 (überholt)
Der folgende alte Styleguide (primary `#b61722`, Systemschrift, „keinen Webfont nachladen“) gilt nicht mehr.
Nur noch als Referenz für Altstellen.

> **Regel:** Ausschließlich bestehende Schriftarten, Farben, Abstände und Komponenten-Styles
> verwenden. Keine neuen Fonts, keine neuen Style-Patterns, keine abweichenden Button-, Karten-
> oder Textformate. Alles Neue muss aussehen, als wäre es schon immer Teil der Seite gewesen.
> Vor dem Bauen die wiederverwendbaren Klassen/Komponenten identifizieren und hier festhalten.

### Farben
Definiert doppelt — als CSS-Variablen in `src/index.css` und als Tailwind-Farben in
`tailwind.config.ts`. **Immer `primary` verwenden, nie ein rohes `#b61722` schreiben.**

| Token | Wert | Verwendung |
|---|---|---|
| `primary` | `#b61722` | Hauptaktionen, Preise, aktive Zustände |
| `primary-container` | `#8a1019` | gedrückt/dunkler |
| `secondary` | `#1d4ed8` | blaue Hinweisflächen |
| `tertiary` | `#15803d` | Erfolg/Bestätigung |

Graustufen kommen aus Tailwind (`gray-100` Ränder, `gray-400`/`gray-500` sekundärer Text,
`gray-900` Überschriften). Seitenhintergrund: `#f8f9fa` (auf `body`).

### Schrift
- `body`: `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, sans-serif`
- In Inline-Styles steht an ~47 Stellen `fontFamily: "'Plus Jakarta Sans', sans-serif"`.
  **Diese Schrift wird nirgends geladen** (kein Google-Fonts-Link in `index.html`) und fällt
  faktisch auf die Body-Schrift zurück. Bestehende Konvention beibehalten, aber keine neuen
  Font-Deklarationen einführen und **keinen** Webfont nachladen.

### Icons
- **Tabler Icons** als lokaler Webfont: `<i className="ti ti-car" />` (~69 Verwendungen).
  Liegt unter `public/vendor/tabler-icons/`, bewusst **lokal statt CDN**.
- **lucide-react** als React-Komponenten (36 Dateien), v. a. in Details/Navbar.
- Kategorie-Icons: Tabler-Klassen, siehe `TABLER_ICON` in `src/data/kategoriAgac.ts`.

### Komponenten-Muster (aus `pages/Details.tsx`, `components/ProductCard.tsx`)
```
Karte (Block)      bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden
Karte (groß)       bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-4
Hauptbutton        bg-primary text-white py-2.5 rounded-xl font-semibold text-sm
Sekundärbutton     bg-gray-100 text-gray-800 py-2.5 rounded-xl font-semibold text-sm
Umrandeter Button  border border-gray-200 rounded-xl  (+ hover:border-primary)
Badge/Chip         px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wide
Hinweisfläche      bg-blue-50 border border-blue-200 rounded-xl p-4
Listenzeile        flex items-center gap-3 p-3 rounded-xl border border-gray-100 hover:bg-gray-50
Produktbild        relative aspect-square overflow-hidden
```
Radien: `rounded-xl` für Bedienelemente, `rounded-2xl`/`rounded-3xl` für Flächen,
`rounded-full` für Chips. Abstände in Tailwind-Schritten (`gap-3`, `p-4`, `py-2.5`).

### Wiederverwendbare Bausteine
| Zweck | Datei |
|---|---|
| Produktkarte (Raster + Liste) | `components/ProductCard.tsx` |
| Horizontaler Slider/Karussell | `components/OneCikanSliders.tsx` |
| Kategoriebaum + Live-Zähler | `data/kategoriAgac.ts` (`useKategoriAgac`, `mitAnzahl`) |
| Navigation/History | `src/navigation.ts` |
| API-Client (Bearer) | `src/api/index.ts` (`ve`) |

Türkische Oberflächentexte, deutsche Code-Kommentare.

---

## 3. Chronik — was gebaut und gefixt wurde

### 2026-09-10

**Tabler-Icons lokal eingebunden** — `public/vendor/tabler-icons/` statt
`cdn.jsdelivr.net`. Zweck: kein Drittanbieter-Request beim Seitenaufruf. Belegt: der alte
Stand (:3004) lädt jsdelivr weiterhin, der neue nicht.

**Auth-Header-Fehler behoben** — `pages/Details.tsx`: fünf Aufrufe (Takip GET/POST, Teklif,
Inserat löschen, Şikayet) nutzten `credentials:'include'` ohne Authorization und liefen in 401,
obwohl der Nutzer eingeloggt war. Auf den zentralen Client `ve` umgestellt. Zusätzlich
beseitigt: `handleReport` und `handleDelete` meldeten **Erfolg auch im Fehlerfall**
(`fetch` wirft bei HTTP-Fehlern nicht) — der Nutzer sah „gesendet", gespeichert wurde nie etwas.

**Admin-Nutzerliste repariert** — `api/src/routes/admin.js`: vier Queries nutzten die Spalte
`kyc_durum`, die Spalte heißt `kyc_durumu`. Die Helfer `one()/many()` verschluckten den
SQL-Fehler und lieferten `[]` mit HTTP 200 — ein Defekt, der wie ein Leerzustand aussah.
Korrigiert, JSON-Feldname per Alias `kyc_durumu AS kyc_durum` stabil gehalten (AdminPanel liest
`k.kyc_durum`). SQL-Fehler werden jetzt geloggt. Gleiche Ursache in `routes/satici.js`:
`kyc_onaylandi` war immer `false`.

**Pfad-Fehler im Frontend** — `/api/kayitli` → `/api/kayitli-aramalar` (4 Stellen in
`api/index.ts`, `Dashboard.tsx`, `Discover.tsx`), `/destek/tickets` → `/destek/ticket/benim`
(`DestekMerkezi.tsx`). Beide lieferten vorher 404.

**Domain `sattimgitti.transas24.com` entfernt** — Vhost, Symlink, vier `.bak`-Dateien und
Let's-Encrypt-Zertifikat. DNS war NXDOMAIN, kein aktiver Dienst.

**Brute-Force-Schutz für den Express-Admin** — `admin/server.js`: `/admin/api/giris` auf
20 Versuche je 15 Minuten pro Client-IP. Der `keyGenerator` akzeptiert `X-Real-IP` nur von
lokalen Proxy-Anfragen, sonst wäre der Header fälschbar und ein Angreifer könnte den echten
Admin aussperren.

**Zugriff eingeschränkt** — `/admin` im kapbeni.com-Vhost auf `127.0.0.1`,
`192.168.50.0/24`, die eigene öffentliche IP (Hairpin-NAT) und die bekannte Anschluss-IP.
`ufw` aktiviert: von außen nur 22, 80, 443; 3001/3002/3003/3004/8001 dicht, LAN frei.

### 2026-09-11

**Kategorie-Filter repariert** — `pages/Discover.tsx:252` verglich `l.category` (Anzeigename
„Araba") mit `selectedCategory` (Slug „araba") — der Filter fand nie etwas. `Listing` um
`categorySlug` erweitert (7 Mapping-Stellen), Filter vergleicht jetzt den Slug. Zweite Ursache:
`submitListing` in `App.tsx` sendete **gar kein `kategori_id`** — jedes über die UI angelegte
Inserat landete mit `NULL` in der DB und war unauffindbar.

**Kategorien kommen aus der API** — `data/categories.ts` (269 Einträge) und die Tabelle
`kategoriler` (351) waren auseinandergelaufen, nur 74 gemeinsame Slugs. Neu:
`data/kategoriAgac.ts` mit `useKategoriAgac()` als einzige Quelle für Navigation, Dropdown,
Sidebar, Mega-Menü und Sat-Modal. `data/categories.ts` ist damit verwaist.

**Live-Inseratszahlen** — `api/src/routes/kategoriler.js` liefert je Knoten `adet`
(rekursiv inkl. Unterkategorien) und `adet_direkt`. Kein Snapshot, keine Zählerspalte: bei
jedem Aufruf frisch gezählt. Anzeige „Araba (2)" über `mitAnzahl()` an allen vier Stellen.

**Browser-History** — neu: `src/navigation.ts`. Die App hatte keinerlei History-Anbindung,
der Zurück-Button verließ kapbeni.com. Jetzt bildet jeder sichtbare Zustand eine Hash-URL ab
(`#/kategori/<slug>`, `#/ilan/<uuid>`, `#/satici/<id>`, `#/panel/<tab>`, `#/mesajlar/<id>`,
`#/arama?q=`). Modals bekommen bewusst **keine** eigene Route. Dabei aufgedeckt und behoben:
Panel-Reiter und Chat-Auswahl lagen in lokalem State ohne Rückmeldung nach oben
(`onTabChange`, `onChatChange` ergänzt).

**„Geri Dön" nutzt `history.back()`** — die eingebauten Zurück-Knöpfe legten vorher eine neue
Station an und sprangen auf die Startseite, während der Browser-Knopf zur Kategorie führte.
Über einen Index im History-State (`navIdxRef`) wird erkannt, ob eine eigene Station davor
liegt; bei Direkteinstieg per Link greift ein Fallback, damit der Knopf die Seite nicht verlässt.

**Kleinere Korrekturen dabei** — `decodeURIComponent` abgesichert (ein `%` in der URL erzeugte
eine komplett weiße Seite), Antwortform beim Nachladen geprüft (`#/ilan/boosted` erzeugte ein
Geisterinserat), Abbruchschutz für parallele Ladevorgänge, `GET /api/ilanlar/<ungültig>`
antwortet mit 404 statt 500 samt Postgres-Fehlertext.

**Teklif Yap auf der Produktseite** — Der Button hieß „Teklif Ver" und lag unauffällig in der
Seitenleiste; die Funktion war seit dem Auth-Fix vom 10.09. bereits lauffähig. Umbenannt auf
**„Teklif Yap"** und um einen **Verlauf der eigenen Gebote** ergänzt: beim Öffnen des Modals
lädt `pages/Details.tsx` über `GET /api/teklifler?rol=alici&ilan_uuid=<uuid>` alle bisherigen
Gebote zu genau diesem Inserat und zeigt sie mit Betrag und Status.
Dafür `api/src/routes/teklifler.js` um den optionalen Filter `ilan_uuid` erweitert (vorher
hätte die Detailseite alle Gebote des Nutzers laden müssen); dabei fiel auf, dass der
`status`-Filter hart auf `$2` stand und mit einem zweiten Parameter kollidiert wäre — auf
`$${p.length+1}` umgestellt.
Status-Farben und -Etiketten sind dieselben wie im Panel (`pages/Dashboard.tsx`), damit ein
Gebot überall gleich aussieht. Belegt: `POST /api/teklifler` → **201**, Verlauf zeigt danach
„₺1.500 · Cevap Bekliyor".
**Grenze der API:** Es gibt keine Gegenangebote — `teklifler` hat eine Zeile je Gebot, der
Verkäufer kann nur `kabul`/`reddedildi`. Eine echte Verhandlung (Verkäufer bietet zurück)
wäre eine Backend-Erweiterung, siehe Backlog.

**Hemen Al als Kontakt-Abkürzung** — Neuer Knopf in der Seitenleiste der Produktseite, direkt
neben „Mesaj Gönder". **Kein Checkout, keine Zahlung**: er öffnet nur den Chat mit dem
Verkäufer und legt den Satz „Bu ürünü hemen satın almak istiyorum." schon ins Eingabefeld —
abschicken muss der Käufer selbst.

Ablauf: `hemenAl()` in `src/src/App.tsx` ruft `POST /api/mesajlar/konusma` mit der
`ilan_uuid` auf (dieselbe Route wie „Mesaj Gönder", die Route ist idempotent und liefert bei
einer bereits bestehenden Unterhaltung dieselbe ID zurück), setzt `selectedChatId` und
wechselt auf den Reiter `messages`. Der vorbereitete Text läuft über den State
`chatVorlage` → Prop `initialText` an `pages/Messages.tsx`; ein Effect dort schreibt ihn ins
Eingabefeld, sobald die Unterhaltung geladen ist, und meldet über `onTextUebernommen()`
zurück, damit der Text nach dem ersten Mal nicht erneut gesetzt wird (sonst hätte er jede
eigene Eingabe wieder überschrieben). Ohne Anmeldung öffnet stattdessen das Login-Fenster.

Styleguide: `bg-tertiary` (Grün) als Gegenstück zum primären „Mesaj Gönder", gleiche
Höhe/Radien/Schatten wie die übrigen Seitenleisten-Knöpfe, Icon `ti ti-shopping-cart`.
Belegt: Klick → `POST /api/mesajlar/konusma` **200** → URL `#/mesajlar/4`, Chat offen,
Eingabefeld enthält den Satz (Screenshot `4-hemenal-chat.png`).

**Hinweis:** Dieser Weg nutzt die echte Chat-API. Der ältere `startChat()` mit lokalen IDs
(`chat_<zeitstempel>`) bleibt daneben bestehen — siehe Backlog, zwei parallele Chat-Systeme.

**Benzer İlanlar — Empfehlungsleiste am Fuß der Produktseite** — Neuer Abschnitt unterhalb
der zweispaltigen Detailansicht: waagerechter Streifen mit Inseraten plus eine Chip-Reihe
„Daha Fazla Kategori".

**Auswahl serverseitig**, neuer Endpunkt `GET /api/ilanlar/:uuid/benzer?limit=12`
(`api/src/routes/ilanlar.js`). Bewusst nicht im Browser gefiltert: das Frontend hält immer
nur die gerade sichtbare Seite an Inseraten — eine Auswahl daraus wäre je nach Einstiegspunkt
verschieden und nach einem Direktaufruf der Detail-URL sogar leer. Die Antwort trennt zwei
Listen, damit die Oberfläche ehrlich bleibt:
- `ilanlar` — dieselbe Kategorie samt Unterkategorien (zwei Ebenen, gleiche Logik wie `GET /`)
- `diger_ilanlar` — Auffüller aus anderen Kategorien, nur so viele wie oben fehlen
Sortierung wie in der Kategorieliste (`zirve` → `plus` → neu). Das Inserat selbst ist immer
ausgeschlossen, ungültige/unbekannte UUID → 404.
**Fallstrick dabei:** `kategori_id NOT IN (…)` wertet bei `kategori_id IS NULL` zu NULL aus —
das Inserat ohne Kategorie (Asus Notebook) wäre still aus dem Auffüller gefallen. Deshalb
`COALESCE(i.kategori_id, -1)`.

**Oberfläche** `src/src/components/BenzerIlanlar.tsx`. Die Karten sind unverändert
`components/ProductCard.tsx` im Grid-Modus, nur in einen Streifen fester Breite gesetzt —
dieselben Radien, Schatten, Preisfarbe und Favoritenherzen wie in Kategorie- und Suchliste.
Rahmen und Kopfzeile folgen dem Muster der übrigen Detailkarten
(`bg-white rounded-2xl border border-gray-100 shadow-sm`, Tabler-Icon in `#e53935`).
Pfeiltasten blenden sich nur ein, solange in die jeweilige Richtung noch etwas zu scrollen
ist. Während des Ladens stehen Platzhalter in Kartenform, kein Springen des Layouts.
Die Chips kommen aus `useKategoriAgac()` — also aus demselben Kategorie-Endpunkt wie
Navigation, Dropdown, Mega-Menü und Sidebar, samt der dort gepflegten Stückzahl.

**Ein Klick = eine History-Station**: die Karte ruft `selectProduct` aus `App.tsx` auf,
derselbe Weg wie aus der Kategorieliste. Belegt: `#/ilan/9fb5…` → Klick → `#/ilan/a14e…`,
`history.length` 2 → 3, Zurück landet wieder auf dem Ausgangsinserat.

**Nebenbefund, noch offen:** Bei einem Direktlink auf `#/ilan/<uuid>` findet `navAnwenden()`
das Inserat in `data/mockData.ts` (die Mock-Einträge tragen dieselben UUIDs wie die echten)
und zeigt dessen hartkodierte Daten statt der DB-Daten. Diese Mock-Einträge haben kein
`categorySlug` und führen den Slug im Anzeigefeld `category`. Der Slider hängt deshalb nicht
am übergebenen Inserat, sondern nimmt die Kategorie aus der eigenen Server-Antwort. Der
eigentliche Mangel steht im Backlog.

**Zentralisiert:** Die Abbildung API-Zeile → `Listing` liegt jetzt als `ilanZuListing()` in
`src/src/api/index.ts`; `App.tsx` nutzt sie über `einzelnesIlanZuListing`. Vorher gab es sie
nur in `App.tsx`, mit dem Slider wären es zwei Kopien gewesen.

**Bildergalerie und Video (8 + 1)** — Bestandsaufnahme vorweg: das Limit von 8 Bildern stand
bereits in Modal *und* API. Fehlend war die **Anzeige** — `pages/Details.tsx` zeigte ein
einziges `<img src={listing.image}>`, alle weiteren Bilder lagen unsichtbar in der DB. Alle
9 aktiven Inserate hatten deshalb genau ein Foto. `ilanlar.has_video` existierte seit jeher,
war überall `false` und wurde von keiner Zeile Code gesetzt oder gelesen; ein Feld für die
Videoquelle gab es nicht.

*Schema (unverändert geblieben):*
```
ilan_fotograflar(id, ilan_id FK→ilanlar ON DELETE CASCADE,
                 url varchar(500), sira int, ana_foto bool)
```
*Migration:* `ALTER TABLE ilanlar ADD COLUMN video_url varchar(500)` — ein Video je Inserat,
deshalb Spalte statt eigener Tabelle; `has_video` spiegelt, ob gesetzt, und macht den längst
vorhandenen Filter `videolu=true` aus `GET /api/ilanlar` endlich brauchbar.

*Upload* (`api/src/routes/ilanlar.js`): `upload.array('fotograflar', 8)` →
`upload.fields([{fotograflar, 8}, {video, 1}])`. multer kennt nur **eine** gemeinsame
`fileSize`-Schranke, die steht deshalb auf dem größeren Wert (20 MB, Video) und die engere
Bildgrenze (10 MB) wird je Datei im Handler geprüft — **vor** dem INSERT, sonst stünde ein
Inserat ohne Bilder in der DB. multer bricht zudem schon vor dem Handler ab; ohne den Mantel
`ilanUpload` sähe der Verkäufer dafür einen 500er ohne Grund. Video wird roh abgelegt
(`<uuid>_video.mp4|webm`), es gibt keine Transkodierung — daher die enge Grenze.
Akzeptiert: `video/mp4`, `video/webm`, `video/quicktime` (iPhone-MOV, als .mp4 abgelegt).

*Infrastruktur:* nginx `client_max_body_size` 20M → **60M** in `kapbeni.com` und
`kapbeni-prod`; `/etc/kapbeni.env` `MAX_UPLOAD_SIZE` 10mb → 40mb (die Variable wird von
keinem Code gelesen, sie dokumentiert nur). `kapbeni-prod` (:3003) bekam zusätzlich einen
`location /uploads/`-Proxy — dort waren hochgeladene Dateien vorher gar nicht erreichbar.

*Verkaufsmaske* (`components/SellModal.tsx`): Video-Feld mit Vorschau und Entfernen-Knopf,
Grenzen als Konstanten neben denen der API. Reihenfolge der Bilder über **‹ ›-Knöpfe** auf
jeder Kachel statt Ziehen — funktioniert auch auf dem Telefon und mit der Tastatur; das
erste Bild trägt „Kapak" und wird `ana_foto`. Zu große oder zu viele Dateien werden beim
Auswählen abgefangen, nicht erst beim Absenden.

*Detailseite:* Galerie aus Fotos + optionalem Video, Pfeile mit Ringschluss, Zähler „3 / 9",
Vorschaukacheln (Video als dunkle Kachel mit `ti-player-play-filled`). Die Medien kommen aus
**derselben** Detail-Antwort, die der Bereich ohnehin schon holt — keine zusätzliche Anfrage.
Solange sie unterwegs ist, steht das Titelbild aus der Liste da, damit nichts springt.

*Belegt* (Testinserate danach samt Dateien entfernt, 9 aktive Inserate unverändert):
8 Bilder + MP4 → 201, `sira` 0–7, `ana_foto` nur auf 0, `has_video=t`; Auslieferung über
nginx HTTP 200 und **206 mit `Content-Range`**, also Springen im Video möglich.
Grenzfälle je 400 mit passendem Text: 9 Bilder, Video 21 MB, JPEG als Video, zwei Videos.
Ohne Video weiterhin 201. Galerie: Zähler 1/9 → 9/9 → Ringschluss auf 1/9, Video spielt
(`readyState 4`, 640×360, Steuerung sichtbar).
**Anmerkung zum Testbrowser:** das quelloffene Chromium der Testumgebung kann kein H.264
(`canPlayType('video/mp4; codecs=avc1…')` → `""`). Das Abspielen ist deshalb mit einem
WebM/VP9 belegt; für MP4 ist die Auslieferung (206, `video/mp4`) nachgewiesen. Chrome,
Safari und Firefox liefern H.264 mit.

**Teilen-Menü mit echten Zielen** — Hinter dem Teilen-Symbol lag bisher nur
`navigator.clipboard.writeText(window.location.href)`; kein Ziel, kein Rückfallweg. Neu:
`src/src/components/PaylasMenu.tsx` mit WhatsApp, Telegram, X, Facebook, E-Posta und
„Bağlantıyı Kopyala". Auf Geräten mit `navigator.share` steht „Cihazda Paylaş" zusätzlich
oben — nur dann, denn die Funktion gibt es im Wesentlichen nur auf Telefonen und nur im
sicheren Kontext.

**Der alte Knopf tat über http gar nichts.** `navigator.clipboard` existiert ausschließlich
im sicheren Kontext (https oder localhost); auf `http://192.168.50.100:3003` ist das Objekt
schlicht nicht vorhanden, der Aufruf lief ins Leere und der Nutzer sah trotzdem den Haken.
`inZwischenablage()` prüft jetzt `window.isSecureContext` und fällt sonst auf ein
unsichtbares `<textarea>` mit `document.execCommand('copy')` zurück. Belegt durch Einfügen
mit Strg+V: über http kommt `http://192.168.50.100:3003/#/ilan/…` an, über
`https://kapbeni.com` die echte Adresse. Scheitert auch das, erscheint die Adresse als Text
zum Abschreiben, statt still nichts zu tun.

**Geteilt wird eine gebaute Adresse**, `window.location.origin + '/#/ilan/' + uuid`, nicht
`window.location.href` — so wird immer genau dieses Inserat geteilt, unabhängig davon, was
gerade im Hash steht. Die Domain steht nirgends fest verdrahtet.

Styleguide: bewusst **keine Markenfarben**. Jede Zeile nutzt dieselbe Form wie „Konumu
Haritada Gör" in der Detailansicht — Symbolquadrat `w-8 h-8 rounded-lg bg-primary/8` mit
Tabler-Icon in `--color-primary`, Beschriftung `text-sm font-semibold text-gray-700`,
`hover:bg-gray-50`. Rahmen wie die übrigen Karten. Alle Marken-Icons stammen aus dem bereits
eingebundenen `@tabler/icons-webfont@3.0.0`, es kam keine Schrift und keine Bilddatei dazu.
Externe Ziele mit `target="_blank" rel="noopener noreferrer"`, `mailto:` ohne `target`.
Menü schließt bei Escape und Klick daneben; auf 390 px Breite bleibt es im Fenster (82–322 px),
die Seite läuft nicht waagerecht über.

**Dabei gefunden und behoben — Inserate ließen sich überhaupt nicht anlegen.**
`POST /api/ilanlar` antwortete mit `permission denied for sequence ilan_numarasi_seq`. Der
Trigger `trg_set_ilan_numarasi` auf `ilanlar` ruft `nextval('ilan_numarasi_seq')` auf; diese
Sequenz gehört `postgres`, während alle anderen `sattigitti` gehören, und der API-Benutzer
hatte kein `USAGE`. Es war die **einzige** Sequenz ohne Recht. Behoben mit
`GRANT USAGE, SELECT ON SEQUENCE ilan_numarasi_seq TO sattigitti`. Der Fehler bestand
unabhängig von dieser Änderung und erklärt, warum in der DB ausschließlich die ursprünglichen
Startdaten stehen.

**Freeze `kapbeni-freeze-20260911-134115`** — 349 MB, 32 Dateien, Prüfsummen vollständig OK.
Enthält alles aus diesem Tag: Spalte `ilanlar.video_url`, nginx `client_max_body_size 60M`
in beiden Vhosts, den `/uploads/`-Proxy auf `:3003`, die neuen Bausteine
`BenzerIlanlar.tsx` / `PaylasMenu.tsx` — und im DB-Dump das reparierte
`GRANT SELECT,USAGE ON SEQUENCE ilan_numarasi_seq TO sattigitti`, ohne das ein Restore den
Fehler „Inserate lassen sich nicht anlegen" wieder mitbrächte.

**`kapbeni-freeze.sh` erweitert:** Der ufw-Regelsatz wird jetzt **vom Skript selbst** ins
MANIFEST geschrieben, nicht mehr von Hand nachgetragen — ufw hält seine Regeln unter
`/etc/ufw`, liegt also außerhalb des Tarballs und fehlte beim Restore sonst ersatzlos.
Die Nachbau-Befehle stammen aus `ufw show added`, das genau die Zeilen ausgibt, mit denen
die Regeln angelegt wurden; die SSH-Regel wird nach vorn sortiert, damit niemand sich beim
Nachbauen vor `ufw enable` selbst aussperrt. Ein erster Versuch, die Befehle aus
`ufw status numbered` abzuleiten, erzeugte Unsinn (`ufw allow 1]`), weil die laufende Nummer
als eigenes Feld mitgezählt wird — deshalb der Umweg über `show added`.

**GitHub-Anbindung und Versionierung** — Repository `CNKRTM/kapbeni`, erster Commit
`993ae2f` (v1.0.0), 146 Dateien, 16,3 MB.

*Zuschnitt:* Wurzel ist `/opt/kapbeni`, nicht nur `Kapbeni_Prod`. Grund: von den Änderungen
des 11.09. liegt etwa die Hälfte in `api/src/routes/` — bei einem reinen Frontend-Repo wäre
sie unversioniert geblieben. Außerdem liegt `VERSION` so an der Wurzel und Frontend wie
Admin lesen sie aus derselben Stelle.

*Vor dem ersten Commit geprüft:* keine `.env`-Dateien, keine Schlüssel- oder
Zertifikatsdateien im Baum; die zu committende Dateiliste einzeln auf private Schlüssel,
GitHub-/AWS-/Slack-/OpenAI-Token und Zugangsdaten-Zuweisungen durchsucht. Drei Treffer
waren Fehlalarme (SQL-Spalte `api_key`, Antwortfeld `token`). `ecosystem.config.js` enthält
nur `env_file`-Verweise, keine Werte.

*`deploy.sh`* — `./deploy.sh [patch|minor|major] "Text"`, `--dry-run` zeigt nur an. Sieben
Schritte: Vorbedingungen (Semver gültig, `origin/main` nicht voraus) → Nummer erhöhen →
CHANGELOG-Abschnitt oben einfügen → `tsc --noEmit` → bauen über das vorhandene
`build-deploy.sh` (dessen dist-Sicherung und Rotation werden mitbenutzt statt verdoppelt) →
Dienste neu laden und prüfen → committen, taggen, pushen. Reihenfolge ist Absicht: erst
prüfen, dann bauen, zuletzt veröffentlichen.

**Drei Fehler im eigenen Skript, beim ersten echten Lauf gefunden und behoben:**
1. Die Prüfung lief sofort nach `pm2 reload`, der Port war noch zu — der Lauf brach bei
   einem gesunden Dienst ab. Jetzt bis zu 15 Sekunden Wiederholung.
2. `C=$(curl … || echo 000)` gab bei Fehlschlag `000000` aus, weil curl **und** das
   `||` je `000` schrieben. Jetzt eine Funktion mit sauberem Rückgabewert.
3. **Der wichtigste:** Der Build läuft vor der Dienstprüfung. Beim Abbruch in Schritt 6 blieb
   ein live ausgeliefertes Bundle mit `1.1.0` stehen, während `VERSION` schon wieder `1.0.0`
   sagte. Das Aufräumen holt jetzt zusätzlich das `dist` aus der Sicherung zurück, die
   `build-deploy.sh` vor dem Build angelegt hat, und lädt den Admin neu (er liest `VERSION`
   beim Start).
Außerdem prüfte die Bundle-Kontrolle auf `v1.1.0`, vite backt aber `"1.1.0"` ohne das `v`
aus der JSX-Zeile ein — der Test hätte immer angeschlagen.

*Belegt:* Rücksetzen funktioniert (Abbruch ließ `VERSION` auf `1.0.0`), danach v1.1.0
vollständig durchgelaufen: Bundle trägt `"1.1.0"`, Admin zeigt `v1.1.0`, Fußzeile auf
kapbeni.com zeigt `v1.1.0`, Tags `v1.0.0`/`v1.1.0` auf `origin/main`.

*Doku nach dem Cankartim-Muster:* `README.md` (Technikstapel + Verweise), `DEPLOY.md`
(Ablauf, Rollback, Freeze, Geheimnisse), `CHANGELOG.md` (neueste zuerst), und diese Datei
als laufender Stand.

**Nachgezogen:** Diese Datei liegt jetzt an der Repo-Wurzel (`/opt/kapbeni/CLAUDE.md`)
statt unter `Kapbeni_Prod/` — verschoben mit `git mv`, die Historie bleibt also erhalten.
Damit entspricht sie dem Cankartim-Vorbild und wird von Werkzeugen gefunden, die im
Arbeitsverzeichnis nach `CLAUDE.md` suchen. Die Verweise in `README.md` (3) und
`CHANGELOG.md` (1) sind mitgezogen.

### 2026-09-12

**Punkt 1 — Inserate bearbeiten.** Befund vorweg: es existierte **nichts** dafür. Kein
PUT/PATCH auf `/api/ilanlar/:uuid` (Gegenprobe: 26 Treffer für `UPDATE ilanlar` im Backend,
kein einziger mit `baslik`, `aciklama` oder `kategori_id` im `SET`), keine Route zum
Hinzufügen oder Löschen einzelner Fotos, keine für `video_url`, keine Bearbeiten-Oberfläche.
Die einzige Inhaltsänderung überhaupt war `PATCH /api/ilanlar/:id/fiyat` — nur der Preis.

*Neu: `PUT /api/ilanlar/:uuid`* (`api/src/routes/ilanlar.js`). Besitzprüfung wie im
DELETE-Handler (`WHERE uuid=$1 AND user_id=$2`, 404 statt 403 — die user_id steckt in
derselben Klausel). Ändert Titel, Beschreibung, Preis, Kategorie, Zustand, Ort sowie Fotos
und Video. Leere Felder werden übergangen, damit Teiländerungen keine unbeteiligten Spalten
leeren; `ilce` darf ausdrücklich geleert werden und geht deshalb einen eigenen Weg.

*Fotos als Zielzustand statt als Einzelbefehle.* Das Feld `sirala` ist die vollständige
Wunschreihenfolge: je Eintrag entweder die URL eines Bestandsbildes oder `#yeni:N` als
Platzhalter für die N-te mitgeschickte Datei. Ein erster Entwurf nahm nur eine
Behalten-Liste — damit landeten neue Fotos immer am Ende, und die Maske hätte eine
Reihenfolge angezeigt, die das Ergebnis nicht hat. Fremde URLs werden verworfen, sonst ließe
sich über das Feld ein Bild eines anderen Inserats einhängen. Belegt: neues Foto zwischen
zwei Bestandsbilder und an die erste Stelle (wird dort Titelbild).

*Die KI-Moderation läuft beim Bearbeiten bewusst nicht erneut* — sie ist ausgefallen (410)
und würde über ihren freundlichen Rückfallwert ohnehin alles durchwinken (siehe Backlog).

*Oberfläche:* `components/SellModal.tsx` dient beiden Zwecken; gesetzte `vorgabe` = Bearbeiten.
Der **Bild-State musste dafür umgebaut werden**: vorher lagen Dateien und Vorschauen in zwei
Feldern (`images: File[]`, `previews: string[]`), die stillschweigend gleich lang sein
mussten. Bestandsbilder haben aber keine Datei. Die Folgen wären gewesen: Zähler zeigt 0/8
bei acht Bildern, `handleFiles` überschreibt beim Hinzufügen eines einzigen Fotos alle
Bestandsbilder, Entfernen trifft das falsche Bild, Sortierpfeile funktionieren gar nicht,
und ohne Bildänderung ginge der **Unsplash-Platzhalter** als `foto_url` an die API. Jetzt
eine Liste `Bild[]`, in der Bestandsbild und neue Datei nebeneinander stehen.

*Drei Datendreher mitbehoben*, die jeden Wert auf dem Rückweg umgekippt hätten:
- Zustand: `DURUM_ETIKET` liefert `'Az Kullanılmış'`, im Select steht aber
  `'İkinci El - Az Kullanılmış'` — eigene Zuordnung `DURUM_ZU_OPTION`.
- Kategorie: aus der API kommt **ein** Slug ohne Angabe der Ebene. Der Baum wird jetzt
  rückwärts durchsucht (Effect, weil `useKategoriAgac()` asynchron nachliefert).
- Ort: `sehir`/`ilce` werden getrennt übergeben statt über die zusammengeklebte
  `location`-Zeichenkette, die in beiden Richtungen verschieden sortiert ist.

*Erreichbar von zwei Stellen:* „Düzenle" auf der Detailseite neben „Sil", **nur wenn
`isOwner`** — für alle anderen wird der Knopf gar nicht gerendert, nicht nur ausgegraut
(belegt: unsichtbar ohne Anmeldung und für einen angemeldeten Fremden). Und als Overlay auf
jeder Karte in `İlanlarım` (`pages/Dashboard.tsx`), links positioniert, damit er nicht auf
dem Herz-Icon von `ProductCard` (`absolute top-2 right-2`) sitzt; Muster 1:1 von
`pages/Profile.tsx` übernommen, `e.stopPropagation()`, sonst öffnet die Karte darunter.

*Nebenwirkung beseitigt:* `GET /api/ilanlar/:uuid` zählte bei jedem Aufruf `goruntulenme`
hoch — das Öffnen der eigenen Bearbeiten-Maske hätte die eigene Aufrufzahl gefälscht. Eigene
Aufrufe zählen jetzt nicht mehr mit.

---

**Punkt 2 — Foto-Upload auf Handy und Tablet.** Die Vermutung traf nicht zu: **die
Dateiauswahl funktionierte bereits** mit Kamera und Galerie.
- `accept="image/jpeg,…"` blockiert die Kamera nicht; beide Plattformen entscheiden am
  `image/`-Präfix.
- Das fehlende `capture`-Attribut ist der **Grund** dafür, kein Mangel: `capture` nähme die
  Galerie weg, statt die Kamera hinzuzufügen. Bewusst **nicht** nachgerüstet.
- `className="hidden"` (`display:none`) blockiert `.click()` auf keiner Plattform, solange
  der Klick in einer Nutzergeste liegt — tut er.
- Drag&Drop gibt es im gesamten Frontend gar nicht (einziger Treffer: `draggable={false}`);
  der Baustein war also nie „nur für Desktop" gebaut.
- Dass `image/heic` in `accept` fehlt, ist ebenfalls richtig: genau deshalb liefert iOS
  Mediathek-Fotos als JPEG.

*Behoben wurden stattdessen die zwei echten Mängel:*
1. **Serverseitig fehlte die Bild-MIME-Prüfung**, die es für Video längst gab — `multer`
   lief ohne `fileFilter`. Ein HEIC, das den `accept`-Dialog umgeht (Dateien-App, anderer
   Client), ließ `sharp` platzen (libvips ohne HEVC-Decoder); weil der `INSERT` **vor** der
   Bildschleife läuft, blieb dann ein fotoloses Inserat in der DB stehen. Neu: `FOTO_TYPEN`
   und die gemeinsame Prüfung `medienPruefen()`, die POST und PUT benutzen — **vor** jedem
   Schreiben. Belegt: HEIC → 400 mit klarem Text, kein Geister-Inserat.
2. **Die Bedienelemente auf den Vorschaukacheln waren 20 px** — unter dem WCAG-Minimum von
   24 px, auf einer 80-px-Kachel dicht beieinander. Jetzt 28 px (Entfernen, beide
   Sortierpfeile) und 32 px beim Video. Auf 390 px gemessen: Kachel 80 px, Knöpfe 26–28 px,
   kein waagerechter Überlauf.

---

**Punkt 3 — Löschbutton reagierte nicht.** Es gibt **drei** Löschknöpfe; zwei waren kaputt.

1. **AdminPanel** (`pages/AdminPanel.tsx:151`) — rief `DELETE /api/admin/ilanlar/:uuid`;
   **diese Route existierte nicht**. Die Anfrage fiel in den 404-Catch-All, `ve` warf, es gab
   kein `catch`, das Promise verpuffte, `reload()` lief nie. Weder Meldung noch Wirkung —
   exakt das gemeldete Symptom. Route in `api/src/routes/admin.js` ergänzt, `catch` mit
   sichtbarer Meldung im Panel nachgezogen.
2. **Detailseite** — löschte zwar, rief danach aber nur `onBack()`. Die Startseite lädt ihre
   Liste nicht neu (`fetchListings` läuft einmal beim Mounten) und spiegelt sie in
   `localStorage`; das Inserat stand danach weiter da. Neu: `onDeleted` nimmt es aus der
   Liste, verlässt die Ansicht und lädt nach.
3. **Dashboard** hatte gar keinen Löschknopf — und hielt nach einer Löschung an anderer
   Stelle seine eigene, veraltete Liste. Neu: `refreshSignal`, das App.tsx nach Bearbeiten
   und Löschen erhöht. **Dabei ein zweiter Fehler:** der Ladeeffekt hing nur an `[tab]`, das
   Leeren des Merkers blieb also wirkungslos — `loaded` gehört in die Abhängigkeiten.
   Erst danach verschwand das gelöschte Inserat wirklich aus der Ansicht.

*Und der Kernbefund:* `DELETE /api/ilanlar/:uuid` **löschte überhaupt nicht**, es setzte nur
`ilan_durum='pasif'` — meldete aber „İlan kaldırıldı". Am laufenden System belegt: Zeile,
Fotozeile und Bilddatei überlebten, `GET /:uuid` lieferte das „gelöschte" Inserat **ohne
Token** an jeden mit dem Link aus und zählte die Aufrufe weiter hoch. Nach deiner
Entscheidung wird jetzt **endgültig gelöscht**.

**Sieben Fremdschlüssel auf `ilanlar` stehen auf NO ACTION** und hätten ein `DELETE`
blockiert. Geschäftsunterlagen dürfen dabei nicht verschwinden, nur weil ein Verkäufer sein
Inserat entfernt: `odemeler`, `payments`, `islemler`, `degerlendirmeler`, `ilan_sikayetler`,
`ilan_vitaminler` und `support_tickets` behalten ihre Zeile und verlieren nur den Verweis
(`ilan_id=NULL`, alle Spalten sind NULL-fähig). Gebote sind ohne Inserat gegenstandslos und
gehen mit. Fotos, Favoriten, Chats, Warenkorb, Merkmale und Beobachter räumt die DB per
CASCADE ab. Alles in **einer Transaktion**; die Dateien werden erst nach dem COMMIT
entfernt, damit ein Rollback keine Bilder kostet. Belegt mit fünf tatsächlich belegten
Blocker-Tabellen: Löschen lief durch, alle Unterlagen überlebten.

Außerdem: `DELETE` mit numerischer ID gab vorher 500 mit rohem Postgres-Text
(`invalid input syntax for type uuid`) — die Route prüft die Kennung jetzt wie die
Detail-Route und antwortet 404.

**Direktlink geschlossen:** `GET /api/ilanlar/:uuid` liefert für nicht aktive Inserate 404,
außer für den Eigentümer (der seine Bearbeiten-Maske laden muss). Dafür wertet die Route den
Token **optional** aus (`optionalerNutzer()`), statt auth-pflichtig zu werden.

**Fehlermeldungen kamen nie an:** Die API antwortet mit dem Feld `hata`, der Client las nur
`message` — es erschien immer der generische Text „Hata oluştu". `api/index.ts` liest jetzt
`hata || message || error`. Erst dadurch sagt ein fehlgeschlagenes Löschen oder Speichern,
woran es lag.

**Adversariale Gegenprüfung vor dem Ausrollen — zehn bestätigte Funde, alle behoben.**
Vier Prüfer gegen den Arbeitsbaum, jeder gemeldete Fund einzeln am laufenden System
nachgestellt. Der Reihe nach, vom Schwersten:

1. **PUT vernichtete Bestandsfotos, bevor die neuen geschrieben waren.** Die entfallenen
   Zeilen und Dateien gingen zuerst weg, `sharp` lief erst danach. Brach es ab — etwa bei
   einer Datei, die nur vorgibt ein Bild zu sein; der MIME-Typ kommt aus dem
   Multipart-Header des Clients und ist frei setzbar — waren die alten Bilder
   unwiederbringlich weg und das Inserat stand ohne jedes Bild weiter öffentlich da.
   Jetzt: **erst alle neuen Bilder in den Speicher umwandeln**, dann die Datenbankarbeit in
   **einer Transaktion** (samt `SELECT … FOR UPDATE`, weil zwei gleichzeitige Änderungen
   sonst ein Inserat ohne Titelbild und mit Lücken in der Reihenfolge hinterließen),
   Dateien ganz zuletzt. Belegt: kaputte Datei → 400, Foto und Datei unverändert erhalten.
2. **`dateienEntfernen()` löschte Dateien fremder Inserate.** `POST /` übernimmt `foto_url`
   unverändert als Fotozeile — dort ließ sich der Pfad der Bilddatei eines fremden Inserats
   eintragen und über ein eigenes Wegwerf-Inserat löschen. Jetzt zwei Schranken: der
   Dateiname **muss** mit der uuid des eigenen Inserats beginnen, und keine andere Zeile
   darf die URL noch führen. Belegt am Titelbild eines fremden Inserats: überlebt PUT und
   DELETE.
3. **Löschen zerstörte laufende Geschäfte.** Ein Inserat mit offener Treuhand-Transaktion
   ließ sich jederzeit entfernen. Die Belegzeile überlebte zwar, fiel aber aus
   `GET /api/islemler/benim` heraus (INNER JOIN auf `ilanlar`) — der Vorgang verschwand für
   Käufer **und** Verkäufer, das Geld hing, und der Chatverlauf ging per CASCADE mit. Ein
   Verkäufer hätte nach einer Beschwerde die Beweislage löschen können. Jetzt **409**,
   solange eine Transaktion in `odeme_bekleniyor`, `aktif`, `askida`, `kargoya_verildi`
   oder `itiraz_acildi` steht — in beiden Löschpfaden, auch im Admin.
4. **Die Direktlink-Sperre war zu breit.** `!== 'aktif'` traf auch `askida` (setzt der Kauf),
   `satildi` und `moderasyonda`. Der Käufer verlor die Seite des gekauften Objekts in dem
   Moment, in dem er kaufte. Jetzt nur `pasif`.
5. **`Details.tsx` holte die Daten ohne Token** (rohes `fetch` mit `credentials:'include'` —
   die API kennt keinen Cookie-Pfad). Die Eigentümer-Ausnahme griff damit ausgerechnet auf
   der Seite nicht, für die sie gedacht war: beim eigenen zurückgezogenen Inserat gab es
   404, `isOwner` blieb false, und Düzenle **und** Sil verschwanden. Jetzt über `ve`.
6. **Der Admin-Papierkorb riss den API-Prozess mit.** Im 404-Zweig wurde die Verbindung
   freigegeben und danach noch einmal im `finally`; `pg` wirft beim zweiten `release()`
   synchron, nach der bereits gesendeten Antwort — Express fängt das aus einem
   async-Handler nicht ab. Ein Doppelklick genügte. Jetzt läuft die Existenzprüfung über
   den Pool, die eigene Verbindung wird genau einmal freigegeben. Belegt: drei Klicks
   hintereinander, API lebt.
7. **Der Speichern-Knopf blieb nach einem Fehlschlag dauerhaft auf „Kaydediliyor…".**
   `setSpeichert(true)` hatte keine Gegenstelle, und `setBearbeiteVorgabe(p => p)` löste
   kein Neurendern aus. Der Nutzer konnte die Maske nur noch schließen — und verlor dabei
   genau die Eingaben, die der Fehlerzweig schützen sollte. Jetzt gibt `onSave` ein
   Versprechen zurück, die Maske fängt den Fehler, zeigt ihn im Formular und gibt den Knopf
   frei.
8. **`#yeni:00` umging die Entdoppelung** — zwei Fotozeilen auf dieselbe Datei. Wird jetzt
   über die Zahl entdoppelt, nicht über die Zeichenkette.
9. **Keine Wertprüfung:** `fiyat=0` und negative Preise wurden gespeichert, ein zu langer
   Titel erzeugte einen 500er mit rohem Postgres-Text. Jetzt 400 mit klarer Meldung für
   Preis, Titellänge und Zustandscode; rohe SQL-Meldungen gehen nicht mehr an den Aufrufer.
10. **Gelöschte Inserate blieben im Suchindex** und wurden über `/api/arama` weiter
    ausgeliefert. `meiliSync.deleteListing()` läuft jetzt beim Löschen (beide Pfade),
    `syncListing()` beim Bearbeiten. **Die Admin-Löschung schrieb außerdem keinen
    `audit_log`-Eintrag** — jetzt schon.

Kleinere Nachzüge: Profilseite warnte noch mit dem alten, harmlosen Text vor der jetzt
endgültigen Löschung; ein gespeicherter Bezirk, den `data/cities.ts` nicht kennt, fiel beim
Bearbeiten aus dem Auswahlfeld und wäre beim Speichern verloren gegangen.

*Widerlegt und deshalb nicht geändert:* Ein Prüfer hielt den Prozessabsturz (Fund 6) für am
laufenden System auslösbar; die Gegenprüfung zeigte, dass er ihn nur in einer isolierten
Instanz reproduzieren konnte. Behoben wurde er trotzdem — die Ursache war echt.

**„Favorilerim" riss die ganze Seite weiß.** Von der Gegenprüfung gefunden, bestand schon
vorher. Ursache: `GET /api/favoriler` antwortet mit `{ ilanlar: [...] }`, der Client sagte
aber `ve.get<Listing[]>` zu — eine Typzusage, die TypeScript nicht prüfen kann, weil sie
erst zur Laufzeit gilt. Das Dashboard setzte das **Objekt** unverändert als Liste:
`favoriler.length` war `undefined`, der Leerzustand griff deshalb nicht, und der
Else-Zweig rief `.map(...)` auf einem Objekt auf. Belegt mit `A.map is not a function` und
einer Seite mit Textlänge 0 — React reißt bei einem Fehler im Rendern den ganzen Baum ab,
also verschwindet auch Navigation und Fußzeile.

Behoben an der Wurzel: `favorilerApi.getAll()` packt jetzt aus **und** bildet über
`ilanZuListing` ab. Beides war nötig — die Rohzeilen tragen `baslik`/`fiyat`, nicht
`title`/`price`; ohne die Abbildung hätten die Karten leere Titel und „0 ₺" gezeigt.
Zusätzlich eine Wache beim Setzen und beim Rendern (`Array.isArray`), damit eine geänderte
Antwortform nie wieder die Seite mitreißt.

**Gegenprobe für die übrigen Reiter:** Alle Endpunkte des Dashboards wurden mit ihrer
tatsächlichen Antwort verglichen. `/teklifler`, `/sikayet/benim`, `/kayitli-aramalar` und
`/degerlendirme/son` liefern Arrays; `/kazanc` und `/ilanlar/benim` liefern Objekte, werden
dort aber korrekt ausgepackt. `/favoriler` war die einzige Fehlstelle.

**Fehlergrenze um die Dashboard-Reiter** (`src/src/components/FehlerGrenze.tsx`). React
bricht beim Fehler im Rendern den gesamten Baum ab — deshalb riss ein einzelner kaputter
Reiter bisher die ganze Seite weiß, samt Navigation und Fußzeile. Jetzt erscheint an der
Stelle des Reiters eine Meldung im Seitendesign („Bu bölüm yüklenemedi", mit *Tekrar Dene*),
während Seitenleiste, Navigation und Fußzeile stehen bleiben. Der Schlüssel ist der Reiter,
damit eine Meldung beim Wechseln verschwindet.

**Ein erster Anlauf griff nicht, und der Grund ist lehrreich:** eine Fehlergrenze fängt nur
Fehler im Render ihrer **Nachfahren**. Der fehlerhafte Ausdruck stand aber direkt im JSX von
`Dashboard` selbst (`{favoriler.map(…)}`) — er wirft, während React *Dashboard* rendert, und
die Grenze ist da noch gar nicht an der Reihe. Der Test zeigte weiterhin Textlänge 0.
Behoben mit der Hülle `<Inhalt render={() => …}>`, die den Ausdruck erst in ihrem eigenen
Render auswertet und ihn damit zu einem Kind-Render macht. Der Komponententyp bleibt stabil,
es wird also nichts bei jedem Durchlauf neu eingehängt.
*Belegt:* Der alte Favorilerim-Fehler wurde zum Test vorübergehend wieder eingebaut — vorher
Textlänge 0 und `P.map is not a function`, nachher Meldung im Bereich, Navigation und
Seitenleiste erhalten, Reiterwechsel räumt sie ab. Danach zurückgebaut; alle neun Reiter
laden fehlerfrei.

**Lösch-Bestätigung als eigenes Modal** (`src/src/components/OnayModal.tsx`) statt
`window.confirm()`. Das native Fenster sieht auf jedem Gerät anders aus, schreibt
„kapbeni.com says…" darüber und passt zu nichts auf dieser Seite; auf iOS lässt es sich
zudem unterdrücken. Die Optik ist keine Neuerfindung, sondern dieselbe wie beim
Şikayet-Dialog in `pages/Details.tsx`: dunkler Überzug, weiße Karte `rounded-2xl`, zwei
gleich breite Knöpfe `rounded-xl` (grau abbrechen, rot bestätigen), Tabler-Icon im
getönten Quadrat. Text unverändert übernommen. Escape und Klick daneben schließen,
der bestätigende Knopf bekommt den Fokus.
Umgestellt an **allen vier** Stellen, an denen ein Inserat gelöscht wird: Bearbeiten-Maske
(`SellModal`), Detailseite (`Details`), Profilseite (`Profile`) und Admin-Tabelle
(`AdminPanel`). Im Frontend gibt es jetzt kein `confirm()` mehr.
*Achtung beim Nachbauen:* Beim Umstellen von `Profile.tsx` war die Bestätigung kurzzeitig
ersatzlos entfernt — `deleteListing` löschte ohne Rückfrage. Beim Ersetzen eines `confirm()`
immer prüfen, dass das Modal die Abfrage wirklich übernimmt.

**Nach dem Löschen bleibt man, wo man war.** Vorher stand in zwei Pfaden fest
`setActiveTab('home')` — wer aus „İlanlarım" heraus löschte, landete auf der Startseite und
verlor den Ort, an dem er gerade arbeitete. Jetzt merkt sich `loeschHerkunftRef` beim
Öffnen eines Inserats (`selectProduct`) und beim Öffnen der Bearbeiten-Maske, woher der
Nutzer kam; nach dem Löschen führt der Weg dorthin zurück: `dashboard` → Panel,
Reiter „İlanlarım"; `profil` → Profilseite; sonst in die gewählte Kategorie und erst als
letztes auf die Startseite.
*Belegt:* Löschen über „Düzenle" aus İlanlarım → bleibt auf `#/panel/ilanlarim`. Karte im
Dashboard öffnen, auf der Detailseite „Sil" → ebenfalls zurück auf `#/panel/ilanlarim`
(vorher landeten beide Wege auf `#/`). Abbrechen löscht nichts und lässt die Maske offen.

**Navigation nach dem Löschen — zweiter Anlauf, jetzt über die Browser-Historie.**
Der erste Versuch merkte sich die Herkunft in einem Ref (`loeschHerkunftRef`). Das hielt
nur, solange die Seite nicht neu geladen wurde — nach einem Reload oder beim Einstieg über
einen geteilten Link war die Herkunft weg und der Nutzer landete doch wieder auf der
Startseite. Der Ref ist entfernt.

Jetzt gilt eine einzige Regel in `nachDemLoeschen()`: **nur navigieren, wenn gerade die
Detailansicht genau dieses Inserats offen ist** — die kann nicht stehen bleiben. Wird aus
einer Liste heraus gelöscht (Panel „İlanlarım", Profilseite), bleibt die Ansicht wie sie
ist und nur die Liste baut sich neu auf. Für den Detailfall übernimmt der vorhandene
`zurueck()`-Helfer: er nutzt die Browser-Historie und führt dorthin, wo der Nutzer wirklich
herkam. Gibt es keinen eigenen Verlauf (Reload, geteilter Link), geht es ins Panel statt auf
die Startseite — wer sein eigenes Inserat löscht, verwaltet Inserate.

**Wichtig dabei:** `selectedListing` wird in diesem Zweig **nicht** geleert. Sonst sieht der
Effect „details ohne Inserat → Startseite" den Zwischenzustand und springt nach Hause,
bevor `popstate` die richtige Ansicht herstellt.

*Belegt, live auf kapbeni.com:* Panel → Düzenle → Sil → `#/panel/ilanlarim` (Liste 7 → 6).
Panel → Karte → Detail → Sil → `#/panel/ilanlarim`. Detail nach Seiten-Neuladen → Sil →
`#/panel/ilanlarim`. Profilseite → Sil → `#/profil`. Kategorie → Detail → Sil →
`#/kategori/elektronik`. Auf 390 px ebenso.

**Dabei die eigentliche Ursache gefunden: ein Fehlschlag von `/api/auth/ben` warf den Nutzer
aus seiner Sitzung.** `AuthContext` löschte den Token bei **jedem** Fehler:
```js
.catch(() => { localStorage.removeItem('sg_token'); setToken(null) })
```
Gleichzeitig lag auf `/api/auth` ein Limit von **20 Anfragen je 15 Minuten** — und
`GET /auth/ben` läuft bei jedem Seitenaufruf mit. Nach rund zwanzig Seitenaufrufen kam 429,
der Token flog raus, `isLoggedIn` ist `!!user` und damit false: der Nutzer sah sich plötzlich
abgemeldet auf der Startseite. Das erklärt das gemeldete Symptom besser als jeder Redirect
im Lösch-Handler.

Zwei Korrekturen:
- `api/src/index.js`: das enge Limit gilt jetzt nur für `/api/auth/giris` und
  `/api/auth/kayit` (Zugangsdaten, Brute-Force-Schutz bleibt: 20 je 15 Minuten).
  `/api/auth/ben` ist ein billiger, angemeldeter Lesezugriff und bekommt 60 je Minute.
- `context/AuthContext.tsx`: nur eine **echte** Ablehnung (401) beendet die Sitzung. Bei
  einem 429, 500 oder Netzaussetzer bleibt der Token liegen und es wird einmal nachgefasst.
*Belegt:* 30 Aufrufe von `/auth/ben` → 30 × 200; 25 Fehlanmeldungen an `/auth/giris` →
20 durchgelassen, 5 × 429.

---

### ⚠ Vorfall 2026-09-12 — vier echte Inserate durch einen Testfehler gelöscht

**Was passiert ist.** Beim Prüfen der Lösch-Navigation habe ich Browser-Tests gegen die
Live-Seite gefahren. Der Selektor griff daneben:
```js
[...document.querySelectorAll('div.relative')].filter(x => /ZZ Redirect/.test(x.innerText))
```
`div.relative` trifft nicht nur die einzelne Karte, sondern auch **jeden umschließenden
Container**, dessen Text irgendwo „ZZ Redirect" enthält. `k[0]` war deshalb der äußerste
Container, und `k[0].querySelector('img')` bzw. `…querySelector('button…')` landete auf der
**ersten Karte im Raster** — nicht auf dem Testinserat.

**Betroffen** (alle Konto `users.id=1`, laut `audit_log`):
| id | Titel | Zustand | Zeit |
|---|---|---|---|
| 23 | Matbaa Isler A5 1000 Adet | pasif | 11:42:43 |
| 13 | Asus Notebook | pasif | 11:42:55 |
| 11 | Asus Notebook | pasif | 11:46:27 |
| 12 | Asus Notebook | **aktif** | 12:04:31 |

**Wiederhergestellt:** ids 11, 12, 13 samt Fotozeilen aus
`/opt/_archiv/kapbeni-freeze-20260911-134115`, mit ihren ursprünglichen IDs, in einer
Transaktion; `ilanlar_id_seq` nachgezogen. Der Bestand entspricht danach wieder exakt dem
Freeze (11 Inserate, 9 aktiv, keine verwaisten Fotozeilen).

**Nicht wiederherstellbar:** `Matbaa Isler A5 1000 Adet` (id 23, uuid
`7753dd06-116a-48b1-80d5-08ed2c65ed0b`). Es wurde am 12.09. um 09:09 angelegt — nach dem
letzten Freeze. Das `audit_log` hält nur das Moderationsergebnis fest, keinen Inhalt; die
Bilddatei wurde beim Löschen mit entfernt. Bekannt sind nur Titel, Eigentümer, Zustand
(`pasif`) und dass es ein Foto hatte.

**Lehren, die ab jetzt gelten:**
1. **Keine schreibenden Browser-Tests gegen kapbeni.com.** Der Teststand `:3003` liefert
   dasselbe Bundle und dieselbe API; es gab keinen Grund, live zu testen.
2. **Testdaten gehören dem Testkonto** (`users.id=15`), nie dem echten Konto. Dann trifft
   ein danebengreifender Selektor im schlimmsten Fall wieder nur Testdaten.
3. **Selektoren müssen die Karte treffen, nicht irgendeinen Vorfahren.** Verlässlich ist der
   Weg über das Titel-Element und `closest()`, nicht ein Filter über `innerText` eines
   Containers.
4. **Vor zerstörenden Testläufen einen Freeze ziehen** — der vorhandene war einen Tag alt,
   und genau das eine Inserat, das dazwischen entstand, ist verloren.

**Zu große Videos werden verkleinert statt abgelehnt.** Vorher wies die Maske alles über
20 MB ab. Jetzt nimmt der Server bis **100 MB** an und rechnet herunter, was über 20 MB liegt.

*Gemessen* auf dieser Maschine (6 Kerne, ffmpeg 6.1.1, kein nutzbarer GPU-Encoder), Quelle
65 MB / 1080p / 30 fps / 40 s:

| Ziel | Wanduhr | CPU | RAM | Ergebnis |
|---|---|---|---|---|
| **720p CRF 28** | **17,7 s** | 80,6 s (≈4,6 Kerne) | 268 MB | **10,8 MB** |
| 720p CRF 26 | 18,0 s | 85,3 s | 268 MB | 16,5 MB |
| 1080p CRF 30 | 28,3 s | 129,4 s | 452 MB | 36,7 MB |

Daher 720p bei CRF 28. Die Rechenzeit skaliert praktisch linear: eine Minute Material ≈ 27 s.
Live belegt: 65 MB → **11 MB in 15,8 s**, 1280×720 h264.

*Umsetzung* — `api/src/lib/video.js` (neu) plus `videoUebernehmen()` in `routes/ilanlar.js`:
- **ffmpeg läuft als eigener Prozess**, blockiert die Ereignisschleife also nicht. Die Grenze
  ist die CPU, nicht Node.
- Höchstens **2 gleichzeitige Läufe** (eine eigene kleine Schlange, kein fremdes Paket) —
  einer belegt schon ~4,6 von 6 Kernen. Harte Zeitgrenze 5 Minuten je Lauf.
- **Das Video geht auf die Platte, nicht in den Arbeitsspeicher.** multer lief mit
  `memoryStorage`; bei 100 MB läge die Datei vollständig im RAM des einen API-Prozesses, und
  die Maschine hat knapp 3 GB. Eine eigene Storage-Weiche schickt nur das Feld `video` auf
  die Platte, Bilder bleiben im Speicher (sharp arbeitet ohnehin auf Puffern).
- **Ein iPhone-MOV wird jetzt immer umgerechnet.** Vorher landete es unverändert unter der
  Endung `.mp4`, der Container blieb aber QuickTime.
- Im Bearbeiten-Pfad läuft das Umrechnen **vor** der Transaktion und schreibt ins
  Zwischenverzeichnis; verschoben wird erst nach dem COMMIT — dieselbe Ordnung wie bei den
  Bildern.
- nginx: `client_max_body_size` 60M → **120M**, `proxy_read_timeout` und `proxy_send_timeout`
  auf **300 s** (die Vorgabe von 60 s hätte die Verbindung mitten im Umrechnen gekappt).

**Dabei gefunden: ein kaputtes Video ging als 201 durch.** Eine beliebige Datei mit dem
MIME-Typ `video/mp4` wurde ungeprüft abgelegt, solange sie klein genug war — das Inserat
meldete „İlanınız yayında!", die Galerie zeigte ein totes Element. Der MIME-Typ kommt aus dem
Multipart-Header des Clients und sagt nichts über den Inhalt. `videoLib.pruefen()` lässt jetzt
**ffprobe** über die Datei laufen, **vor** dem Anlegen. Belegt: kaputte Datei → 400, kein
Geisterinserat.
**Und ein zweiter Fund beim Aufräumen:** bei jedem frühen Abbruch (falsches Format, zu viele
Fotos, Rechtefehler) blieb die Rohdatei im Zwischenverzeichnis liegen, weil
`videoUebernehmen()` gar nicht erst lief. Das Aufräumen hängt jetzt an `res.on('finish')` und
greift damit unabhängig vom Ausgang. Belegt: drei Fehlschläge hintereinander → 0 Reste.

---

**„Konumu Kullan" in der Erstellmaske.** Neuer Knopf über den Feldern Şehir/İlçe. Bei
erteilter Freigabe werden beide vorbelegt; verweigert der Nutzer, bleibt die Auswahl von Hand
unverändert möglich.

*Befund vorweg:* Şehir/İlçe sind zwei `<select>` aus der **statischen** Datei
`data/cities.ts` (80 Städte — Aksaray fehlt —, 971 Bezirke, **keine Koordinaten**). Die DB hat
saubere Tabellen `iller` (81) und `ilceler` (973), ebenfalls ohne Koordinaten, und
`ilanlar.il_id`/`ilce_id` sind überall NULL. Die Routen `/api/iller` benutzt kein Frontend.
Ein Koordinaten-Datensatz existiert nirgends, PostGIS ist nicht installiert.

*Gewählter Weg:* Nominatim, aber **über den eigenen Server** — neue Route
`GET /api/iller/konum?lat=&lon=`. Drei Gründe: die Position des Nutzers geht nicht direkt an
einen Dritten (OSM sieht nur unsere Server-IP), der von Nominatim verlangte User-Agent lässt
sich nur serverseitig setzen (im Browser wird der Header verworfen — `pages/Discover.tsx`
versucht es bis heute vergeblich), und wir können zwischenspeichern und die Regel von
höchstens einer Anfrage je Sekunde einhalten.

Die Antwort wird gegen `iller`/`ilceler` geprüft, statt sie zu übernehmen. Zwei Eigenheiten
sind eingebaut: Nominatim stellt dem Bezirk oft den Provinznamen voran („Nevşehir Merkez" →
unsere Liste führt „Merkez"), und Schreibweisen weichen ab — deshalb eine türkisch-bewusste
Faltung (`İ/I/ı→i`, `ş→s`, `â→a` …), identisch auf beiden Seiten.

*Belegt* (lesend über HTTPS, ohne Absenden): Kadıköy → İstanbul/Kadıköy · Antalya →
Antalya/Muratpaşa · Göreme → Nevşehir/Merkez · Paris → 404 mit klarer Meldung · ungültige
Koordinaten → 400 · zweiter Aufruf derselben Position 37 ms aus dem Zwischenspeicher.
Verweigerte Freigabe → „Konum izni verilmedi…", Auswahl weiter bedienbar.

**Wichtig für künftige Tests:** Geolocation verlangt einen **sicheren Kontext**. Auf dem
Teststand `http://192.168.50.100:3003` verweigert der Browser grundsätzlich — der Knopf lässt
sich dort nicht prüfen. Die Prüfung lief deshalb rein lesend über `https://kapbeni.com`:
Maske öffnen, Knopf drücken, Werte ablesen, schließen. Kein Absenden, keine Testdaten.

---

**Nach dem Anlegen bleibt man, wo man war.** `App.tsx` hatte im Erfolgszweig von
`submitListing` ein unbedingtes `setActiveTab('home')` — wer aus „İlanlarım" heraus ein
Inserat anlegte, landete auf der Startseite. Dieselbe Regel wie beim Löschen: nur navigieren,
wenn die aktuelle Ansicht nicht stehenbleiben kann. Die Erstellmaske ist ein Overlay **ohne
eigene Route**, die Ansicht darunter kann also immer bleiben — die Zeile entfällt ersatzlos.
Dazu `setListenSignal`, sonst bliebe ein offenes „İlanlarım" veraltet. `selectedListing` wird
dabei nicht angefasst, sonst greift das Sicherheitsnetz „details ohne Inserat → Startseite".
*Belegt:* Anlegen aus `#/panel/ilanlarim` → bleibt dort, Liste 0 → 1.

---

### ⚠ Vorfall 2026-09-12 (zweiter) — Prüf-Agent löschte erneut zwei echte Inserate

Beim Befund zu diesen drei Punkten löschte einer der Prüf-Agenten um 12:31 die Inserate
**id 11 und id 13** (beide „Asus Notebook", `pasif`) über die API mit einem Token für
`users.id=1` — obwohl im Auftrag ausdrücklich stand: *„Testdaten NUR fuer das Testkonto
users.id=15, niemals fuer users.id=1"* und *„Die vorhandenen Inserate (ids 1-8, 11, 12, 13)
NICHT veraendern oder loeschen."* Vermutlich hielt er die zwei gleichnamigen pasiven
Einträge für eigene Rückstände.

Beide wurden erneut aus `/opt/_archiv/kapbeni-freeze-20260911-134115` wiederhergestellt,
mit ihren IDs und Fotozeilen. Stand danach: 12 Inserate, darunter das neue `id 14
„Matbaa El Afisi A5"` des Betreibers, unberührt.

**Verschärfte Regel, ab sofort:** Prüf-Agenten dürfen **überhaupt kein Token für `users.id=1`
erzeugen** — nicht für Lese-, nicht für Schreibzugriffe. Wer Eigentümer-Rechte braucht,
nimmt `users.id=15`. Ein Verbot, bestimmte Datensätze anzufassen, reicht nicht: es setzt
voraus, dass der Agent sie zuverlässig erkennt.

**Bilder-Modal (Lightbox) auf der Detailseite.** Ein Klick auf das Produktbild öffnet die
Bilder gross: durchblätterbar mit Pfeilen, Pfeiltasten, Wischen und Vorschaukacheln;
schliessbar per X, Klick daneben und Escape. Der Hintergrund scrollt nicht mit.

*Keine zweite Datenquelle:* Die Lightbox nutzt dieselbe Liste `stationen` wie die Galerie
auf der Seite. Dafür musste sie aber erst erreichbar werden — sie stand in einer **sofort
ausgeführten Funktion mitten im JSX**, und `stationen`, `i` und `springe` lebten nur
innerhalb dieses Render-Ausdrucks. Aus einem `useEffect` (Tastatur) oder einem über
`createPortal` gerenderten Modal war daran nicht heranzukommen. Jetzt auf Komponentenebene:
`stationen` als `useMemo`, `springe` als `useCallback`.

**Dabei ein bestehender Fehler behoben:** `springe` rechnete mit dem rohen `aktiv` statt mit
dem geklammerten Index. Liefert die Detail-Antwort weniger Stationen als vorher (Foto
gelöscht, Video entfernt), stand `aktiv` ausserhalb — und der Pfeil sprang von einer
unsichtbaren Position aus weiter.

*Einzelheiten:* Nur Fotos öffnen die Lightbox, beim Video nicht — dort würde der Klick mit
den eingebauten Bedienelementen kollidieren. Die Hülle folgt `components/OnayModal.tsx`
(Backdrop-Klick, `stopPropagation`, `role="dialog"`/`aria-modal`, Escape) und rendert über
`createPortal` an `document.body` wie die übrigen neun Overlays — sonst hinge sie im
Detail-Container mit seinen Radien und `overflow-hidden` fest. z-Index **100**: belegt waren
bis dahin 30/40/50/60/70/80/90/95 und 200 (Paket-Modal), das aber nie gleichzeitig offen ist.
Wischen und Scrollsperre gab es im Projekt bisher nirgends; beides ist bewusst schlicht
gehalten (waagerechte Strecke ab 50 px, `body.overflow` mit Wiederherstellung beim Schliessen).

*Belegt:* Öffnen → „1 / 2", 2 Kacheln, Scrollsperre aktiv. Pfeil vor → „2 / 2", Pfeiltaste ←
→ „1 / 2", aktive Kachel wandert mit. Escape, Klick daneben und X schliessen, Scrollsperre
wird aufgehoben. Auf 390 px: Tippen öffnet, Wischen ← blättert vor, Wischen → zurück, kein
waagerechter Überlauf. Der Überzug misst `srgb(25,25,25)` — genau die 10 % Durchschein von
`bg-black/90`.

---

**Wasserzeichen auf allen hochgeladenen Inseratsbildern.** Serverseitig beim Verarbeiten,
nicht als CSS-Überlagerung — die liesse sich mit einem Rechtsklick umgehen, weil `/uploads/`
die Originaldatei direkt ausliefert.

*Neu: `api/src/lib/bild.js`.* Beide sharp-Ketten (Anlegen `ilanlar.js:416`, Bearbeiten
`:549`) waren **wortgleich** und wurden zu einem Helfer zusammengezogen. Zwei Kopien hätten
sonst irgendwann auseinandergedriftet, und Bilder aus dem Anlegen sähen anders aus als aus
dem Bearbeiten. Der Helfer gibt immer einen **Puffer** zurück; der Bearbeiten-Pfad braucht
das so, weil dort erst nach dem COMMIT geschrieben wird.

*Werte, an echten Produktfotos verglichen* (Auto, Telefon, Sessel):

| Deckkraft | Wirkung |
|---|---|
| 16 % | auf hellen Flächen fast verschwunden |
| **22 %** | **überall lesbar, Produkt vollständig sichtbar** |
| 28 % | legt sich spürbar über die Ware |

Gewählt: **22 %, diagonal −30°, 65 % der Bildbreite, mittig**. Vorlage ist
`logo-footer.png` (heller Schriftzug, rotes Zeichen) — `logo-navbar.png` ist dunkelblau und
verschwindet auf dunklen Fotos; bei der hellen Fassung trägt wenigstens das Rot überall.

*Kosten, gemessen an einem 4000×3000-Bild über acht Durchläufe:*

```
ohne Wasserzeichen  216 ms je Bild, 30 KB
mit  Wasserzeichen  266 ms je Bild, 35 KB
Aufschlag           +49 ms (+23 %),  Datei +15 %
```

Bei acht Bildern gut 0,4 s — neben der Upload-Dauer nicht wahrnehmbar. Das Zeichen kommt
**nach** dem Skalieren und **vor** der WebP-Kodierung, es gibt also keinen zweiten
Kodierdurchgang. Das gedrehte, abgedunkelte Logo wird je Bildgrösse einmal erzeugt und
wiederverwendet (Zwischenspeicher auf 40 Einträge begrenzt).

**Stolperstein beim Bauen:** Durch die Drehung wächst der Rahmen des Logos — ein 2:1-Logo
bei 65 % Bildbreite ist nach 30° höher als ein querformatiges Bild, und sharp lehnt ein
Overlay ab, das grösser ist als das Ziel (`Image to composite must have same dimensions or
smaller`). Das Zeichen wird jetzt auf 92 % der Bildfläche begrenzt.

**Zweiter Fund, mitbehoben:** Keine der sharp-Ketten rief `.rotate()` auf. Ohne das verwirft
sharp die **EXIF-Ausrichtung**, und WebP trägt kein Orientierungs-Tag — ein hochkant
aufgenommenes Handyfoto blieb dauerhaft quer. Für das Wasserzeichen doppelt wichtig: es sässe
sonst verdreht im Bild.

**Nicht angefasst:** Avatare (`users.js:14`, 400×400 mit `fit:'cover'` und runder Darstellung
— ein Logo wäre unlesbar oder verdeckte das Gesicht) und KYC-Bilder (laufen gar nicht durch
sharp, der Python-Dienst rechnet auf dem Rohbild).

**Kein rückwirkender Lauf** — und die Zahlen stützen das deutlich: von 14 Zeilen in
`ilan_fotograflar` zeigen nur **3** auf lokale Dateien, 9 auf fremde Adressen (Unsplash,
Google-Usercontent) und 2 enthalten Freitext statt eines Pfads. Von den 7 WebP auf der Platte
sind 4 verwaist. Ein Nachtrag beträfe also genau drei Dateien, würde aber unumkehrbar in
vorhandene Bilder schreiben. Wenn es später doch gewünscht ist: eigenes Skript mit Sicherung
und Trockenlauf.

**Wasserzeichen nutzt jetzt das Navbar-Logo.** Quelle gewechselt von
`logo-footer.png` auf `logo-navbar.png` — dieselbe Grafik, die unter
`https://kapbeni.com/logo-navbar.png` ausgeliefert wird.

*Zwei Klarstellungen zum Ausgangspunkt:* Das Wasserzeichen war **nie**
programmatisch nachgebaut; es hat von Anfang an eine echte Logodatei verwendet, nur eben die
helle Fassung. Und die Datei unter der URL ist **byte-identisch** mit der lokalen
(SHA256 `66c837ff…`, 823 692 B) — deshalb bleibt es beim Dateipfad statt eines Netzabrufs:
das Wasserzeichen soll nicht davon abhängen, ob beim Hochladen gerade eine Verbindung nach
außen steht.

*Transparenz geprüft:* `srgba`, 4 Kanäle, `hasAlpha=true`, mittleres Alpha 100. Der Kanal
bleibt beim Einbetten erhalten — `ensureAlpha()` sichert ihn ab, die Drehung bekommt einen
vollständig durchsichtigen Hintergrund, und die Deckkraft wird über den Alphakanal geregelt
(`dest-in`) statt über eine Hintergrundfläche. Gegenprobe an drei Punkten im
Wasserzeichenbereich eines fertigen Bildes: `srgb(196,196,192)`, `srgb(12,12,10)`,
`srgb(153,156,162)` — natürliche Bildwerte, also kein deckender Kasten um das Logo.

Position, Deckkraft und Drehung unverändert: 22 %, −30°, 65 % der Bildbreite, mittig.

*Zur Lesbarkeit:* Der Schriftzug dieser Fassung ist dunkelblau (#253147) statt hell. Auf sehr
dunklen Fotos tritt er zurück; dort tragen das rote Zeichen und die weiße Wagenkontur. Auf
hellen Fotos ist er deutlich besser lesbar als die vorherige Fassung. An drei frisch
hochgeladenen Bildern geprüft (hell, hell, dunkel).

### 2026-11-07

**Bestandsaufnahme nach acht Wochen Pause.** Server, GitHub und kapbeni.com standen
unverändert auf v1.6.1, Arbeitsbaum sauber. Abweichung von dieser Datei: der KYC-Dienst
lauscht auf `0.0.0.0:8001`, nicht nur lokal (ufw hält den Port von außen dicht). Neuer
Zugang für Claude-Sitzungen: Schlüssel `claude_srv` in `/root/.ssh/authorized_keys`.

**Freeze `kapbeni-freeze-20261107-195628`** — 410 MB, Prüfsummen OK, vor allen Änderungen.

**KI-Moderation neu — Claude Haiku statt NVIDIA (v1.7.0).** Drei Ursachen dafür, dass seit
Wochen *keine* Moderation stattfand:
1. NVIDIA hat `meta/llama-3.1-70b-instruct` am 26.08.2026 abgeschaltet (410). Fast alle
   übrigen Modelle antworten für dieses Konto mit 404; das einzig erreichbare
   (`mistral-large-4`) braucht 38–60 s je Aufruf — für das Anlegen eines Inserats untauglich.
2. Der Rückfall `{onaylandi:true, skor:70}` schaltete jedes Inserat ungeprüft frei.
3. **Die Richtung von `skor` war nirgends festgelegt.** Im Test bekam eine eindeutige
   Betrugsanzeige (IBAN-Vorkasse, iPhone für 4.500 TL) **98** — als Risikowert gemeint,
   vom Code (`skor >= 40` → aktiv) als „unbedenklich" gelesen.

Neu in `api/src/services/ai.service.js`, `moderasyonYap()`:
- Modell `claude-haiku-5-5` (überschreibbar per `KAPBENI_MOD_MODEL`), Schlüssel
  `ANTHROPIC_API_KEY` aus `/etc/kapbeni.env`, `@anthropic-ai/sdk` 0.27 → **1.6.0**.
- Antwortformat per JSON-Schema erzwungen (`output_config.format`), `effort: low`,
  Zeitgrenze 20 s, ein Wiederholversuch.
- `skor` ist ausdrücklich ein **Vertrauenswert**: 100 = unbedenklich, 0 = Betrug/Spam.
- Jeder Ausfall (kein Schlüssel, Zeitüberschreitung, 401, 429, Ablehnung, abgeschnittene
  Antwort) liefert `hata: true`. `routes/ilanlar.js` setzt `aktif` nur, wenn die Prüfung
  lief, freigab **und** `skor >= 40`; sonst `moderasyonda`. `ilanlar.ai_karar`
  (varchar 20) kennt dafür zusätzlich `hata`, `ai_score` bleibt dann NULL.

*Belegt* (getrennter Testordner, danach gelöscht): IBAN-iPhone 3 → Warteschlange,
IKEA-Sessel 92 → aktiv, „asdf test" 1 TL 5 → Warteschlange, Kinderwagen 88 → aktiv; je
1–3 s. Falscher Schlüssel → `anahtar geçersiz`, Warteschlange. Nach dem Ausrollen auf dem
Server erneut: Sessel 88 → aktiv.

**Admin-Seite „İlan Onayı"** (`admin/public/index.html`). Die Endpunkte
`GET /admin/api/ilanlar?durum=moderasyonda`, `…/:id/onayla`, `…/:id/reddet` gab es in
`admin/server.js` längst — **keine Oberfläche rief sie auf**. Wartende Inserate wären also
unsichtbar liegen geblieben. Jetzt eigener Menüpunkt unter İlanlar: Karte mit Bild,
Titel, Preis, Nutzer, Beschreibung (HTML-escaped), KI-Begründung und Abzeichen
(„KI-Prüfung ausgefallen" oder „KI-Güven <Wert>" in Rot/Gelb/Grün), Knöpfe Ansehen,
Onayla, Reddet (mit Grund). Die Dashboard-Kachel zeigt „İlan onayı bekliyor".

**Admin-Adresse verlegt (v1.7.1).** Öffentlich jetzt `https://kapbeni.com/kapbeniadmin/admin`.
nginx (`kapbeni.com`-Vhost) streicht `/kapbeniadmin` (`proxy_pass http://localhost:3002/;`),
der Dienst selbst sieht weiter `/admin` — `admin/server.js` blieb unverändert, im LAN gilt
weiter `http://192.168.50.100:3002/admin`. `location /admin` antwortet mit **404**.
IP-Sperre unverändert übernommen. Die Seite rechnet ihre API-Basis jetzt aus der eigenen
Adresse (`location.pathname` bis `/admin` + `/api`), statt fest `/admin/api` zu nehmen —
so funktioniert dieselbe Datei unter beiden Adressen. Sicherung des alten Vhosts:
`/root/kapbeni.com.nginx.bak-20261107`.
*Belegt:* `/admin` → 404, `/admin/api/dashboard` → 404, `/kapbeniadmin/admin` → 200,
`/kapbeniadmin/admin/api/dashboard` → 401 („Giriş gerekli").

**Schlüssel-Eintrag in `/etc/kapbeni.env`** — beim Bearbeiten von Hand war die Datei auf
`0644` gefallen (für alle lesbar); zurück auf `0600`. Sicherung
`/etc/kapbeni.env.bak-20261107` (ebenfalls `0600`).

### 2026-11-08

Arbeitspaket Website + API zu den Abschnitten F, H, L, M der Auftragssammlung (Admin folgt
durch einen späteren Agenten). Sechs Versionen, jede mit eigener Migration unter
`api/migrations/` und vorher `kapbeni-freeze.sh`.

**v1.9.0 — F: Telefon, TCKN, VKN.** Gemeinsame Prüfungen in `api/src/lib/dogrula.js` und
`Kapbeni_Prod/src/src/lib/dogrula.ts` (identische Regeln): `telefonNormalize()` → E.164
`+905XXXXXXXXX` (Nichtziffern weg, führendes `0090`/`90`/`0` ab, genau 10 Ziffern mit 5),
`telefonGoster()` → `+90 5XX XXX XX XX`, `tcknGecerli()` (Stelle 10/11), `vknGecerli()`
(GİB-Algorithmus, gegen echte VKN von Hepsiburada/Trendyol geprüft), `vergiNoGecerli()` (VKN
oder TCKN für Şahıs şirketi). Eingesetzt in `auth/kayit`, neuer Route `auth/kurumsal-kayit`
(AuthModal rief sie schon auf — sie fehlte, 404), `PUT users/profil`, `PATCH ayarlar`,
`gsm/gonder`, `satici-dogrulama`. Frontend: Komponente `components/TelefonInput.tsx` in
Registrierung (bireysel + kurumsal), Ayarlar, Profil-Modal, GSM-Modal. Ayarlar zeigt
Speicherfehler jetzt an (vorher `catch {}`) und geht über `ve.patch` statt rohem fetch.
Kurumsal-Angaben: `firma_adi`, `vkn`, `mersis_no` gab es schon, **`users.vergi_dairesi`** neu;
MERSİS 16-stellig geprüft. **`users.test_verisi boolean default false`** angelegt, `id=15`
markiert. Migration `20261108_01_formulare_telefon.sql` (Funktion `kp_telefon_e164`):
**keine Konflikte** mit `users_phone_key`; umgestellt id 1 und 15; **nicht normalisierbar**
und unverändert: id 5 (`0000000000`) und id 6 (`0500000000`, Demo-Konto) — Platzhalter.

**v1.10.0 — F: İl/İlçe-Combobox.** `data/iller.ts` (`useIller`, `useIlceler`, Modul-Cache,
`tuerkischFalten`), `components/Combobox.tsx` (klappt nach unten, Tippen filtert, freie
Eingabe bleibt, Tastatur), `components/IlIlceAlanlari.tsx` (zwei Zellen, Raster beim
Aufrufer). Ersetzt die statische Liste in SellModal, Ayarlar (Profil + Adresse),
EditProfileModal und Keşfet-Filter. **`data/cities.ts` gelöscht** (80 İl, Aksaray fehlte).
„Konumu Kullan" in der Verkaufsmaske liest jetzt dieselben Tabellen; Keşfet ruft statt
Nominatim direkt aus dem Browser ebenfalls `GET /api/iller/konum` auf.

**v1.11.0 — L: Kundennummer.** `users.musteri_no` (unique, NOT NULL), Sequenz
`musteri_no_seq`, Trigger `trg_musteri_no` → `KP-<Jahr der Registrierung>-<7-stellig>`,
**fortlaufend ohne Neustart pro Jahr** (über 9 999 999 wird nicht abgeschnitten). Weil der
Trigger vergibt, bekommt auch ein künftiger Google-Login automatisch eine Nummer. Bestand
nach `created_at`: id 1 → `KP-2026-0000001`, 5 → …02, 6 → …03, 15 → …04. GRANT auf die
Sequenz für `sattigitti`. API: `/auth/ben`, `/ayarlar`, Registrierung, Login,
`GET /ilanlar/:uuid` (`satici_musteri_no`, `satici_kayit_tarihi`, jetzt auch `satici_uuid`),
`GET /ilanlar` (Liste), `GET /satici/:id/profil` (`musteri_no`, `kayit_tarihi`). Frontend:
`components/UyeRozeti.tsx` (`UyelikChip` „Eylül 2026'dan beri üye" mit tr. Monatsnamen und
Suffix nach Vokalharmonie, `MusteriNo`) im Verkäuferkasten der Detailseite (ersetzt das
hartkodierte „Üyelik Tarihi: 2024"), Profil, Panel-Seitenleiste, Verkäuferprofil.

**v1.12.0 — M: Zustand + Marke.** Vier Codes `sifir | yeni_gibi | az_kullanilmis |
kullanilmis`, Bestand `ikinci_el` → `kullanilmis`, Default `kullanilmis`, CHECK
`ilanlar_durum_check` (NULL erlaubt für Kategorien ohne Zustand). Zentral:
`api/src/lib/ozellik.js` (`DURUM_KODLARI`, `tanimlarGetir`, `ozellikleriPruefe`,
`ozellikleriYaz`, `ilanOzellikleri`) und im Frontend `DURUM_SECENEKLERI`/`DURUM_ETIKET`/
`DURUM_KISA` in `api/index.ts` (alle lokalen Zustandstabellen entfernt). EAV: Feld „durum“
gelöscht; Marke einheitlich `alan_adi='marka'`, `tip='secim'`, freie Eingabe erlaubt
(`serbest`); Listen für 14 Hauptkategorien (Antika ohne Marke; Immobilien/Dienste gibt es im
Baum nicht), immer „Diğer“ am Ende. Fahrzeugfelder (Model/Yıl/KM/…) hängen jetzt an
`araba-araba` bzw. `motosiklet-marka`, damit Ersatzteile/Felgen sie nicht erben. Pflicht nur
noch Model/Yıl/KM bei `araba-araba`. Endpunkt `GET /ilanlar/ozellikler/:id`: Elternkette,
tiefere Ebene gewinnt bei gleichem `alan_adi`, Marke zuerst. POST/PUT speichern `ozellikler`
(JSON `{tanim_id: wert}`) in `ilan_ozellik_degerleri` (Unique-Index ilan+tanim), PUT ersetzt
in derselben Transaktion; Kategorie gewechselt ohne Werte → fremde Werte werden entfernt.
Detail liefert `ozellikler` + `durum_etiket`; Liste filtert `?durum=` (validiert) und
`?marka=`. Meili: Dokument trägt `marka`/`durum`, filterbar (Settings beim Start gesetzt),
`/api/arama?marka=&durum=`; **POST ruft jetzt `syncListing` auf**. SellModal: dynamische
Felder (Marke als Combobox, Select, Zahl), Zustand Pflicht, Knopf „KI ile açıklama öner“
(`/ilanlar/ai/aciklama-oner`, Vorschlag mit „Kullan“). Keşfet: Filter „Durum“.

**v1.13.0 — M: „Hızlı İlan Ver – 3 adımda“.** `components/HizliIlanModal.tsx` im OnayModal-Stil,
drei Schritte (Hazırlık / Başlık & açıklama / Yayınla), „Şimdi ilan ver“ öffnet die
Verkaufsmaske. Eigener History-Eintrag: Browser-Zurück schließt, X geht per
`history.back()`. Im Panel bei İlanlarım (Kopfzeile) und im Leer-Zustand.

**v1.14.0 — H: Kontolöschung.** Ein Weg in `api/src/lib/hesapSilme.js`:
`aktif → silme_bekliyor` (30 Tage) `→ silindi`. Antrag setzt laufende Inserate auf `pasif`
und merkt den alten Zustand in **`ilanlar.silme_oncesi_durum`**; Token werden sofort ungültig.
Anmeldung in der Frist widerruft (Inserate zurück, Hinweis `bilgi` in der Login-Antwort,
AuthModal zeigt ihn). Cron täglich 03:30 (Europe/Istanbul) in `lib/cron.js` anonymisiert:
Name, E-Mail (`silindi+<id>@silindi.kapbeni.invalid`), Telefon (`silindi-<id>`), TCKN-Hash,
TCKN als VKN, Ansprechpartner, Adresse, IBAN, Avatar u. a.; Passwort unbrauchbar, Inserate
`pasif`/`yayin_durum='kaldirildi'`, Adressen gelöscht, **musteri_no bleibt**. Zahlungen/
Rechnungen unberührt. `DELETE /api/users/me` läuft in denselben Ablauf. audit_log:
`hesap.silme_talebi`, `hesap.silme_iptal`, `hesap.anonimlestirildi`. Spalten für den Admin:
`durum`, `silinme_istegi`, **`silindi_at`** (neu). Bestätigungsmail über `utils/mailer.js`
(nicht an Testkonten). Login vergleicht E-Mail jetzt ohne Groß-/Kleinschreibung.

**Tests** — `api/tests/` (`node --test --test-concurrency=1 tests/`, 14 Tests, alle grün):
`_hilfe.js` erzeugt Token nur für Konten mit `test_verisi=true` und **verweigert id=1**.
Schreibende Tests legen eigene Konten unter `@test.kapbeni.com` bzw. ein eigenes Inserat
des Testkontos an und räumen sie wieder ab. Oberfläche: `api/tests/ui/masken.js`
(Playwright, 390 px und 1280 px, Szenarien iller, musteri, satis, hizli, silme; Fotos unter
`/tmp/kp-ui/`). Braucht `playwright-core` unter **`/opt/_pwtest`** (außerhalb des Repos) und
das vorhandene Chromium in `~/.cache/ms-playwright`. Achtung Rate-Limit `/api` 120/min:
Node-Tests und UI-Tests nicht direkt hintereinander ohne Pause laufen lassen.

**Arbeitspaket Admin (Auftragssammlung N, B, C) — v1.15 bis v1.21.** Sieben Versionen, je
eine Migration `api/migrations/20261108_05…08`, vor der ersten Datenmigration Freeze
`kapbeni-freeze-20261108-001313`.

*v1.15.0 — Sidebar nach Cankartım (B).* `admin/public/index.html`, Konfiguration `SIDEBAR`
(Gruppen TEMEL, PAZARYERİ, DESTEK, MUHASEBE & FİNANS, SİSTEM, GITHUB/DEPLOY; alle vorhandenen
Seiten einsortiert). Kopf mit `img/kapbeni-logo-acik.webp` und rotem Balken „YÖNETİM PANELİ“
(`#b61722`), Gruppen klappbar (`localStorage kp_sb_gruplar`), Zähler in Klammern aus
`GET /admin/api/sidebar-sayac` (İlan Onayı, Şikayetler, Riskli Mesajlar, KYC, Kurumsal Onay,
Destek; alle 60 s, Header `X-Kp-Arka`), Plakette YENİ 14 Tage ab `yeni:'JJJJ-MM-TT'`, Leiste
auf 72 px (`kp_sb_daralt`), Breite per Ziehen 220–420 px (`kp_sb_genislik`), am Handy
Schublade mit ☰. Fuß „Kap Beni vX · Commit“ aus `GET /admin/api/bau` (öffentlich; Hash per
`git rev-parse`, 60 s Cache — deploy.sh committet erst nach dem Neuladen). Vorbereitete
Einträge `hazirlaniyor:true` (Müşteri Akte, Medya Motoru, Yedekleme, Deploy Yönetimi, Test
Sunucu) zeigen „Hazırlanıyor“. **Hash-Routing** `#/<seite>[/<arg>]` (`aktuelleRoute`,
`routeAnwenden`, `hashchange`); Kundendetail `#/kullanicilar/<id>`; Alias `#/apibaglantilar`
→ `#/entegrasyonlar`. Logos als WebP unter `admin/public/img/` (aus `Kapbeni_Prod/src/public`,
mit sharp beschnitten/verkleinert), Static zusätzlich unter `/admin` (`index:false,
redirect:false` — sonst 301 auf `/admin/`, deploy.sh bricht ab). `admin_users.test_verisi`
neu (Migration 05).

*v1.16.0 — Entegrasyonlar (C).* Kern `api/src/lib/entegrasyon.js` (von API **und** Admin
benutzt): Anbieter claude, iyzico, smtp, resend, turnstile, google_musteri, google_admin,
netgsm (vorbereitet), r2 (vorbereitet), meilisearch, nominatim. Tabelle
`entegrasyon_ayarlari` (Migration 06): `credentials` = AES-256-GCM-Umschlag `{v,iv,tag,ct}`
mit **`INTEGRATION_ENCRYPTION_KEY`** (neu in `/etc/kapbeni.env`, per `openssl rand -hex 32`
erzeugt, 0600; Sicherung `/etc/kapbeni.env.bak-20261108-entegrasyon`). Lesereihenfolge je
Feld DB → .env → Standard, Herkunft wird angezeigt; Geheimfelder nur maskiert `••••1234`,
leer/Maske beim Speichern = unverändert, `__SIL__` leert. Cache 10 s je Prozess (Änderungen
aus dem Admin erreichen die API nach ≤ 10 s). Readiness wie Cankartım: Devre Dışı / Eksik /
Hazır / Doğrulanmış (letzter Test ok und nach der letzten Änderung). Tests lesend: Claude
`models.retrieve`, iyzico `installmentInfo` per IYZWSv2-Signatur **immer Sandbox** solange
nicht prod (Modus live auf Staging wird abgelehnt), SMTP `verify`, Resend `/domains`,
Turnstile `siteverify` (Testschlüssel bzw. Dummy-Token), Google Token-Endpunkt mit
unbrauchbarem Code (`invalid_grant` = Zugang stimmt), Meili `/health`+`/indexes`, Nominatim
reverse. API: `GET /admin/api/entegrasyonlar`, `POST …/:provider`, `POST …/:provider/test`,
`GET …/claude/modeller` (Modellliste). Speichern/Test nur `super_admin`; audit_log nur
Feldnamen. `/admin/api/api-durum` → 308 auf `entegrasyonlar`, `api-test` → 410. Claude-Modell
und An/Aus wirken in `services/ai.service.js` (`claudeAyar`). **Meili-Schlüssel** aus
`meili.js` entfernt → `MEILI_HOST`/`MEILI_MASTER_KEY` in `/etc/kapbeni.env` (Wert unverändert
übernommen). Nominatim-User-Agent aus der Integration (`routes/iller.js`).

*v1.17.0 — Admin-Login (N).* Zweigeteilt wie Medical: links `#1a2e4a` mit weißer Logo-Karte
(„Kap Beni – Yönetim Paneli“, „Test Staging Server“), rechts Staging-Banner, „Yönetici
Girişi“, Karte E-posta/Şifre/Turnstile-Platz/„Giriş Yap“/„Şifremi unuttum“, „Google ile
giriş“ (deaktiviert, „Yakında“), Hinweise yetkili personel + IP-Protokoll, Fuß Version ·
Commit, Compendus-Logo, „© Compendus Ltd. Şti. — …“. Unterseiten `#/giris`,
`#/sifremi-unuttum`, `#/yeni-sifre?t=`. Öffentlich `GET /admin/api/giris-yapilandirma`.
**Sitzungen** `admin_oturumlar` (Migration 07): Token trägt `sid`, `adminAuth` prüft Sitzung
(offen, nicht abgelaufen, Admin aktiv); alte Tokens ohne `sid` → 401 (jeder Admin musste sich
einmal neu anmelden). `POST /admin/api/cikis` schließt serverseitig, `GET /admin/api/ben`.
Jeder Versuch mit IP im audit_log (`admin.giris`, `admin.giris_hata`). Nebenbei: Eingabefelder
bekamen wieder Innenabstand (Tailwind-Preflight setzte `padding:0`, Selektoren mit `:not()`).

*v1.18.0 — Bildschirmsperre (N).* 15 min ohne Aktivität (Maus/Tasten/Scroll/Touch; Herzschlag
`POST /admin/api/aktivite` höchstens 1×/min) → `POST /kilitle`, Overlay mit Blur, Inhalt von
`#view` wird geleert; links Uhr, Datum tr, Compendus-Karte, KVKK-Hinweis; rechts Logo, „Ekran
kilitli“, Admin-Karte (Initialen, Name, Rolle), Passwort, „Kilidi aç“, „Başka kullanıcıyla
giriş / Çıkış“; Knopf „🔒 Kilitle“ oben. **Serverseitig**: `adminAuth` sperrt selbst, wenn
`son_aktivite` > 15 min (Hintergrundabrufe mit `X-Kp-Arka: 1` zählen nicht), und antwortet
gesperrt mit **423** außer `/ben`, `/kilit-ac`, `/cikis`, `/kilitle` — die Sperre übersteht
Reload. `POST /kilit-ac`: bcrypt, Limit 10 Fehlversuche/15 min je IP
(`skipSuccessfulRequests`), nach 5 Fehlern in der Sitzung wird sie geschlossen; audit
`admin.kilit`, `admin.kilit_ac`, `admin.kilit_ac_hata`, `admin.kilit_cikis`.

*v1.19.0 — Şifremi unuttum (N).* `admin_sifre_sifirlama` (Migration 08): Token 32 Byte
base64url, nur SHA-256 gespeichert, 30 min, einmal nutzbar (atomares UPDATE), ältere offene
Tokens verfallen. `POST /admin/api/sifre-unuttum` (5/15 min je IP, Antwort immer „Eğer bu
e-posta kayıtlıysa …“, audit `admin.sifre_unuttum` mit `bulundu`), `GET …/sifre-yenile/
kontrol`, `POST …/sifre-yenile` (≥ 10 Zeichen, groß, klein, Ziffer, nicht der E-Mail-Name;
schließt alle Sitzungen des Admins; audit `admin.sifre_yenilendi`). Link
`${ADMIN_PUBLIC_URL|https://kapbeni.com/kapbeniadmin/admin}#/yeni-sifre?t=…`.
**`api/src/utils/mailer.js` neu**: Resend (live) > SMTP (live, Rückfall `SMTP_*` aus .env) >
nur Protokoll; `logIcerik` (Reset-Link) steht nur außerhalb prod im pm2-Log. Rückgabe
`{gonderildi,kanal}`. Die Maske zeigt „gönderilmez, yalnızca sunucu günlüğüne yazılır“,
solange kein Kanal steht — heute der Fall.

*v1.20.0 — Turnstile (N).* Admin-Login, Şifremi unuttum (Admin), Kunden-Login, Bireysel- und
Kurumsal-Registrierung (`components/Turnstile.tsx` im AuthModal, `authApi.login/register`
mit `turnstile`). Öffentlich `GET /api/auth/yapilandirma` (Site-Key, Google-Status).
Server: `entegrasyon.turnstileDogrula()` — `test` (Standard) = offizielle Testschlüssel, keine
Prüfung; `live` = `siteverify`, ohne/abgelehntes Token 400 (`alan:'turnstile'`); `disabled`
oder fehlende Schlüssel = keine Prüfung. Das Widget rendert in einer Shadow-DOM — Tests
prüfen `input[name="cf-turnstile-response"]`, nicht das iframe.

*v1.21.0 — Google-Login vorbereitet (N).* Knöpfe im Admin-Login und AuthModal sichtbar,
deaktiviert mit „Yakında“, bis die Integration live und vollständig ist. Gerüst:
`GET /api/auth/google/baslat|callback` und `GET /admin/api/google/baslat|callback` (sonst
404), state als JWT (10 min), Code-Tausch + `tokeninfo` (aud, email_verified) in
`entegrasyon.googleCodeTausch`. Kunde: Konto per `google_id`/E-Mail, sonst Neuanlage
(`musteri_no` per Trigger, Telefon-Platzhalter `g-<sha1>` — offen, s. Backlog), Rückkehr
`/#/google-giris?token=` (AuthContext übernimmt). Admin: nur `izinliler` (E-Mail oder
`@domain`) **und** vorhandenes aktives `admin_users`-Konto, keine Neuanlage.

*Tests:* `api/tests/n_entegrasyon`, `n_admin_giris`, `n_admin_kilit`, `n_admin_sifre`,
`n_turnstile`, `n_google` (Suite jetzt 20 Tests, alle grün). `_hilfe.js`: `adminGiris()`,
`adminApi()` — nur Test-Admin `ui-test-admin@test.kapbeni.com` (`admin_users.id=3`,
`test_verisi=true`, Passwort zufällig in `/root/kp-admin-test.pw`, 0600). **Nach den Tests
deaktiviert** (`aktif=false`); für neue Läufe vorher `UPDATE admin_users SET aktif=true WHERE
id=3 AND test_verisi` und danach wieder aus. UI: `api/tests/ui/admin.js` (Szenarien sifre,
kilit, giris, entegrasyonlar, sidebar; 390/1280 px; `/tmp/kp-ui/admin-*.png`) und Szenario
`turnstile` in `masken.js`. Achtung: `pm2 reload a b` lädt nur `a` — Dienste einzeln neu
laden. Admin-Limits (Login 20, Entsperren 10, Şifremi unuttum 5 je 15 min) sind
In-Memory und setzen sich beim Neustart des Admins zurück.

**Arbeitspaket Kundenakte (Auftragssammlung A, G, H-Admin, L, M-Admin) — v1.22 bis v1.26.** Migrationen
`api/migrations/20261108_09…11`, Freezes `kapbeni-freeze-20261108-005729` (vor v1.22) und
`…-011444` (vor dem Seed).

*v1.22.0 — A: IP- und Ereignisprotokoll.* Tabelle **`musteri_olaylari`** (user_id FK CASCADE, olay,
hedef_tip, hedef_id, ip, sehir, ulke, isp, cihaz, tarayici, os, user_agent, detay, created_at; Indizes
user+zeit, zeit, ip, olay). Zentral **`api/src/lib/olay.js`**: `istemciIp(req)` (X-Real-IP **nur**
vom lokalen nginx), `geoBul(ip)` offline mit **geoip-lite** 1.4.10 (Il über den Regionscode = Plaka
aus `iller`, private IPs „Yerel ağ“, sonst „—“), `uaCoz()` mit **ua-parser-js 1.0.41** (MIT; v2 ist
AGPL — nicht hochziehen), `yaz()`/`kaydet()` (wirft nie, blockiert nie). ISP kennt geoip-lite nicht
→ „—“ (GeoLite2-ASN bräuchte einen MaxMind-Schlüssel, offen). Geschrieben bei: kayit, giris,
giris_basarisiz (mit sebep), ilan_olustur/duzenle (auch `PATCH /:id/fiyat`)/sil, ilan_kaldirildi,
ilan_reddedildi, mesaj (mit tehlikeli), teklif, sikayet, belge (KYC submit), hesap_silme_talebi,
hesap_askiya/aktif (Admin). `services/geoService.js` ruft **ip-api.com nicht mehr** auf (keine
Kunden-IP an Dritte) und schreibt zusätzlich weiter `kullanici_girisler`. Cron 04:00 löscht
Einträge > 2 Jahre (5651).

*v1.23.0 — G: Archiv beendeter Inserate.* Tabelle **`ilan_arsiv`** (Snapshot: Titel, Beschreibung,
Preis, Kategorie, Marke, Zustand, Ort, Merkmale, `bilder [{url, arsiv}]`, video, grund
`silindi|reddedildi|admin_kaldirdi|hesap_kapatildi`, grund_detay, kaynak, admin_id, ip, Zeiten).
**`api/src/lib/ilanArsiv.js`** ist der **eine** Löschweg (`ilanSilVeArsivle`) für Eigentümer
(`DELETE /api/ilanlar/:uuid`), SPA-Admin (`DELETE /api/admin/ilanlar/:uuid`) und Express-Admin
(`DELETE /admin/api/ilanlar/:uuid`, Grund Pflicht). Erhalten: Besitzprüfung (404), 409 bei offener
Transaktion (jetzt in der Transaktion mit `FOR UPDATE`), Belege `ilan_id=NULL`, Gebote gehen mit,
Dateien erst nach COMMIT, Meili-Delete, audit_log. Dateien werden **verschoben** nach
`/var/www/kapbeni/uploads/archiv/<musteri_no>/<uuid>/` (Namensschranke `<uuid>_` wie früher);
Ablehnen (`/admin/api/ilanlar/:id/reddet`) **kopiert** (Inserat bleibt). Kontoanonymisierung
(`hesapSilme.anonimlestir`) archiviert jetzt alle Inserate (`kontoArsivle`, Fotozeilen weg).
**Nie öffentlich:** API-Static sperrt `/uploads/archiv`, `/uploads/kyc_temp`, `/uploads/belgeler`
(404), nginx `location ^~ /uploads/archiv/ { return 404; }` in `kapbeni.com` und `kapbeni-prod`
(Sicherungen `/root/<vhost>.nginx.bak-20261108-arsiv`). Admin sieht Bilder über
`GET /admin/api/arsiv/dosya/:id/:n?t=` — `<img>` kann keinen Bearer senden, daher kurzlebiges
signiertes Token (30 min, mit `sid`; Sitzung muss offen und entsperrt sein). Cron 04:00 löscht
Snapshots > 2 Jahre samt Dateien.

*v1.23.1 — Rate-Limit je echter IP.* `api/src/index.js` hatte keinen `keyGenerator`: hinter nginx
teilten sich **alle** Besucher ein Limit (z. B. 20 Anmeldungen/15 min für die ganze Seite). Jetzt
Schlüssel = `olay.istemciIp`. Dabei: einige API-Dateien trugen nach dem Sync CRLF — auf LF
normalisiert. **Achtung für Agenten:** Python unter Windows schreibt mit `open(...,'w')` CRLF;
`newline=''` benutzen.

*v1.24.0/1.24.1 — L: Testkunden.* Migration 11: **`users.cinsiyet`** (`k`/`e`/NULL, CHECK) und
**`musteri_belgeleri`** (tur, dosya_url, durum bekliyor/onayli/reddedildi, red_sebebi, gecerlilik,
inceleyen_admin). Seed **`api/scripts/seed-testkunden.js`** (idempotent; `--sil` entfernt nur die 8
Konten per E-Mail-Liste **und** `test_verisi`, samt Inseraten, Dateien, Archiv, Ereignissen,
Nachrichten, Geboten, Beschwerden): Ayşe Yılmaz (k, aktiv), Mehmet Demir (e, nicht aktiv, riskante
Nachrichten, KYC manuell), Kaya Elektronik (kurumsal, onaylı, 10 Inserate), Zeynep Arslan (k, nicht
aktiv), Emre Çelik (e, **Löschantrag** vor 12 Tagen), Deniz Oto (kurumsal, Onay offen), Burak Şahin
(e, **askida**), Elif Koç (k, aktiv, **E2E-Konto**). TCKN/VKN gültig erfunden, Telefon
`+90555001000x`, `@test.kapbeni.com`, 29 Inserate über 9 Hauptkategorien mit Marke/Zustand,
Bilder selbst erzeugt (SVG-Fläche + Text, durch `lib/bild.js`), teils in İlan Onayı, 7 archiviert
(gelöscht/Admin/abgelehnt), ~200 Ereignisse über Wochen mit verschiedenen IPs/Geräten. Passwörter
**nur** in `/root/kp-testkunden.txt` (0600); das E2E-Konto zusätzlich in
**`/root/kp-e2e-testkunde.txt`** (0600). Erneut anlegen: `node api/scripts/seed-testkunden.js`.

*v1.25.0 — A: Kundenliste und Kundenakte* (Teile 3 und 4 in einer Version, sie teilen
`admin/musteri.js` und die Admin-Seite). Sidebar TEMEL → **Müşteriler** (Bireysel, Kurumsal,
Kurumsal Onay, KYC İstekleri); „Müşteri Akte – Hazırlanıyor“ entfernt, `#/kullanicilar[/<id>]`
leitet um. **Liste** `GET /admin/api/musteriler` serverseitig: Suche Nummer/Name/Firma/E-Mail/
Telefon (`telefonNormalize` + Ziffern)/VKN/IP, Filter Tip, Status (aktif 28 Tage / aktif değil /
silme_bekliyor / silindi / askıda), Zeitraum, Test verisi, Sortierung (Whitelist), Seiten, KPI;
Filter stehen in der Adresse (`replaceState`) — Zurück aus der Akte stellt sie wieder her.
**Akte** `#/musteri/<no>/<reiter>` (Reiter per Hash, Zurück geht zum vorigen Reiter): Kopf mit
Abzeichen (rot k / blau e / gelb kurumsal / grau ohne Angabe), pulsierendes AKTİF (letztes Inserat
inkl. Archiv ≤ 28 Tage), rotes „Silme talebi · X gün kaldı“ / „Müşteri ayrıldı“, Askıda, TEST;
sechs Kacheln, Gewerbe-Block (VKN-Prüfung). Reiter Özet (Geschlecht pflegbar), Zaman çizelgesi
(`musteri_olaylari` + ältere Inserate + erhaltene Gebote + Kontovorgänge aus audit_log;
Tageskarten, nur neuester Tag offen, Filter-Chips öffnen passende Tage, Tageschips springen und
blinken, Blok/Liste/Kutucuk in `localStorage kp_akte_gorunum`), İlanlar (Bilder direkt aus
`ilan_fotograflar`, beendete aus dem Archiv, Admin „Kaldır“ mit Grund), Mesajlar (riskante rot),
Teklifler, Şikayetler, IP & Cihaz (Risiko, IP-/Geräteübersicht, andere Konten mit gleicher IP),
Belgeler (Unterlagen Onayla/Reddet, Kurumsal-Onay über `/kurumsal-onayla`, KYC über
`/kyc/:id/onayla|reddet` — **`reddet` fehlte bisher**, 404), İzinler (vorhandene
Kommunikations-/Bildirim-Felder; eine versionierte KVKK-Einwilligungstabelle gibt es nicht),
Notlar (`admin_kullanici_notlar`). Aktionen: Askıya al (Grund Pflicht) / Askıyı kaldır, Not ekle,
Dışa aktar JSON (alles) / CSV (Zeitleiste). Inseratsbilder liefert der Admin selbst unter
`/admin/uploads/ilanlar` (LAN :3002 kennt `/uploads` nicht). Kundennummer-Abzeichen mit Link
jetzt auch in İlan Onayı (+ Marke/Zustand), Riskli Mesajlar, İlan Şikayetleri (Satıcı und
Melder), KYC, Kurumsal Onay.

*v1.26.0 — M: Markenlisten pflegbar.* `admin/kategori.js`: `GET /admin/api/kategoriler` aus der DB
(**behebt „0 ana kategori“ unter :3002**), `GET …/kategoriler/:id/ozellikler` (eigene + geerbte
Merkmale mit Verwendung je Wert), Wert hinzufügen (Dublette tr-insensitiv 409), umbenennen
(optional vorhandene Inseratswerte mitziehen + Meili-Sync), sortieren, entfernen (Inserate behalten
ihren Wert); „Diğer“ bleibt immer am Ende und ist nicht änderbar. Seite Kategoriler mit Reitern
Kategoriler / Özellikler (`#/kategoriler/ozellikler?k=<id>`).

*Tests:* neu `api/tests/o_olay`, `p_arsiv`, `q_testkunden`, `r_musteri`, `s_kategori` (Suite 27,
alle grün); `m_durum_marka` räumt den Archivrest auf, `l_musteri_no` prüft die Reihenfolge nur für
echte Konten (Seed-Konten sind zurückdatiert). UI `api/tests/ui/admin.js` Szenarien
`musteriler`, `akte`, `kategoriler`, `listen` (390/1280 px). Neue Tests legen Konten direkt in der
DB an (`test_verisi=true`) statt über `/auth/kayit` — das Registrierungslimit gilt je IP.
`suite.sh`-Muster: Exit-Code von `node --test` weitergeben, sonst rollt `&& deploy.sh` trotz
Fehlern aus (ist hier einmal passiert, Fehler waren nur Testlimits).

**Arbeitspaket Medien + Zurück (Auftragssammlung I, J, K) — v1.27 bis v1.31.** Migrationen
`api/migrations/20261108_12_medya_motoru.sql` (Tabellen) und `…_13_video_motor.sql` (Spalten an
`ilanlar`, setzt Bestand `video_durum='tamam'`), Freezes `kapbeni-freeze-20261108-015945` (vor dem
`_sm`-Nachziehen) und `…-020855` (vor Migration 13).

*Entscheidung Mischform (J):* **Bilder synchron in der API, Videos asynchron in der Engine.**
Gründe: (1) Das Dekodieren durch sharp ist die Inhaltsprüfung — sie muss vor dem INSERT laufen,
sonst entsteht bei einer kaputten Datei ein Geister-Inserat; dann kann man das Ergebnis auch gleich
behalten. (2) KI-Moderation, Meili-Sync, Karten und Detailseite brauchen sofort ein Titelbild; ein
Inserat ohne Bild in Suche/Liste wäre schlechter als 0,1–0,3 s Wartezeit je Bild. (3) Bilder kosten
wenig (gemessen ≈160 ms für `_lg` aus 12 MP, ≈65 ms für `_sm`), Videos dagegen ~27 s CPU je Minute
und bis 270 MB RAM — die gehören nicht in den API-Prozess (512-MB-Grenze, blockierte Anfrage).
Synchron verarbeitete Bilder werden trotzdem als Job protokolliert (`medya_isleri.senkron=true`),
damit Admin-Kennzahlen und Fehlerliste vollständig sind.

*v1.27.0 — I: zwei Bildgrößen.* `api/src/lib/bild.js`: `bildVarianten()` rechnet `_lg` (1200 px,
WebP q75) und `_sm` (480 px, q70) **beide aus dem Original** (nicht `_sm` aus `_lg`, sonst doppeltes
Wasserzeichen), Wasserzeichen auf beiden (auf `_sm` kräftiger: 32 % Deckkraft, 80 % Breite — bei
22 %/65 % war es bei 480 px kaum zu sehen), `withoutEnlargement`. **EXIF/GPS:** sharp übernimmt
Metadaten nur mit `withMetadata()`/`keepMetadata()` — beides wird nirgends aufgerufen; Test
`u_medya` prüft an einem Foto mit Kamera- und GPS-EXIF, dass `_lg` und `_sm` kein EXIF/XMP/IPTC
tragen. **Namensregel statt Spalte:** neue Dateien `<uuid>_<n>_lg.webp` / `_sm.webp`, Bestand
`<uuid>_<n>.webp` → `<uuid>_<n>_sm.webp`; `kleinUrl()` identisch in `bild.js`, `src/lib/medya.ts` und
im Admin. `ilan_fotograflar.url` zeigt weiter auf die große Datei. POST: Bilder werden **vor** dem
INSERT umgewandelt, Inserat + Merkmale + Fotozeilen in **einer Transaktion**, Dateien erst nach dem
COMMIT (vorher lief die Bildschleife nach dem INSERT ohne Transaktion). `foto_url` ohne Datei nur noch
als `https://…` oder `/uploads/ilanlar/…` (Backlog „Freitext als Bildpfad“). Löschen/Archiv nehmen
`_sm` mit (`dateienEntfernen` prüft die Nutzung des Paares; `ilanArsiv.snapshotYaz` verschiebt `_sm`
still mit). Seed-Testkunden schreiben beide Größen. Frontend: `components/IlanResim.tsx` (`srcset`
480w/1200w + `sizes` aus `SIZES`, Rückfall auf `_lg`, dann „Medya işleniyor…“ statt kaputtem Bild)
in ProductCard (Raster/Liste, damit auch Benzer İlanlar, Profil, Favoriten), Öne Çıkan, Discover,
Boost-Streifen, Teklif-Kacheln; Detail/Lightbox nutzen `_lg`, Vorschaubilder der Galerie `_sm`.
Admin: `imgKlein()` für Kundenakte (Zeitleiste, Kacheln, İlanlar) und İlan Onayı.
Bestand: `node api/scripts/medya-sm-nachziehen.js` (Trockenlauf) / `--uygula` (tar-Sicherung
`/opt/_archiv/kapbeni-uploads-ilanlar-20261108-020038.tar.gz`, legt nur neue Dateien an, nie
überschreiben): 68/68 Bilder, `_lg` 1703 KB → `_sm` 443 KB.

Messung (Skript wie `/tmp/messung.js`: SSIM blockweise 8×8 gegen verlustfrei skalierte Referenz,
Schärfe = Laplace-Varianz; Testbilder selbst erzeugt bzw. vorhandene Uploads, keine fremden Fotos):

| Testbild | Größe | q70 KB / SSIM | q75 KB / SSIM | q80 KB / SSIM |
|---|---|---|---|---|
| Mandelbrot + Korn, 4000×3000, 3,0 MB, mit EXIF/GPS | `_lg` 1200 | 39,2 / 0,9656 | 41,3 / 0,9660 | 48,8 / 0,9681 |
| | `_sm` 480 | 9,9 / 0,9753 | 10,4 / 0,9765 | 12,1 / 0,9792 |
| Testbild Schrift/Verläufe + Rauschen, 4000×3000, 3,2 MB | `_lg` | 24,2 / 0,9448 | 25,8 / 0,9448 | 31,0 / 0,9466 |
| | `_sm` | 4,5 / 0,9174 | 4,9 / 0,9188 | 5,8 / 0,9210 |
| vorhandener Upload, Produktfoto 1200×675 | `_lg` | 121,3 / 0,9851 | 127,3 / 0,9877 | 141,6 / 0,9940 |
| | `_sm` | 25,8 / 0,9776 | 26,9 / 0,9792 | 31,1 / 0,9834 |
| vorhandener Upload, stark verrauscht 1200×1200 | `_lg` | 237,1 / 0,576 | 240,0 / 0,577 | 253,1 / 0,580 |
| | `_sm` | 78,4 / 0,592 | 79,2 / 0,593 | 82,8 / 0,596 |

Schärfe `_lg` (Mandelbrot): Referenz 145, q70 125 / q75 127 / q80 128 — kein sichtbarer Unterschied.
Ergebnis: **`_lg` q75** spart gegenüber q80 10–20 % bei ≤ 0,006 SSIM, **`_sm` q70** liegt nur
0,001–0,005 unter q75. Die Uploads sind schon q80-WebP, deshalb dort kleinere Gewinne.

*v1.28.0 — J: Medya Motoru.* Dienst **`api/src/medyaMotoru.js`**, PM2 **`kapbeni-media`**
(`ecosystem.config.js`, Logs `/var/log/kapbeni/media-*.log`), nur `127.0.0.1:3901`, Token
**`MEDYA_MOTORU_TOKEN`** (und `MEDYA_MOTORU_PORT`) in `/etc/kapbeni.env` per `openssl rand -hex 32`
erzeugt (Sicherung `/etc/kapbeni.env.bak-20261108-medya`). HTTP: `GET /saglik` (ohne Token),
`GET /durum`, `POST /uyandir`. Jobs: `medya_isleri` (tip `bild|bild_sm|video`, durum
`bekliyor|isleniyor|tamam|hata`, senkron, ilan_id/uuid, user_id, kaynak, hedef, deneme, hata,
hata_kullanici, boyut_once/sonra, sure_ms, detay), Abholung `FOR UPDATE SKIP LOCKED`, höchstens
`paralel` (1–2) gleichzeitig, Polling 5 s + Wecken durch die API, Absturz-Rest → zurück auf
`bekliyor`, max. 3 Versuche (nur Zeitgrenze/DB sind wiederholbar, kaputte Dateien sofort `hata`).
Einstellungen `medya_ayarlari` über **`api/src/lib/medyaAyar.js`** (API, Engine, Admin; Grenzen
erzwungen: Video 5–60 s, Parallelität 1–2; Cache 10 s). Ablauf Video (`lib/medyaIs.js`): ffprobe
prüft Inhalt **und Länge vor dem INSERT** (> 60 s → 400 „Video en fazla 60 saniye olabilir“); in
derselben Transaktion Job + `ilanlar.video_durum='isleniyor'`, `video_is_id`; nach dem COMMIT
`rename` der Rohdatei nach `uploads/tmp/medya/`. Engine: immer umrechnen (720p `scale=-2:min(720,ih)`,
H.264 veryfast CRF 28, `yuv420p`, AAC 96k, `+faststart`), Poster WebP aus Sekunde 1 (≤ 1280×720),
Dateien `<uuid>_video_<job>.mp4` / `<uuid>_poster_<job>.webp`, Eintrag nur wenn `video_is_id` noch
passt (ersetzte/entfernte Videos werden verworfen), altes Video/Poster erst nach dem COMMIT weg,
Meili-Sync. Fehler: `video_durum='hata'`, `video_hata` (nur der Eigentümer sieht sie in
`GET /ilanlar/:uuid`), Benachrichtigung `bildirimler` (tip `medya`). Bearbeiten: neues Video
ersetzt das alte erst, wenn es fertig ist; „Video kaldır“ wirkt sofort. Rohdateien fehlgeschlagener
Jobs bleiben 7 Tage (für „Tekrar dene“), Waisen 1 Tag. Neue Spalten `ilanlar.video_durum`,
`video_poster_url`, `video_hata`, `video_is_id`. Frontend: SellModal prüft die Länge schon bei der
Auswahl (HTML5 `duration`, türkische Meldung; unlesbar → Server entscheidet), Detail zeigt
„Medya işleniyor…“ als Galerie-Station, Poster im Player und in den Vorschaubildern, roter Hinweis
für den Eigentümer bei `hata`. `deploy.sh` lädt `kapbeni-media` mit und prüft `:3901/saglik`.
Bestand: `medya-sm-nachziehen.js --video [--uygula]` gibt Videos ohne Poster an die Engine
(Bestand behält seine Länge — die 60-s-Grenze gilt für neue Uploads, `detay.bestand`, keine
Kundenmeldung). Inserat 14 (72 s) wurde so umgerechnet: 6,3 → 6,1 MB + Poster.
**Vorfall:** Der erste Bestandslauf lehnte das 72-s-Video ab und schrieb dabei eine
Benachrichtigung an den Eigentümer des Inserats — das ist **users.id=1**. Sofort gelöscht (eine
Zeile `bildirimler`), Inserat auf `tamam` zurückgesetzt; seitdem melden Bestandsjobs nichts mehr an
Kunden. Kein Token für id 1 erzeugt.

*v1.29.0 — J: Admin SİSTEM → Medya Motoru* (`admin/medya.js`, ersetzt „Hazırlanıyor“). Reiter per
Hash `#/medya` (Genel bakış), `#/medya/isler?durum=&tip=&ara=&sayfa=` (Filter in der Adresse,
`replaceState`), `#/medya/ayarlar`. Kacheln: Kuyrukta, İşleniyor, Başarısız (anklickbar →
gefilterte Liste), Tasarruf MB/% (Summe `boyut_once − boyut_sonra` erledigter Jobs), Ortalama süre
(Video/Görsel, 30 Tage), Disk (`statfs` + Ordnergrößen ilanlar/archiv/tmp-medya); Motor-Status über
`/durum`. Letzte Fehler, Jobliste mit Kundennummer-Link. **Tekrar dene** nur für Engine-Jobs
(`bild_sm`; Videos nur, solange die Rohdatei noch da ist) — synchrone Bildfehler haben keine
Datei (409 mit Erklärung). Einstellungen speichern nur `super_admin`, audit `medya.tekrar`,
`medya.ayarlar`. API: `GET /admin/api/medya/ozet|isler|ayarlar`, `POST …/isler/:id/tekrar`,
`POST …/ayarlar`.

*v1.30.0 — K: Browser-Zurück auf der Website.* **`src/lib/geriTusu.ts`**: `useGeriKapat(offen,
schliessen, {escape})` legt je Fenster einen History-Eintrag an (gleiche URL, Liste `ov` im State);
Zurück schließt das oberste Fenster, X/Escape/Vazgeç gehen per `history.back()`, schließt die App
ein Fenster selbst, wird sein Eintrag entfernt (mehrere auf einmal als ein `history.go(-n)`).
Weil `back()` asynchron ist, laufen alle Pushes über `nachZurueck()` (warten auf das popstate) —
sonst entfernte das Zurück eines gerade geschlossenen Fensters den neuen Eintrag. Escape wirkt nur
auf das oberste Fenster. Reload bei offenem Fenster: `main.tsx` entfernt den toten Eintrag vor dem
Start. Eingebaut in SellModal (Neu/Bearbeiten), AuthModal, KYC, GSM, EditProfile, ProfileDrawer,
OnayModal, PaylasMenu, Lightbox (Details), Paket-Fenster im Footer. HızlıIlanModal behält seine
eigene Lösung (v1.13). **Routen** `#/destek`, `#/paketler` (`NavState.ek`, liegt über der aktuellen
Ansicht; Direkteinstieg → Startseite darunter). App-popstate ignoriert Fenster-Einträge
(`popVonOverlay`, gleicher Schlüssel). **Scrollposition**: `scrollRestoration='manual'`, beim Push
wird die Position vom letzten Klick/Tastendruck in den verlassenen Eintrag geschrieben (`y`), beim
Zurück wiederhergestellt (bis 1,5 s nachgeladen). **Chat:** `startChat` legt keine `chat_<Zeit>`-IDs
mehr an, sondern nutzt `POST /mesajlar/konusma` (Link `#/mesajlar/<id>` übersteht Reload).
**Rechtsseiten:** „Geri“ geht per `history.back()`, bei Direkteinstieg `location.replace('#/')`
(vorher legte `hash=''` einen neuen Eintrag an — Zurück führte wieder auf die Rechtsseite).
Push-Effect hatte `ekRoute` zunächst nicht in den Abhängigkeiten (gefunden durch den UI-Test).

*v1.31.0 — K: Browser-Zurück im Admin.* Seiten/Reiter liefen schon über den Hash (Kundenakte
`#/musteri/<no>/<reiter>`, Kategoriler, Medya). Neu: Fenster (`body > .modal-backdrop`, ~10 Stellen)
und die Handy-Schublade bekommen per MutationObserver einen History-Eintrag (`kpOv`): Zurück schließt
das oberste (erst Escape-Ereignis, damit `sebepModal` sein Promise auflöst, dann entfernen), ✕/
Vazgeç/Speichern nehmen den Eintrag per `history.go(-n)` zurück; tote Einträge (Fenster zu nach
Seitenwechsel) werden übersprungen; Reload bei offenem Fenster entfernt den Eintrag.

*Tests:* neu `api/tests/u_medya.test.js` (Namensregel; 1200/480 px ohne EXIF/GPS; Upload → beide
Dateien, Job protokolliert, Archiv nimmt `_sm` mit; kaputtes Bild → 400 ohne Inserat + Fehler-Job;
Video 65 s → 400; Video 1080p 3 s → Job → 720p H.264/yuv420p/AAC, `moov` vor `mdat`, WebP-Poster,
Rohdatei weg; kaputte Datei → `hata`, Meldung nur für den Eigentümer, Benachrichtigung) und
`v_medya_admin.test.js` (Kennzahlen, Liste, Tekrar dene, 409 für synchrone Fehler, Grenze 60 s).
Suite 34 Tests grün. UI: `api/tests/ui/zurueck.js` (Szenarien seiten, destek, fenster, chat, legal;
390/1280 px; 15 s Pause je Durchlauf wegen Rate-Limit; Chat-Konversationen Testkonto ↔ Seed-Kunde
werden gelöscht), `admin.js` Szenarien `medya`, `zurueck`. Vor dem Ausrollen von v1.30 lief die
UI-Prüfung gegen einen Testbuild (`vite build --outDir /tmp/kp-k-dist`, statischer Server
`/root/kp-vorschau.js` auf 127.0.0.1:3905 mit /api-Weiterleitung) — so geht kein ungetesteter Build
live. Hilfsskript `/root/kp-suite-deploy.sh "<Text>"`: Suite mit Exit-Code, nur bei 0 `deploy.sh minor`.

**Arbeitspaket Rechtsseiten + Cookie-Banner (Auftragssammlung D, E) — v1.32 und v1.33.** Keine
Migration, keine DB-Änderung (deshalb kein Freeze; `deploy.sh` sichert `dist`).

*v1.32.0 — Rechtsseiten, Footer, Künye.* Die 15 Entwurfstexte (`kapbeni/legal-entwurf`, v1.0,
**juristisch ungeprüft**) liegen als HTML-Fragmente unter `src/pages/legal/metinler/<slug>.html`,
aufbereitet per Skript: interne Prüfmarken (`[HUKUKİ KONTROL …]`, `[TEKNİK KONTROL …]`,
`[ÜRÜN KONTROLÜ …]`, `[POLİTİKA KARARI]`, `[… TEYİT EDİLECEK]`) **entfernt** — sie stehen nur noch im
Original-Ordner und im Bericht; zwei, die eine Tabellenzelle allein füllten (yasakli-urunler:
Havalı tüfekler, Ticari plakalar), durch „yayımlanmaz“ ersetzt. Firmendaten und Platzhalter sind
`{{token}}` und werden zur Laufzeit **nur aus `data/sirket.ts`** gefüllt (`hukukMetinleri.ts`,
`metniHazirla()`); leere SIRKET-Felder (vkn, vergiDairesi, mersis, kep, ticaretSicilNo, neu
**`odaAdi`**, **`etbisKayitNo`**) erscheinen grau als „(eklenecek)“, Yürürlük ebenso (Konstante
`YURURLUK_TARIHI`). Ein Text = eigener Chunk (`import.meta.glob(..., {query:'?raw'})`), Hauptbundle
unverändert groß. Gemeinsame Komponente **`pages/legal/HukukSayfasi.tsx`**: „Geri Dön“ (v1.30-Logik
`legalZurueck`), Hinweis „Taslak – hukuki inceleme bekleniyor“ solange `__KAPBENI_ORTAM__ !== 'prod'`,
Karte nach §2, Typografie `.hukuk-metin` in `index.css` (Tabellen in `.hukuk-tablo` scrollen in der
Karte, Inhaltsverzeichnis als Block `.hukuk-icindekiler`). **Anker:** Klicks auf `#abschnitt`
werden abgefangen → `scrollIntoView`, Adresse per `replaceState` auf `#/<slug>?b=<id>` (kein
neuer History-Eintrag; Direktlink/Reload springt zum Abschnitt). Routing: `navigation.ts`
`legalSlug(hash)` ersetzt `LEGAL_HASHES` (15 Slugs + hakkimizda + nasil-calisir + Aliase,
`?b=` gehört zur Seite); Aliase (`HUKUK_ALIAS`, z. B. `#/mesafeli-satis-sozlesmesi`,
`#/on-bilgilendirme-formu`, `#/impressum`) leitet App.tsx per `location.replace` um. Alte
Einzelseiten Kullanım/Gizlilik/Mesafeli/Çerez/İade/Güvenli Alışveriş **gelöscht** (gleiche Routen,
neue Texte); Hakkımızda und Nasıl Çalışır bleiben. Rechtsseiten-Hintergrund jetzt `#f8f9fa` wie
die übrige Seite. **Footer:** Spalten Kurumsal (Hakkımızda, Künye, Kurumsal Satıcı Sözleşmesi,
Hak İhlali) / Yasal (9 Texte) / Paketler / Yardım (Nasıl Çalışır, Güvenli Alışveriş, İlan Verme
Kuralları, Yasaklı Ürünler, ab v1.33 „Çerez Tercihleri“) / İletişim; Logo und Compendus-Block
unverändert. ETBİS: „ETBİS'e Kayıtlıdır“ mit Logo erscheint erst, wenn `SIRKET.etbisKayitNo`
gesetzt ist — bis dahin Platzhalter „ETBİS kaydı yapılıyor“ (Link auf Künye), kein QR. Fußzeile
KVKK → `#/kvkk`, neu „Künye“. **Registrierung (AuthModal):** Links Üyelik Sözleşmesi, Kullanım
Koşulları, KVKK, Açık Rıza (Kurumsal zusätzlich Kurumsal Satıcı Sözleşmesi), alle
`target="_blank"` — das Fenster samt Eingaben bleibt im Ursprungstab, über einer Rechtsseite
liegt nie ein Fenster (Backlog-Punkt K erledigt). Açık rıza nur verlinkt („İsteğe bağlı izinler“),
nicht als mitangenommen formuliert. **Navbar:** Suchfeld `min-w-0` — vorher 4 px waagerechter
Überlauf auf 390 px (bestand schon vor diesem Paket).

*v1.33.0 — Cookie-Banner.* `lib/cerezOnay.ts` (Texte aus `cookie-banner-texte.json`, Knöpfe
„Tümünü kabul et“ / „Reddet“ / „Tercihler“), `components/CerezBanner.tsx`, eingehängt in `main.tsx`
neben `<App/>` (erscheint überall, auch auf Rechtsseiten). Speicher
**`localStorage['kapbeni_cookie_consent']` = `{v:'1.0', zorunlu:true, analitik, pazarlama, zaman}`**;
andere Version oder älter als 12 Monate → neu fragen (`CEREZ_SURUM` erhöhen, wenn ein Werkzeug
dazukommt; Abfrage `analitikIzinli()`/`pazarlamaIzinli()`). Reddet und Kabul gleich groß und gleich
gestaltet; am Handy sitzt die Karte über der BottomNav (`bottom-[72px]`), kein Overlay.
Tercihler-Fenster mit Schaltern je Kategorie, eigener History-Eintrag (`useGeriKapat`), Footer
„Çerez Tercihleri“ öffnet es (`cerezTercihleriniAc()`, Window-Event). Çerez Politikası korrigiert:
Consent-Key genannt, `kapbeni_listings`/`kapbeni_chats` richtig beschrieben (Listen-/Chat-Zustand,
werden beim Abmelden **nicht** gelöscht), Zeile Cloudflare Turnstile ergänzt, Knopfnamen angepasst.
Zustimmung wird **nicht** serverseitig protokolliert (offen, s. Backlog).
Tatsächliche Browser-Speicher der Website: `sg_token`, `kapbeni_cookie_consent`, `kapbeni_listings`,
`kapbeni_chats` — keine Cookies, kein sessionStorage (Admin: `kp_sb_*`, `kp_akte_gorunum`).

*Tests:* Suite 34/34 grün vor jedem Ausrollen. Neu **`api/tests/ui/rechtsseiten.js`** (ohne
Anmeldung, kein Token, schreibt nichts; 390/1280 px): `routen` (15 Routen laden, keine `[`/`{{` im
sichtbaren Text, Taslak-Hinweis, kein waagerechter Überlauf, Künye/Footer ETBİS-Platzhalter, kein
QR, Alias), `toc` (Klick scrollt, `?b=`, kein History-Eintrag, Reload springt), `zurueck` (Footer →
KVKK → Künye → Zurück → Zurück → Startseite; Direkteinstieg → Geri Dön), `banner` (erscheint,
gleich große Knöpfe, verdeckt BottomNav nicht, Reddet/Kabul/Tercihler speichern das Format, Reload
ohne Banner, Footer öffnet, Zurück schließt Tercihler, Versionswechsel fragt neu), `kayit` (4 Links,
neuer Tab, Fenster bleibt); dazu Konsolenfehler je Lauf. `masken.js` und `zurueck.js` belegen die
Cookie-Entscheidung im Init-Script vor (sonst fängt das Banner Klicks ab). Beide Stufen vorher gegen
Testbuild `/tmp/kp-k-dist` + `/root/kp-vorschau.js` (:3905) geprüft.

**E2E-Test Staging (zwei Kunden) — v1.33.1 bis v1.34.1.** Kunde A = Elif Koç (E2E-Konto, users.id=78,
Verkäuferin), Kunde B = Ayşe Yılmaz (id=71, Käuferin), Admin nur Test-Admin id=3 (vorher aktiv, danach
wieder `aktif=false`). Skript **`api/tests/ui/e2e.js`** (Playwright, 390/1280 px, Fotos
`/tmp/kp-ui/e2e-*.png`), Schritte `giris ilan hizli escape toast medyayenile panel moderasyon medya suche
chat abwicklung admin seiten`, Abräumen mit `aufraeumen` (`BEHALTEN=<id>` = Zwischenaufräumen). Anmeldung
über die echte Login-Maske mit den Passwörtern aus `/root/kp-e2e-testkunde.txt` / `kp-testkunden.txt`
(werden nie ausgegeben), Sitzungen in `/tmp/kp-e2e-{A,B}.json` (0600, gelten per Kopie auch für den
Testbuild-Origin), Zustand `/tmp/kp-e2e-state.json`, Testmedien per ffmpeg (`testsrc2`/`mandelbrot`, Video
8 s und 55 s 1080p). Node-Tests je Fix: **`api/tests/w_e2e_ablauf.test.js`** (Suite jetzt 41).

*Gefunden und behoben:*
- **v1.33.1 — Chat von der Website ging nie.** `mesajlarApi.sendMessage` postete seit v1.0 an
  `/mesajlar/konusma/:id`, die Route heißt `/konusma/:id/mesaj` → jede Nachricht 404, `Messages.tsx` legte
  den Text still zurück ins Feld. Pfad korrigiert, Sendefehler erscheint jetzt als Meldung (`role=alert`).
- **v1.33.2 — Escape in einer offenen Combobox schloss die ganze Verkaufsmaske** (Eingaben weg): der
  `document`-Keydown von `useGeriKapat` bekam die Taste mit. `Combobox` verbraucht Escape bei offener
  Liste (`preventDefault` + `nativeEvent.stopPropagation`), `geriTusu` ignoriert `defaultPrevented`.
- **v1.33.3 — İlan Onayı → Suchindex** (Backlog): `onayla` ruft `syncListing`, `reddet` `deleteListing`.
- **v1.33.4 — Meldung nach dem Anlegen** stand immer auf „yayınlandı“, auch bei `moderasyonda`; jetzt
  „İlanınız incelemeye alındı. Onaylandığında yayına girecek.“
- **v1.33.5 — „Medya işleniyor…“ aktualisiert sich selbst** (Backlog): Detailseite fragt alle 5 s (max.
  3 min) `GET /ilanlar/:uuid?medya=1` nach; `?medya=1` zählt keinen Aufruf (`goruntulenme`).
- **v1.34.0 — İlanlarım: Status-Abzeichen + „Satıldı“.** Abzeichen İncelemede/Satıldı/Reddedildi/Yayında
  değil/İşlemde (Styleguide-Farben), Knopf „Satıldı“ nur bei aktiven Inseraten mit `OnayModal`.
  `PUT /ilanlar/:id/satildi` nimmt jetzt id **oder** uuid, nur `aktif`, entfernt aus Meili, audit
  `ilan.satildi`, Ereignis `ilan_satildi` („Satıldı olarak işaretledi“ in der Kundenakte). Vorher gab es
  keine Oberfläche dafür, und der Verkäufer sah nicht, dass ein Inserat in İlan Onayı wartet.
- **v1.34.1 — „Değerlendirmelerim“** zeigte die neuesten Bewertungen der ganzen Plattform
  (`/degerlendirme/son`), jetzt `/degerlendirme/kullanici/:id`.

*Ablauf heute (Stand v1.34.1), alles grün:* Login beider Kunden; Inserat über die Maske und über Hızlı İlan
(je 2 Fotos + 8-s-Video, Marke, Zustand) → KI 88/92 → aktiv, sofort in Meili; verdächtiges Inserat
(Kapora/IBAN) → KI 3 → İlan Onayı → Freigabe durch Test-Admin → sofort im Index; Video-Jobs `tamam` mit
Poster; Suche, Kategorie, Favorit, Detail, Mesaj Gönder, Chat in beide Richtungen, Pazarlık als Text,
zwei Teklifs (Ablehnen/Annehmen im Panel), riskante Nachricht → `pesin_odeme`, Warnung beim Empfänger,
Eintrag in Riskli Mesajlar und rot in der Akte; Satıldı; Zeitleisten A/B; Medya Motoru; Cookie-Banner,
Rechtsseiten, Browser-Zurück (Hash-Ebene), keine Konsolenfehler, kein Überlauf.
*Wo der Ablauf endet:* Nach „Kabul“ passiert nichts weiter — keine Benachrichtigung (es gibt im Frontend
gar keine Bildirim-Anzeige, `bildirimler` wird für Teklif/Mesaj nicht geschrieben), kein Übergang in
Treffen/Versand/Zahlung. „Hemen Al“ füllt nur den Chat vor. `islemler` (Treuhand) hat API-Routen
(satin-al/kargo/onayla/itiraz), aber **keine Oberfläche** und keine Zahlung (iyzico nicht eingetragen);
der Menüpunkt „Aldıklarım & Sattıklarım“ landet im Profil. Bewertung schreiben: nur API
(`POST /degerlendirme`, Status `beklemede`), keine Oberfläche, keine Kopplung an einen Kauf.
Teslimat-Abzeichen der Detailseite sind tot: Details liest `teslimat_elden/teslimat_kargo`, die API liefert
`elden_teslim/kargo_var` — und die Maske fragt beides nicht ab (Standard true), deshalb nicht „repariert“.

*Lehren für Agenten:* (1) `kp-suite-deploy.sh` deaktiviert den Test-Admin am Ende — vor UI-Admin-Schritten
wieder aktivieren. (2) Mehrere Suite-Läufe in 15 min sprengen die Limits `/api/auth` (20) und Admin-Login
(20): Admin-Limit setzt `pm2 reload kapbeni-admin` zurück, das API-Limit nur Warten. (3) API-Änderungen
vor dem Ausrollen testen, ohne live zu schalten: zweite API-Instanz aus dem Arbeitsbaum
`API_PORT=3911 node src/index.js` + Suite mit `TEST_API=http://127.0.0.1:3911/api`, Testbuild-Vorschau
mit Proxy auf 3911 (Kopie von `kp-vorschau.js` auf :3906); beides danach per PID beenden. (4) Tests, die
eine **bestehende** Konversation wiederverwenden, dürfen nur ihre eigenen Nachrichten löschen (siehe
Vorfall unten). (5) Tabler-Icons stehen im Accessible Name — `getByRole(...,{name, exact:true})` trifft
Knöpfe mit Icon nicht, `locator('button',{hasText})` nehmen; Karten vom Titel aus per
`ancestor::div[.//button…][1]` ansteuern, nie den ersten Knopf im Raster.

*Vorfälle:* (a) Beim Formatcheck der Zugangsdatei stand das Passwort des E2E-Kontos im Werkzeug-Protokoll
des Agenten (Maskierung griff wegen Tab nicht) — **Passwort sofort rotiert** (bcrypt, beide Dateien
aktualisiert), nirgends sonst verwendet. (b) Der erste Node-Test zu v1.33.1 löschte beim Aufräumen alle
Nachrichten von Ayşe in der Seed-Konversation 14 — darunter die Seed-Nachricht „Tablet için 2.800 olur
mu?“ samt Ereignis. Wiederhergestellt (gleicher Text, Zeit 2026-09-14 10:05 UTC, IP/Gerät aus dem
Seed-Profil; neue Zeilen-id 58), Test korrigiert. (c) Vor v1.33.3 lief `pm2 reload kapbeni-admin`
schon mit dem neuen Admin-Code (für den Gegentest), wenige Minuten vor dem Ausrollen.

#### Benachrichtigungen (v1.35.0)

Erste Lücke aus dem E2E-Test geschlossen: Nach Nachricht, Angebot oder Freigabe erfährt die Gegenseite davon.
- **Bibliothek `api/src/lib/bildirim.js`** — `gonder({userId, tip, baslik, icerik, link, kaynakTip, kaynakId})`
  wirft nie, beachtet die Ayarlar-Schalter `bildirim_mesaj` / `bildirim_teklif` / `bildirim_ilan`
  (aus = keine Meldung), schreibt nichts an gelöschte Konten (`silindi_at`). Chat: je Konversation
  höchstens **eine** ungelesene Meldung, weitere Nachrichten aktualisieren sie. `okunduYap()` markiert
  Meldungen einer Quelle als gelesen.
- **Auslöser:** `mesaj` (Empfänger; bei `tehlikeli` ohne Nachrichtentext), `teklif_yeni` (Verkäufer, Link
  `/#/panel/gelen-teklifler` = Tekliflerim mit Rolle Satıcı), `teklif_kabul` / `teklif_red` (Käufer),
  `ilan_onay` / `ilan_red` (Admin İlan Onayı → Eigentümer), `medya` (Videofehler, vorher eigenes INSERT).
- **Migration `20261108_14_bildirimler.sql`:** `bildirimler.kaynak_tip`, `kaynak_id` + zwei Indizes.
- **API:** `GET /bildirimler` (neueste zuerst, `okunmamis`, `mesaj_okunmamis`), neu `GET /bildirimler/ozet`
  (`{bildirim, mesaj}`), `PUT /:id/oku` und `DELETE /:id` mit Ziffernprüfung (400). `GET /mesajlar/konusmalar`
  liefert `okunmamis` je Konversation; Öffnen einer Konversation markiert deren Meldung gelesen.
  `PUT /teklifler/:id` nimmt nur noch `kabul|reddedildi` (vorher jeder Text).
- **Oberfläche:** `components/BildirimZili.tsx` — Desktop: Glocke rechts in der Navbar mit Zähler, Liste
  als Fenster (Portal in `<body>`, sonst verdeckt die sticky Kategorieleiste den Kopf). Handy: Punkt am
  Menü-Knopf, Zeile „Bildirimler“ mit Zähler im Menü (ein Knopf mehr im Handy-Kopf hätte das Suchfeld
  unter das Logo geschoben). Klick = gelesen + Sprung über `navAnwenden` (nicht `location.hash`),
  „Tümünü okundu işaretle“, Escape/Außenklick schließen. `lib/bildirimOzet.ts` lädt die Zähler alle 30 s
  (nur bei sichtbarem Tab), beim Zurückkehren in den Tab und auf das Ereignis `kapbeni:bildirim-yenile`
  (Messages löst es beim Lesen aus). **Das Mesajlar-Abzeichen zählt jetzt echte ungelesene Nachrichten**
  (vorher Mock-`chats`); Konversationsliste zeigt ungelesene fett mit Zahl.
- **Tests:** `api/tests/x_bildirim.test.js` (6, eigenes Testinserat von Elif, Käuferin Ayşe 71, räumt
  Meldungen/Nachrichten/Teklifs/Ereignisse weg), Aufräumen in `w_e2e_ablauf` ergänzt; Browser
  `api/tests/ui/bildirim.js` (1280/390: Zähler, Liste, Fensterkopf frei, Sprung zum Inserat, Zähler sinkt,
  Escape, Tümünü okundu, Angebots-Link → Satıcıyım aktiv, Suchfeld so breit wie vorher, keine
  Seitenfehler). Sitzung per `tokenFuer` (15 min), kein Passwort. Vor dem Ausrollen gegen API :3911 /
  Admin :3912 / Vorschau :3906 (47/47, UI grün, `zurueck.js` 66× OK), danach live 47/47.

#### Gemeinsames Initialpasswort der Testkunden (09.11.2026, Wunsch Burak)
- Alle 9 Testkunden (`users.test_verisi=true`, `@test.kapbeni.com` + `vergleich.test@kapbeni.local`)
  haben dasselbe Passwort, damit Burak es in Santral eintragen kann. Es steht nur in
  `/root/kp-initialpasswort-testkunden.txt` (0600), `/root/kp-testkunden.txt` und
  `/root/kp-e2e-testkunde.txt` (Format unverändert, Backups `*.bak-2026-11-09`). Nie ins Repo/Doku.
- Echte Kundenkonten und `users.id=1` wurden **nicht** geändert. Kein Prod vorhanden; für ein späteres
  Prod nur Testkonten so behandeln, echte Kunden setzen ihr Passwort selbst.
- `token_version` erhöht (alte Sitzungen der Testkonten abgemeldet), Audit `test.kunden_initialpasswort`.

#### Login-Effekte nach Santral (v1.36.0)

Auftrag von Burak über die Santral-Sitzung („alle mit gleichen Effekten … jeweils farblich abgestimmt“).
Vorlage: Santral `docs/LOGIN-EFFEKTE.md` (live santral.compendus.com). Farben statt Gold: Streifen
`#ffb4b0 → #e53935 → #b61722`, Kugel/Ecken/Glow `#e53935`, Rand-Verlauf `#e53935` → Grau → Navy
`#1a2e4a` (Admin) bzw. `#8a1019` (Website). Kein Dark Mode.
- **Admin** (`admin/public/index.html`, Helfer `glasAuf`, `kpStreifen`, `kpLicht`, `kpEinklappen`,
  `kpSchuetteln`; CSS-Block „Login-Effekte nach Santral“): Login-Karte als Glaskarte (20 px, Blur,
  Maus-Spotlight, vier Eck-Klammern). Ruhezustand 170×170 mit drehender Raute (`img/kapbeni-ikon.webp`,
  Preisschild aus `logo-navbar.png` geschnitten) und Kugel, die der Maus folgt; Maus/Fokus/Tippen klappt
  auf (Felder blenden gestaffelt ein), Verlassen klappt nach 500 ms zu — **außer** Feld fokussiert,
  Maus über der Karte (Turnstile-iframe) oder Fehlermeldung sichtbar; `?hata=` startet offen.
  Touch: `pointerleave` wird ignoriert (kommt direkt nach dem Tippen), zu nur über `focusout`.
  **Skript-Füllen (v1.36.2, Wunsch Santral):** auch `input`/`change` in der Karte klappt auf — die
  Erweiterung „Santral Fill“ und Passwortmanager setzen Werte ohne Fokus/Maus. Eingeklappt bleiben die
  Felder deshalb im DOM (nur `opacity:0`, nie `display:none`); beim Umbau so lassen.
  **Kein Autofokus** mehr auf E-posta, solange eingeklappt (der Fokus würde sofort aufklappen).
  Falsches Passwort schüttelt die Karte. 9 fallende Lichtstreifen in der hellen rechten Fläche, jede
  Runde neue Position/Neigung/Länge/Dauer/Deckkraft. Logo-Karte links schwebt. Şifremi unuttum /
  Yeni şifre: Glaskarte offen, ohne Einklappen. **Sperrbildschirm:** 11 Streifen (fixed) hinter der
  Sperrkarte, Sperrkarte als Glaskarte, falsches Passwort schüttelt.
- **Website** (`lib/girisEfekt.ts` — gleiche Logik als DOM-Helfer; CSS am Ende von `index.css`,
  Klassen `.kp-glas`, `.kp-streif`): AuthModal Login und Registrierung als Glaskarte mit Streifen auf
  dem abgedunkelten Hintergrund, Glanzstreifen auf dem Hauptknopf, Schütteln bei Fehler.
  Einklappen beim Login auf allen Geräten (**v1.36.1**, Burak: „Ja, auch einklappen“ — v1.36.0 klappte nur
  mit Maus ein): am Handy sitzt die Kachel unten mittig (rundum 20 px, 32 px über dem Rand) und wächst
  beim Tippen zum Bottom-Sheet; zu erst wieder per `focusout`. Die Registrierung startet offen. Die Karte
  trägt einen festen `className`, damit React die per DOM gesetzten Klassen `intro/reveal/shake` nicht
  überschreibt.
- **Google-Knopf** war schon ein eigener Knopf mit voller Breite (kein GSI-Button, Login „Yakında“) —
  gemessen genau so breit wie die Felder (Admin 352/310 px, Website 408/350 px). Wenn Google live geht
  und auf `renderButton` umgestellt wird: Breite aus `clientWidth` (200–400) + ResizeObserver wie Santral.
- `prefers-reduced-motion: reduce` schaltet Streifen, Intro und Animationen ab, die Karte bleibt offen.
- **Test** `api/tests/ui/giris-efekt.js` (1280/390 px, 67 Prüfungen inkl. Skript-Füllen; Kunden-Login ohne Anmeldung,
  Admin-Teil mit Test-Admin id=3, Passwort aus `/root/kp-admin-test.pw`, nie ausgegeben). Vorher gegen
  Admin :3912 + Vorschau :3905, danach live ALLES OK, Suite 47/47, Test-Admin wieder `aktif=false`.

### 2026-12-02 — Umbau auf Entwurf A „Pazar“

GO Burak über 06-Kapbeni.com> Agent: Entwurf A auf Staging einbauen, „das alte weg“, alles verdrahtet,
Schrift wie in den Entwürfen, neue Unterkategorien mit. Fünf Bau-Agenten nacheinander, Berichte in den
Side-Session-Notes (`stufe-db-bericht.md`, `stufe-1…4-bericht.md`). Neuer Styleguide siehe §2.

**Stufe DB (Commit `3676b13`, ohne Version, kein Frontend-Build).** Freeze `/opt/_archiv/kapbeni-freeze-20261202-134349`.
- Migration `api/migrations/20261202_01_emlak_kiralama_fabrika.sql` (idempotent): Hauptkategorien
  **461 `emlak`** (Platz 2), **462 `kiralama`** (Platz 3), **463 `fabrika-satisi`** (Platz 18), 23 Gruppen,
  83 Unterpunkte; Slugs `<haupt>-<gruppe>` bzw. `<gruppe>-<punkt>`. Übrige Kategorien um 2 nach hinten.
- Neue Spalte `kategoriler.yeni boolean default false`; `routes/kategoriler.js` liefert `yeni` (Baum und `/flat`).
- Felder (`kategori_ozellik_tanimlari`) je Maske: Emlak (ilan_tipi, m² brüt/net, oda, bina_yasi, kat, isitma,
  tapu, kimden …), Arsa (imar, ada/parsel, gabari, kaks …), Kiralama (fiyat_birimi, kapasite, min_sure, surucu,
  teslim, depozito), Fabrika (min_siparis, satis_birimi, uretim_yeri, urun_durumu …). Araba: kimden*, takas,
  yakit/vites jetzt Pflicht. Telefon: pil_sagligi, kutu_fatura (optional). Vererbung über `ust_id`.

**Stufe 1 — v1.37.0** (Startseite und Rahmen).
- `styles/kb.css` (Präfix `kb-`), `components/kb/` (KatIcon, KategoriLeiste, KategoriGezgini, CanliArama gegen
  `/api/arama`, KbHero aus `/api/slider` mit Begriffsfilter, NasilCalisirAkis, UygulamaBlok mit Original-Badges
  ohne Link + „Yakında“), `pages/Anasayfa.tsx`. Navbar, BottomNav, Footer (ohne „Güvenli Alışveriş“),
  CerezBanner, ProductCard umgebaut. `listings` nur noch aus der API.
- Gelöscht: `HeroSlider`, `FeatureKacheln`, `CategoryNav`, `TrendKategoriler`, `OneCikanSliders`,
  `OnceCikanIlanSection`, `Reviews`, `data/mockData.ts`, `data/categories.ts`, `public/guvenli-bg.png`,
  `public/kacheln/*` (außer `destek.png`); in App.tsx Mock-`chats`, localStorage-Spiegel
  (`kapbeni_listings`/`kapbeni_chats` werden beim Start entfernt), `DestekSection`. Direktlinks zeigen DB-Daten.

**Stufe 2 — v1.38.0** (Ergebnisseite, İlan-Detail, Giriş/Kayıt).
- `Discover.tsx` neu (Filterspalte/Bottom-Sheet, Fachfilter aus `/ilanlar/ozellikler/:id`), `Details.tsx`
  ohne Hemen Al/Güvenli-Kasten/güvence/VKN/mailto, Teklif und Şikayet als kb-sheet. `AuthModal.tsx` neu
  (Giriş | Bireysel | Kurumsal, T.C. + Doğum yılı Pflicht). Plus Jakarta Sans selbst gehostet (`public/fonts`).
- API: `/kayit` und `/kurumsal-kayit` verlangen T.C. (Prüfziffer) + Doğum yılı (≥ 18). **T.C. nur als Hash +
  Maske** (`tc_no_hash` = sha256 mit Server-Secret, `tc_maske` = `*********` + 2 Ziffern), nie Klartext, nie
  geloggt; eine T.C. je Bireysel-Konto (409). Telefon optional. `/ben` ohne Hash-/Token-Felder. `gsm.js` nimmt
  `kod` und `code`. İlan-Liste mit `ozellik_degerleri`, Detail ohne `vkn`, neu `satici_tc_dogrulandi`
  (nur KYC/echtes e-Devlet, nicht `otp_simule`).
- Migration `api/migrations/20261202_02_kayit_tc_telefon.sql` (Freeze `kapbeni-freeze-20261202-140429`):
  `users.phone` DROP NOT NULL, neue Spalten `tc_maske`, `dogum_yili` (CHECK), Index `users_tc_no_hash_idx`.

**Stufe 3 — v1.39.0 + v1.39.1** (İlan ver).
- `SellModal.tsx` neu als Vollbild-Maske `.kb-ivm` mit 5 Schritten (Kategori → Bilgiler → Fotoğraflar → Fiyat →
  Kimlik & Yayınla), Felder dynamisch je Kategorie, Live-Önizleme ab 1000 px, Bearbeiten über dieselbe Maske.
  Neutrale Erfolgsseite (ohne „incelenir“). `openSell(k?)` wählt die Kategorie vor.
  v1.39.1: Pazarlık bei Kiralama nicht senden, Einheit nicht doppelt.
- API: **KYC-Sperre beim İlan-Anlegen (`kycGerekli`) durch „T.C. hinterlegt“ ersetzt** — Middleware
  `tcGerekli` (`middleware/auth.js`), ohne `tc_no_hash` 403 `{tc_gerekli:true}`. Neu **`PUT /api/auth/tc`**
  (`{tc_no, dogum_yili}`, nur Hash + Maske, kein Überschreiben → 409, Audit `hesap.tc_eklendi`).
  `/ben` liefert **`tc_kayitli`** (ja/nein). POST/PUT nehmen `pazarlik` (Spalte gab es schon, keine Migration),
  `durum=''` → NULL.

**Stufe 4 — v1.40.0, v1.40.1, v1.40.2** (Konto-Seiten, Mesajlar, Textbereinigung).
- `Dashboard.tsx` neu (Genel, İlanlarım mit Arşiv, Tekliflerim, Değerlendirmelerim, Kayıtlı aramalar, Paketler,
  Kimlik, Şikayetlerim; alte Adressen `gelen-teklifler`, `kyc`, `guven`, `dogrulamalar` umgeleitet). Entfernt:
  Aldıklarım & Sattıklarım, Kazancım, Kayıtlı Kartlar, Güven Puanı, Selfie-KYC, GSM-Pflicht. Neu
  `components/kb/KimlikKart.tsx`, `pages/Favoriler.tsx` (Favoriten aus der API statt nur lokal). Messages,
  SellerProfile, Profile, Settings, ProfileDrawer, Packages-/EditProfileModal im kb-Stil („Yakında“ statt Kauf).
  Footer ohne feste Paketpreise. `guvenli-alisveris.html` → `alisveris-ipuclari.html` (Alias für den alten Slug,
  Link in 15 Texten ersetzt); Çerez Politikası: alte Keys „artık kullanılmamaktadır“, kein Google Fonts.
- API: `satici.js` Profil mit **`tc_dogrulandi`**, `/:id/ilanlar` mit `created_at`, `kategori_slug`;
  `mesajlar.js /konusmalar` mit `ilan_fiyat`, `ilan_durum`; neu **`GET /api/ilanlar/benim/arsiv`** (auth,
  aus `ilan_arsiv`).
- Login-Animation auf Buraks Wunsch entfernt: `lib/girisEfekt.ts`, CSS-Block in `index.css`, Aufrufe in
  AuthModal (Website; Admin-Login unverändert). Gelöscht außerdem `components/Support.tsx`, `modals/KYCModal.tsx`;
  in App.tsx `hemenAl`, `chatVorlage`, KYCModal.
- v1.40.1: Panel/Ayarlar ohne Anmeldung zeigen „giriş yapın“ statt 401. v1.40.2: Chatbot-Knopf im offenen
  Chat ausgeblendet (verdeckte am Handy den Senden-Knopf).
- Geprüft: 20 Routen ohne und 15 mit Testkonto id=15 (kurzlebiges Token über `tests/_hilfe.tokenFuer`) bei
  375/1280 px; Screenshots `docs/ui_entwurf/staging-shots/stufe{1..4}-*.jpg` (Hauptordner).

### 2026-12-02 — Sammlung Burak, v1.40.3–v1.56.0

GO Burak 02.12.2026 für die Punkte 1–13 der „Sammlung Burak 02.12.2026“ (`docs/ui_entwurf/STAND.md`) plus
Nachaufträge (Modals/Scrollbalken, Hesabım, Slider, ×, Schatten, Fotos, Bewertungen/Kayıtlı satıcı). Sitzungen
07/08/09-Kapbeni.com> Agent, Bau-Agenten nacheinander. Berichte und Entscheidungen in den Side-Session-Notes
(`local_933b45d0…/07-*.md`, `local_09e2c19c…/08-*.md`, `09-*.md`). Nur Staging. Ab D setzt `deploy.sh` den
Co-Authored-By-Trailer über `DEPLOY_CO_AUTHOR` (v1.43.0, v1.44.0, v1.50.0 ohne Trailer, nicht umgeschrieben).

**v1.40.3** AuthModal-Karte wieder `relative z-10` (lag unter der Unschärfe des Hintergrunds).

**Stufe A — v1.41.0** (Sabit fiyat, Kiralama-Preis, Detail vollständig; keine Migration).
- `teklifler.js` POST: 400 `{sabit_fiyat:true}` bei `pazarlik=false`/`teklife_acik=false`, 400 bei nicht aktivem İlan,
  404 bei ungültiger uuid. `ilanlar.js`: `teklife_acik` = `pazarlik`; Kiralama/`kiralik-araclar` immer
  `pazarlik=false` (`kiralamaMi`); `elden_teslim`/`kargo_var` richtig gelesen (beide aus → 400). Detail neu mit
  `satici_tc_kayitli`, `satici_aktif_ilan`, `ana_kategori_slug`, `kategori_yolu`, `kiralik_arac`.
- Frontend: Takvim entfernt, Kiralama fester Preis + Einheit; Etikett „Sabit fiyat“/„Pazarlık payı var“ (Detail,
  Karte, Vorschau); Teklif-Knopf nur bei VHB + aktiv; Teslim şekli in der Maske (Waren); „/ay“, „/gün“;
  Kategoriepfad; Satıcı-Box mit „Satıcının diğer ilanları“; Handy: Titel/Preis/Knöpfe direkt unter der Galerie.
  Test `y_sabit_fiyat`.

**Stufe B — v1.42.0, v1.42.1** (alle online İlanlar, Meilisearch-Suche). Freeze `…-20261202-164830`.
- Eine Sichtbarkeitsregel `lib/oeffentlich.js` (`oeffentlichSql`) für Liste, Zähler, Benzer, Satıcı, Startseite,
  `/boosted`, Meili und PG-Rückfall (gesperrte Verkäufer ausgeblendet). Kein Limit 48: Keşfet 24 je Seite, Taze 12,
  „Daha fazla yükle“; Süper füllt bis 8 mit neuesten auf (Abzeichen nur echte Boosts).
- `lib/meiliSync.js` (`syncListing`, `syncNutzer`) an allen Stellen, die İlanlar ändern (API und beide Admins);
  Index nur öffentliche Felder; `scripts/reindex.js`. Türkische Faltung (`lib/aramaMetin.js`), Tippfehler,
  Synonyme, Facetten disjunktiv über `/multi-search`, gelockerte Suche (`gevsek`), PG-Rückfall in gleicher Form.
- `GET /api/arama` (Filter, Sortierung, Facetten, Spannen), `GET /api/arama/oneri` (Typeahead); neue Tabelle
  `arama_log` (ohne user_id/IP); `kayitli_aramalar.filtreler jsonb`. Frontend `api/arama.ts`, CanliArama mit
  „Son aramalar“, `Discover.tsx` komplett serverseitig. Kiralık Araçlar Pflichtfeld `fiyat_birimi`.
- Fixes: `/boosted` ohne Statusprüfung; Admin-Aktionen zogen den Index nicht nach; `yeniden` 500. Vorfall: Test
  `h_hesap_silme` anonymisierte Seed-Konto Emre (id 75) über den globalen Fristlauf → Test begrenzt (`nurIds`).

**Stufe C — v1.43.0, v1.44.0, v1.45.0** (Admin). Migrationen `20261202_04_admin_roller_log.sql`, `_05_admin_kunde_gizli`,
`_06_vitrin_yeni`; Freezes `…-172549`, `…-174351`, `…-175645`.
- C1: `admin_roller`, `admin_rol_yetki`, `admin_users.rol_id`; 5 Rollen (super_admin, admin, moderator, destek,
  muhasebe); `admin/yetki.js` ordnet jede `/admin/api`-Route einem Modul zu, unbekannt → nur Süper Admin; letzter
  Süper Admin nicht herabstufbar. `admin_log` nur INSERT. Seiten Personel & Roller, İşlem Günlüğü. Sicherheit:
  `/islemler*` 410, Altendpunkte `/users`, `/kullanicilar`, `/tickets`, `/audit` alt entfernt, SQL-Injection in
  islemler/audit behoben, WhatsApp-Key maskiert, keine SQL-Texte in 500ern.
- C2: KPI-Dashboard (`/admin/api/dashboard/kpi`). **Keine Vorabprüfung**: `POST /api/ilanlar` immer `aktif`, KI markiert
  nur → Seite „Riskli İlanlar“ (Sorun yok / Gizle mit Grund / Tekrar yayınla), 4 alte Wartende (86, 98, 110, 113) im
  Block „Eski onay kuyruğu“. Şikayet-Automatik sperrt nicht mehr. Kunde sperren mit Grund (`kullanici_uyarilar` +
  Bildirim), „Bildirim gönder“, Seite Kimlik (T.C.) nur Masken. `parked` gilt wie `askida`.
- C3: Seite Vitrin / Slider (Upload WebP 1680×720 + `_sm` 800×1000, `<picture>` in KbHero), Sperrbegriffe serverseitig
  (`lib/yasakliIfadeler.js`), 4 regelwidrige Slides aus, 5 Örnek-Slides (`scripts/seed-vitrin-ornek.js`).
  Yeni-Schalter mit `kategoriler.yeni_bitis`.
- Extras: Nachtjobs mit `cron_kayit` + Nachholen beim Start (Server nachts aus); `ilanExpiry.js` → Job `ilan_sure` in
  `lib/cron.js`. Fixes: Login zeigte `ban_sebebi` vor Passwortprüfung; `yeniden` schaltete ausgeblendete İlanlar
  frei; `uzat` rechnete falsch und hob Sperren auf. Test-Admins `scripts/seed-test-admin.js` (aus).

**Stufe D — v1.46.0, v1.47.0, v1.48.0, v1.48.1** (T.C.-Modul, Rechtstexte, Örnek-İlanlar).
- **NVI-Ergebnis (Recherche `07-nvi-recherche.md`):** KPSPublic (`TCKimlikNoDogrula`) ist vom Server nicht erreichbar,
  laut Quellen seit 30.09.2025 abgeschaltet; Nachfolger KPS ist kostenpflichtig mit Antrag/fester IP. Deshalb:
  `api/src/services/tcDogrulama.js` mit Schalter **`TC_DOGRULAMA_MODU`** = `algoritma` (Standard: Prüfziffer + HMAC-SHA256
  über `TC_HMAC_KEY`, sonst aus JWT_SECRET abgeleitet) | `kps` | `kyc` (Stubs, 503) | `kapali`. Status
  `tc_dogrulama_durumu` yok|bekliyor|dogrulandi|hatali → Anzeige „T.C. kimlik bilgisi girildi · doğrulama bekliyor“,
  nie „doğrulandı“ ohne echten Abgleich. İlan ver ab `bekliyor` erlaubt. Migration `_07_tc_dogrulama.sql`
  (`tc_hmac`, `tc_dogrulama_*`, `tc_dogrulandi`; Freeze `…-181348`). Fake-OTP/e-Devlet-Route `/satici-dogrulama/*` → 410.
  Frontend `lib/tcDurum.ts`. Test `zzz_tc_dogrulama` (nur Negativfälle).
- D2: 12 neue Rechtstexte (Tokens aus `data/sirket.ts`, leere als „(eklenecek)“, Kasten „Taslak – avukat kontrolünden
  geçmelidir“), Slugs `iade-ve-cayma`, `kurumsal-uyelik-sozlesmesi`; Anthropic (ABD) als Auslandsübermittlung;
  Selfie-KYC aus allen Nutzerwegen (`/api/kyc`, `/api/dogrulama/kyc` 410, `kycApi` entfernt, Admin „Eski KYC (kapalı)“);
  Chatbot-FAQ und Çerez Politikası bereinigt.
- D3: Migration `_08_ilan_test_verisi.sql` (`ilanlar.test_verisi`), Etikett „Örnek“ (`.kb-badge.orn`) + Hinweiszeile;
  `scripts/ornek-ilanlar.js <fotoordner> | --sil` (nur users.id=15, Süper ohne Ablauf des Boosts). Vitrin: „en iyi
  fiyat“, „tasarruf“ gesperrt.

**08-F — v1.49.0** (Test-İlanlar mit Fotos, Wasserzeichen). Freeze `…-190101`.
- Wasserzeichen (`lib/bild.js`): `_lg` 14 % (vorher 22 %), `_sm` ohne Zeichen (`WZ_SM = null`, Burak). Nur neue Uploads,
  Bestand echter Kunden nicht neu berechnet.
- 29 Seed-Test-İlanlar mit redeal24-Fotos (Wikimedia Commons) über `scripts/testilan-fotolar.js --uygula`; Fotos dauerhaft
  in `api/scripts/seed-fotos/` (+ `HERKUNFT.md`), `seed-testkunden.js` nutzt sie; alle `test_verisi=true`.
  Örnek-İlanlar neu (ids 623–630). Slug Monitör (id 98) repariert (`_09_monitor_slug.sql`).

**Stufe E — v1.50.0, v1.50.1** (UI-Feinschliff, Hesabım). Neue Bausteine siehe §2.
- `KbSlider` in allen Reihen, `KbScrollHint`/`KbMehrHinweis`, `.kb-x` überall, Schatten-Tokens, zentrale Scroll-Sperre.
- Hesabım an Entwurf A: İlan-Karte mit Aktionsleiste (Düzenle, Satıldı, Yeniden yayınla, „…“ mit Yayından kaldır/Sil,
  jeweils OnayModal), Kachelmenü am Handy. Ergebnisseite: Süper nach Kategorie (`/boosted?kategori=`), leere Facetten
  aus, „Tüm ilanlar · N“. Vitrin-Slide 1 neutral.
- API: neu `PUT /api/ilanlar/:id/pasif`; `PUT /:id/yeniden` nimmt uuid oder id (Backlog „yeniden ungenutzt“ erledigt);
  Detail/Benzer mit numerischer id 500 → gesucht über `i.id`; v1.50.1 `/boosted` mit `ozellik_degerleri`.

**Stufe G — v1.51.0 bis v1.53.2** (Değerlendirme, Kayıtlı satıcı, Rozet, Dolandırıcılık). Bericht `09-g-bericht.md`
in den Side-Session-Notes. Freezes `…-20261202-205529`, `…-210912`, `…-211852`.
- **G1 v1.51.0** Migration `20261202_10_degerlendirme.sql`, `lib/degerlendirme.js`: 1–5 Sterne + Text nur nach echter
  Interaktion (beidseitige Nachrichten, angenommenes Teklif oder Satıldı mit gewähltem Käufer), eine je İlan und Paar,
  eine Antwort, Şikayet; Durchschnitt je Rolle in `users.satici_puan_*`/`alici_puan_*`; Hesabım-Reiter
  Aldıklarım/Verdiklerim/Bekleyen (`/degerlendirme/benim`, `/bekleyen`), Sterne auf Karten (`PuanKisa`); Admin
  „Değerlendirmeler“ (Gizle nur mit Grund, admin_log, Modul `degerlendirmeler`) in `admin/guven.js`.
- **G2 v1.52.0** Migration `_11_kurumsal.sql`, `lib/kurumsal.js`: Pflichtfelder je İşletme türü, VKN-Prüfziffer
  (Şirket nur 10 Stellen), Verlauf `kurumsal_bilgi_gecmisi` (Cron löscht 10 Jahre nach Schließung),
  `users.kayitli_satici` serverseitig berechnet; öffentliche Künye im Profil (TCKN maskiert); Admin „Kayıtlı
  Satıcılar“ (nur Formatprüfung, ersetzt Kurumsal Onay). `GET /ayarlar` gibt keine Hashes/Secrets mehr aus.
- **G3 v1.53.0/.1** Migration `_12_dolandiricilik.sql`, `lib/dolandiricilik.js`: Chat-Muster (IBAN, Kapora, Link,
  Telefon, WhatsApp, Kod) vor der KI, fester Hinweis im Chat, Stundenbremse für Konten < 7 Tage (ilan 3, mesaj 30,
  konusma 10, teklif 10 je Stunde → Risiko-Markierung), Engelle (`/api/engel`, beidseitig), Şikayet aus dem Chat
  inkl. „Dolandırıcılık şüphesi“, Foto-Hash (SHA-256 + dHash) mit `foto_tekrar`, „Yeni üye“ (30 Tage), Admin
  „Riskli Hesaplar“. Telefon gibt die Detail-API ohnehin nicht aus.
- **v1.53.2** Rozet-Tooltip wird ins Fenster geschoben (vorher Überlauf bei 375 px); alte Tests an G1/G2 angepasst.
- Tests `zzzz_degerlendirme` (6), `zzzz_kurumsal` (5), `zzzz_dolandiricilik` (7); UI `tests/ui/g09.js` (51 Prüfungen,
  375/1280, Fotos `09-g-*.jpg`). Die ganze Suite in einem Lauf sprengt die Limits (`/api` 120/min, Kayıt 20/15 min):
  Rate-Limit-Folgefehler, Dateien einzeln mit Pause wiederholen.
- Sicherheitsfix nebenbei: **`GET /api/ayarlar` gab `password_hash`, `tc_no_hash`, `tc_hmac`, `token_version`,
  `google_id` und `iban` aus** — jetzt gefiltert. Mesaj-Endpunkt validiert (ID, leer, > 2000 Zeichen → 400);
  Mesajlar/Şikayet ohne SQL-Text in 500ern; Ayarlar ändert `hesap_tipi`/Gewerbefelder nur über `lib/kurumsal`.

**E-Fix — v1.54.0, v1.54.1** (Review `09-e-review.md`: 1 muss, 12 soll, 10 kosmetisch; alles außer Turnstile erledigt).
- Hesabım-Karte am Handy (Container-Query `.kb-hs-ilan`), Hesabım-Desktop als Kachel-Raster (`.kb-hs-navgrid`).
  Hero- und Lightbox-Pfeile rot. `lib/fabAusweichen.ts`: Chatbot/Nach-oben weichen Pfeilen, „Tümünü Gör“, Cookie aus,
  am Handy beim Runterscrollen weg. Cookie-Banner scrollt, Links immer sichtbar.
- `/benzer` und `/satici/:id/ilanlar` liefern `test_verisi`, `pazarlik`, Merkmale (Örnek-Etikett überall); Fallback
  „Diğer ilanlar“; neue Reihe `SaticiDigerIlanlar` auf der Detailseite. Suche „lap“ → `praefixErsatz` in
  `lib/aramaMetin.js`. Testhinweise „askıya alındı“ bei Elif entfernt, `r_musteri` räumt auf, Entsperren schickt
  „Hesabınız yeniden etkin“. `/benzer` ohne SQL-Text.
- v1.54.1: Rozet-Tooltip belegte unsichtbar Platz → Handy-Layout 414 statt 375 px; jetzt beim Einhängen ausgerichtet.

**E2E 1 Kunde — v1.55.0, v1.55.1, v1.55.2** (`tests/ui/e2e1_kunde.js`, 86 Fotos `09-e2e1-*`). Migration
`_13_kullanici_sifre.sql` (Freeze `…-222944`).
- Neu: **Şifremi unuttum** (neutrale Antwort, Token 30 min, einmalig, Limit 10/15 min; ohne Mailkanal Link nur im
  pm2-Log), **Şifre değiştir** (altes Passwort, beendet andere Sitzungen). **`token_version` wurde nie geprüft** →
  „Logout auf allen Geräten“ wirkte nicht; jetzt geprüft (alte Tokens einmalig ungültig). Gleiche Login-Meldung bei
  unbekannter E-Mail/falschem Passwort; `@test.kapbeni.com` → `test_verisi`.
- v1.55.1: Login-Fehler „Unauthorized“ → türkische Meldung; Chat-Name bei Kurumsal = Firma. v1.55.2: Präfix-Synonyme
  ev/oto entfernt („daire“ fand Airfryer), Şikayet nur angemeldet (sonst Login-Fenster), `alert()` in Details.tsx ersetzt.
- Geprüft: Kayıt Bireysel/Kurumsal, T.C. negativ, 5 İlan-Typen mit Fotos, Stundenbremse 429, Düzenle/Pasif/Yeniden/Sil,
  Favori, Mesaj mit IBAN-Warnung, Teklif → Satıldı mit Käufer, Bewertung beidseitig, Şikayet, Engel, Hesabım 24/24.

**E2E 2 Admin — v1.56.0** (Admin-Konsole über SSH-Tunnel, Test-Admins 3–6 mit 30-min-Sitzung, danach aus; 16 Fotos `09-e2e2-*`).
- **XSS in Yayın Yönetimi** (Titel/Satıcı ungeescaped per innerHTML) behoben; dort auch Filter „Satıldı“, 400 bei
  „✓ Satıldı“, verkaufte als „Yayında“, Kurumsal mit Vornamen. Yayın-Durum schreibt `ilan.yayin_durum` vorher/nachher.
- **Muhasebe las private Chats** (Akte → Mesajlar, Riskli Hesaplar, JSON-Export) → `musteriler/:no/mesajlar` und
  `riskli-hesaplar` unter Modul `mesajlar`, Akte-Değerlendirmeler unter `degerlendirmeler`; Muhasebe 403, UI blendet aus.
- Kurumsal: Kachel/Filter/Akte zeigten die abgeschaffte Freigabe → „Kayıtlı değil (kurumsal)“ und Kayıtlı-Angaben.
  Neu: „Ayrıntı“ für aktuelle İlanlar (Log `ilan.goruntule`), Akte-Reiter Favoriler, Değerlendirmeler, Engeller;
  türkische Bezeichnungen für Şikayet und Zeitleiste; Durchschnittsnote ohne ausgeblendete Bewertungen; Test-İlanlar
  nur mit KI-Markierung zählen nicht in Riskli İlanlar (eigener Block).
- Aufgeräumt (Freeze `…-233321`): E2E1-Nutzer 431–434 samt İlanlar, Arşiv, Chats, Teklif, Bewertungen, Dateien, Meili;
  verwaist 0. Elif (78): Passwort zufällig ersetzt, `token_version`+1, Audit nachgetragen.

### 2026-12-03 — „Yakında“ statt „Yeni“ für Emlak und Kiralama (v1.57.0)

GO Burak 03.12.2026 („emlak und kiralama machen wir yakında statt yeni“, Stil wie Entwurf A). Nur das Etikett:
beide Kategorien bleiben aktiv, durchsuchbar und bebuchbar. Araç und Fabrika Satışı (463, weiter „Yeni“) unberührt.
- Migration `api/migrations/20261203_01_kategori_yakinda.sql` (idempotent, Freeze `kapbeni-freeze-20261203-072604`):
  `kategoriler.yakinda boolean NOT NULL DEFAULT false`; **461 `emlak`** und **462 `kiralama`** → `yakinda=true`,
  `yeni=false`, `yeni_bitis=NULL` (vorher `yeni` bis 2027-01-31).
- API `routes/kategoriler.js`: Feld `yakinda` je Hauptkategorie im Baum und in `/flat` (keine Ablaufregel).
- Admin: Kategoriler-Karte mit Schalter „„Yakında“ etiketi“ neben Yeni, Abzeichen YAKINDA (grau) vor YENİ;
  `PATCH /admin/api/kategoriler/:id/yakinda` (`{yakinda: boolean}`, sonst 400; Rechte Modul `kategoriler` über
  `yetki.js`), Audit `kategori.yakinda` (audit_log + admin_log, vorher/nachher).
- SPA: `YeniEtiket` ersetzt durch **`KatEtiket({kat})`** in `components/kb/KatIcon.tsx` (yakinda vor yeni, sonst nichts);
  eingesetzt in KategoriLeiste, KategoriGezgini, Anasayfa (Trend + Tüm kategoriler), SellModal, Discover (Titel +
  Chips, vorher Inline-Spans). `Category.yakinda` in `data/kategoriAgac.ts`. CSS `.kb-yeni.kb-yakinda{background:var(--ink);color:#fff}`
  (gleiche Pille wie die Store-„Yakında“ in Entwurf A).
- Tests: `zz_vitrin` neuer Fall (Migration, API-Feld, Admin-Liste, Schalter + Audit, 400/404/403, Rücksetzen auf alte
  Werte in `after`). `z_admin_kunde` an v1.56.0 angepasst (Test-İlanlar stehen im Block `test`). Suite gegen API :3911 /
  Admin :3912 106/106 (6 Fälle wegen Rate-Limit bzw. alter Annahme einzeln wiederholt).
- Fotos `docs/ui_entwurf/staging-shots/09-yakinda-{d,m}-*.png` (Hauptordner, 18 Stück).
- Hinweis: Release-Commit `0cda7af` ohne Co-Authored-By (ohne `DEPLOY_CO_AUTHOR` ausgerollt), nicht umgeschrieben.

---

### 2026-12-03 — www-Umleitung und weißes × (v1.57.1)
- nginx `/etc/nginx/sites-available/kapbeni.com`: `www.kapbeni.com` → 301 `https://kapbeni.com$request_uri` (443 und 80). Grund: Cookie-Banner kam auf www erneut (eigener localStorage-Ursprung). Sicherung `/root/kapbeni.com.nginx.bak-20261203`. Nicht im Repo, beim Prod-Umzug übernehmen.
- v1.57.1: `.kb-x` (roter Schließen-Knopf) mit weißem × statt schwarz, alle Varianten in `kb.css` (Burak).

---

### 2026-12-03 — Umzug auf Proxmox (Holland) hinter Cloudflare Tunnel (vorbereitet, noch nicht umgeschaltet)
Ziel: weg von der Hyper-V-VM `192.168.50.100` (öffentlich über Portfreigabe 213.153.153.226), hin zu einer eigenen
Proxmox-VM ohne offene Ports. Sitzungen 10/11 des Kapbeni-Agenten. **kapbeni.com zeigt bis zu Buraks GO weiter auf den alten Server.**
- **VM 102 „kapbeni.com“** auf Holland-pve (Node `pve`, PVE 9.2): 4 Kerne, 8 GB, 80 GB, Ubuntu 24.04.5 (Cloud-Image,
  eigene NoCloud-Seed-ISO `kapbeni-com-seed.iso`), onboot, qemu-guest-agent. LAN 192.168.178.75 (DHCP),
  **Tailscale `kapbeni-com` 100.96.249.76**. SSH: `ssh -i ~/.ssh/claude_srv -o BatchMode=yes -o IdentitiesOnly=yes root@100.96.249.76`.
  ufw: deny incoming; erlaubt nur tailscale0, 41641/udp und 22 aus 192.168.178.0/24.
- Software wie alt: Node 20, pm2 7.0.3, PostgreSQL 16.15, Redis 7.0.15, nginx 1.24, Meilisearch 1.49.0 (Index baut die API
  beim Start), ffmpeg/imagemagick/ghostscript, KYC-venv aus `pip freeze`, cloudflared 2026.11.2.
- Code: Git-Bundle aus dem lokalen Klon, `2f99793` = v1.57.1, Remote `github-kapbeni:CNKRTM/kapbeni.git` —
  **Deploy-Key fehlt noch** (Push bis dahin vom alten Server). Übernommen per ssh→ssh-Strom, ohne Anzeige:
  `/etc/kapbeni.env`, `/etc/meilisearch.toml`, `meilisearch.service`, `kapbeni-freeze.sh`, Testdateien `/root/kp-*`, `/root/.ssh/config`.
- Daten (Probelauf, Stand ~08:30 UTC): `pg_dumpall --roles-only` + `pg_dump -Fc` → `pg_restore`, Uploads 13 MB per tar.
  Zählung alt = neu (13 users, 52 ilanlar, 460 kategoriler, 74 Tabellen). Bei der Umschaltung wird beides neu gezogen.
- nginx `kapbeni.com`: **nur listen 80** (TLS endet bei Cloudflare, kein Certbot), `real_ip` aus `CF-Connecting-IP`
  (`set_real_ip_from 127.0.0.1`), Admin-Allowlist 127.0.0.1, 100.64.0.0/10 (Tailscale), 213.153.153.226, 80.151.53.117
  (fremde IP → 403 geprüft), www → 301 kapbeni.com, noindex, `:3003` lokal für deploy.sh, Catch-all 444.
- **Cloudflare**: Zone kapbeni.com (Free) aktiv, Nameserver bei GoDaddy auf kareem/nataly.ns.cloudflare.com umgestellt.
  DNS 1:1 von GoDaddy, alles „DNS only“: A @ → 213.153.153.226 (alt), CNAME www, MX/SPF/DMARC/DKIM (secureserver) unverändert.
  Kein DNSSEC. Dashboard: Lesen per fetch geht, Schreiben nur über die Oberfläche.
- **Tunnel** `kapbeni` (`dba7f473-073c-49e3-8c7f-eea488f36957`), lokal verwaltet, `/etc/cloudflared/config.yml`
  + Credentials (0600), Dienst `cloudflared`. Ingress vorerst nur **test.kapbeni.com** → `http://127.0.0.1:80`
  (Host-Header kapbeni.com), CNAME proxied. Geprüft: `/`, `/api/health`, `/kapbeniadmin/admin`, `robots.txt` → 200.
- **Turnstile**-Widget „Kap Beni“ (Managed, Hostname kapbeni.com), Site-Key `0x4AAAAAAGd1L5bgdlQE7b_A`; das Secret trägt
  Burak nach der Umschaltung in Admin → Entegrasyonlar ein.
- Neustart-Test der VM: alle Dienste starten selbst. Tests auf der neuen VM 106/106 (9 Fälle wegen Rate-Limit einzeln wiederholt).
- **Umschaltung (nur auf Buraks GO):** alte Dienste stoppen → DB (`dropdb`/`createdb -O sattigitti`, `pg_dump -Fc` alt →
  `pg_restore` neu) und Uploads final nachziehen → `pm2 start all` → Ingress kapbeni.com + www.kapbeni.com,
  `cloudflared tunnel route dns -f kapbeni kapbeni.com` bzw. `www.kapbeni.com` → `systemctl restart cloudflared` → prüfen.
  Portfreigabe am Router entfernt Burak; alte VM wird nicht gelöscht.
- Hinweis: Cloudflare Free lässt höchstens **100 MB je Anfrage** durch (nginx erlaubt 120M) — größere Video-Uploads scheitern
  hinter dem Tunnel. Limit in nginx/API auf <100 MB senken oder Uploads in Teilen.

### 2026-12-03 — Umschaltung kapbeni.com auf die Proxmox-VM (GO Burak, ~09:49–09:52 MEZ)
**kapbeni.com läuft seit 03.12.2026 auf VM 102 (Tailscale 100.96.249.76) hinter Cloudflare Tunnel.** Der alte Server
`192.168.50.100` ist nur noch Rückfallebene: pm2-Dienste gestoppt (nginx läuft noch), nicht gelöscht, nicht abgeschaltet.
- Alt: `pm2 stop kapbeni-api kapbeni-admin kapbeni-media kapbeni-kyc`, Sicherung `/root/umzug-final-20261203-094856.dump`.
- Neu: Probelauf beiseite (`/root/probelauf-20261203-094856.dump`, `/root/uploads-probelauf-20261203-094856`),
  `dropdb`/`createdb -O sattigitti`, `pg_restore` des finalen Dumps, Uploads per tar-Strom. Zählung alt = neu
  (users 13, ilanlar 52, kategoriler 460, admin_users 6, audit_log 4067, 74 Tabellen; 168 Upload-Dateien).
- Tunnel: Ingress `kapbeni.com`, `www.kapbeni.com`, `test.kapbeni.com` → `http://127.0.0.1:80` (Sicherung
  `/root/cloudflared-config.bak-20261203`). DNS: `cloudflared tunnel route dns` für www (CNAME ersetzt); der A-Eintrag @ →
  213.153.153.226 wurde in der CF-Oberfläche gelöscht, danach CNAME @ → Tunnel (proxied). MX/DKIM/DMARC unverändert.
- Geprüft über Cloudflare (CF-RAY AMS): `/`, `/api/health`, `/api/ilanlar`, `/api/arama`, `/api/kategoriler`, `robots.txt`,
  Ilan-Foto (webp) → 200; `x-robots-tag: noindex`; www → 301 `https://kapbeni.com/…`; v1.57.1 im Bundle; Zugriffe im nginx-Log
  der neuen VM. `/uploads/archiv/…` → 404 wie auf dem alten Server (gewollt).
- **Offen:**
  - ~~Admin per IPv6 403~~ **erledigt** (OK Burak): Cloudflare spricht IPv6, das LAN kommt als `2a02:e0:682f:6300::/64`;
    Präfix in der Admin-Allowlist ergänzt (Sicherung `/root/kapbeni.com.nginx.bak-20261203-v6`), v6 und v4 → 200.
    Wechselt der Anbieter das Präfix, kommt wieder 403 — dann Präfix anpassen oder per Tailscale arbeiten.
  - **SPF-TXT fehlt** in der Cloudflare-Zone (nur `_dmarc` vorhanden) — vor dem Umzug bei GoDaddy prüfen und nachtragen.
  - Portfreigabe am Router 192.168.50.1 entfernt Burak; alte VM nur auf sein Wort stoppen.
  - Turnstile-Secret (Burak, Admin → Entegrasyonlar); Deploy-Key für die neue VM (Buraks OK); test.kapbeni.com behalten?
  - Bis zum Deploy-Key: Commits/Push vom alten Server, Git-Stand per Bundle auf die neue VM.
  - **LAN-DNS:** Der Router 192.168.50.1 (ZTE) beantwortet kapbeni.com fest mit 213.153.153.226 (TTL 0, lokaler
    Eintrag, kein Cache) → im LAN erscheint der alte Server ohne API (leere Seite, 502). Öffentlich (1.1.1.1/8.8.8.8)
    stimmt es. Burak entfernt den Eintrag zusammen mit der Portfreigabe. Ping zeigt danach Cloudflare-IPs, nie die VM.

### 2026-12-03 — Upload-Grenze unter 100 MB wegen Cloudflare (v1.58.0)
Auftrag Burak („limit unter 100 MB setzen“). Cloudflare Free lässt höchstens 100 MB **je Anfrage** durch; Fotos (bis 8 × 10 MB)
und Video gehen beim Speichern in **einer** Anfrage.
- API `routes/ilanlar.js`: `VIDEO_ANNAHME_BYTE` 100 → **90 MB** (multer), Meldung „video en fazla 90MB“.
- SellModal: `VIDEO_BYTE` 90 MB, neue `GESAMT_BYTE` **94 MB** für neue Fotos + Video zusammen; Prüfung in Schritt 2
  (`medienGroesse`, Meldung mit aktueller Größe, verschwindet beim Entfernen), Hinweistext 90MB.
- nginx (nicht im Repo) `client_max_body_size` 120M → **95M**, Sicherung `/root/kapbeni.com.nginx.bak-20261203-95m`.
- Suite 101/106, die 5 Fälle `zzzz_kurumsal` (429 Rate-Limit) nach `pm2 restart` einzeln 5/5 → 106/106.
- Erstes Ausrollen auf der neuen VM: `origin` für den Lauf umbenannt (deploy.sh überspringt dann den Push), Commits per Bundle
  zum alten Server und von dort gepusht. Nach Admin-Allowlist: der Admin-curl am Ende von deploy.sh/kp-suite-deploy.sh liefert
  auf der neuen VM 403 (ihre öffentliche IP steht nicht in der Allowlist) — erwartet.

### 2026-12-03 — Resend verdrahtet, Turnstile-Site-Key (Sitzung 12, ohne neue Version)
Auftrag Burak („Resend einbinden und verdrahten“, Test-Turnstile gegen echten tauschen). Kein Code geändert.
- **Resend**: Domain `kapbeni.com` angelegt (Region **eu-west-1**, neue „Forge“-Infrastruktur: statt send-MX/SPF-TXT
  zwei CNAMEs). In der Cloudflare-Oberfläche eingetragen, alle **DNS only**: TXT `resend._domainkey` (DKIM),
  CNAME `rsend` → `rsend-euw1.forge.rmta.net`, CNAME `send` → `send.forge.rmta.net`. Empfang aus (kein Resend-MX auf @),
  Root-MX GoDaddy (`smtp`/`mailstore1.secureserver.net`) unverändert. Status in Resend: **Verified** (alle drei).
- Entegrasyonlar `resend`: Modus **live**, From `Kap Beni <noreply@kapbeni.com>`, Reply-To `destek@kapbeni.com`
  (per Konsole `entegrasyon.kaydet`, audit_log `entegrasyon.kaydet` mit `kim: Kapbeni-Agent 12`). Ohne API-Key bleibt
  `mailKanal()` bei `log` — **API-Key trägt Burak ein**, danach Test-Knopf und Testmail an ein Testkonto (nie users.id=1).
- Entegrasyonlar `turnstile`: Site-Key `0x4AAAAAAGd1L5bgdlQE7b_A` gespeichert, Modus bleibt **test**, bis Burak das
  Secret einträgt (im Modus live ohne Secret wäre das Widget aus). Danach Modus live, Test-Knopf, Login/Kayıt prüfen.
  `/api/auth/yapilandirma` liefert bis dahin den Cloudflare-Testschlüssel.

### 2026-12-03 — Google ile giriş für Kunden fertig (v1.59.0, Sitzung 13)
Auftrag Burak („gmail login … mit icon etc. wie für cankartim“). Das Gerüst aus v1.21 (Entegrasyonlar `google_musteri`,
`/api/auth/google/baslat|callback`, Knopf „Yakında“ im AuthModal) wurde fertig gebaut. **Aktiv wird es erst, wenn Burak in
Admin → Entegrasyonlar → „Google ile Giriş (Müşteri)“ Client-ID, Client-Secret und Redirect-URI einträgt und auf live stellt.**
Bis dahin: `/api/auth/yapilandirma` → `google.aktif=false`, `/google/*` → 404, Knopf grau mit „Yakında“.
- Google Cloud Console (Burak): OAuth-Client „Web application“, Origin `https://kapbeni.com` (+ `https://test.kapbeni.com`, falls
  behalten), Redirect `https://kapbeni.com/api/auth/google/callback`, Scopes `openid email profile`.
- API `routes/auth.js`: Login-CSRF-Schutz — state-JWT mit Nonce, dieselbe Nonce im Cookie `kb_g_st` (HttpOnly, Secure, Lax,
  Pfad `/api/auth/google`, 10 min, einmal nutzbar). **Kein Auth-Cookie**: die API authentifiziert weiter nur per Bearer.
  Redirect-URI passend zum Host (sonst die erste), im state mitgeführt. „İptal“ bei Google → still zur Startseite.
- Neue Konten: `phone` NULL (statt Platzhalter `g-…`; Spalte ist nullable), `email_dogrulandi=true`, `@test.kapbeni.com` →
  `test_verisi`, Antwort `#/google-giris?token=…&yeni=1` → Hinweis „İlan verirken T.C. kimlik numaran istenecek“.
  **T.C.-Prüfung bleibt unverändert** beim İlan vermek (`/auth/tc`, `routes/ilanlar.js`).
- Verknüpfung über die von Google bestätigte E-Mail. War die E-Mail bei uns **nicht** bestätigt, wird das Passwort ungültig
  gemacht und `token_version+1` (Schutz gegen vorab mit fremder Adresse angelegte Konten); audit `user.google_bagla`.
  Ein Konto, das schon mit einem anderen Google-Konto verknüpft ist, wird nicht übernommen (`giris_hata=google_baska`).
- Migration `20261203_02_google_id_unique.sql`: partieller Unique-Index `users_google_id_key` (google_id IS NOT NULL).
- Frontend: offizielles Google-„G“ (GSI-Pfade/-Farben), Knopf `.kb-soc-g` nach Google-Branding (weiß, Rand `#747775`,
  Text `#1F1F1F`, Schrift bleibt Plus Jakarta Sans), Text „Google ile devam et“ / „Google ile kayıt ol“, darunter (nur aktiv)
  Hinweis auf Üyelik Sözleşmesi, Kullanım Koşulları, KVKK und T.C. beim İlan vermek. Fehler `#/?giris_hata=google|hesap|google_baska`
  öffnen das Anmeldefenster mit Meldung (App.tsx `GOOGLE_DONUS`). Kurumsal-Kayıt bleibt ohne Google.
- Geprüft: node --check, tsc, Suite 101/106 + `zzzz_kurumsal` nach `pm2 restart` einzeln 5/5 → 106/106; über Cloudflare
  health/admin 200, yapilandirma, baslat 404, Bundle v1.59.0; im Browser Fehlerrückkehr → Fenster mit Meldung. Der echte
  Google-Ablauf ist **ungetestet**, bis Burak den OAuth-Client einträgt (dann mit einem Testkonto, nie users.id=1).

### 2026-12-03 — Admin Entegrasyonlar: Karten wieder breit (v1.59.1)
Burak (Screenshot): Karten so schmal, dass jedes Wort eine eigene Zeile hatte, Felder nicht bedienbar. Ursache: Die Klasse
`.ent-grid` stand zweimal in `admin/public/index.html` — Kartenraster der Entegrasyonlar (`minmax(420px,1fr)`) und weiter unten
das Info-Raster der Kundenakte-Zeitleiste (`minmax(170px,1fr)`, Rand, Polster je Kind). Die spätere Regel gewann.
Das Zeitleisten-Raster heißt jetzt `.tl-ent-grid` (CSS + Markup in der Akte). Gemessen: bei 1040 px zwei Karten à 512 px.
Regel: neue Admin-Klassen vor dem Anlegen per grep auf Dubletten prüfen.

### 2026-12-03 — Admin volle Breite (v1.59.2)
Burak: „alle Seiten voll anzeigen und dynamisch machen“. `.view-wrap` hatte `max-width:1200px` → entfernt, Polster
`clamp(12px,2vw,24px)` (Handy weiter 14px). Raster sind auto-fit und wachsen mit; Paket- und Kupon-Formular von festem
`1fr 1fr` auf `repeat(auto-fit,minmax(min(220px,100%),1fr))`. Tabellen behalten ihr `overflow-x:auto`.

### 2026-12-03 — Google OAuth-Client angelegt (Sitzung 14, ohne Version)
- Google Cloud: eigenes Projekt **„Kap Beni“ (ID `kap-beni`)**, das Cankartim-Projekt blieb unberührt. Auth Platform: Branding
  Kap Beni, Audience **Extern / Testing**, Testnutzer Buraks Googlemail-Adresse (die @gmail.com-Form lehnt Google ab).
- Client „Kap Beni Web“ (Web application): Origin `https://kapbeni.com`, Redirect `https://kapbeni.com/api/auth/google/callback`,
  Client-ID `863619149480-ffjdt1df9keaalgqj81a4bl9ss8ubnkq.apps.googleusercontent.com` (nicht geheim).
- Entegrasyonlar `google_musteri`: clientId + redirectUris per Konsole, Modus **disabled**. **Client-Secret fehlt** (Stand 03.12.
  11:25: weiter nicht gespeichert) → Burak trägt es in Admin → Entegrasyonlar ein und stellt auf live.
- Vor dem echten Start: App in der Auth Platform von „Testing“ auf „In production“ stellen, sonst kommen nur Testnutzer durch.

### 2026-12-03 — Apple Developer eingerichtet (Sitzung 15, ohne Version)
- Team COMPENDUS BILISIM, **Team ID `58BFRTMC2M`**. Aktualisierte License Agreement nach Buraks „Ja“ im Chat akzeptiert.
- App ID **`com.kapbeni.app`** (Sign In with Apple, primary), Services ID **`com.kapbeni.web`** (Domain `kapbeni.com`, Return URL
  `https://kapbeni.com/api/auth/apple/callback`), Key „Kap Beni Sign in with Apple“, **Key ID `9W7RBTRS65`**. Die `.p8` lädt
  Burak selbst herunter und trägt den Inhalt selbst im Admin ein (nie in Dateien/Chat). Cankartim-Einträge unberührt.
- **Offen:** „Sign in with Apple for Email Communication“ (Services → Configure): Quellen `kapbeni.com`, `send.kapbeni.com`,
  `noreply@kapbeni.com`, `destek@kapbeni.com` eintragen — sonst erreichen Mails an `@privaterelay.appleid.com` niemanden.
  Der Agent kam dort nicht durch (Knopf reagierte nicht), Burak trägt es ein.

### 2026-12-03 — Kurumsal-Prüfungen, Hero, Apple-Login, İşletme tamamla (v1.60.0–v1.63.0, Sitzung 16)
Aufträge aus der Übergabe 15→16 und von Burak im Chat. Vier Versionen nacheinander über deploy.sh, Code vorher gegen eine
zweite API (:3911) und einen zweiten Admin (:3912) aus dem Arbeitsbaum getestet; Testbuild-Vorschau `/root/kp-vorschau.js`
(:3906, Proxy auf :3911; auf der neuen VM neu angelegt). Je Stufe wurde nur ihr Dateisatz eingespielt (Gesamtstand gesichert
unter `/root/kp-v160/`, CSS-Blöcke je Stufe ausgeschnitten), weil deploy.sh `git add -A` committet.

**v1.60.0 — Kurumsal-Kayıt: Prüfungen und Masken** (Screenshot Burak mit gelben Markierungen).
- `lib/dogrula.ts` und `api/src/lib/kurumsal.js` (gleiche Regeln): **Ticaret unvanı** 3–255 Zeichen mit Buchstaben, bei
  İşletme türü Şirket muss eine Rechtsform drin stehen (Ltd/A.Ş./Koll./Kom./Koop. als ganzes Wort oder Limited/Anonim/… als
  Wortanfang; „Aşçıbaşı“ oder „Komşu Market“ zählen nicht). **VKN** 10 Stellen mit Prüfziffer (Şahıs/Esnaf auch TCKN).
  **Açık adres** ≥ 15 Zeichen, ≥ 3 Wörter, eine Ziffer. **Vergi dairesi** nur Buchstaben, 3–120. **İşletme telefonu** mit
  festem Präfix `+90`, Maske `XXX XXX XX XX` oder `444 XX XX`, gesendet als E.164 bzw. `444XXXX`.
- AuthModal: Fehler je Feld unter dem Feld (`.kb-f-err`, `aria-invalid`), Prüfung beim Verlassen; VKN-Hinweis „✓ Kontrol hanesi
  doğru“ / „n/10 hane“. Der Apple-Knopf ist schon drin, erscheint aber erst mit aktiver Integration.
- Test `zzzz_kurumsal` „v1.60 Formatregeln“ (direkt gegen `lib/kurumsal`, ohne Registrierungs-Limit).

**v1.61.0 — Hero niedriger, Knöpfe treffen.** Ursache für „Knöpfe nicht verdrahtet“: Die Handler gingen, aber der Slider wechselte
alle 6 s und die senkrecht zentrierte Bildunterschrift sprang mit — der Klick landete auf der Folie. Jetzt feste Höhe
(Handy `clamp(250px,72vw,300px)`, ab 700 px `clamp(250px,26vw,330px)`; vorher 4:5 bzw. 21:9), Text unten verankert, Text auf
2 Zeilen begrenzt, Preis-Popup und Eyebrow unter 700 px aus. `KbHero.tsx`: Pause bei Maus, Fokus und Finger (8 s nach dem
Loslassen weiter), Fortschrittsbalken hält mit (`.pausiert`). Gemessen: 375 px → 270 px hoch, Trend Kategoriler im ersten Bild;
1280 px → 330 px. Klick auf „+ İlan ver“ öffnet ohne Anmeldung das Login-Fenster.

**v1.62.0 — Sign in with Apple** (aktiv erst mit Schlüssel und Modus live).
- Entegrasyonlar **`apple_musteri`** (Karte im Admin wie Google): teamId, servicesId, keyId, redirectUris (vorbelegt und per Konsole
  gespeichert, audit_log 4678), **privateKey** geheim (trägt Burak ein; ein in ein Passwortfeld geklebter PEM ohne Umbrüche wird
  wieder zusammengesetzt). Test-Knopf: Client-Secret (ES256, `kid`, 10 min) gegen den Token-Endpunkt mit Wegwerf-Code —
  `invalid_grant` = Zugang stimmt, `invalid_client` = Schlüssel/IDs falsch.
- `GET /api/auth/apple/baslat` → appleid.apple.com (scope `name email`, `response_mode=form_post`, state-JWT + Nonce, Nonce
  zusätzlich im Cookie `kb_a_st`: Pfad `/api/auth/apple`, HttpOnly, Secure, **SameSite=None** wegen des POST von Apple).
  `POST /api/auth/apple/callback` (urlencoded, 20 kB) prüft state + Cookie (timingSafeEqual), tauscht den Code, prüft das
  **id_token gegen Apples JWKS** (RS256, iss, aud = Services ID, nonce, exp; JWKS 1 h zwischengespeichert). Abbruch → still zur
  Startseite, unbestätigte E-Mail → `giris_hata=apple_eposta`, Fehler → `giris_hata=apple` (303).
- Google und Apple teilen jetzt **einen Kontoweg** `sozialGiris()` in `routes/auth.js` (Verknüpfung über bestätigte E-Mail,
  Schutz gegen vorab angelegte Fremdkonten, `${yontem}_baska`). Apple-Name kommt nur beim ersten Login im Feld `user`.
- Migration `20261203_03_apple_id.sql`: `users.apple_id` + partieller Unique-Index (vorher DB-Sicherung
  `/root/db-sicherung/vor-apple-id-20261203-1111.dump`; `/opt/_archiv` und damit der Freeze fehlen auf der neuen VM noch).
- Knopf `.kb-soc-a` nach Apple-HIG (schwarz, weißes Logo, gleiche Größe wie Google). Logo als eigenes SVG — Burak kann es gegen
  das offizielle Asset aus Apples Ressourcen tauschen. Test `n_apple` (Client-Secret, id_token mit eigenem Testschlüssel und
  umgeleitetem fetch, Routen 404 ohne Integration, mit Testkonfiguration 302/Cookie/303; vorheriger Eintrag wird exakt
  zurückgeschrieben).

**v1.63.0 — İşletme bilgilerini tamamla** (Burak: Kurumsal ergänzt nach dem Login İl/İlçe aus Liste, Straße, İmza sirküleri,
Resmi Gazete, MERSİS, Logo per Kamera/Galerie mit Verschieben und Zoom).
- Konzept: ein Login für alle; Kurumsal sieht „Kurumsal“ neben Hesabım und darf auch kaufen. Nach dem Login öffnet sich
  `IsletmeTamamla` von selbst, solange etwas fehlt; „Daha sonra“ merkt es sich für die Sitzung (sessionStorage), danach Hinweis-
  Karte in Hesabım → Genel und Knopf „Adres, belgeler ve logo“ in Ayarlar. Belge sind **nicht öffentlich und werden nicht
  geprüft** (Kap Beni prüft nur die T.C.); ob sie Pflicht werden, entscheidet Burak.
- API `routes/isletme.js` (`/api/isletme`, nur Kurumsal, sonst 403): `GET` (il, ilce, sokak, mersis_no, Logo, Belge ohne Pfad,
  `eksik`), `PUT /adres` (İl/İlçe gegen `iller`/`ilceler` mit türkischer Faltung, Straße ≥ 8 Zeichen mit Nummer, MERSİS 16 Ziffern;
  `ticari_adres = "<Straße>, <İlçe> / <İl>"`, Verlauf über `lib/kurumsal`), `POST /belge/:tur` (`imza_sirkuleri`,
  `ticaret_sicil`; PDF an der Signatur erkannt, Bilder durch sharp neu kodiert ohne EXIF, sonst 400; max. 10 MB; ersetzt eine
  noch wartende Datei derselben Art), `DELETE /belge/:id` (nur eigene, nur wartend). Ablage **`/var/www/kapbeni/belgeler`**
  (0750, außerhalb von `/uploads`, nicht ausgeliefert).
- Admin: Kundenakte → Belgeler „Görüntüle“ öffnet die Datei über einen 30-min-Link (`/admin/api/belge/dosya/:id`, Sitzung offen
  und entsperrt, Pfadprüfung, audit `belge.goruntule`).
- `GorselKirp.tsx` (ohne Fremdpaket): „Fotoğraf çek“ (Kamera) / „Galeriden seç“, Ziehen, zwei Finger, Mausrad, Pfeiltasten,
  Pfeilknöpfe (Bild bewegt sich in Pfeilrichtung), Zoom 1–4 mit Regler, „Ortala“; Ausgabe 800×800 JPEG über `canvas`.
  Avatar-Route: `sharp().rotate()`, Nicht-Bild → 400 ohne Fehlertext-Leck.
- Test `zzzz_isletme` (eigene Konten, räumt Dateien weg). Im Testbuild mit eigenem Kurumsal-Testkonto (danach gelöscht)
  durchgeklickt: Fenster öffnet nach Login, 81 İller / 40 İlçeler İstanbul, Adresse gespeichert, Logo gezoomt, verschoben,
  gespeichert (6 → 2 offene Punkte).

**Geprüft:** node --check, Admin-Inline-Skripte, tsc; neue Tests 13/13 gegen :3911/:3912; nach jeder Version pm2 online,
`/api/health` 200, Admin lokal 200 (über Cloudflare von der VM aus 403 = Allowlist, erwartet), `/api/isletme` ohne Token 401,
`/uploads/belgeler/` 404, `/api/auth/apple/baslat` 404 (Integration aus). Suite nach v1.63.0: 103/114 grün, 3 übersprungen
(Google/Turnstile/Resend schon eingetragen), 8 rot: 7 × 429 (Rate-Limit am Ende des Laufs) und **ein echter Fund** →
**v1.63.1**: die neue Admin-Route `belge/dosya/:id(\d+)` stand in einfachen Anführungszeichen (`\d` → `d`, traf nie eine Zahl)
und fehlte in `admin/yetki.js` (jetzt Modul Müşteriler). Neuer Testschritt in `zzzz_isletme` öffnet die Datei über den
Admin-Link (manipuliertes Token → 403); er schaltet den Test-Admin selbst ein und stellt den Zustand zurück, weil
`y_admin_rollen` am Ende alle Test-Admins abschaltet. Nach `pm2 restart kapbeni-api` (Limits): `y_admin_rollen`,
`zzzz_isletme`, `zzzz_kurumsal` 19/19, Test-Admins 3–6 wieder `aktif=false`.
- **Punkt E:** Google-Client-Secret und Turnstile-Secret weiterhin **nicht** gespeichert (Entegrasyonlar + audit_log geprüft) —
  keine Tests möglich. Resend live mit Schlüssel (Test heute 10:00 ok). Testmail an users.id=15 **nicht** verschickt: das
  Konto hat eine `@kapbeni.local`-Adresse (nicht zustellbar, ergäbe einen Bounce auf der neuen Domain) → Burak nennt ein
  Test-Postfach oder das Testkonto bekommt eine echte Adresse.

### 2026-12-03 — Google- und Apple-Login live auf Staging (Sitzung 16, ohne Version)
- Burak hat Google-Client-Secret und Apple-.p8 selbst im Admin eingetragen; beide Karten Modus **live**, Test grün,
  `/api/auth/yapilandirma` → `google.aktif` und `apple.aktif` true. Burak hat sich mit beiden erfolgreich angemeldet.
- Stolperstein Google: Zuerst stand die **Client ID im Feld Client Secret** → Google antwortete beim Code-Tausch mit
  `invalid_client`, Meldung „Google ile giriş yapılamadı“. Erkannt über `[auth/google] Google: invalid_client` im pm2-Log und
  eine Formprüfung ohne Wert (Secret beginnt mit `GOCSPX-`). Beide Secret-Felder (`google_musteri`, `google_admin`) geleert
  (audit_log), Burak hat das richtige Secret eingetragen. In der Google Console gibt es jetzt **zwei** Secrets (11:27 `…Sq3E`,
  13:43 `…-ynV`); benutzt wird das zweite → das erste deaktivieren und löschen.
- Offen: Google-App steht in der Auth Platform noch auf **Testing** (nur Testnutzer) → vor dem echten Start „Publish app“.
  `google_admin` bleibt aus. Turnstile-Secret fehlt weiter. Apple „Email Communication“ (Relay-Quellen) noch eintragen.

### v1.64.0 — Bilder wie bei großen Plattformen, R2, KVKK „Hemen sil“ (Sitzung 16, 03.12.2026)
- **Seitenbilder WebP**: logo-navbar 804 KB → 37 KB (180 px hoch, PNG bleibt fürs Wasserzeichen), destek 1,4 MB → 35 KB, hero/kategori/uygulama .jpg → .webp, Favicon `icon-128.png` statt 804-KB-Logo. Abzeichen (Google Play, App Store, ETBİS) bleiben original (Markenregeln). Alte .jpg/.png liegen noch in `public/`.
- **Verkleinern im Browser** (`src/lib/bildVerkleinern.ts`): vor dem Hochladen höchstens 2560 px, WebP 0,85 (JPEG-Fallback), EXIF/GPS weg. SellModal (Original bis 40 MB), Belgen-Fotos (2400 px), Profilbild (1200 px). Gemessen: 4000×3000 → 2560×1920 WebP in 0,5 s. Server verkleinert danach wie bisher (ilan 1200/480, Avatar 400).
- **Belgen-Bilder** werden als WebP statt JPEG abgelegt (isletme.js).
- **Cache**: `/uploads` → `public, max-age=31536000, s-maxage=86400, immutable` (Browser 1 Jahr, Cloudflare-Rand 1 Tag: gelöschte Bilder verschwinden spätestens nach 24 h, ohne Purge-Token). Seitenbilder 7 Tage über nginx. **nginx-vhost geändert (nicht im Repo)**: Regex-Location für Seitenbilder (uploads/assets/api/kapbeniadmin ausgenommen), Sicherung `/root/kapbeni.com.nginx.vor-v164`. Live geprüft: cf-cache-status HIT beim zweiten Abruf.
- **R2** (`api/src/lib/medyaDepo.js`, SigV4 ohne SDK, gegen das AWS-Beispiel geprüft): Admin-Karte „Cloudflare R2“ ist jetzt echt (Test = Schreiben/Lesen/Löschen, optional Endpoint für AB-Gebiet). Ist sie live, geht jede neue öffentliche Datei (ilanlar, avatars, slider, site) zusätzlich nach R2, Löschen/Archivieren löscht auch dort, `/uploads` liefert lokal fehlende Dateien aus R2, Cron `medya_r2` (stündlich) lädt den Altbestand nach und wiederholt gescheiterte Löschungen (Tabelle `medya_r2`). Private Ordner (archiv, belgeler, kyc_temp, tmp) nie nach R2. **Noch aus**: Burak legt Bucket `kapbeni-medya` + API-Token an und trägt sie selbst ein. Lokale Kopien bleiben vorerst (Phase B: lokale Kopien nach Abgleich löschen).
- **KVKK „Hemen sil“**: Ayarlar → Hesap İşlemleri → Hesabımı Sil: Auswahl „30 gün sonra sil“ (wie bisher) oder „Hemen sil“ mit Eingabe SİL (`DELETE /api/hesap/sil {hemen:true, onay}`). Sofort anonymisieren, Profilbild und alle İlan-Bilder lokal + R2 löschen; Snapshot im Archiv nur als Text. Bilder bleiben nur bei İlanlar mit Şikayet/İşlem/Ödeme als Beleg (privates Archiv, 2 Jahre). Ödeme-/Fatura-/İşlem-Zeilen bleiben (VUK/TTK, 6563: 10 Jahre). Neu auch im 30-Tage-Weg: Avatar-Datei wird gelöscht (blieb vorher liegen).
- **3-Monats-Regel** (Burak 03.12.2026): `users.son_giris_at` (authMiddleware, höchstens stündlich; Bestand auf 03.12.2026 gesetzt). Cron `inaktif_medya` 03:45: über 90 Tage keine Anmeldung → Fotos/Videos der BEENDETEN İlanlar löschen (lokal + R2); laufende İlanlar, Profilbild und Belegfälle bleiben.
- Migration `20261203_04_medya_r2.sql`. Test `zzzz_medya_r2.test.js` (9/9, Fake-S3 auf 3919 rechnet jede Signatur nach; Test-API mit `MEDYA_R2_TEST`), dazu 12 bestehende Dateien mit Medien/Archiv/Löschung grün (49 Tests). UI-Durchlauf „Hemen sil“ in der Vorschau mit Wegwerfkonto.
- Hinweis: Während der Testschleife lief `pm2 restart kapbeni-api` → der neue API-Code war ca. 30 Min vor dem Deploy auf Staging aktiv (ohne Fehler).
- Offen: KVKK-Aydınlatma-Text und Destek-Antwort (`routes/destek.js`) um „Hemen sil“ und die 3-Monats-Regel ergänzen (Anwalt); alte .jpg/.png in `public/` entfernen, wenn nichts mehr verweist.

### 2026-12-03 — R2 und Turnstile live (Sitzung 16, ohne Version)
- **R2 live:** Bucket `kapbeni-medya` (Westeuropa, nicht öffentlich), Account-Token nur für diesen Bucket (Object Read & Write),
  von Burak im Admin eingetragen, Test ok. Erster Abgleich 134 Dateien / 11,6 MB (ilanlar 114, avatars 1, slider 10, site 9).
  Lokale Kopien bleiben (Phase B „lokal nach Abgleich löschen“ offen).
- **Turnstile live:** Secret von Burak eingetragen, `/api/auth/yapilandirma` → `turnstile.aktif=true`, `/api/auth/giris` ohne
  Token → 400 „Güvenlik doğrulaması eksik“. Site Key gehört zum Widget „Kap Beni“.

### 2026-12-03 — Yedekleme (inaktiv) + lokale PDF-Engine (v1.65.0, Sitzung 17)
Port der Cankartim-Datensicherung (Reverse Engineering `01-sicherung`, Spec `side-session-notes/local_33255bab…/yedekleme-portierung.md`,
Baubericht `…/yedekleme-bau-bericht.md`). GO Burak: „inaktiv deployen“.
- **Inaktiv über vier Riegel:** `yedek_ayarlari.aktif=false`, keine systemd-Unit/Timer installiert (nur `ops/yedekleme/systemd/*.bereit`),
  Postgres-Snippet nur als `.bereit` (`archive_mode=off`, `archive_timeout=900` vorbereitet), kein Replikations-Slot. Pasif-Band auf der
  Admin-Seite misst die Riegel.
- **DB:** Migration `20261204_01_yedekleme.sql` (5 Tabellen `yedek_*`), Dump davor `/root/db-sicherung/vor-yedekleme-20261203-1543.dump`.
- **Bausteine:** Nachtsicherung mit MANIFEST + openssl AES-256 (Schlüsseldatei, Selbstprüfung), Ziele `r2_yedek` (Bucket `kapbeni-yedek`,
  legt Burak an) und `nas_yedek` (rsync/ssh über Tailscale; Hinweis cankartim-nas, eigener Pfad nötig) als Entegrasyonlar, beide aus/leer
  und **ungetestet gegen echte Ziele** (NAS bewusst, Burak testet mit eigener Kap-Beni-NAS). Hauptbuch `yedek_dosyalari`, Lebenszyklus
  (Gün/Hafta/Ay/Yıl, lokal frei erst nach geprüfter Fernkopie, Fernlöschen nur per Plan + „SİL“), Alarme über Resend (Empfänger leer),
  Geri yükleme nur nach `sattigitti_geri` + Smoke, Seçici nur INSERT/Süper Admin/„GERİ YÜKLE“/KVKK-Sperre, PITR-Werkzeuge, Skripte
  `ops/yedekleme/{denetim,aktiflestir,devre-disi,dondur}.sh`, `NOTFALL-BLATT.md`. `s3Imza.js` aus `medyaDepo.js` herausgelöst.
- **Admin:** Seite „Yedekleme“ mit 8 Reitern (Yapılandırma, Depolama, Yedek geçmişi, WAL / PITR, Dosyalar, Geri yükleme, Rapor, Kılavuz),
  Dashboard-Kachel, Rechte `yedekleme` in `admin/yetki.js`.
- **PDF-Engine:** `pdf-engine/` (TypeScript, puppeteer-core + Snap-Chromium + pdf-lib), systemd `kapbeni-pdf` auf 127.0.0.1:3920, Bearer
  `PDF_ENGINE_TOKEN` (+ `PDF_ENGINE_URL`) in `/etc/kapbeni.env`, SSRF-Sperre, JS aus. Nutzer `kapbeni-pdf` (UID 1000 wegen Snap, linger,
  ohne Login), Slice-Limit 1500M/150 %. Client `api/src/lib/pdfMotoru.js`; Kılavuz- und Rapor-PDF der Yedekleme laufen darüber.
  `deploy.sh` baut die Engine nicht mit → nach Änderungen `pdf-engine/kur.sh`.
- **Tests:** zzzz_yedekleme 12/12, y_admin_rollen 9/9, zzzz_medya_r2 9/9; Restore 36 s, PITR im Wegwerf-Cluster zielgenau, PDF mit ğüşıöçİ.
  `v_medya_admin` scheitert am Admin-Login (Turnstile), unabhängig.
- **Aktivieren (Burak):** `aktiflestir.sh --anahtar` (Schlüssel offline sichern) → R2-Bucket/Token + `r2_yedek` → Empfänger + Testmail →
  `--temel`, „Aktif yap“, „Şimdi yedekle“ → Monatstest → optional `--pitr` (ein Postgres-Neustart außerhalb 04:15–05:45) → `denetim.sh`.
- **Offen:** echter R2-Streaming-Upload, NAS, Seçici holt keine Fotos (`medya_eksik`), `.partial`-WAL nicht fern (bis 15 min Verlust),
  `kapbeni-freeze.sh` kopiert env im Klartext (`dondur.sh` verschlüsselt sofort).

### 2026-12-03 — Sammelpunkte: Yedek nur NAS, Admin-Google/SMTP raus, Hero je Kategorie, Login-Split (Sitzung 17, nicht deployt)
GO Burak über den Auftraggeber. Nur im Arbeitsbaum, **kein Commit, kein Deploy, kein Build ins Live-Verzeichnis**. Bericht
`side-session-notes/local_33255bab…/sammelpunkte-bau-bericht.md`.
- **R2-Yedek entfällt:** Fernziel der Datensicherung ist nur noch die NAS (`nas_yedek`). `api/src/lib/yedekDepo.js` gelöscht, `yedek-cli.js`/
  `yasam.js`/Skripte/Admin „Yedekleme“ nur noch NAS, `NOTFALL-BLATT.md` angepasst. R2 bleibt nur für Medien (`medyaDepo.js`, `s3Imza.js`
  unverändert). Yedekleme bleibt inaktiv.
- **Entegrasyonlar:** Karten „Google ile Giriş (Admin)“, „SMTP E-Posta“, „R2 Yedek“ entfernt. Admin-Google-Login (`/admin/google*`, Knopf,
  `giris-yapilandirma.google`) entfernt; Kunden-Google unverändert. `mailer.js`/`mailKanal()` nur noch Resend → Log.
- **DB:** Migration `20261204_02_yedek_nur_nas.sql` (leere, abgeschaltete Zeilen `google_admin`/`smtp`/`r2_yedek` gelöscht – real nur
  `google_admin`; `hedefler.r2` raus; `yedek_dosyalari_hedef_check` = yerel/nas). Dump davor `/root/db-sicherung/vor-yedek-nur-nas-20261203-1950.dump`.
- **Aktivieren (Burak) – ersetzt die Liste unter v1.65.0:** `aktiflestir.sh --anahtar` (Schlüssel offline sichern) → NAS einrichten +
  `nas_yedek` eintragen/testen → Empfänger + Testmail → `--temel` → „Aktif yap“ / „Şimdi yedekle“ → Monatstest → optional `--pitr`
  → `denetim.sh`.
- **Startseite:** Hero mit einer Folie je Hauptkategorie (18, `KAT_FOLIE` in `KbHero.tsx`, Standardtext für neue Kategorien, Yakında-Folien
  mit eigenem Text), Fotos `public/hero/kat/*.webp`, Mini-Karte echtes neuestes İlan der Kategorie (sonst keine), Punkte kompakt + Zähler
  „01 / 18“. Admin-Slider-Folien: erste je Kategorie gewinnt, weitere derselben Kategorie entfallen. Laufband ohne T.C.-Eintrag.
- **Login (Desktop ≥1024 px):** geteilte Karte mit Fotopanel (`public/giris/giris.webp`) und zwei Häkchen; Mobil unverändert.
- **Bildquellen:** `Kapbeni_Prod/src/BILDQUELLEN.md` (Unsplash-Ids, Fotografen noch nachzutragen, nur 900 px).
- **Offen:** `nodemailer` noch in `api/package.json`; veraltete Kommentare `s3Imza.js` (yedekDepo) und `cron.js` (SMTP-TODO);
  `public/hero/*` (alt) unbenutzt; 3 Kategorien ohne Foto (Motosiklet, Kişisel Bakım, Pet Shop).

### 2026-12-04 — Kimlik-Kontrolle mit der Android-App, Serverseite (Sitzung 17, GO Burak, Anwalt geprüft)
Vertrag: Sitzungsnotiz `kyc-app-vertrag.md` (Sitzung 17). Die App hat keinen Login, sie koppelt über einen Code der Website.
- **Endpunkte** (`api/src/routes/kimlikApp.js`, gemountet `/api/kimlik/app`): `POST /kod` (Auth, 6 Ziffern, 10 Min, einmal; alter offener Code wird ungültig) · `POST /baslat {kod}` (ohne Auth; 10/10 Min je IP, davon höchstens 5 Fehlversuche; → `oturum`, `nonce` 8 Byte für AA, `ad` maskiert; Oturum 15 Min) · `POST /dogrula` (SOD, DG1, DG14, DG15, AA-Signatur, `ca_sonuc`, `yuz`, `uygulama`; 10/10 Min je IP; je Oturum höchstens 5 Fehlversuche, dann `kilitli`) · `GET /durum` (Auth, für die Website).
- **Prüfer** `api/src/lib/kimlikCip/` (`asn1.js` eigener DER/BER-Leser, `pki.js` X.509/CMS/CRL/CSCA-Speicher, `dogrulayici.js` DG1/LDS/AA), ohne neues npm-Paket, Kryptografie über Node-crypto (RSA, RSA-PSS, ECDSA inkl. Brainpool, explizite Kurvenparameter werden auf die benannte Kurve abgebildet). AA: RSA ISO 9796-2 Schema 1 bzw. ECDSA plain über den Server-Nonce; CA nur als „cihazda“ übernommen.
- **Ergebnis**: `dogrulandi` nur wenn DG-Hash, SOD, CSCA-Kette und T.C.-Abgleich ok **und** der Klonschutz nicht fehlschlägt bzw. vorliegt, wenn der Chip AA/CA kann (Ergänzung zum Vertrag gegen kopierte Chipdaten). Dann `users.tc_dogrulama_durumu='dogrulandi'`, `tc_dogrulama_yontemi` und `kimlik_kontrol_yontemi` = `nfc` | `nfc_yuz` (Gesicht nur, wenn `canlilik && eslesme`), `tc_dogrulama_referans='app:<sonuc-id>'`. Konto ohne T.C.: T.C. aus DG1 wird hinterlegt (HMAC + Maske wie PUT /auth/tc, Dublettenprüfung, zusätzlich Namensabgleich MRZ ↔ Konto). Öffentliches Rozet (GuvenRozeti): „Kimlik kontrolü yapılmış üye“.
- **Tabellen** (Migration `api/migrations/20261204_03_kimlik_app.sql`, ausgeführt 04.12., Dump vorher `/root/db-sicherung/vor-kimlik-app-20261204-0826.dump`): `kimlik_app_kodlari` (Code nur als HMAC, Oturum, Nonce, Ablauf, Fehlversuche, Status), `kimlik_app_sonuclari` (Status, Verfahren, DSC-/CSCA-SHA-256, AA/CA-Art, App-Version, Kontrollliste ohne Personendaten), `users.kimlik_kontrol_yontemi/-zamani`. Keine Chip-Rohdaten, kein Name/Geburtsdatum, keine Gesichtswerte. KVKK-Löschung (`lib/hesapSilme.js`) räumt beide Tabellen mit ab.
- **CSCA-Speicher** `api/data/csca/` (DER/PEM/CER/CRT, nur Land TR; CRLs als `*.crl`, auch in `crl/`), Loader beim API-Start mit Fingerprint-Log. Import: `node ops/csca/masterlist-import.js <liste.ml> [--crl …] [--probe]` (prüft Masterlisten-Signatur und Signer-Kette, lädt nichts herunter), danach `pm2 reload kapbeni-api`. Stand 04.12.: BSI-Masterliste 01.10.2026 → 10 TR-Zertifikate („Passport CSCA Turkey“ 2018/2021/2024 inkl. Link-Zertifikate, „CSCA Turkey“ 2016), CRLs CSCATR_V1–V3 (nextUpdate 05.03.2027) – vor Ablauf erneuern. Quelle: `/opt/kapbeni-csca-quelle/`. Leerer Speicher → Kontrolle „Ülke kök sertifikası“ ok:false „kök sertifikası yüklü değil“.
- **Website**: `components/kb/KimlikMobil.tsx` in der Kimlik-Karte (Kod oluştur, Restzeit, Polling 5 s, Ergebnis mit Datum, Kontrollliste bei Fehler). **Admin**: Müşteri-Akte Özet zeigt „Kimlik kontrolü (uygulama)“.
- **Tests**: `api/tests/zzzz_kimlik_app.test.js` mit Test-PKI zur Laufzeit (`tests/kimlik_cip/testPki.js`; RSA, RSA-PSS, ECDSA brainpoolP256r1; AA RSA/ECDSA; abgelaufen, fremde Kette, CRL, falscher Hash); Erfolgsfall über eigenen Express im Testprozess mit Temp-CSCA (`KIMLIK_CSCA_DIZIN`), nie im produktiven Ordner.

### 2026-12-04 — Android-App (Capacitor): Server und App-Modus der SPA (Sitzung 17, GO Burak, Vertrag `app-vertrag-2.md`)
Server-Agent-Teil; die native Seite (`kapbeni/mobil/`) baut der App-Agent. Uncommitted übergeben, ohne deploy.
- **Turnstile-Ausnahme** (`routes/auth.js` `appIstemci`): Header `X-Kapbeni-Istemci: android/<version>` (Regex `^android/[0-9A-Za-z._-]{1,20}$`) überspringt Turnstile bei Giriş, Kayıt, Kurumsal-Kayıt und Şifremi unuttum (letzteres zusätzlich zum Vertrag, sonst in der App unbenutzbar). Dafür engere Limits nur für App-Anfragen (`index.js`): Giriş 5 Fehlversuche / 15 Min je IP+E-Posta, Kayıt 3 / Std je IP, Şifremi unuttum 3 / Std je IP. Ohne Header unverändert (live: 400 `alan: turnstile`). **Risiko: Header fälschbar** – wer ihn setzt, umgeht Turnstile (bleibt aber in den engen Limits). Später durch Play Integrity ersetzen.
- **CORS**: Origin `https://localhost` (Capacitor-WebView) wird gespiegelt, mit `Allow-Credentials: true` (die SPA ruft mit `credentials:'include'`), Header werden gespiegelt (inkl. `X-Kapbeni-Istemci`); alle anderen Origins wie bisher `*`.
- **Google/Apple in der App**: `/api/auth/<google|apple>/baslat?istemci=app` legt `i:'app'` in den signierten state. Nach dem Callback: `kapbeni://giris?tek=<einmalcode>`; Fehler `kapbeni://giris?hata=<google|apple|hesap|google_baska|apple_baska|apple_eposta>`, Abbruch `hata=iptal`. Einmalcode 32 Byte base64url, nur SHA-256 in `app_giris_kodlari` (Migration `api/migrations/20261204_04_app_giris.sql`, ausgeführt, Dump vorher `/root/db-sicherung/vor_app_giris_20261204_1105.dump`), 2 Min gültig, atomar einmal einlösbar. `POST /api/auth/app/tek-kod {tek}` (10 / 10 Min je IP) → exakt die Form von `/auth/giris` (`token, bilgi, silme_iptal, user{id,email,ad,musteri_no}`). Web-Callback unverändert.
- **KYC-Texte (Punkt 9)**: `/kimlik/app/dogrula` und `GET /durum` geben in `kontroller[].aciklama` nur einfache Sätze (oder leer) aus, keine Fachbegriffe (`sadeAciklama` in `routes/kimlikApp.js`; fehlende CSCA auf dem Server → „Şu an kontrol edilemedi…“). Die technische Begründung steht als `detay` in `kimlik_app_sonuclari.kontroller` (für den Admin) und bei `hatali` als Logzeile `[kimlik/app/dogrula] hatali`. Die Diagnosezeile bei Kettenfehlern bleibt. `uygulama` beliebig.
- **SPA App-Modus** (`src/lib/app.ts`): `APP_BAU` (Vite-Mode `app`) und `IST_APP` (`window.Capacitor.isNativePlatform()`). `npm run build:app` → `Kapbeni_Prod/src/dist-app/` (base `./`, `viewport-fit=cover`, ca. 12 MB, davon 1 MB JS/CSS). Im App-Bau lenkt ein fetch-Wrapper `/api/…` und `/uploads/…` auf `https://kapbeni.com`, `src/srcset/poster` mit `/uploads/` werden beim Setzen umgeschrieben; in der App trägt jeder API-Aufruf `X-Kapbeni-Istemci: android/<__APP_SURUM__>` (Standard 0.3.0, `KAPBENI_APP_SURUM`). Plugins `KapBeniGiris.oauth` / `KapBeniKimlik.baslat` per `registerPlugin` mit Typen. Capacitor-Pakete 9.x (`@capacitor/core` 9.0.0, `app` 9.0.2, `keyboard` 9.0.0, `status-bar` 9.0.2, `splash-screen` 9.0.2).
- **In der App**: kein Turnstile-Widget; Google/Apple-Knöpfe → natives Plugin, Antwort wie normaler Login; Kimlik-Block: „Kimliğimi doğrula“ → `/kimlik/app/kod` → `KapBeniKimlik.baslat` → Nutzer neu laden, Ergebnis anzeigen. Staging-Balken und „Uygulama“-Block mit Store-Badges ausgeblendet, interne/kapbeni.com-Links bleiben in der App (auch `target=_blank`, z. B. Rechtstexte). Zurück-Taste: offenes Fenster (useGeriKapat; neu angebunden nur in der App: Bildirimler, Chatbot, Settings-Dialoge) → Verlauf → Startseite → `App.minimizeApp()`. Tastatur: fokussiertes Feld wird ins Bild gescrollt (Resize-Modus stellt die native Seite ein). CSS nur unter `html.kb-app`: Safe Areas (Kopf, untere Leiste, Vollbildfenster, Sheets, fixe Knöpfe), `overscroll-behavior:none`, kein Tap-Highlight, keine Textauswahl auf Bedienelementen. Web-Version optisch unverändert (Web-Bau index.html identisch, Bundle +13 kB durch `@capacitor/core`).
- **Tests**: `api/tests/zzzz_app_giris.test.js` (Turnstile-Ausnahme, App-Limits mit Test-IPs, CORS, tek-kod Form/einmalig/abgelaufen, Google/Apple-Redirects mit istemci=app, KYC-Texte) 7/7 grün; `zzzz_kimlik_app` grün. Bekannt und unabhängig davon rot, solange Turnstile live ist: `f_formulare` (Kayıt), `h_hesap_silme`, `r_musteri`, `w_e2e_ablauf` Teil 8 (Admin-Login).

### v1.70.0 — Sammelliste 2: Kimlik nur mit allen Kontrollen, Widerruf, Telefon, Footer Web/App, Push-Gerüst (05.12.2026, Sitzung 17, GO Burak)
Autonom nach Buraks GO („alles … ohne Stop bis zum Ende der Liste“). Liste: Sitzungsnotiz `17-sammelliste-2.md`. App 0.3.3 (versionCode 13) auf dem Handy installiert.
- **Kimlik (Punkte 1–8)**: `routes/kimlikApp.js` vergibt das Abzeichen nur noch, wenn **alle** Kontrollen bestehen (Chip, Kette, T.C., Klonschutz **und** Canlılık + Yüz eşleşmesi); `yontem` nur `nfc_yuz`, fehlender Gesichtsteil = `ok:false`. Text überall **„Kimliği Doğrulanmış Satıcı“** (GuvenRozeti, App). Neu `POST /api/kimlik/app/geri-al` (Auth, eine Transaktion): Status zurück auf `bekliyor`/`yok`, `kimlik_app_sonuclari` des Kontos gelöscht, offene Codes `iptal`, Audit `kimlik.app_geri_al`; Neuprüfung danach komplett. Website `KimlikMobil.tsx`: „Onayımı geri al“ mit Rückfrage, Fehlerliste nur nicht erfüllte Kontrollen („Onaylanmadı. Olmayan kontroller:“). App: Sprachführung (`kimlik/Ses.kt`, „Tamamdır“ nach jedem Schritt, misslungene Bewegung wird genannt und wiederholt, nach 3 Fehlversuchen „Kimlik doğrulama başarısız oldu“), Ergebnis rot „Onaylanmadı“ bzw. Schrittkreis 4 grün ✓ / rot ✕, Startbildschirm nur noch zwei Kästchen mit Links Aydınlatma Metni / Açık Rıza, Lizenzen nicht mehr dort.
- **Telefon (Punkt 10)**: Migration `api/migrations/20261205_01_sammelliste2.sql` (ausgeführt): `users.telefon_aranabilir` (Standard false) und Tabelle `push_cihazlari`. Ayarlar (PATCH `/ayarlar`, PUT `/users/profil`) speichern das Feld; Kästchen „Telefonla aranmak istiyorum“ mit Hinweis in Settings. İlan-Detail liefert `satici_telefon` nur bei Freigabe; SPA zeigt „Numarayı göster“ → `tel:`-Link (0531 234 56 7X). Testverkäufer 15, 71–74, 76–78, 367: Musternummern +90531234567**1–9**, Freigabe an.
- **Bilder (Punkte 11/12)**: `lib/app.ts` lenkt zusätzlich die Eigenschafts-Setter (`img.src/srcset`, `video.src/poster`, `source.src/srcset`) auf `https://kapbeni.com/uploads/` um – große Vorschau und Banner in der App waren leer, weil React `src` als Eigenschaft setzt. 9 fremde Inseratsfotos (lh3/unsplash) als eigene WebP `_lg`/`_sm` unter `/uploads/ilanlar/` (R2 über Cron). Drei Hero-Fotos ergänzt (Motosiklet, Kişisel Bakım, Pet Shop; `BILDQUELLEN.md`). Testpreise für Gebrauchtware angepasst; „Örnek“-Kennzeichnung bleibt (Buraks Wunsch, sie zu entfernen, offen – nicht umgesetzt).
- **Footer Web/App (Punkte 14–17)**: Nur Website: Store-Block unter dem Compendus-Logo (Original-Badges „Yakında“ + QR `public/uygulama/qr.svg` → `#/uygulama`, wird nach Veröffentlichung ersetzt), ETBİS-Platz als QR-Kasten „Kayıt işlemi sürüyor“ (kein fremder QR), Zahlungsleiste versteckt bis `/auth/yapilandirma` → `odeme.logolar` (iyzico live **und** Prod; Logo-Datei `public/odeme/iyzico-logo-band.svg` aus dem iyzico-Markenpaket fehlt noch; Text „Paket ödemeleri iyzico altyapısıyla alınır.“). Untere Handyleiste nur noch in der App (`IST_APP`). App-Footer: Link „Açık Kaynak Lisansları“.
- **Oberfläche (Punkte 9, 18, 19)**: Zustandsabzeichen je Stufe eigene Farbe (`durumSinifi()` in `api/index.ts`, `.kb-badge.kul` violett, `.azk`, `.yg`). Anmeldefenster: Reiter „Giriş / Üye girişi“, „Bireysel / Kayıt“, „Kurumsal / Kayıt“, gleiche Größe, aktiver Reiter rot. Chatbot entfernt. Zähler an Mesajlar ab 10 „9+“.
- **Push (Punkt 19)**: `lib/push.js` (FCM HTTP v1, JWT mit node:crypto, keine Abhängigkeit), Anbieter `fcm` im Admin (Project ID + Service-Account-JSON, Burak trägt ein), `POST/DELETE /api/bildirimler/push-cihaz`, Versand bei neuer Nachricht („… ilanınız hakkında yeni mesajınız var. Lütfen yanıtlayın.“). SPA `lib/push.ts` nutzt das native Plugin `PushNotifications` über `registerPlugin` – heute ohne Plugin/Firebase still. Zum Einschalten: Firebase-Projekt, `google-services.json` in die App, `@capacitor/push-notifications` installieren, neue APK, FCM im Admin auf live.
- **Vertrauen (Punkt 20)**: Slogan **„Kimin sattığını bil, öyle kap.“** Neue Seite `#/kimlik-dogrulama` (`pages/legal/KimlikDogrulama.tsx`, Animation aus `docs/ui_entwurf/entwurf-a-kimlik.html`, CSS `styles/kimlik-sayfa.css` unter `.kb-kd`), Band auf der Startseite (`components/kb/KimlikBand.tsx`), „Nasıl doğrulanır?“ neben dem Abzeichen im İlan-Detail, App-Einladung (`KimlikDavet`) mit Slogan. Neue Seiten `#/uygulama` und `#/acik-kaynak-lisanslari` (über `LEGAL_SLUGS`).
- **Doku**: `docs/iyzico-gemeinsam-konzept.md` (mit dem Cankartim-Agenten), `docs/emlak-arac-yol-haritasi.md`, `docs/genehmigungen-anleitung.md` (Schritt für Schritt für Burak). DB-Sicherung vorher: `/root/db-sicherung/vor-sammelliste2-202612050131.sql`.

### v1.70.1 / v1.70.2 — ETBİS-Siegel, Store-Badges, KEP (06.12.2026, Sitzung 17, Auftrag Burak)

- kapbeni.com ist seit 06.12.2026 in ETBİS eingetragen (Compendus, siteId `13362607-0f8b-4a8e-80c6-c751b30c0332`).
  `data/sirket.ts`: `etbisKayitNo` = siteId, `etbisDogrulamaUrl` = ETBİS-`SiteSorgulamaSonuc`-Link, `kep` = `compendusbilisimteknolojileri@hs01.kep.tr`.
- Footer-Siegel 1:1 wie cankartim.com (`.kb-ft-etbis2`): ETBİS-Logo (`public/etbis/logo-etbis.webp`, von cankartim übernommen),
  QR `public/etbis/etbis-qr-kapbeni.png` (eigener QR auf die kapbeni-siteId, gleicher Stil: Punkte, rote Suchmuster;
  mit WeChat-QR-Decoder geprüft), roter Text „ETBİS'e Kayıtlıdır.“. Künye-Platzhalter zeigt jetzt den Link „kayıt bilgisi“.
- Store-Badges gleich hoch (40 px); Google-Play-PNG ohne transparenten Rand als `badge/google-play-tr-k.png`
  (neuer Name wegen Cloudflare-Cache).
- iyzico IP/Back URL (für Buraks Eintrag im Panel): IP `178.224.228.41` (Ausgang VM 102, gleiche IP wie remote.compendus.com),
  Back URL `https://kapbeni.com/api/odeme/iyzico-callback` – Endpunkt noch nicht gebaut, Pfad festgelegt.

### 2026-12-07 — Zahlung Etappe 1: Paketkauf mit iyzico (Sandbox) (v1.72.0–v1.72.2)

Auftrag Burak (über den Hauptagenten): Cankartim-Module 02-zahlung/07-pos-iyzico für Kap Beni anpassen, Kurumsal-
(und Bireysel-)Pakete bezahlbar, zuerst nur Sandbox. Nur Staging, nichts live. Dump vorher
`/root/db-sicherung/sattigitti_db-vor-20261207_01.dump`.
- **Altlasten:** `/api/islemler/*` (Treuhand) 410; `POST /api/abonelik/satin-al`, `/api/krediler/satin-al`,
  `/api/vitaminler/satin-al` 410 (schrieben ohne Zahlung gut); Param-Code in `routes/odeme.js` (transas24-Rücksprung,
  `vitamin-baslat`, `param-webhook`) ersetzt, beide Pfade 410. Kein Aufrufer in SPA/Admin (grep), PackagesModal war „Yakında“.
- **Migration `api/migrations/20261207_01_paket_siparis.sql`:** `paket_siparisleri` (Nr. `KB-000001`, Beträge aus der DB:
  liste_fiyati/indirim/ara_toplam netto/kdv_orani/kdv_tutari/toplam brutto, Status beklemede|odendi|basarisiz|iptal|iade,
  iyzico token/conversation/payment/paymentTx, Frist 30 min, Rechnungs-Schnappschuss, **Etappe-2-Felder** fatura_durum
  (yok|bekliyor|olusturuldu|gonderildi|hata|iptal), fatura_tipi, kolaybi_belge_id, kolaybi_cari_id, fatura_no, fatura_uuid,
  fatura_url, fatura_tarihi, fatura_hata, fatura_deneme), `siparis_onaylari` (Mesafeli Satış / Ön Bilgilendirme mit Sürüm,
  sha256 des Textes, Zeit, IP, UA), `siparis_olaylari`, `kredi_paketleri` (Werte der früheren Code-Konstante),
  `paketler.kdv_orani` (20) / `fiyat_kdv_dahil` (true = Preise gelten als brutto, **offen: Burak**) / `kolaybi_urun_id`,
  `abonelikler.siparis_id`; Rechte-Modul `finans` für Rollen admin (oku) und muhasebe (oku, duzenle).
- **API:** `lib/iyzico.js` (eigene IYZWSv2-Signatur aus `entegrasyon.js`, kein npm iyzipay; Staging immer Sandbox),
  `lib/paketSiparis.js` (hesapla, faturaKontrol, olustur, odendiIsaretle idempotent mit `FOR UPDATE`, Verfall),
  `routes/odeme.js`: `GET config`, `GET fatura-bilgisi`, `GET paket/onizleme`, `POST paket/baslat` (App → 403 „web
  sitesinden“, iyzico aus/ohne Schlüssel → 503 „Ödeme şu an kullanılamıyor“, nichts angelegt), `POST iyzico-callback`
  (urlencoded, ohne Auth, Token → eigene Tabelle, Retrieve bei iyzico, Abgleich Token/basketId/Betrag/TRY/fraudStatus,
  dann Abo bzw. Kredi wie die alte Gutschrift, Kupon zählt erst jetzt, `fatura_durum='bekliyor'`; 303 auf
  `https://kapbeni.com/#/odeme/sonuc?siparis=…`), `GET siparis/:no`, `GET siparislerim`. Cron `siparis_sure` alle 5 min.
  Käufer-identityNumber: Kurumsal VKN, sonst `11111111111` (T.C. nur als HMAC). IPv6-Käufer → Ausgangs-IP 178.224.228.41.
- **SPA:** PackagesModal mit Kauf (Zusammenfassung netto/KDV/brutto vom Server, Rechnungsfelder vorbelegt, zwei Haken mit
  Links `#/mesafeli-satis`, `#/on-bilgilendirme`, Weiterleitung zu iyzico), `modals/OdemeSonucModal.tsx` (#/odeme/sonuc,
  liest die Bestellung, fragt bei „beklemede“ nach), Hesabım › Paketler „Paket satın al“ + „Siparişlerim“. App (IST_APP):
  kein Kauf, Hinweis „Paket satın alma web sitesinden yapılır“.
- **Admin:** Gruppe Muhasebe: 🧾 Paket Siparişleri (`#/siparisler[/KB-…]`, Filter, Detail mit Onaylar/Olaylar),
  💰 Ödemeler (jetzt aus `paket_siparisleri`), 💳 iyzico Ödeme (Modus, Sandbox, letzter Test, Callback-URL, IP, Schlüssel
  maskiert, Testknopf nur Süper Admin). `admin/finans.js`, `yetki.js` ROUTEN `siparisler|odemeler|iyzico-durum` → finans.
- **Tests:** `api/tests/zzzzz_odeme.test.js` (8, gegen API :3911): 410-Altwege, Vorschau, Einwilligung, App 403, disabled
  → 503 ohne Bestellung, Testmodus → iyzico lehnt die Schlüssel ab (502, basarisiz, kein Abo), gefälschter Callback,
  Callback mit unbekanntem Token → basarisiz, odendiIsaretle einmalig/idempotent/Doppelzahlung, Verfall. Admin-Endpunkte
  mit Test-Admins super/muhasebe 200, destek 403.
- **Befund:** `IYZICO_API_KEY`/`IYZICO_SECRET_KEY` in `/etc/kapbeni.env` sind Platzhalter (iyzico: „1001 api bilgileri
  bulunamadı“). Ein echter Sandbox-Checkout ist erst mit Buraks Sandbox-Schlüsseln (Admin › Entegrasyonlar › iyzico) möglich.
- Mitgeliefert (Hauptagent, 06.12.): App: Kimlik auf Keşfet-Platz, kein Pfeil, Haarlinien; Infoseiten öffnen oben (v1.72.0); Kimlik-Band mit Musterprofilkarte „Örnek“ (v1.72.1).
- v1.72.1: Ergebnisseite ohne Bestellnummer zeigt X statt Uhr. Burak bestätigt: IP und Callback-URL im iyzico-Panel eingetragen; es fehlen nur die Sandbox-Schlüssel.
- v1.72.2: Ergebnis-Symbole auf ti-circle-check/ti-circle-x (die -filled-Varianten fehlen im Icon-Satz und bleiben unsichtbar; betrifft auch ältere Stellen, z. B. PackagesModal-Auswahl, Dashboard, ProductCard: offen).

### 2026-12-06 — Etappe 2: Rechnung (KolayBi), İade, Muhasebe, PDF, lokale Sicherung (v1.73.0)
Auftrag Hauptagent/Burak (Staging-GO). Vorlage Reverse Engineering `05-muhasebe-finans`, `01-sicherung`, `08-bauplan-pdf-engine` (nur gelesen).
- **KolayBi** (`lib/kolaybi.js`, Provider `kolaybi` in Entegrasyonlar, Kategorie muhasebe): apiKey/channel (secret, env-Fallback
  KOLAYBI_API_KEY/KOLAYBI_CHANNEL), Modi disabled/test/live, Basis ofis-api / ofis-sandbox-api, Verbindungstest = nur Token.
  Ein Ausgangstor mit Protokoll `kolaybi_cikis_log`, `success` immer prüfen, kein Retry mit geändertem Body. Schlüssel: noch keine (Burak).
- **Rechnungsweg** (`lib/fatura.js`): nach Verbuchung `kuyrugaAl` (setImmediate) + Cron `fatura_kuyruk` */10, Backoff 5/30/120/360/1440/1440 min,
  max. 6 Versuche, Advisory-Lock je Bestellung. Cari aus dem Bestell-Schnappschuss (VKN: Unvan + 'Kurum' + Vergi dairesi; Bireysel Platzhalter-TC
  11111111111), Szenario wie Cankartim (Bireysel → EARSIV; Kurumsal nach `users.efatura_mukellef`, NULL → blockiert, Admin wählt).
  Entwurf → e-Belge → PDF `/var/lib/kapbeni/fatura/YYYY-MM/<no>.pdf` → Mail mit Anhang (mailer: `attachments`) → `gonderildi`.
  Ohne Schlüssel: `bekliyor` + Hinweis „KolayBi bağlı değil“, Zahlung nie blockiert. Schutz: live schreibt nur bei ORTAM=prod UND
  saglayici_mod=live; echte Zahlung bekommt nie einen Testbeleg.
- **İade** (`lib/iade.js`, Tabelle `siparis_iadeleri`): iyzico `odemeIptal` (Zahltag, TR-Zeit) / `odemeIade` (refund) in `lib/iyzico.js`;
  Abo `durum='iade'`, Kredit-Rückbuchung (max. Restguthaben), Bestellung `iade`; Beleg: kein ETTN → gerekmez, e-Arşiv → KolayBi-Storno,
  e-Fatura → manuel. Fortsetzbar, Olaylar je Schritt. Admin nur finans+duzenle, Dialog mit Bestätigungswort „İADE“, admin_log.
- **Admin** (`admin/muhasebe.js`, Recht finans): 📈 Finans Özeti, 📄 Faturalar (Zähler `belgesiz`, Oluştur/Yeniden dene, Mükellef-Auswahl, PDF),
  ↩️ İadeler, 🧾 KolayBi (maskiert, Kuyruk, Fehler, Protokoll); Sistem: 🖨️ PDF Motoru (Recht ayarlar; Status, Vorlagen, Testdruck).
  Sipariş-Detail: Fatura-Block, PDF-Knöpfe, „İade et“. Kunde: `/api/odeme/siparis/:no/pdf[?tur=makbuz]`, `/siparis/:no/fatura` (nur eigene).
- **PDF-Vorlagen** (`lib/belgeHtml.js`): Sipariş özeti, Ödeme makbuzu, İade belgesi, aylık Finans raporu — alle mit „fatura değildir“.
- **Lokale DB-Sicherung** (ohne NAS/Schlüssel/Mail): `ops/yedekleme/yerel-db-yedek.sh` täglich 04:00 TR (pg_dump -Fc + sha256 + Rechnungs-PDFs,
  14 Tage, min. 3), `yerel-db-test.sh` So 05:00 (Restore in Wegwerf-DB, Zählvergleich, Drop). Timer `kapbeni-yerel-db(-test).timer` aktiv.
  Erster Lauf ok (91 Tabellen), Restore-Test ok (users 13/13, ilanlar 52/52). Admin › Yedekleme zeigt Karte + „eksik: NAS, Schlüssel, SSH, Alarm-Mail“.
  `gece-yedek.sh` sichert `/var/lib/kapbeni/fatura` mit.
- **Icons:** `Kapbeni_Prod/src/public/vendor/tabler-icons/ti-filled-alias.css` (5 ti-*-filled → Outline-Codepoints).
- **Migration** `20261208_01_muhasebe.sql` (Dump vorher `/root/db-sicherung/vor-etappe2-20261206-0045.dump`).
- **Tests:** `zzzzzz_muhasebe.test.js` 5/5 (ohne Schlüssel → bekliyor; Mock-KolayBi → gonderildi, idempotent; Kurumsal ohne Mükellef → hata;
  İade mit Mock-iyzico; Rechte muhasebe/destek). `y_admin_rollen` angepasst (muhasebe-Log darf finans enthalten). Gesamtsuite: Ausfälle nur
  vorbestehend (Turnstile live → Admin-/Kayıt-Login 400, `/site-ayarlari` ohne Modulzuordnung). Bug beim Test gefunden und behoben
  (SQL-Parametertyp in iadeGuncelle).
- **Offen (Burak):** KolayBi-Schlüssel, iyzico-Sandbox-Schlüssel, NAS-Ziel, Sicherungsschlüssel, Alarm-Mail → `docs/morgen-eintragen.md` (lokal).

### 2026-12-06 — App 0.3.5/0.3.6: IlanAsistan (Handy-KI) und „Fotoğraftan doldur“ (Web v1.73.1)
Auftrag Hauptagent/Burak.
- **App 0.3.5 (versionCode 15), natives Plugin `IlanAsistan`** (nur auf dem Gerät, kein Server, kein Cloud-KI-Konto, Foto verlässt das Handy nicht):
  Stufe 1 immer offline mit gebündelten Modellen: ML Kit Image Labeling (englische Labels, Schwelle 0,55), Texterkennung Latin (OCR),
  Barcode Scanning. Stufe 2 nur bei Gemini Nano `available`: ML Kit GenAI Prompt API (`com.google.mlkit:genai-prompt:1.0.0-beta5`, Beta),
  Antwort nativ bereinigt (keine güvence/garanti/güvenli ödeme/kargo takibi/Preise, Kategorie nur aus Slug-Liste). Schnittstelle
  `durum()`, `analiz({base64|bildPfad, nano?})`, `nanoIndir()`. APK +16,9 MB. **Auf Buraks Xiaomi 2510DRA23E (Android 16, Helio G99) ist
  Nano nicht verfügbar** (AICore fehlt, `nano: unavailable`) → dort nur Stufe 1. Nano-Pfad auf echtem Nano ungetestet.
  Kotlin-Gradle-Plugin 2.4.21 im Root-build.gradle. Diagnose per Intent `ilanAsistanTest` (Logcat-Tag `IlanAsistan`).
- **SPA „Fotoğraftan doldur“** (`src/lib/ilanAsistan.ts` neu, `components/SellModal.tsx`): nur wenn `IST_APP` und
  `Capacitor.isPluginAvailable('IlanAsistan')`; im Web erscheint nichts. Im Schritt Fotoğraflar nach dem ersten Foto Kasten mit Knopf
  (ti-sparkles), während der Analyse „Fotoğraf telefonunda okunuyor…“. Mit Nano: `oneri` (Başlık, Açıklama, Kategori, Marka/Model).
  Ohne Nano: Marke = erste markante Großbuchstaben-Zeile der OCR, Modell = Buchstaben+Ziffern-Muster (ohne Einheiten wie 2200W),
  Titel „Marke + Modellzeile“; Kategorie aus kleiner Tabelle englischer Labels → Slugs (nur guven ≥ 0,7, z. B. Chair/Couch/Table →
  `mobilya`, Mobile phone → `telefon`, Shoe → `giyim-aksesuar`; „Musical instrument“ bewusst nicht, ML Kit hält Tastaturen dafür).
  Leere Felder werden gefüllt, belegte nur als „Öneri“ mit „Kullan“; Kategorie nur per Knopf „Bu kategoriye geç“. Preis nie.
  Kleingedruckt: „Öneri telefonunda oluşturulur, fotoğrafın telefondan çıkmaz. İlanın içeriğini sen belirlersin.“
- **Admin:** `/admin/api/site-ayarlari` (Sosyal Medya & Ödeme) in `admin/yetki.js` dem Modul `ayarlar` zugeordnet;
  `y_admin_rollen.test.js` 9/9.
- **App 0.3.6 (versionCode 16):** neue gebündelte Oberfläche (build:app, KAPBENI_APP_SURUM=0.3.6), APK `mobil/KapBeni-0.3.6-test.apk`.
  Auf Buraks Handy installiert (versionCode 16 bestätigt). Diagnose-Intent mit `hero/ev-yasam.jpg`: Chair 0,96 … Leisure 0,62, OCR leer,
  `nano: unavailable`, ML Kit 473 ms → SPA-Heuristik ergäbe Kategorie-Öneri `mobilya`. Den Knopf im Formular nicht gesehen:
  İlan ver verlangt Anmeldung, das Handy war nicht angemeldet (keine Anmeldung mit Buraks Daten), WebView-Debugging ist aus.
  → Burak: angemeldet İlan ver › Fotoğraflar › Foto wählen › „Fotoğraftan doldur“ prüfen.

### 2026-12-06 — v1.74.0 Sammelliste 3: Mehrsprachigkeit, İlan ver mit YZ-Wahl, Kargo-Nummer (GO Burak)
- Liste: `17-sammelliste-3.md`, Punkte 1–4.
- App 0.4.0 (versionCode 17) ist auf Buraks Xiaomi installiert.
- Deploy auf Staging ist erledigt. GitHub origin/main = 494abe3.

**Mehrsprachigkeit (Punkt 4)**
- Grundlage `src/lib/dil.ts`. Der türkische Text ist der Schlüssel, Rückfall ist Türkisch.
- Sprachdateien liegen in `src/i18n/<dil>/<bereich>.ts`:
  - Sprachen: de, en, ar, ru, uk, az
  - Bereiche: kabuk, ilanver, ilan, hesap, iletisim, anasayfa
  - Es wird nur die aktive Sprache geladen.
- Reihenfolge der Sprachwahl:
  1. `?dil=` in der Adresse
  2. `localStorage kb_dil`
  3. `navigator.languages`
  4. tr
- Arabisch läuft mit `dir=rtl` und der Klasse `.kb-rtl`.
- **`t()` nie auf Modulebene aufrufen.**
- Sprachwähler `DilSecici`: Flagge (flag-icons, MIT) und Sprachname. Er sitzt in der Navbar, im Handy-Menü, im ProfileDrawer und im Footer.
- Nicht übersetzt:
  - Rechtstexte (mit Hinweis), Admin, Nutzerinhalte
  - Kategorien und Merkmale aus der DB (offen)
  - Servertexte, Bildirim und Push (offen)

**İlan ver (Punkt 1)**
- In der App neuer Schritt −1 mit der Wahl zwischen „Yapay zekâ desteğiyle“ und „Kendim seçerim“.
- YZ-Weg: zuerst das Foto, dann die Analyse. Die YZ schlägt Kategorie, Başlık, Açıklama und Marka/Model vor, dann folgt der Hinweis „son söz senin“.
- Die Website stellt keine Frage, sie zeigt nur einen Hinweis auf die App.

**App-Band (Punkt 3)**
- UygulamaBlok Schritt 2 heißt jetzt „Kategoriyi seç ya da telefonun önersin“.

**Kargo-Nummer (Punkt 2)**
- Migration `20261209_01_mesaj_kargo.sql`: neue Spalten `mesajlar.tip` und `ek`. DB-Sicherung vorher: `/root/db-sicherung/vor-v174-20261206-1240.dump`.
- `kargo.js` und `kargoFirmalari.json` mit 12 Firmen. Deep-Link nur, wo er belegt ist.
- Neue Endpunkte: `GET /api/mesajlar/kargo-firmalari` und `POST /api/mesajlar/konusma/:id/kargo`.
  - Nur der Verkäufer darf senden.
  - Der Käufer bekommt Bildirim und Push.
- In Messages:
  - Knopf 🚚, nur für den Verkäufer.
  - „Fişten oku“, nur in der App.
  - Karte mit Nummer, Kopieren-Knopf und Link zur Firma.
  - Hinweis „Kap Beni gönderi takibi yapmaz…“.
- Feste Regel (Burak): Kap Beni verfolgt keine Sendungen. Erlaubt ist nur der Austausch der Nummer mit einem Link zur Kargo-Firma.

**Stand Sammelliste 3:** Punkte 1–4 sind in v1.74.0 gebaut und auf Staging. Das Durchklicken am Handy steht noch aus.

### 2026-12-06 — v1.75.0 / v1.75.1 (Burak nach Handytest), App 0.4.2 (versionCode 19)
- **Katalog übersetzt:** Kategorien, Merkmal-Namen und Auswahlwerte aus der DB (~600 Schlüssel je Sprache) in `i18n/<dil>/katalog.ts`.
  Eigenes Wörterbuch mit Funktion **`tk()`** in `lib/dil.ts`, getrennt von `t()`, weil gleiche türkische Wörter kollidieren
  („Giriş“ = Erdgeschoss vs. Anmelden, in v1.75.0 sichtbar, in v1.75.1 behoben). Angewendet in `kategoriAgac.adapt` (Labels),
  `ilanZuListing` (category), Details (Kategoriepfad, Merkmale), Discover-Filter, SellModal-Felder. Gespeicherte Werte bleiben türkisch.
- Vitrin-Folien (hero_slider) über `t()`; die 11 aktuellen Texte sind übersetzt. Neue Admin-Texte erscheinen türkisch, bis sie in anasayfa.ts stehen.
- Hızlı İlan Schritt 3: Hinweise „yapay zekâ ile kontrol edilir“ / „ekibimiz inceler“ entfernt (keine Prüfung, Burak).
- Sprachwähler: Liste wird beim Öffnen am Bildschirm ausgerichtet (links/rechts, Höhe begrenzt), Handy-Footer schnitt ab.
- YZ-Start: Wahl „Kamerayla çek“ (capture=environment) / „Galeriden seç“, danach `components/kb/FotoKirp.tsx`
  (Rahmen 4:3, Daumen verschieben, zwei Finger/Regler/± zoomen, Canvas → JPEG, alles im Gerät), dann YZ-Analyse.
- Offen: „Erkek/Kadın/Çocuk“ sind in der DB Kategorie und Geschlechtswert zugleich, ein Schlüssel → eine Übersetzung (DE „Herren/Damen“).
- App 0.4.1 (aus v1.75.0, mit dem „Giriş“-Fehler) ist überholt; App 0.4.2 aus v1.75.1 ist auf Buraks Xiaomi installiert. GitHub origin/main = f8454e9.
- Entschieden (Burak): DE „Herren/Damen“ auch beim Geschlecht reicht. Neue Admin-Folientexte bleiben türkisch, bis übersetzt.

### 2026-12-06 — v1.76.0 / v1.76.1 Startseite (Burak), App 0.4.4 (versionCode 21)
- Taze ilanlar lädt beim Scrollen selbst nach (IntersectionObserver, 12 je Seite); KimlikBand steht jetzt vor der Liste.
- İl-Auswahl „İlinizdeki ilanlar“: kb_il (gemerkt, '' = Tüm Türkiye) › users.sehir (Prop profilIl) › Tüm Türkiye; „Konumumu kullan“ über GET /api/iller/konum. App: ACCESS_COARSE_LOCATION.
- Handy: Hero 220–250 px, 3 Trend-Karten je Reihe, .kb-sec 24 px. IlanResim: pulsierende graue Fläche (img.kb-img-lade) bis das Bild geladen ist.
- APK-Download: nginx `location ^~ /indir/` → `/opt/kapbeni-indir/` (außerhalb dist, attachment, noindex), Symlink `KapBeni-test.apk` → neueste. Cloudflare cacht ~4 h → versionierte Dateinamen. Sicherung `/root/nginx-kapbeni.com.vor-indir-*`.
- GitHub 6f6cc14.

### 2026-12-06/07 — Sitzung 19: Sammelliste 4 (`uebergabe/18-sammelliste-4.md`, GO Burak, autonom), v1.77.0–v1.81.0
Notizen je Paket: `kapbeni/uebergabe/19-paket-A.md` … `19-paket-E.md`. Vor jeder Migration Freeze unter `/opt/_archiv/kapbeni-freeze-*`.

**v1.77.0 (Paket A, P3/P14/P15) — Name maskiert, T.C. unsichtbar, İlan wartet auf Kimlik** (77b3082)
- Migration `20261210_01_paket_a_kimlik_ad.sql`: `users.ad_goster`, SQL-Funktion `kb_gorunen_ad()` (Silinmiş Üye › Firma › Takma ad › voller Name › „B*** Ö***“), JS-Spiegel `lib/gorunenAd.js`; überall angewendet (İlan, Profil, Bewertungen, Mesajlar, Suche/Meili …). Schalter in Hesabım › Kimlik.
- `tc_maske` geht nie mehr an den Browser; Kayıt ohne T.C./Doğum yılı; `PUT /auth/tc` → 410 (Hinweis App). Rozet zählt nur `dogrulandi`. KVKK v2.1 (Abschnitt Kimlik), Kullanım koşulları v2.1 (7-Tage-Regel).
- Neuer Status `ilan_durum='kimlik_bekliyor'` (nicht öffentlich), `lib/kimlikBekleme.js`, Tabellen `kimlik_bekleme`/`_log`. Cron `kimlik_bekleme` 10:00: Erinnerung Tag 1 und 3, nach 7 Tagen nur wartende İlanlar löschen (Archivgrund `kimlik_dogrulanmadi`). Nach App-Prüfung sofort veröffentlicht.
- Admin: „Kimliğini doğrulamamış satıcılar“ (Müşteriler, Modul `kimlik`) mit Süreyi uzat, İlanları sil, Protokoll und Block „Test hesabı“ (`POST /admin/api/kimlik/test-dogrula`, nur `test_verisi=true`).
- Offen (Burak/Anwalt): weitere Rechtstexte (Üyelik, Gizlilik, Kurumsal, İlan verme kuralları) erwähnen evtl. noch die T.C.-Eingabe.

**v1.78.0 / v1.78.1 (Paket B, P4/P5/P6/P13) — Bewertung nach Kauf, Bankdaten, Teklifler, Chat** (c419e9b, Fix de3619c)
- Migration `20261211_01_paket_b.sql`. Bewertungen gegenseitig und blind (`durum='bekliyor'`, frei bei Gegenbewertung oder nach 14 Tagen), Teilnoten, Namenswahl Adımla/Kısaltılmış/Anonim, `components/kb/PuanAcilir.tsx`. Neue Tabelle `satis_kayitlari` („Satıldı“ mit Käufer oder „Bu ürünü aldım“ + Bestätigung).
- Cron `degerlendirme_saatlik` (`20 * * * *`): Erinnerungen (Elden 2 h, Kargo 3 Tage, zweite nach 7 Tagen).
- Hesabım › Banka bilgilerim: IBAN mit TR-Prüfziffer, AES-256-GCM in `banka_bilgileri.zarf`, nur mit geprüfter Kimlik; Chat-Bankkarte `tip='banka'` erst nach Einigung. IBAN/Kapora/Havale/EFT-Hinweis beim Tippen. KVKK v2.2 (#banka).
- Teklif: Karşı teklif (`karsi`), neues Angebot nach Ablehnung (höher, max. 3/Tag), Engel sperrt Teklif+Mesaj, KabulSheet. Chat: eine Zeile pro Person „+N ilan“, „Başka bir ilanı sor“, GeriBildirimSheet mit festem Konu.
- Entscheidung: Schlüssel `BANKA_ENCRYPTION_KEY`, Rückfall `INTEGRATION_ENCRYPTION_KEY` (Staging läuft mit Rückfall). v1.78.1: Typfehler in `satisKaydet`.

**v1.79.0 (Paket C, P7–P12/P19/P24) — Live-Zähler, Weiter-Knöpfe, Video, Safe-Area** (69962f6, keine Migration)
- `lib/canli.js`: Socket.IO mit JWT, Raum `u_<id>`, Ereignis `sayac` über pg NOTIFY `kb_sayac`; Glocke zählt keine Mesaj-Bildirimler.
- `lib/ileri.ts` + `.kb-ileri` (rot pulsierend, grau → Sprung zum fehlenden Feld) in allen Masken. Video: CRF + maxrate, zweiter Lauf bei Übergröße, Admin-Feld `video_max_mb` (Standard 10).
- `--kb-sab` (untere Systemleiste), Sprachwechsel ohne Reload (Remount `DilKoku`), Trend-Kacheln füllen bis zur Leiste (max. 2,2-fach).
- Admin: Değerlendirmeler „Bekliyor (kör)“; Geri bildirimler mit İlan-Link (Ausgabe escaped, vorher XSS möglich).

**v1.80.0 / v1.80.1 (Paket D1, P16/P20/P25/P26) — Push, Admin „Uygulama“, schnellerer Chat** (0405814, e2e1822)
- Migration `20261212_01_paket_d1_push_uygulama.sql`. `lib/push.js` neu: Kanäle `kb_mesajlar_v1`, `kb_teklifler_v1`, `kb_fiyat_v1`, `kb_hesap_v1`, `kb_degerlendirme_v1` (+ `kb_telefon_v1`, `kb_sessiz_v1`), Ton `kb_msg`, einmal pro Ereignis/Gerät (`push_log`), Wiederholungen; ohne FCM-Schlüssel Status `yapilandirilmamis`. Push-Texte in 7 Sprachen nach Gerätesprache.
- Neue Endpunkte: `push-cihaz` (POST/DELETE), `push-tercih`, `push-deneme`; öffentlich `/api/mobile/surum`, `/crash` (sig-Gruppen), `/ping` (`app_kurulum`, `app_gunluk`). Cron `uygulama_temizlik` (push_log 30 Tage, Abstürze 90 Tage).
- Admin-Gruppe **Uygulama** (Modul `uygulama`): Sürüm Yönetimi, Uygulama Hataları, İstatistik (inkl. nginx-Downloads), Aktif Cihazlar, Push Tanılama.
- SPA: `BildirimAyarlari` (Hesabım › Bildirimler), `PushIzinEkrani` (beim ersten Start), `UygulamaIciBildirim`, `GuncellemeUyari`, `UygulamaIndirBandi`; Versionsanzeige in Hesabım; Navbar nur Symbole zwischen 900 px und 75em.
- v1.80.1: Nachricht wird vor der KI-Prüfung gespeichert und sofort zugestellt (`olay`, pg NOTIFY `kb_olay`): Median 1096 → 84 ms.

**v1.81.0 (Paket E, Kategorie-Recherche) — YZ-Referenz-Taxonomie und Kategorie-Zuordnung** (6eae35c)
- Migration `20261213_01_yz_taksonomi.sql`: `yz_taksonomi` (619 Knoten aus letgo/sahibinden/kleinanzeigen-Namen, 411 einer Live-Kategorie zugeordnet, getrennt vom Live-Baum), `yz_yasakli` (21 Gruppen), `yz_kategori_onerileri`, `yz_ogrenme`, `yz_bulut_kullanim`, `yz_bulut_onay`; `kategoriler.ceviriler`/`yz_olusturdu`; 6 Einstellungen `yz_*`. Import `api/scripts/yz-taksonomi-import.js`.
- API `/api/yz` (taksonomi, durum, eslestir, ogren, onay, tani): Zuordnung auf dem Server (Verbot › Gelerntes › Label-/Phrasenpunkte), Selbsterweiterung nur als Unterkategorie (Ebene ≤ 2, Tageslimit 20, Übersetzung per Claude in `ceviriler`), neue Hauptkategorie nur als Vorschlag.
- Admin (Katalog): **YZ Taksonomi** und **YZ Kategori Önerileri** (Kabul/Birleştir/Reddet, Umbenennen/Zusammenlegen/Löschen mit Umhängen). Cloud-Stufe nur Süper Admin.
- Entscheidung: Cloud-Stufe **aus** (`yz_bulut_aktif=0`, Modell `claude-opus-5-5`, Limit 5/Tag/Person, 500/Monat) bis Burak über Kosten/KVKK entscheidet. SellModal nutzt Server-Zuordnung (6 s, sonst lokal), „Daha iyi tanı“ nur bei aktiver Cloud-Stufe.

### 2026-12-07 — Sitzung 19: E2E-Runden, Korrekturen F1–F28 (v1.82.0), Patch G1/G2 (v1.82.1)
Notizen: `kapbeni/uebergabe/19-e2e-runde1.md`, `19-paket-F.md`, `19-e2e-runde2.md`, `19-yz-test-50.md`, Prüfbericht `Pruefbericht-07-12-2026.md`.

**E2E-Runde 1** (v1.81.0 / App 0.5.1): 35 Fälle, ein Handy (`innrdmf6e6f6fmfy`) gegen Web mit Rollentausch (zweites Handy: INSTALL_FAILED_USER_RESTRICTED, danach abgezogen). 28 Fehler F1–F28 gesammelt. Web-Registrierung/-Login und Admin-UI wegen Turnstile nicht über die Oberfläche (Admin per API mit Test-Admin 3). Latenz Handy→Web 347–518 ms, Web→Handy ≤ 1,7–2,8 s (Abfragetakt der App).
- Sicherheitshinweis: Der Test-Agent hat in Runde 1 Testkonten über die App-Oberfläche angelegt und Testpasswörter eingegeben. Künftig Testkonten nur per API auf dem Server oder durch Burak.

**v1.82.0 (Paket F) — Korrekturen F1–F28** (5877cdb), Migration `20261214_01_yz_esanlam_e2e1.sql` (nur `yz_taksonomi.es_anlamlar`), neue Texte `i18n/<dil>/e2e1.ts`.
- Chat: „Başka bir ilanı sor“ zeigt alle öffentlichen İlanlar des Verkäufers (F1), Chip „+N ilan“ nicht mehr abgeschnitten (F3), Vollbild-Chat < 900 px mit Tastatur (F5), Verkäufer sieht keine leeren Konversationen (F12), Kopf zeigt „anlaşılan fiyat“ (F13), Bidi-Isolierung für Nutzerinhalte (F16), Kopyala mit Rückfall und Rückmeldung (F17), Dropdown-Wechsel ersetzt den Verlaufseintrag (F26).
- Hesabım/Teklif: Tekliflerim lädt live nach (F2), Giriş-Knopf im Leerzustand und Kimlik-Reiter nur angemeldet+ungeprüft (F7/F8), „İlan verme ipuçları“ (F11), Bewertungs-Übersicht nur mit Bewertungen (F15), Teklif-Verlauf frisch (F19), Banka-Hilfetexte (F20), Bestätigung als Meldung (F23), Genel bakış zählt Karşı (F24).
- Navigation/Darstellung: Hash von Hand/Link stellt die Ansicht her (F4), AuthModal frisch nach Abmelden (F6), „Yükleniyor…“ statt Abgemeldet-Zustand beim Neuladen (F14), untere Leiste fängt keine Tipps mehr ab (F21), Kimlik-Sheet nicht erneut nach Sprachwechsel (F22), Kurzbeschriftungen DE/EN/RU/UK/AZ (F25), Suchfeld 375 px „Ara“ (F28), Modell-Platzhalter je Kategorie (F10).
- YZ: Synonyme bereinigt (Tastatur/Webcam → Bilgisayar Aksesuarları), Marke frei übernommen (F9). Admin: Süreyi uzat außerhalb 1–60 → 400 (F27). F18 (Müşteri No öffentlich) bewusst nicht geändert (Burak).

**E2E-Runde 2** (v1.82.0 / App 0.5.2): App war abgemeldet, daher nur abgemeldete Gerätefälle; API-Fälle per Skript mit Testkonten 559–561. Ok: F4, F7, F9, F12, F13, F21, F25, F28, Teklif-Kette, Engel, blinde Bewertung, Namensmaske, Sprachen ohne F5, App-Download-Hinweis. Offen (nur mit Anmeldung): F2-Sicht, F3, F5, F6, F10, F11, F14, F15, F16-Chat, F17, F19, F20, F22 angemeldet, F23, F24-Kachel, F26, Marke aus Foto. Testdaten vollständig gelöscht (users 559–561, İlanlar 842–845 samt Dateien).
- Neue kleine Fehler: G1 (Chip „Daha fazla“ auf „Giriş yap“), G2 (Android-Zurück nach Sprachwechsel → Startseite).

**v1.82.1 — Patch G1/G2** (da2a7fe)
- G1: `useScrollHint`/`KbMehrHinweis` mit `minRest`; AuthModal zeigt den Hinweis erst ab 160 px verborgenem Rest (`components/kb/KbScrollHint.tsx`, `AuthModal.tsx`).
- G2: `navIdxRef` startet mit `history.state.idx` (Remount durch `DilKoku` setzte ihn auf 0), Startauswertung behält den Index (`App.tsx`). Am Handy geprüft: Detail → Sprache DE → Zurück landet in Keşfet.

**v1.82.2 — Kimlik-Fix** (271678f, Burak „Bitte korrigieren, beheben“): App-Prüfung (`routes/kimlikApp.js` dogrula) vergleicht die T.C. aus dem Chip nicht mehr mit einer T.C. im Konto (seit P14 gibt der Kunde keine T.C. ein). Pflicht statt „T.C. hesapla eşleşiyor“: **„Ad soyad hesapla eşleşiyor“** (`adEslesir` gegen ad+soyad/yetkili_kisi, bireysel und kurumsal) und **„Kimlik başka hesapta kayıtlı değil“** (`dubletteVar` mit haricId, nur bireysel; kurumsal ok=null). Ohne T.C./MRZ im Chip → „Kimlikte bilgi okunamadı“. Bei Erfolg wird die T.C. aus dem Chip gespeichert (tc_hmac, tc_maske, tc_no_hash=null) und ersetzt eine alte, auch abweichende. Hash/SOD/CSCA/Klon/Canlılık/Yüz unverändert Pflicht. Demo-Zweig: „Kimlik okundu (demo)“. SPA (`KimlikMobil`, `KimlikDemo`) übersetzt Prüfnamen und Sätze per `t()`, Schlüssel alt+neu in `i18n/*/kimlik.ts` (7 Sprachen). Tests `zzzz_kimlik_app` 11/11 und `zzzz_app_giris` 7/7 grün (Tests 9/10 waren vorher schon rot wegen alter Rozet-/nfc-Erwartung, neu geschrieben: fremde T.C.+Name passt → dogrulandi, falscher Name, Dublette, AA/Gesicht fehlt, erneute Versuche im selben Oturum, Sperre nach 5).

**YZ-50-Bilder-Test (P18):** nicht gelaufen. İlan ver braucht eine Anmeldung in der App; der Agent gibt auf kapbeni.com keine Passwörter ein. 53 Bilder (50 JPG, 3 AVIF) liegen in `/sdcard/Pictures/KapBeniTest/` auf `innrdmf6e6f6fmfy`.

### 2026-12-07 — Sitzung 23: Süper İlan, Moderation, YZ-Fixes (v1.83.0–v1.83.4, App 0.6.0–0.6.2)
Notizen: `kapbeni/uebergabe/22-yz-test.md`, `23-deploy.md`, `23-e2e.md`, `23-app.md`, Prüfbericht `Pruefbericht-2026-12-07.md`.

- **v1.83.0** (c5e6c96): Süper İlan (34 / 127 / 349 TL, Kurumsal 539 / 1.429 / 3.299), YZ-Fixes Y2–Y5, automatische Moderation (Küfür-/Sexartikel-Sperre → 422). Vorab `node --check`, tsc 0, Moderations-Unit-Tests 8/8; Freeze `/opt/_archiv/kapbeni-freeze-20261207-105617`, Migration `20261207_super_ilan_daten.sql` mit GRANTs; pm2 4× online, `/api/health` und `/api/super/fiyatlar` 200.
- **v1.83.1** (52c7ed6, App 0.6.1): YZ F1 – Başlık und Açıklama bei jeder erkannten Kategorie. **v1.83.2** (acd28ee, App 0.6.2): YZ F2 – Açıklama auch ohne Kategorie.
- **v1.83.3** (abc0e88): Riskli Hesaplar zählt Moderations-Flags; Kasse zeigt API-Fehler in der Nutzersprache (12 Meldungen in 6 Sprachen). **v1.83.4** (69adb53): EN-Kasse und erste Kurumsal-Stufe heißen „Start“.
- **YZ-Test 53 Bilder (P18)**, drei Runden, letzte fehlerfrei: Başlık 38/38 (vorher 14/38), Açıklama immer gefüllt, nur belegte Angaben. AVIF, HEIC (Server wandelt über `/api/yz/donustur`, libheif), Güven, ohne Kategorie, Abbrechen ok; Nano auf dem Testhandy nicht verfügbar. Veröffentlicht 852–854 (Konto 562). Rest: Kategorie teils grob/falsch (z. B. CORSAIR unter „Giyim“), 11 Bilder ohne Vorschlag.
- **E2E:** Süper İlan ok (Preise API/Preisseite/Kasse gleich; iyzico ohne Sandbox-Schlüssel 502 mit sauberer Meldung, Bestellung bleibt `basarisiz`, nichts halb gebucht). Moderation ok (Flüche auch mit Ziffern/Punkten 422, Yasaklı ürün 422 mit Link, harmlose Wörter gehen durch). TR/DE/AR ok (AR RTL). Testdaten gelöscht (KB-000046–051, İlanlar 855–857). Sichtbarkeit: DB 54 = Liste 54 = Meili 54. Nicht geprüft: Admin-Seiten Süper İlan/Moderasyon/Riskli Hesaplar mit Login.
- **Entscheidung Rechnung/Zahlung:** Rechnungssteller Compendus; Kap-Beni-Zahlungen laufen über das Cankartim-Gateway, Cankartim stellt die Rechnung über KolayBi. Plan `uebergabe/23-kolaybi-plan.md`, Rückmeldung 35-CNKRT (K1–K10) `uebergabe/23-kolaybi-von-cnkrt.md`. Noch nicht gebaut (wartet auf GO Burak in 35-CNKRT); danach Direktwege iyzico/KolayBi stilllegen, `lib/odemeGateway.js`, „Faturam“ in 7 Sprachen. Vorläufig: TCKN-Platzhalter bis 10.000 TL je Zahlung, Rechnungsmail von Kap Beni (beides einstellbar).
- **Offen (Burak):** Admin-Seiten im Browser prüfen (`/kapbeniadmin/admin` von außen 403); GO Gateway in 35-CNKRT; K4/K5 festlegen; kapbeni.com bei iyzico melden, HMAC-Geheimnisse selbst eintragen; Moderation (Löschfrist `moderasyon_ihlaller`, Kondome/Massagegeräte, „oros pu“, Erotik-Kategorien); İlan ohne Foto gewollt?; Kleinigkeiten (Cookie-Banner über Kassen-Haken, DE „1 Tage“, Paketnamen aus DB türkisch); Übersetzungen AR/RU/UK/AZ ungeprüft.

### 2026-12-07 — Süper-Kasse: İl/İlçe-Auswahl, Kaufknopf in der App (v1.83.5, v1.83.6, App 0.6.3)
Anlass: Screenshot Burak aus App 0.6.2 (İl/İlçe freie Textfelder, kein Bezahlknopf).
- **v1.83.5** (4e172db): `SuperKasse.tsx` nutzt für İl/İlçe dieselbe Komponente wie İlan ver (`components/IlIlceAlanlari.tsx` + `Combobox`, Daten `/api/iller`, `data/iller.ts`). İl Pflicht und muss aus der Liste stammen (sonst „Lütfen listeden bir il seçin.“, 7 Sprachen in `i18n/*/super.ts`), İlçe weiter optional. Vorbelegung: letzte Bestellung bzw. Profil (`/odeme/fatura-bilgisi`, jetzt auch in der App geladen), sonst Standort der gewählten İlan (`/api/super/benim` liefert neu `sehir`, `ilce`). `IlIlceAlanlari` hat neue optionale Props `zelleCls`, `ilEk`, `ilceEk`, `ilId`.
- **v1.83.6** (0f85d15): İl-Liste zeigte nur 80 von 81 İl (Combobox-Standard `limit=80`) → `limit={100}`; wirkt auch in SellModal, Ayarlar, EditProfile, Keşfet.
- Geprüft im Web (headless Chromium gegen :3003, Testkonto 71, İlan 82): İl/İlçe vorbelegt İstanbul/Kadıköy, 81 İl, Filter „izmi“ → İzmir, İlçe-Liste İzmir 30, ungültiges İl → Meldung (TR, AR/RTL), Knopf „₺127 · Ödemeye geç“ da. tsc 0, deploy grün, pm2 4× online.
- **Kein Kaufknopf in der App ist Absicht** (Sitzung 21/Paketkauf: `IST_APP` in `SuperKasse.tsx`/`PackagesModal`, Server `POST /odeme/paket/baslat` → 403 für App). Grund: Google Play Payments Policy – Süper İlan ist eine digitale In-App-Leistung (kein physisches Gut), braucht Play Billing; Links/Knöpfe zu anderen Zahlungswegen sind verboten (Abschnitt 4), außer in Ländern mit Programm für alternative Abrechnung / External Offers. Google kündigte am 20.11.2026 für die Türkei eigene Zahlungssysteme in der App und Weiterleitung auf die Website bis spätestens 31.12.2026 an (Anmeldung im Programm, Mindestanforderungen Sicherheit/Support). **Empfehlung:** jetzt nichts ändern (Test-APK läuft ohnehin außerhalb von Play); nach Programmstart in der Play Console für TR anmelden, dann Knopf „kapbeni.com'da devam et“ (öffnet Kasse mit derselben İlan im externen Browser) samt Pflicht-Hinweis bauen; bis dahin für eine Play-Veröffentlichung auch den Satz „…web sitesinden yapılır: kapbeni.com“ prüfen (kann als Steering gelten). Entscheidung Burak.

### 2026-12-07 — Sitzung 24: Info-Mail „İlanınız yayında“, App ohne Web-Kaufhinweis, Admin-Login (v1.84.0–v1.84.2, App 0.6.4)
GO Burak über 24-Kapbeni.com> Agent. Notiz `uebergabe/24-info-mail.md` (Hauptordner).
- **Info-Mail** `api/src/lib/ilanYayindaMail.js` + Texte `lib/mailMetin.js` (7 Sprachen, AR RTL): HTML-Tabellenlayout (Logo `public/mail/kapbeni-logo-mail.png` als https-URL, Farben/Schrift kb.css) + Text-Teil (Resend schickt beides als multipart/alternative). Hauptknopf „İlanlarım“ → `#/panel/ilanlarim?super=1`, klein „İlanı görüntüle“ → `#/ilan/<uuid>`. Kein Preis, keine Werbung.
- **Auslöser:** Cron `ilan_yayinda_mail` (jede Minute, `lib/cron.js`): aktive, öffentliche İlanlar mit `ilanlar.yayinda_mail_at IS NULL`, älter als 2 min (Zeit für Foto-Moderation). Spalte wird atomar gesetzt → je İlan einmal; deckt Anlegen, Kimlik-Freigabe, İlan Onayı (Admin-Prozess) ab. `yayinda_mail_durum` = gonderildi|log|hata|atlandi:<grund> (kapali, test, tercih, adres, silindi, hesap, bestand). Kein Versand an `test_verisi`-Konten und bei `users.bildirim_email=false`.
- Migration `20261207_01_ilan_yayinda_mail.sql`: `ilanlar.yayinda_mail_at/_durum`, `users.dil`, Bestand (63) = `atlandi:bestand`, `site_ayarlari.ilan_yayinda_eposta='1'`. Sprache: `users.dil` (SPA/App senden Header `X-Kb-Dil`, gespeichert bei POST /ilanlar) → `push_cihazlari.dil` → TR.
- **Süper-Knopf** (v1.84.2): „Süper İlan'a çevir“ (Gold `#F2A900`) → `#/panel/ilanlarim?super=1&ilan=<uuid>`, nur mit `site_ayarlari.ilan_yayinda_super_buton='1'` (**Code-Standard aus**, ticari ileti → İYS/onay; auf Staging per SQL an, nicht in der Migration) und nur ohne aktiven Boost im Moment des Versands (`boostAktif`).
- Admin › Entegrasyonlar: Schalter „İlan yayında e-postası“ und „E-postada Süper İlan butonu (ticari ileti – İYS/onay gerekli)“ (über `/admin/api/site-ayarlari`); KolayBi-Karte durch Info-Karte ersetzt (DB-Werte, `lib/kolaybi.js`, `lib/fatura.js` bleiben). `utils/mailer.js` gibt Resend-`id`/`status` zurück.
- SPA: `#/panel/...` ohne Anmeldung öffnet einmal das Anmeldefenster, Route bleibt; `?super=1` → `sessionStorage.kb_ilanlarim_super`, `?ilan=` → `kb_ilanlarim_ilan` (für die Auswahl-Ansicht in İlanlarım, baut ein anderer Agent).
- **App (Google Play):** `superKasseAc` tut in der App nichts; „Süper yap/Uzat/Süper hakkı kullan“ in SellModal, SuperSahipKutu, Dashboard, Paketler ausgeblendet (laufende Süper-Anzeige zeigt weiter „Süper · n gün kaldı“); alle Sätze „…web sitesinden yapılır“ (SuperKasse, PackagesModal, Dashboard) samt i18n-Schlüsseln entfernt. 403 `{web:true}` im Server bleibt.
- **Admin (v1.84.1):** Login-Seite nach Cankartim (rote Fläche mit Kreisen, weißes Logo `admin/public/img/kapbeni-logo-beyaz.png`, Schild, „Test Staging Server“ nur Staging, „Yönetim Paneli“, Auge am Passwort, Turnstile live/siteverify wie bisher, Karte offen statt eingeklappt); Erfolgs-Log `admin.giris` jetzt mit E-Mail. Oben „🚪 Çıkış yap“ neben Kilitle (`logout()`), schmal nur Icons.
- Tests: `api/tests/ilan_yayinda_mail_birim.test.js` 7/7; Testİlan 859 (Konto 562) → Cron nach 2 min `atlandi:test`, danach gelöscht (inkl. Archiv). Testmails nur an Buraks Adresse (Resend 200, IDs in der Notiz).

### 2026-12-07 — P1 Hero-Slider: eine Quelle `hero_slider` (v1.88.0)
GO Burak (Audit `uebergabe/24-audit-verdrahtung.md`, Paket P1). Freeze `kapbeni-freeze-20261207-224425`.
- Migration `api/migrations/20261207_04_hero_slider_ceviri.sql`: `hero_slider.kategori_slug`, `etiket`, `cta2_text`, `cta2_link`,
  `ceviri jsonb` (`{de:{baslik,alt_baslik,etiket,cta_text,cta2_text}, en, ar, ru, uk, az}`; Türkisch bleibt in den Spalten = Rückfall).
- Seed `api/scripts/seed-vitrin-kategori.js` (Trockenlauf, `--uygula`, idempotent über Merker in `aciklama_admin`): 18 Folien je
  Hauptkategorie aus den früheren `KAT_FOLIE`-Texten samt Übersetzungen und den Bundle-Bildern `public/hero/kat/*.webp` als Uploads
  (1680×720 + `_sm` 800×1000). Örnek-Folien 10/12/13/14 übernommen (Kategoriebild, `ornek=false`, alte Dateien liegen noch),
  **2, 4, 7, 11 nur ausgeschaltet** (Löschen erst nach Buraks OK). Yakında (Emlak, Kiralama): Knopf 1 „İlan ver“, Knopf 2 „Kategoriye göz at“.
- `KbHero.tsx`: zeigt genau die aktiven Zeilen von `GET /api/slider` in `sira`-Reihenfolge, Text aus `ceviri[dil]` (sonst `t(TR)`),
  bis 2 Knöpfe, Label `etiket` → Kategoriename. `KAT_FOLIE`/`/hero/kat` nur Notfall bei leerer API. Mini-Karte schließt
  `test_verisi` aus (Testreste `63d7b3c1-…`/`67b91b0d-…` bleiben bis Buraks OK).
- `routes/slider.js` liefert die neuen Felder (Sperrbegriffe auch in Übersetzungen). Admin Vitrin (`admin/vitrin.js`, Abschnitt
  Vitrin in `admin/public/index.html`): Kategorie-Dropdown, Etikett, 2 Knöpfe (Text + Ziel), 7 Sprachreiter, Vorschau 21:9/4:5 in
  der gewählten Sprache, Sortieren per Ziehen (↑↓ bleiben), Erklärtext korrigiert. Bericht `uebergabe/24-P1-ergebnis.md`.

### 2026-12-07 — Süper-Sammelkasse, KDV netto + 20 %, Login-Link (v1.85.0) und Nacharbeit (v1.88.1, v1.89.1)
GO Burak, Plan `uebergabe/24-super-sammelkasse-plan.md`, Prüfung `24-sammelkasse-pruefung.md`, Nacharbeit `24-sammelkasse-nacharbeit.md` (Hauptordner).
- **v1.85.0 (97ea7de):** İlanlarım (Web, Filter „yayında“) mit `SuperSecim.tsx`: Checkbox + Dauer je aktiver Anzeige ohne Süper,
  Gesamtpreis, „Kasaya geç“. `POST /api/super/sepet-onizleme|sepet-siparis` → `hesaplaSepet()` (1–20 İlanlar, nur Bireysel-Preise),
  **eine** iyzico-Zahlung (`kalem_tipi 'super_sepet'`, Zeilen in `siparis_kalemleri`, eine basketItem-Zeile je İlan), Callback setzt
  alle Zeilen um (`paketSiparis.js`, `uygulandi_at`). Kurumsal bleibt beim Kontingent.
- **KDV:** Preise in `super_fiyatlar` gelten netto (34/127/349, Kurumsal 539/1429/3299), angezeigt brutto groß („KDV dahil“) +
  „netto + %20 KDV“ klein. `lib/kdv.js` rechnet in Kuruş, brutto je Zeile; Kupon-Felder (`netto_toplam, indirim_netto, matrah,
  toplam_kurus`) vorbereitet, Eingabe baut ein eigenes Paket. Ön Bilgilendirme/Mesafeli Satış angepasst. Migration `20261207_02_super_sepet.sql`.
- **Login-Link** `lib/girisBaglantisi.js`: 32 Byte, nur sha256 in `giris_baglantilari`, einmal, 30 min, Zweck `super_kasse`; Einlösen
  `POST /api/auth/giris-baglantisi` → eigenes JWT (abgeleiteter Schlüssel, 2 h), `middleware/auth.js` lässt es nur auf `IZINLI`
  durch (sonst 403 `giris_gerekli`), alles in `giris_baglanti_log`. Info-Mail „İlanınız yayında“ und App-Anforderung
  (`POST /api/super/baglanti-iste`, 3/h, nur normale Anmeldung, `SuperMailSor.tsx`, Play-Build `KAPBENI_PLAY=1` ohne) erzeugen Links.
  **APK mit der App-Frage fehlt noch** (separat).
- **Nacharbeit v1.88.1:** Link-Sitzung nur noch İlanlarım, Süper-Auswahl, Kasse/Zahlung: `kontingent-kullan` und `odeme/siparislerim`
  aus `IZINLI`, `GET /super/benim` liefert dort `kontingent:null`, `kontingent-kullan` prüft zusätzlich `req.girisKapsam`.
  Abgelaufener/benutzter Link: Anmeldefenster zeigt freundlichen Hinweis (`gbHinweis`, 7 Sprachen), Route `#/panel/ilanlarim`
  und Vorauswahl bleiben, nach der Anmeldung direkt Süper-Auswahl. Süper-Bildirim-Link `?tab=` → `?tip=`. Test 7/7.
- **v1.89.1:** Migration `20261207_04_siparis_kaynak_baglanti.sql` (Freeze `kapbeni-freeze-20261207-225406`): `paket_siparisleri.kaynak`
  varchar(20) + CHECK `web_baglanti` — vorher scheiterte **jede** Sammelkasse über den Login-Link mit 500 („value too long“).
- E2E (Testkonto 572 `test_verisi`, İlanlar 860/861): Link → İlanlarım mit Vorauswahl, 2 İlanlar, Kasse 2 × 152,40 = 304,80
  (254 + 50,80 KDV), Bestellung KB-000057 `super_sepet/web_baglanti`, iyzico-Sandbox öffnet; Link zweites Mal 410 + Log `tekrar`.
  Kartenzahlung/Callback/Boost offen (Testkarte gibt Burak selbst ein, siehe Notiz).

### 2026-12-08 — P3-Folgefix: Adresse beim Verlassen der Rechtsseiten (v1.90.1)
GO Burak (Audit-Pakete), Bericht `uebergabe/25-P3fix-ergebnis.md` (Hauptordner).
- **Fehler:** Auf `#/kvkk` und allen anderen Rechts-/Infoseiten öffneten Hesabım-Menü, Navbar-Reiter (z. B. Keşfet), Bildirim und
  Such-Vorschlag zwar ihr Ziel, die Adresse blieb aber `#/`. Ursache: `window.location.hash = ''` löste ein popstate ohne nav-State aus,
  der Handler schrieb `#/` in den Eintrag und setzte `vonPopstate` – der Push-Effect übersprang danach die Zielroute.
- **Fix `App.tsx`:** `legalVerlassen()` legt synchron einen eigenen Eintrag für die Ansicht hinter der Rechtsseite an
  (`legalAusgangRef`), leert den Hash-State selbst; ändert das Ziel die Ansicht, ersetzt der Push-Effect den Eintrag durch die
  Zielroute. Fenster (Login, GSM, Destek …) hängen sich danach an. Zurück → wieder Rechtsseite, Vor/Neuladen → Ziel.
- **`Profile.tsx`:** „Yayındaki ilanlarım“ filtert wie `lib/oeffentlich.js` (zusätzlich `yayin_durum` askida/sona_erdi/kaldirildi
  und `parked` raus).
- Geprüft ohne Anmeldung (Direkteinstieg `#/kvkk` → Keşfet `#/kesfet`, Zurück `#/kvkk`, Vor; Login-Fenster aus Hesabım, X, Zurück → `#/kvkk`).
  **Offen:** Klicktest der 13 Hesabım-Einträge sowie `#/profil`/`#/ayarlar` mit Anmeldung (Testsitzung durfte der Agent nicht erzeugen).
- Versehen: deploy.sh (`git add -A`) nahm in v1.90.1 das P5-Testharness `admin/_p5_harness.js` mit; im Docs-Commit wieder entfernt.

### 2026-12-08 — NetGSM SMS-Anbindung Stufe 1 (v1.91.0)
Auftrag Burak (über 25-Kapbeni.com> Agent). Nur Staging, **noch keine Test-SMS gesendet** (wartet auf Buraks Eintrag). Bericht `uebergabe/25-netgsm-stufe1.md`.
- **Doku geprüft** (netgsm.com.tr/dokuman › OTP SMS): `POST https://api.netgsm.com.tr/sms/rest/v2/otp`, Basic Auth (Abone-No : Passwort des
  Alt-Kullanıcı „API Kullanıcısı“), JSON `{msgheader,msg,no,appname}`, Erfolg `code "00"` + `jobid`; Fehler 20/30/40-41/50-52/60/70/100.
  Mit alphanumerischem Başlık **max. 155 Zeichen**, keine türkischen Sonderzeichen, nur TR-Mobil, Zustellung ≤ 3 Min.
  Ausgangs-IP der VM 102 = **178.224.228.41** (= IP in der NetGSM-IP-Sperre).
- **Entegrasyonlar › NetGSM** (`lib/entegrasyon.js`): Felder Kullanıcı Adı (Abone No), Şifre (`tamGizli`: nur `••••`, keine Endziffern),
  Başlık Standard `COMPENDSBIL`; Modi Devre dışı / Canlı (= Aktif-Schalter), „hazırlanıyor“ entfernt. Bağlantı Testi = `GET /sms/rest/v2/msgheader`
  (prüft Zugang + ob der Başlık im Konto steht, **sendet keine SMS**).
- **`api/src/lib/sms/netgsm.js`**: `gonder({telefon, metin, amac, ip, adminId, userId})` – Einzelversand, Transliteration (ğ→g …, nur GSM-7-ASCII),
  nur `+90 5xx`, Fehlercodes im Klartext (Log ohne Zugangsdaten, Nummer maskiert), Rate-Limit aus der DB: 3/10 min und 10/24 h je Nummer,
  10/h je IP, 300 erfolgreiche/24 h gesamt. Fehlende Daten → `EKSIK` „NetGSM bilgileri eksik: …“, Modus aus → `KAPALI`.
- **`api/src/lib/sms/otp.js`** (Grundlage, **nirgends eingehängt** – Stufe 2 nach Buraks Test): 6-stelliger Code, nur HMAC gespeichert,
  180 s gültig, max. 5 Versuche, neuer Code macht alte ungültig; SMS-Text TR/DE/EN/AZ in ASCII, AR/RU/UK → EN.
- Migration `api/migrations/20261216_01_netgsm_sms.sql` (Freeze `kapbeni-freeze-20261207-231636`): `sms_gonderimleri` (Versandprotokoll,
  Nummer nur als HMAC + Maske), `sms_otp`.
- **Admin:** `admin/sms.js` (eingehängt in `server.js`): `POST /admin/api/entegrasyonlar/netgsm/test-sms` (nur Süper Admin, admin_log
  `netgsm.test_sms`), `GET …/netgsm/gonderimler` (letzte 20, maskiert). In der NetGSM-Karte Block „Test SMS gönder“ mit Antwort/Fehlercode
  und „Son gönderimler“.
- **Server-Befehl:** `cd /opt/kapbeni/api && node scripts/netgsm-test-sms.js 05XXXXXXXXX` (nutzt gespeicherte Daten, gibt sie nie aus);
  `--kontrol` = nur Bağlantı Testi.
- Geprüft: Syntax, Admin im eingebauten Browser (Tunnel, Test-Admin-Sitzung per `seed-test-admin.js --token`, danach `--aus`): Formular,
  Test-Knopf → „NetGSM bilgileri eksik: Kullanıcı Adı (Abone No), Şifre“; OTP-Logik (falsch/richtig/zweimal/abgelaufen/gesperrt) mit
  Platzhalternummer; Testzeilen wieder entfernt. Screenshots `uebergabe/25-netgsm-*.png`.

### 2026-12-08 — P5 Admin-Schnellfixes (v1.90.0)
GO Burak (Audit `uebergabe/24-audit-verdrahtung.md`, Paket P5), Bericht `uebergabe/25-P5-ergebnis.md` (Hauptordner). Freeze `kapbeni-freeze-20261207-230832`,
Migration `api/migrations/20261208_05_p5_admin_schnellfixes.sql`. Commit a2c7980.
- `kbTest` doppelt: Kimlik-Test-Knopf → `kimlikTestDogrula()`, KolayBi-Bağlantı testi → `kolaybiTest()`.
- Neu `api/src/lib/bilgiMail.js`: Info-Mail + Bildirim-Texte in 7 Sprachen (Vorlagen `destek_yanit`, `admin_mesaj`, `ilan_durum`),
  Sprache `users.dil` → `push_cihazlari.dil` → TR, alles escaped, nie an `test_verisi`/Testadressen. Admin-Texte werden nicht übersetzt.
- Kundenakte: „Mesaj gönder“ (`POST /musteriler/:no/mesaj`, Konu + Metin → Bildirim + Mail, Verlauf `kullanici_uyarilar` tip `mesaj`).
  „Hesabı sil“ zweistufig (Sebep, dann Müşteri No tippen; `DELETE /musteriler/:no` prüft beides, Recht `musteriler:sil`) über
  `hesapSilme.silmeTalebi` (30 Tage `silme_bekliyor`, nichts sofort gelöscht), „Silme talebini geri al“ (`POST …/silme-iptal`).
  Geschützt: users.id 1/547/548 und `rol='admin'`.
- Ticket-Antwort-Mail escaped (vorher HTML-Injection) + Bildirim `destek`; Admin-Destek-Liste zeigt den Verlauf aus `ticket_yanıtlar`
  (Kunde/Admin), neue Kundennachrichten markiert (`support_tickets.admin_okundu_at`, `POST /support-tickets/:id/okundu`, Antwort = gelesen),
  Filter Yanıt bekliyor/Okunmamış/…; die Liste war vorher auch im Admin ungeescaped.
- Yayın Yönetimi: Statuswechsel fragt Gerekçe (Askıda Pflicht) und benachrichtigt den Verkäufer (Bildirim `ilan_yayin` + Mail).
- Muhasebe: neues Modul `musteri_detay` (Zeitleiste, IP & Cihaz, Belgeler, Notlar, Uyarılar, Favoriler, Engeller, Şikayetler, Dışa aktar);
  admin/moderator oku+duzenle, destek oku, muhasebe nichts → sieht nur Kopf, Özet, İlanlar, Teklifler.
- Test: API über den echten Admin-Code (Testkontext, Testkonto 576, danach entfernt) 14/14; Browser-Klicktest mit Login steht aus (Burak).

### 2026-12-08 — P7 Paketler-Texte übersetzbar (v1.92.0)
Bericht `uebergabe/25-P7-ergebnis.md`. Freeze `/opt/_archiv/kapbeni-freeze-20261207-232821`.
- Migration `api/migrations/20261217_01_paketler_ceviri.sql`: `paketler.ceviri jsonb NOT NULL DEFAULT '{}'`
  (`{"_tr": <isim>, "de": {"isim": …}, …}`), Namen der 6 Pakete in DE/EN/AR/RU/UK/AZ; Preise unverändert.
- `routes/abonelik.js`: `GET /abonelik/paketler` mit `ceviri`, `GET /abonelik/benim` mit `paket_ceviri`; nur gültig,
  wenn `ceviri._tr` = aktuelles `isim` (Umbenennen im Admin → Türkisch). Kupon-Prüfung/Kaufweg unberührt.
- Neu `src/lib/paket.ts` (`paketAdi`, `paketAdiCeviri`) in Paketler, PackagesModal (nur Name), Dashboard.
- Offen: Pflege von `paketler.ceviri` im Admin (Muhasebe › Paketler); `ozet.urun_adi` (odeme.js) bleibt Türkisch.
- Vorfall: `git checkout -- .` im lokalen Klon verwarf die unkommittierten P8-Änderungen; P8 hat sie neu angewendet.
  Lehre: im gemeinsamen Klon nie `checkout -- .`/`stash drop` ohne Rücksprache, nur Pfade anfassen.

### 2026-12-08 — P8 Sistem Ayarları: Firmendaten, Footer-Text, SEO, Stundenbremse (v1.93.0)
Bericht `uebergabe/25-P8-ergebnis.md`. Freeze `/opt/_archiv/kapbeni-freeze-20261207-233419`.
- **`api/src/lib/siteAyar.js`** (neu) beschreibt alle Schlüssel in `site_ayarlari` und prüft sie (gemeinsam für Admin,
  öffentliche Route und Stundenbremse): `sirket_<alan>` (19 Firmenfelder, Pflicht: unvan, kisaUnvan, adres, ilce, il,
  telefon, eposta, destekEposta; Formate VKN 10, MERSİS 16, NACE, Posta kodu 5, E-Mail, https; `<`/`>` verboten),
  `footer_slogan`/`seo_baslik`/`seo_aciklama` (JSON je Sprache, leer = Standardtext), `limit_yeni_gun` und
  `limit_{ilan,mesaj,konusma,teklif}_saat`. Lesen mit 30-s-Zwischenspeicher je Prozess.
- Migration `api/migrations/20261218_01_p8_sistem_ayarlari.sql`: Firmendaten aus `data/sirket.ts` übernommen
  (nur vorhandene Werte; VKN, Vergi dairesi, MERSİS, Ticaret sicil, Oda, NACE bleiben leer), Limits mit den alten
  Standardwerten, **`kullanici_uyarilar.neden` varchar(255) → text** (P5-Fehler: Uyarı/Askıya-Texte > 255 → 500).
- Admin: `GET/PATCH /admin/api/site-ayarlari/sistem` (Modul `ayarlar`, Schreiben `ayarlar:duzenle`, `admin_log`
  `site.sistem_ayarlari` mit vorher/nachher nur geänderter Schlüssel). Seite **Sistem › Sistem Ayarları** ersetzt den
  Platzhalter: Firma, Adres/İletişim (leere Felder gelb „Burak’tan bekleniyor“), Footer/SEO in 7 Sprachen, Limits.
- API: neue öffentliche Route **`GET /api/site/genel`** (`routes/site.js`, nicht in auth.js) → `{sirket, footer, seo}`,
  keine Limits/Integrationen, Cache 60 s.
- Website: `data/sirket.ts` ist nur noch Rückfall; `sirketYukle()` (Footer ruft es auf) überschreibt `SIRKET`,
  `useSirketSurum()` rendert neu, leere Pflichtfelder aus der API werden ignoriert. Footer: Slogan aus dem Admin,
  Seitentitel/Meta-Beschreibung je Sprache (`seoUygula`, überschreibt keine Rechtsseiten-Titel); Standardtitel neu
  übersetzt in `i18n/<dil>/site.ts`. Hakkımızda/Künye/Rechtstexte lesen `SIRKET` beim Rendern (bei Direkteinstieg
  kann der erste Render noch den Rückfall zeigen).
- `lib/dolandiricilik.js`: Stundenbremse aus `siteAyar.limitler()` (`grenzen()`), Meldung mit der aktuellen Zahl,
  Antwort zusätzlich `saat`.
- `lib/bildirim.js`: Parameter `icerikMax` (Standard 400); Admin-Uyarı und „Mesaj gönder“ zeigen bis 2000 Zeichen,
  „Mesaj gönder“ schreibt den vollen Text in den Verlauf (vorher auf 255 gekürzt). Push kürzt selbst auf 240.
- Offen (Burak): VKN, Vergi dairesi, MERSİS, Ticaret sicil no, Oda, NACE-Kodu/Açıklama. Statisches `index.html`
  (Crawler ohne JS) behält den festen TR-Titel.

### 2026-12-08 — P9 Kategorien vollständig pflegbar + AR-Telefonnummer (v1.94.0)
Audit-Paket P9 (`uebergabe/24-audit-verdrahtung.md`, GO Burak). Release `16455a9` (Co-Authored-By), über Bundle nach GitHub,
Tag `v1.94.0`. Freeze `/opt/_archiv/kapbeni-freeze-20261207-235251` vor der Migration. Bericht `uebergabe/25-P9-ergebnis.md`.
- Migration `api/migrations/20261219_01_p9_kategoriler.sql`: `kategori_ozellik_tanimlari.ceviriler jsonb`,
  `kategoriler.guncelleme`, GRANTs (Tabellen + Sequenzen) für `sattigitti`.
- **DB ist jetzt die eine Quelle der Katalog-Übersetzungen:** Skript `api/scripts/kategori-ceviri-aktar.js`
  (Trockenlauf / `--uygula` / `--yz`) übernahm `i18n/<dil>/katalog.ts` nach `kategoriler.ceviriler` und
  `kategori_ozellik_tanimlari.ceviriler` (nur Lücken), Rest per Claude (`ai.kategoriCevir`, 55 Kategorien,
  27 Etiketten, Prüfung danach). Stand: 460/461 Kategorien und 213/213 Etiketten in 6 Sprachen; offen nur id 165
  „Kuba“. Die Sprachdateien bleiben Rückfall.
- Admin `admin/kategori.js` + Abschnitt Kategoriler in `admin/public/index.html`: Baum über alle 3 Ebenen
  (aufklappbar, `localStorage kp_kat_acik`), Abzeichen GİZLİ/YZ/Çeviri x/6, Anlegen (Haupt/Alt, Slug automatisch
  `<eltern-slug>-<name>`, Simge `ti-*`), Düzenle (TR + 6 Sprachen, „YZ ile çevir“ füllt leere Felder, **Slug bleibt**),
  ▲▼ Sortieren, Taşı (Elternwechsel, max. 3 Ebenen, Ebenen des Teilbaums neu), İlanları taşı (direkte İlanlar +
  kayitli_aramalar), Gizle/Göster (`aktif`; **Gizle nur ohne İlanlar im Teilbaum**, 409; Göster nicht unter gizli
  Eltern), „Arama dizinini yenile“ (`reindexAll`). **Kein endgültiges Löschen.** Özellikler: „+ Yeni özellik alanı“
  (Etikett + 6 Sprachen, Tür seçim/metin/sayı, `alan_adi` aus dem Etikett, Dublette in Kette/Teilbaum 409, seçim erst
  ohne Pflicht) und „Düzenle“ (Etikett, Pflicht, Übersetzungen). Routen `POST /admin/api/kategoriler`,
  `PUT …/:id`, `POST …/:id/sirala|tasi|ilanlari-tasi|ozellik`, `PATCH …/:id/aktif`, `POST …/cevir`, `POST …/meili-yenile`,
  `PUT /admin/api/ozellik/:tid`; Rechte Modul `kategoriler` (yetki.js), jede Änderung `auditAdmin` (`kategori.*`, `ozellik.*`).
  Meili: Umbenennen/Taşı/İlanları taşı ziehen die betroffenen İlanlar sofort nach.
- API: neu `GET /api/kategoriler/katalog-ceviri` (Cache 60 s), `ozellikler/:id` und Detail-`ozellikler` mit `ceviriler`.
  Website: `lib/dil.ts` `tk()` bevorzugt DB-Übersetzungen (`katalogDbSetzen`), geladen in `data/kategoriAgac.ts`.
- AR (RTL): Telefon (Footer 3×, Destek 2×, Hakkımızda), VKN/MERSİS/E-Posta in `<bdi dir="ltr">` → „+90 324 60 60 523“.
- Test: Harness mit dem echten Routen-Code in einer Transaktion mit ROLLBACK (28/28, Reste 0), Meili 57 = DB 57.
  Screenshots `uebergabe/25-p9-*.png` (Admin ohne Login, API abgefangen, Banner ÖRNEK OTURUM).
- Offen: Doppel 21/510 (nur auf Buraks Wort), Klicktest mit echtem Admin-Login, YZ-Taksonomie-Cache der API (5 min).

### 2026-12-08 — P10 Duyurular, Laufband, „Nasıl çalışır?“, FAQ-Pflege im Admin (v1.95.0)
Audit-Paket P10 (`uebergabe/24-audit-verdrahtung.md`, GO Burak). Release `872ad9e` (Co-Authored-By), über Bundle nach GitHub,
Tag `v1.95.0`. Freeze `/opt/_archiv/kapbeni-freeze-20261208-001819` vor der Migration. Bericht `uebergabe/25-P10-ergebnis.md`.
- Migration `api/migrations/20261220_01_p10_duyurular_icerik.sql`: Tabellen `duyurular` (tur bilgi/uyari/kampanya, hedef
  hepsi/web/app, baslik/metin/link_metin jsonb je Sprache, link, baslangic/bitis, kapatilabilir, aktif, sira, **ornek**) und
  `duyuru_gonderimler` (Protokoll Test/Toplu); `site_ayarlari` `icerik_laufband` / `icerik_nasil_calisir` (JSON, Start =
  bisherige feste Texte samt Übersetzungen aus `i18n/<dil>/anasayfa.ts`); 1 Örnek-Duyuru (aus); GRANTs inkl. Sequenzen.
- Neu `api/src/lib/icerik.js` (Prüfung für Admin und API): TR Pflicht, 7 Sprachen, kein `<`/`>`; Duyurular/Laufband mit der
  vollen Verbotsliste (`yasakliIfadeler.js`), FAQ/Nasıl mit enger Liste (güvence, güvenli ödeme, Treuhand/emanet/escrow,
  kargo takibi, incelen, Sattım Gitti, Käuferschutz) – „Ödeme ve teslimatı alıcı ile satıcı belirler“ bleibt erlaubt.
- API: öffentlich **`GET /api/duyurular?hedef=web|app`** (`routes/duyurular.js`) → `{duyurular, laufband, nasil}`, alle Sprachen,
  Cache 30 s Prozess + 60 s HTTP; `laufband`/`nasil` null → Website nutzt ihre festen Texte. `ai.service.icerikCevir()`.
- Admin `admin/icerik.js` + neue Sidebar-Gruppe **İçerik** (Modul `icerik`, Rechte gab es schon): **Duyurular** (Liste mit
  Durum Yayında/Planlı/Süresi doldu/Kapalı, ▲▼, Aç/Kapat – **kein Löschen**, Form mit 7 Sprachen + „YZ ile çevir“ nur für
  leere Felder; 🔔 Bildirim: Test nur an `test_verisi`-Konto per Müşteri No, Toplu einmal je Duyuru mit „GÖNDER“, auf
  Staging nur `test_verisi`-Konten, Tür `kampanya` nur an `bildirim_promosyon=true` (İYS), nie users 1/547/548/`rol=admin`,
  nur Bildirim im Konto, **kein Push, keine Mail**), **Ana Sayfa Metinleri** (Kayan bant max. 12, „Göster“ statt Löschen;
  Nasıl çalışır 2–6 Schritte, Tabler-Icons `ti-*`), **SSS** (yardim_makaleleri: Anlegen mit Slug aus TR, Düzenle je Sprache
  in Reitern, leere Sprache → Zeile aus + geleert, ▲▼, Aç/Kapat). Jede Änderung `admin_log` (`icerik.*`).
- Website: neu `components/kb/DuyuruBandi.tsx` (oben auf der Startseite, Farbe je Tür, Etikett „Örnek“, ✕ merkt sich id+Stand
  in `localStorage kb_duyuru_kapali`), `lib/icerik.ts` (ein Abruf, `metin()` aktive Sprache → TR), Laufband in `Anasayfa.tsx`
  und `NasilCalisirAkis.tsx` aus der DB mit festem Rückfall; Bildirim-Icon `duyuru`; neue Texte `i18n/<dil>/icerik.ts`.
- Test: Harness mit echtem Routen-Code in einer Transaktion mit ROLLBACK (50/50, Reste 0, inkl. Toplu nur an Testkonten,
  İYS-Filter, YZ-Übersetzung). Website im eingebauten Browser (DE-Band, ✕, keine Konsolenfehler). Örnek-Duyuru nur für die
  Screenshots kurz per SQL an und wieder aus. Screenshots `uebergabe/25-p10-*.png` (Admin ohne Login, Banner ÖRNEK OTURUM).
- Offen: Klicktest mit echtem Admin-Login; echte Duyuru-Inhalte (Burak); Push/Mail für Duyurular bewusst nicht gebaut;
  Toplu > 5000 Empfänger nicht unterstützt (Schleife im Admin-Prozess); bei 3/5/6 Schritten bricht das 4er-Raster um (behoben in v1.96.0).

### 2026-12-08 — Kupon-System (v1.96.0, v1.96.1)
Audit-Paket Kupon (`uebergabe/24-audit-kupon-cankartim.md` + Nachtrag Belegrabatt, GO Burak). Releases `7c911c1` (v1.96.0) und
`877ce30` (v1.96.1, RTL-Betrag + Testkupons ausblenden), beide mit Co-Authored-By, per Bundle nach GitHub. Freeze
`/opt/_archiv/kapbeni-freeze-20261208-004811` vor der Migration. Bericht `uebergabe/25-kupon-ergebnis.md`.
- **Rechnung:** Preise sind netto + 20 % KDV, der Kupon ist ein **Belegrabatt auf die Netto-Summe**. Positionen bleiben beim vollen
  Listenpreis; Kopf `indirim_netto`, `matrah = Σ netto − indirim_netto`, `kdv = matrah × 20 %` (gerundet), `toplam = matrah + kdv`
  = iyzico-Betrag (`lib/kdv.js` `kopfAusZeilen`). Beispiel 49/149/349 netto, 10 %: 54,70 / 492,30 / 98,46 / 590,76.
  Festbetrag, Höchstrabatt und Mindestbetrag sind netto; nach Rabatt bleibt mindestens 1,00 TL netto.
- Migration `api/migrations/20261221_01_kupon.sql`: `paket_kuponlari` erweitert (aciklama, baslangic, `gecerlilik_bitis`
  timestamptz in İstanbul-Zeit, max_indirim, min_tutar, kisi_basi_limit, `kapsam` super|super_kurumsal|paket, `urun_kodlari`
  = super_fiyatlar.kod bzw. `paket_<id>`, test_verisi, CHECKs, eindeutig `upper(kod)`), neu `kupon_kullanimlari`
  (rezerve → kullanildi | iptal | iade, je Bestellung eine Zeile, CASCADE mit der Bestellung) und `kupon_denemeleri`
  (Rate-Limit); GRANTs inkl. Sequenzen.
- Neu `api/src/lib/kupon.js`: Prüfung (kod_gerekli, gecersiz = unbekannt **und** inaktiv, henuz_baslamadi, suresi_doldu,
  uygulanamaz, limit_doldu, kisi_limiti, min_tutar), Fehler als `kupon_hata` (Text in 7 Sprachen im Frontend). Reservierung in der
  Bestell-Transaktion mit `FOR UPDATE` (kein Wettlauf), Limits zählen bezahlt + gültig reserviert; Zahlung → kullanildi
  (`odendiIsaretle`), Fehlschlag/Ablauf → iptal, İade → iade (Nutzung zurück, `lib/iade.js`). Rate-Limit: 10 Prüfungen/min je
  Konto/IP, 5 falsche Codes in 15 min → 429 `cok_deneme`. Alte Route `/abonelik/kupon-kontrol` → 410 (verriet Werte ohne Limit).
- Kassen: Süper (einzeln, Kurumsal, Sammelkasse) und Paketler nehmen `kupon_kodu` (Vorschau + Bestellung, Server rechnet immer
  selbst); Kredi-Pakete nehmen keinen Kupon. KolayBi: Zeilen zum vollen Netto-Preis (Sammelkasse je İlan aus
  `siparis_kalemleri`), Rabatt als `subtotal_discount_amount`; Probe Σ Zeilen − Rabatt = Matrah, sonst keine Rechnung.
  Beleg-HTML und Admin-Bestelldetail zeigen Liste netto / Kupon-İskonto / Matrah / KDV / Toplam.
- Website: `components/KuponAlani.tsx` (Feld + Uygula, grüner Kasten mit ×), `lib/kupon.ts`, Texte `i18n/<dil>/kupon.ts`
  (7 Sprachen, AR mit isoliertem Betrag), eingebaut in SuperKasse (nicht in der App-Kasse) und PackagesModal (alte Kuponliste
  entfernt), OdemeSonucModal zeigt den Rabatt. `request()` hängt Fehlerkörper (`.daten`) und Status an.
- Admin `admin/kupon.js` (ersetzt den alten Block in `server.js`): Liste mit Kennzahlen und Auswertung je Kupon (nur bezahlte,
  nicht erstattete Bestellungen: Kullanım, Müşteri, Ciro, İndirim; offene Reservierungen, İade), Anlegen/Bearbeiten mit
  Serverprüfung (Dublette 400, Prozent ≤ 100, Produkte nur aus dem Katalog, Code nach erster Nutzung fest), Aktif-Schalter,
  **kein Löschen**; `admin_log` `kupon.*`. Seite Muhasebe › Kuponlar neu (TEST-Abzeichen, pasive Testkupons ausgeblendet).
- „Nasıl çalışır?“: Desktop-Spalten nach Schrittzahl (1–5 eine Reihe, 6 → 3×2), Handy 2 Spalten, einzelner letzter Schritt
  volle Breite (`--kb-flow-n` in `NasilCalisirAkis.tsx`, `kb.css`).
- Tests `api/tests/zzzzzz_kupon.test.js` (7: Rechnung, Prüfungen, API-Vorschau, Rate-Limit, Reservierung/Zahlung/İade mit
  KolayBi-/iyzico-Mock, Wettlauf Limit 1, Admin) grün; `zzzzz_odeme` 8, `zzzzzz_muhasebe` 5, `zzzzzz_giris_baglantisi` 4,
  `kdv_birim` 3 grün. Testkupons `TESTKUPON…` bleiben deaktiviert stehen (kein Löschen).
- Browser (eingebaut, Zeynep 74 per Login-Link): Fehlercode, TEST10 −25,40 netto → 274,32 statt 304,80, iyzico-Sandbox zeigt
  274,32 (keine Karte eingegeben), AR/RTL. Bestellung KB-000077 danach als fehlgeschlagen markiert (Reservierung iptal),
  TEST10 deaktiviert. Admin-Fotos über headless Chromium mit Test-Admin-Sitzung (ohne Passwort), danach Test-Admins aus.

### 2026-12-08 — P4-Nebenbefunde: favoriler-Whitelist, tote requireAdmin-Routen (v1.96.3)
Nachtrag zu P4 (v1.86.0/v1.86.1, Bericht `uebergabe/24-P4-ergebnis.md`: Feld-Whitelist `lib/oeffentlich.js`, alle
`/api/admin/*` → 410). Bericht dieses Schritts: `uebergabe/25-nebenbefunde-ergebnis.md`.
- `GET /api/favoriler`: vorher `i.*` (alle Spalten fremder İlanlar, u. a. `ai_*`, `sikayet_sayisi`, `gizli_*`, `admin_kontrol_*`,
  `alici_id`, `parked`). Jetzt `oeffentlichListe()` (gleiche Whitelist wie die öffentliche Liste) plus `kategori_slug`.
  Probe an Örnek-İlan 82: 83 → 37 Felder, keine internen Felder. Alles, was `ilanZuListing` (SPA = App 0.7.0) liest, bleibt.
  Weiter kein Sichtbarkeitsfilter: eigene Favoriten bleiben in der Liste wie bisher.
- `requireAdmin` aus den Kunden-Routen entfernt (prüfte nur `users.rol='admin'`, ohne `admin_roller`/`admin_log`; kein Aufrufer
  in SPA, App, Admin oder Tests), jetzt **410**: `GET /api/abonelik/admin`, `GET /api/destek/ticket/admin`,
  `PATCH /api/destek/ticket/:id`, `GET /api/destek/oneri/admin`, `GET /api/sikayet/admin`, `PATCH /api/sikayet/:id`
  (letzteres war ohnehin kaputt: Regex `/^d+$/` lehnte jede Id ab). Ersatz im Admin :3002 (Abonelikler, Destek Talepleri,
  Öneriler, Şikayetler/ilan-sikayet). `requireAdmin` bleibt nur noch in `middleware/auth.js` (exportiert, unbenutzt).
  Kundenrouten unverändert: `/abonelik/paketler|benim|kupon-kontrol`, `/destek/ticket`, `/ticket/benim`, `/tickets/:id(/mesaj)`,
  `/destek/oneri`, `POST /sikayet`, `/sikayet/benim`.
- Auffällig (nicht geändert): Eine Login-Link-Sitzung (`kapsam: super_kasse`) bekommt auf `/favoriler`, `/bildirimler/ozet`,
  `/kimlik/app/durum` 403; die Favoriler-Seite zeigt dann „Favoriler yüklenemedi.“ statt eines Login-Hinweises.
- Push vom Server scheitert weiter (Host key) → GitHub per Bundle vom PC.

### 2026-12-08 — NetGSM SMS-OTP Stufe 2: Şifremi unuttum per SMS, Telefon vor der Kimlik (v1.97.0)
GO Burak nach erfolgreicher Test-SMS (Stufe 1, v1.91.0). Bericht `uebergabe/25-netgsm-stufe2.md`.
- Migration `20261222_01_telefon_sms_dogrulama.sql` (Freeze `kapbeni-freeze-20261208-074156`): `users.telefon_dogrulanan`
  (bestätigte E.164-Nummer) + `telefon_dogrulama_zamani`, Index `sms_otp_durum_idx`. **Bestätigt = `telefon_dogrulanan = phone`
  und Zeitstempel** – jede Nummernänderung entwertet automatisch; alte `phone_verified`/`telefon_dogrulandi` (Festcode 123456)
  zählen nicht. Helfer `routes/gsm.js` → `smsDogrulandi(u)`.
- `routes/gsm.js` neu: echter Code über `lib/sms/otp.js` (amac `telefon_dogrulama`, userId-gebunden), Festcode 123456 weg.
  `/api/dogrulama/gsm/*` (schrieb den Code ins Log) → 410. Ayarlar/Profil setzen bei Nummernwechsel auch `telefon_dogrulandi=false`.
- `kimlikApp.js POST /kod`: ohne SMS-bestätigte Nummer **409 `kod:'TELEFON_DOGRULAMA'`**; `/durum` liefert `telefon_dogrulandi`.
  Frontend: `lib/telefonDogrula.ts` (Ereignis → App.tsx öffnet `GSMModal kimlik`), `lib/kimlikAkis.kimlikKodAl()` versucht nach
  Bestätigung erneut (alle drei Einstiege: KimlikMobil, Kimlik-Knopf App.tsx, SellModal). KimlikMobil zeigt Zeile „Cep telefonu
  doğrulaması“. Nur Bestätigung der Nummer – keine weitere Verkäuferprüfung.
- `auth.js`: `/sifre-unuttum` nimmt E-Mail **oder** Handynummer; Konto mit TR-Mobil → SMS-Code (amac `sifre_sifirlama`), sonst
  Mail-Link; `kanal:'eposta'` erzwingt Mail. Antwort hängt nur von der Eingabe ab (Versand nach der Antwort). Neu
  `POST /sifre-kod-dogrula` → Reset-Token 10 min → bestehendes `/sifre-yenile`. Fehlertext immer gleich. `/ben`: `telefon_sms_dogrulandi`.
- `otp.js`: Sprache aus `X-Kb-Dil`, Missbrauchssperre (3 gesperrte Codes/24 h je Nummer → 24 h kein Code, `KILIT`), gescheiterter
  Versand (z. B. LIMIT) lässt den vorigen gültigen Code offen. SMS-Text „…Kodu kimseyle paylasmayin.“ (87 Zeichen).
- UI `components/kb/OtpGiris.tsx` (+ CSS `.kb-otp*` am Ende von kb.css): 6 Felder (`autocomplete="one-time-code"`, Einfügen,
  Auto-Weiter, Auto-Prüfen), Countdown-Kreis 3:00, maskierte Nummer (`dir=ltr`), „Tekrar Gönder“ erst nach Ablauf. In AuthModal
  (Şifremi unuttum) und `modals/GSMModal.tsx`. Texte `i18n/<dil>/otp.ts` (6 Sprachen, 57 Schlüssel inkl. API-Meldungen).
- `scripts/netgsm-test-sms.js`: `--kontrol` an jeder Position → nie SMS; unbekannte Optionen → Abbruch.
- Tests: `/root/kp-otp-test.js` (außerhalb Repo, `NODE_PATH=/opt/kapbeni/api/node_modules`), fängt `fetch` zu NetGSM ab (keine
  SMS), 30 Prüfungen grün, räumt Konten/Zeilen ab. Eine echte OTP-SMS an Buraks Nummer (Code 00). Browser: Turnstile ist live –
  OTP-Maske für Screenshots mit Fetch-Stub im Tab.

### 2026-12-08 — OTP-Autoerkennung: SMS Retriever, User Consent, WebOTP (v1.98.0, App 0.7.1)
Auftrag Burak (App 0.7.1 mit automatischer Code-Übernahme). Bericht `uebergabe/25-app071-ergebnis.md`. Keine Migration.
- **SMS-Text** (`lib/sms/otp.js` `smsMetni`): Grundtext unverändert (enthält „kod“/„code“ → iOS-Vorschlag) + **letzte Zeile
  `@kapbeni.com #123456 DHhGDVkw55o`** = WebOTP-Muster + 11-stelliger App-Hash (SMS Retriever). TR 120 Zeichen, DE 132, alle ≤155,
  ASCII. Längenbremse: überzählige Hashes, dann WebOTP-Zeile fallen weg. NetGSM-Fehler 20 mit Zeilenumbruch → einmal einzeilig.
- **Ursache „WebOTP geht nicht“ (Stufe 2):** unser eigenes `netgsm.transliterate()` ersetzte jeden Zeilenumbruch durch ein
  Leerzeichen. Jetzt Option `satirlar` (LF bleibt, nur für OTP). Die Android-WebView der App kann kein WebOTP → dort natives Plugin.
- **Konfiguration** Admin › Entegrasyonlar › NetGSM (`lib/entegrasyon.js`, keine Geheimnisse): `otpOtomatik` evet/hayir,
  `appHashTest` (Standard `DHhGDVkw55o` = Test-Keystore, Zertifikat-SHA-256 05cfdb25…), `appHashPlay` (leer, nach Play App Signing
  eintragen), `webotpAlan` (Standard `kapbeni.com`; www leitet per 301 um). Mehrere Hashes je Feld mit Leerzeichen.
- **SPA:** `lib/smsOtomatik.ts` – App: Plugin `KapBeniSms` (nur wenn vorhanden, App ≤0.7.0 unverändert), Browser: WebOTP
  `navigator.credentials.get({otp})` mit AbortController. `OtpGiris` übernimmt den Code und prüft automatisch;
  `gsmApi.gonder` und Şifremi unuttum starten das Lauschen schon vor dem Versand. Keine neuen Oberflächentexte.
- **App 0.7.1:** `mobil/…/KapBeniSmsPlugin.kt` (SMS Retriever + Rückfall SMS User Consent „İzin ver“, `play-services-auth-api-phone`
  18.2.0), **kein READ_SMS/RECEIVE_SMS** (aapt geprüft). Nur der 6-stellige Code geht an JS. Push: NetGSM sendet nur SMS, kein Push gebaut.
- Tests: `/root/kp-otp071-zusatz.js` (Fetch-Stub, keine SMS: 7 Sprachen, Varianten, Fehler-20-Rückfall, Code der Zeile gültig,
  räumt Testnummer ab) und `/root/kp-otp071-test.js` (= Stufe-2-Test, ASCII-Prüfung lässt LF zu) – beide grün.

### 2026-12-09 — Fix 6: Favorilerime benzer Süper İlanlar (v1.110.0, App 0.13.0)
Bericht `uebergabe/27-fix6-ergebnis.md`. `lib/benzerSuper.js` (Cron :37, Tabellen `bildirim_izin_log`, `benzer_super_gonderim`, `users.push_benzer_super`), Push-Typ `oneri` mit Bild, Schalter „Öneriler“ in BildirimAyarlari, Hinweis Paketler/SuperKasse, Admin-Karte in Push tanılama, Assistent `.wt` + RTL-Combobox.

### 2026-12-09/10 — Fix 7: FCM live, Glocke mit Produktbild (v1.111.0, App 0.14.0)
Bericht `uebergabe/27-fix7-ergebnis.md`. FCM live (kapbeni-57054), `google-services.json` in kapbeni-app; `GET /bildirimler` liefert für benzer_super/oneri `resim` (_sm) und `ilan_kapali` (oeffentlichSql über kaynak_id); Glocke mit Vorschaubild, Icon ti-sparkles, Hinweis bei nicht öffentlichem İlan (i18n fix7.ts); Test `zzzzzzzzzzzz_fix7`.

### 2026-12-10 — Fix 8a: E2E-Befunde E1–E12, Korrekturen K1–K4, K6, K7, K9 (v1.112.0, App 0.15.0)
Bericht `uebergabe/27-fix8a-ergebnis.md`. Migration `api/migrations/20261210_fix8a.sql` (`ilanlar.video_gizli_at`, Tabelle `video_silme_log`).
- **E1 FCM-Token:** Ursache serverseitig bei Google (Projekt kapbeni-57054 erst am 09.12. angelegt, FCM-Registrierung lieferte bis ca. 02:45 TSİ `ERR_SERVICE_NOT_AVAILABLE`, danach `SUCCESSFUL`, ohne Codeänderung). App: `lib/push.ts` merkt `registrationError`, meldet ihn an `POST /bildirimler/push-kayit-hatasi` (push_log `kayit_hatasi`, 1×/10 min) und versucht erneut (30 s/2 min/10 min, beim Zurückkehren in die App). E3: eigene Meldung „Bu telefon … henüz kaydedilemedi“ (i18n fix8a_push.ts).
- **K6 Video nur Süper:** `lib/videoSuper.js`; Sichtbarkeit aus `boost_type='super' AND boost_bitis>now()` (ausblenden, nicht löschen), Upload ohne Süper 403 `video_super_gerekli`, Cron `video_super` 04:40 löscht nach 90 Tagen ohne Süper (`video_silme_log`), Schalter `medya_ayarlari.video_yalniz_super` (Standard an). Eigentümerfelder `super_aktif`, `video_yukleme_izni`, `video_gizli`, `video_silinme_tarihi`. Grenze: `/uploads/*.mp4` liefert nginx weiter direkt aus.
- **E2:** einheitlich `ilanlar.ilan_no` (Süper-Produktname, Sammelkasse, Mesajlar, Geri bildirim, Admin); alte Bestellungen/Rechnungen unverändert. **E4:** Siparişlerim-Produktname in UI-Sprache (`urun`-Struktur aus `kundeGorunum`, SPA `lib/urunAdi.ts`), Kategorienamen übersetzt (`tkYol` in `lib/dil.ts`). **E5:** Tageshöchstzahl aus `benzer_super_gunluk_max`.
- **E12 Admin › Push tanılama:** Hinweis cihaz_yok/kayit_hatasi (7 Tage), Kanalgruppen, admin_log Login `oturum/giris`, Knopf „Deneme bildirimi gönder“ (`POST /admin/api/uygulama/push/deneme`, Recht uygulama/duzenle, 1×/15 s, adminLog).
- **UI:** E6 „Adreslerim“ (İletişim/Fatura adresi, Hinweis „Kap Beni teslimat yapmaz“, Löschen mit OnayModal), E7 „Daha fazla“-Pille im Assistenten, E8 Teklif-Hinweis je Status, E9 AR-Bidi (Bildzähler, maskierte Namen), Hero-Text am Handy, E10 İlan-ver-Klick während Sitzung lädt, E11 Abmelden → Startseite. K1 Zuschnitt „Orijinal“ als Standard (FotoKirp), K2 „YZ“ statt „KI“ + Sprachprüfung der Übersetzungen, K3 İl/İlçe vorbelegt (`GET /api/ilanlar/son-konum`: letzte eigene Anzeige, sonst Profil), K4 Kamera/Galerie bei jedem Foto, K7 Schritt „Yayınla“ ohne Kimlik-Karte bei geprüfter Kimlik, K9 Süper-Vorteile (`SuperVorteile.tsx`, Hintergrund „yakında“).
- Tests `zzzzzzzzzzzzz_fix8a_{ilanver,push,server,ui}`.

### App-Versionen (Android, Repo `CNKRTM/kapbeni-app`)
Einzige Versionsquelle `mobil/version.properties` (build.gradle liest sie). Release mit `werkzeuge/app-release.sh patch|minor|major|X.Y.Z "Text"`
(zählt versionName + versionCode, CHANGELOG, Commit „App x.y.z (vc n): …“, Tag `app-vX.Y.Z`, Push vom PC), Bau mit `werkzeuge/app-bau.sh`.
APK unter `/opt/kapbeni-indir/KapBeni-x-test.apk`, Symlink `KapBeni-test.apk`; danach Admin › Uygulama › Sürüm Yönetimi (Version, Code, URL, SHA-256, „Yeni neler var“ in 7 Sprachen).
- **0.5.0 (vc 22)**, 07.12.2026, Web v1.80.1 (6d34bd4, `app-v0.5.0`): Push-Plugin (`GuvenliPushPlugin`, kein Absturz ohne `google-services.json`) + 7 Kanäle mit Ton `kb_msg`, `KapBeniCihaz` (Geräteinfo, Hersteller-Einstellungen), `KapBeniGuncelle` (nur Kanal test, SHA-256-Prüfung), native Absturzmeldungen, NFC-Ruhezeit 2 s mit Auto-Wiederholung, Pfeil zur Einwilligung im Gesichtsschritt, weiße Navigationsleiste.
- **0.5.1 (vc 23)**, 07.12.2026, Web v1.81.0 (`app-v0.5.1`): YZ-Kategoriezuordnung über den Server, Cloud-Stufe vorbereitet (aus). SHA-256 `c4e81517…5463`.
- **0.5.2 (vc 24)**, 07.12.2026, Web v1.82.0 (a265ea4, `app-v0.5.2`): Korrekturen E2E-Runde 1 (Vollbild-Chat mit Tastatur, Tippfläche über der unteren Leiste, Kimlik-Knopf/-Einladung, Kurzbeschriftungen). SHA-256 `375c4c59…e9cf`.
- **0.5.3 (vc 25)**, 07.12.2026, Web v1.82.1 (`app-v0.5.3`): G1 Hinweis „Daha fazla“ verdeckt „Giriş yap“ nicht mehr, G2 Android-Zurück nach Sprachwechsel. SHA-256 `5b6427e1…dcde`, https://kapbeni.com/indir/KapBeni-0.5.3-test.apk, Sürüm Yönetimi android/test = 0.5.3 (25), per `adb install -r` auf `innrdmf6e6f6fmfy`.
- **0.5.4 (vc 26)**, 07.12.2026, Web v1.82.2 (`app-v0.5.4`): Kimlik-Ergebnis „hatali“ → Knopf „Tekrar dene“ (neuer Versuch ab Adım 1 im selben Oturum/Nonce, Chip-/Gesichts-/MRZ-Daten vorher gelöscht; App zählt Fehlversuche und Zeit, ab 5 bzw. 15 Min Hinweis „Kimliğimi doğrula ile baştan başla“) + „Verileri sil ve kapat“; Netzfehler-„Tekrar dene“ nur noch bei Netz-/Serverfehler. Neue Texte über `kimlik/Dil.kt` in 7 Sprachen. SHA-256 `38376e26…72a8b`, https://kapbeni.com/indir/KapBeni-0.5.4-test.apk, Sürüm Yönetimi android/test = 0.5.4 (26), per `adb install -r` auf `innrdmf6e6f6fmfy`.
- **0.6.0 (vc 27)**, 07.12.2026, Web v1.83.0 (c5e6c96, `app-v0.6.0`, App-Commit 0459bdf): nur SPA neu gebündelt, kein nativer Code geändert – Süper İlan („★ Süper yap“ im Verkaufsfenster), YZ-Fixes Y2–Y5 (Fotoübergabe-Wächter, YZ-Galerie ohne Mehrfachauswahl, `image/*`, Hinweiskasten mit Kategorie/Güven/Başlık), automatische Moderation (Küfür/Yasaklı ürün → 422). SHA-256 `5edd7bef…7016`, https://kapbeni.com/indir/KapBeni-0.6.0-test.apk (Symlink `KapBeni-test.apk`), Sürüm Yönetimi android/test = 0.6.0 (27) mit „Yeni neler var“ in 7 Sprachen, per `adb install -r` auf `innrdmf6e6f6fmfy` (startet, angemeldet, Startseite ok).
- **0.6.1 (vc 28)**, 07.12.2026, Web v1.83.1 (52c7ed6, `app-v0.6.1`): YZ F1 (Başlık/Açıklama bei jeder erkannten Kategorie). SHA-256 `ca14070f…9a14`.
- **0.6.2 (vc 29)**, 07.12.2026, Web v1.83.2 (acd28ee, `app-v0.6.2`): YZ F2 (Açıklama auch ohne Kategorie). SHA-256 `da923857…0bb4`, Symlink `KapBeni-test.apk` → 0.6.2, Sürüm Yönetimi android/test = 0.6.2 (29) mit „Yeni neler var“ in 7 Sprachen, auf dem Testhandy installiert.
- **0.6.3 (vc 30)**, 07.12.2026, Web v1.83.6 (0f85d15, `app-v0.6.3`, App-Commit 387efe0): nur SPA neu gebündelt – Süper-Kasse İl/İlçe als Auswahlfelder. SHA-256 `fd935bdf…91d4`, https://kapbeni.com/indir/KapBeni-0.6.3-test.apk, Symlink `KapBeni-test.apk` → 0.6.3, Sürüm Yönetimi android/test = 0.6.3 (30) mit „Yeni neler var“ in 7 Sprachen. Nicht installiert (Handy nicht angeschlossen).
- **0.6.4 (vc 31)**, 07.12.2026, Web v1.84.2 (2c6e904, `app-v0.6.4`, App-Commit 0f6d7e0): nur SPA neu gebündelt – kein Süper-Angebot und keine Web-Kaufhinweise in der App (Google Play). SHA-256 `c4459361…ca924`, https://kapbeni.com/indir/KapBeni-0.6.4-test.apk, Symlink `KapBeni-test.apk` → 0.6.4, Sürüm Yönetimi android/test = 0.6.4 (31) mit „Yeni neler var“ in 7 Sprachen. Nicht installiert (Handy nicht angeschlossen).
- **0.7.0 (vc 32)**, 08.12.2026, Web v1.96.2 (911d858, `app-v0.7.0`): SPA neu gebündelt (Stand v1.85–v1.96: Sammelkasse/Login-Link, P1–P10, Kupon) + neu: Erfolgsseite nach dem Einstellen (`SellModal`, nur aktive İlan, nicht beim Bearbeiten) fragt in der Direkt-APK „Süper İlan'a çevirmek ister misiniz?“ (`SuperMailSor` → `POST /api/super/baglanti-iste`, Mail mit Login-Link 30 min; Play-Bau `KAPBENI_PLAY=1` blendet aus). Kein nativer Code geändert, gleiche Signatur wie 0.6.4. SHA-256 `782eec7d…e5637`, https://kapbeni.com/indir/KapBeni-0.7.0-test.apk, Symlink `KapBeni-test.apk` → 0.7.0, Sürüm Yönetimi android/test = 0.7.0 (32) mit „Yeni neler var“ in 7 Sprachen (per SQL). Nicht installiert (kein Gerät an adb). Bericht `uebergabe/25-apk-ergebnis.md`.
- **0.7.1 (vc 33)**, 08.12.2026, Web v1.98.0 (3f4554a, `app-v0.7.1`): SPA v1.98.0 (neue OtpGiris-Maske im Kimlik-Ablauf und bei Şifremi unuttum, keine 409-Sackgasse mehr) + natives Plugin `KapBeniSms` (SMS Retriever, Rückfall User Consent, ohne SMS-Berechtigung). App-Hash Test-Keystore `DHhGDVkw55o`. Gleiche Signatur. SHA-256 `e23a5582…9388f`, https://kapbeni.com/indir/KapBeni-0.7.1-test.apk, Symlink `KapBeni-test.apk` → 0.7.1, Sürüm Yönetimi android/test = 0.7.1 (33) mit „Yeni neler var“ in 7 Sprachen (per SQL, Admin-Login scheitert an Turnstile live). Per `adb install -r` auf `innrdmf6e6f6fmfy` installiert (vorher 0.6.2); Handy war gesperrt → keine Screenshots, keine echte SMS. Bericht `uebergabe/25-app071-ergebnis.md`.

## 4. Offene Punkte / Backlog

Stand v1.56.0 (03.12.2026). Zusammengeführt aus dem alten Backlog, `08-notizen.md` und den 09-Berichten. Erledigtes
gestrichen (Verweis auf die Version), Doppeltes zusammengefasst. Entscheidungen, die nur Burak treffen kann, stehen
gebündelt in `side-session-notes/local_09e2c19c…/09-offene-entscheidungen.md`.

**Offen Test (Stand v1.82.1 / App 0.5.3, 07.12.2026)**
- Angemeldete Gerätefälle aus E2E-Runde 2 (F2-Sicht, F3, F5, F6, F10, F11, F14, F15, F16-Chat, F17, F19, F20, F22, F23, F24-Kachel, F26, Marke aus Foto): Burak meldet ein Testkonto in der App an, dann prüft der Agent.
- OTP-Autoerkennung App 0.7.1 (v1.98.0) am Gerät: Handy entsperrt + Testkonto angemeldet → eine echte OTP-SMS (GSM-Fenster), prüfen, ob der Code ohne Tippen übernommen wird (Retriever) bzw. „İzin ver“ erscheint. NetGSM-Annahme des Zeilenumbruchs bisher nur im Code abgesichert (Fehler 20 → einzeilig). Play-Hash nach Play App Signing in `appHashPlay` eintragen.
- YZ-50-Bilder-Test (P18) braucht dieselbe Anmeldung (Bilder liegen auf dem Handy); Web-Fälle mit Anmeldung brauchen einen Weg ohne Turnstile.
- Zweites Handy (Redmi Note 14 Pro): App über https://kapbeni.com/indir/KapBeni-test.apk installieren; Dreiertest mit zwei Handys.

**Offen nur Burak (Stand v1.82.1 / App 0.5.3, 07.12.2026; vorher v1.81.0 / App 0.5.1)**
- F18: Müşteri No in der Satıcı-Box weiter öffentlich (seit v1.11) – ändern?
- FCM: Firebase-Projekt, `google-services.json` nach `mobil/android/app/` (dann `app-release.sh patch` + Neubau) und FCM-Dienstkonto in Admin › Entegrasyonlar; vorher kein echter Push-Test.
- Ton `kb_msg.mp3` (= `cn_msg.mp3` aus CompendusNot): Herkunft/Lizenz bestätigen oder eigenen Ton, dann Kanal-ID `_v2`.
- `BANKA_ENCRYPTION_KEY` in `/etc/kapbeni.env` setzen (`openssl rand -hex 32`); IBANs mit Rückfallschlüssel müssen danach neu gespeichert werden (heute keine).
- YZ-Cloud-Stufe an/aus: Kosten (Opus je Foto, Limit 5/Tag, 500/Monat), KVKK-Text/VERBİS, Übermittlung USA, ggf. Anwalt.
- 7 neue Ebene-1-Bereiche aus `uebergabe/19-taxonomie-notiz.md` live anlegen? (heute nur „ana_oneri“-Vorschläge).
- Doppelte Kategorie „Kiralık Araçlar“ (21) / „Araç Kiralama“ (510) zusammenlegen. Admin kann seit v1.94.0 „İlanları taşı“ + „Gizle“ (Kategorie-CRUD P9 erledigt), Entscheidung Burak.
- Rechtstexte durch TR-Anwalt (inkl. T.C.-Erwähnungen in Üyelik/Gizlilik/Kurumsal/İlan verme kuralları, KVKK v2.2).
- Store-Konten (Play/App Store); Store-Build mit `-Pkanal=store`, `REQUEST_INSTALL_PACKAGES`/Akku-Berechtigung entfernen.
- Kimlik-/NFC-Test mit echter Karte (Countdown, Wiederauflegen) und App-Installation auf dem Redmi Note 14 Pro (HyperOS-USB-Dialog).

**Erledigt seit v1.40.3 (zur Orientierung, nicht mehr verfolgen)**
- ~~hero_slider regelwidrig / ohne Bundle~~ (C3 Vitrin, KbHero) · ~~`/boosted` leer~~ (B/D3) · ~~Fachfilter nur im
  Browser, Limit 48~~ (B) · ~~Sabit fiyat vs. teklife_acik~~ (A) · ~~Kiralama-Preis/Takvim, Kiralık Araçlar umleiten~~
  (A, Burak: entfällt) · ~~Admin-UI ohne `kategoriler.yeni`~~ (C3) · ~~Teslim şekli/Lieferart, `pazarlik`/`kargo_*` in der
  Maske~~ (A) · ~~`yeniden` ungenutzt, kein Yayından kaldır~~ (E) · ~~Login/Kayıt/İlan nie echt getestet~~ (E2E1) ·
  ~~Şifremi unuttum, Şifre değiştir~~ (v1.55.0, Mailkanal fehlt) · ~~token_version ungeprüft~~ (v1.55.0) · ~~Meili nur
  ganze Wörter~~ (B, E-Fix `praefixErsatz`) · ~~Rechtebaum Admin-Rollen~~ (C1) · ~~Treuhand `islemler`, `kycApi`, Fake-OTP~~
  (410/entfernt, C1/D) · ~~API-Meldung „incelemeye alındı“~~ (C2 „İlanınız yayında!“) · ~~Mock-Daten/`mockData.ts`,
  `categories.ts`, App-State `chats`~~ (Stufe 1) · ~~Bewertung ohne UI, Satıldı ohne Käufer, kein Melden/Blockieren im
  Chat~~ (G) · ~~`users.phone` NOT NULL~~ (Stufe 2) · ~~Sicherheitslecks `/ayarlar`, XSS Yayın Yönetimi, Muhasebe liest
  Chats, Sperrgrund vor Passwort, SQL-Texte in 500ern~~ (C1, G, E2E2).

**Recht / Inhalte (vor Prod)**
- Alle Rechtstexte sind **Entwurf** („Taslak“-Kasten): TR-Anwalt (KVKK, 6563, 6502) prüft, inkl. neuer Abschnitte zu
  Bewertungen, Künye, Risiko-Markierungen, Foto-Hashes, Kurumsal-Fristen. Tokens „(eklenecek)“ füllen (VERBİS,
  KVKK-/Hak-ihlali-E-Mail, Zahlungsinstitut, Hosting, E-Mail-/SMS-/Standortdienst, Speicherfristen T.C./Mesaj,
  Teilnutzung, Kurumsal-İade-Frist, Gerichtsstand); Firmendaten in SIRKET (VKN, Vergi Dairesi, MERSİS, KEP, Ticaret
  sicil, Oda, ETBİS) und `YURURLUK_TARIHI`; Künye-Hosting-Angaben.
- Zustimmungen (Sözleşme, Cookie, KVKK, Açık rıza) werden nicht serverseitig versioniert gespeichert; keine eigenen
  Açık-rıza-Kästchen bei der Kayıt. Cayma-Verzicht-Kästchen beim Paketkauf fehlt (Kauf „Yakında“).
  `/abonelik/satin-al` legt Abos ohne Zahlung an (UI ruft es nicht auf). Turnstile/Cloudflare als Auslandsdienst prüfen.
- Seed-Fotos (`api/scripts/seed-fotos/`, Wikimedia Commons) ohne Urheber/Lizenz je Foto → `HERKUNFT.md` ergänzen oder
  ersetzen; einige zeigen Markenlogos (JBL, DeWalt, Rombat, FedEx).
- Vor Prod Örnek-İlanlar (`ornek-ilanlar.js --sil`) und Örnek-Slides (`seed-vitrin-ornek.js --sil`) entfernen.
  Örnek-Duyuru (`duyurular.ornek`, v1.95.0) ist aus; vor Prod ausgeschaltet lassen oder durch echte Duyuru ersetzen.
  Duyuru-Bildirim (P10) schickt nur Bildirim im Konto; Push/Mail für Duyurular und Toplu > 5000 bei Bedarf nachbauen.
  Örnek-İlanlar laufen nach normaler Frist aus (neu: `node api/scripts/ornek-ilanlar.js /tmp/kp-ornek`).
  Örnek-Slide-Fotos nur 900 px (weich), Vitrin-Slide 12 enthält „uygun fiyat“.

**T.C. / Identität**
- Kein Behördenabgleich: KPSPublic abgeschaltet, `TC_DOGRULAMA_MODU=algoritma` (Prüfziffer + HMAC, Status `bekliyor`).
  Ziel: KYC-Anbieter mit NFC und/oder KPS-Antrag (feste IP prüfen); `kps`/`kyc` sind Stubs. Danach Detail-SQL/Rozet
  auf `dogrulandi`, Positivtest nur mit Buraks eigenen Daten. İlan ver heute ab `bekliyor` erlaubt.
- Altkonten ohne T.C. (auch id=1) tragen sie in Schritt 5 der Maske nach. `testTc()` der Tests anpassen, sobald ein echter
  Abgleich kommt. `kapbeni-kyc` (pm2) läuft weiter, wird nicht mehr aufgerufen; KYC-Reiter im SPA-AdminPanel (Altbestand).

**Funktional**
- Kein Mailkanal (SMTP/Resend): Reset-Links nur im pm2-Log, keine E-Mail-/SMS-Benachrichtigungen. Turnstile im Testmodus
  (roter Kasten „Sadece test için“). **Burak trägt in Admin → Entegrasyonlar ein** (Schlüssel nie in Dateien/Chat):
  SMTP oder Resend, Turnstile Site-/Secret-Key + Modus live, iyzico Sandbox, NetGSM, R2, GeoLite2-ASN (MaxMind);
  Google-Login (Admin + Kunde) erst nach Prod-Start (Telefonabfrage nach erstem Login vorher klären).
- SMS-OTP (v1.97.0): NetGSM-Antwort liefert beim OTP-Versand keine `jobid` (Spalte bleibt leer, Antwortfeld prüfen);
  Başlık noch `COMPENDSBIL` (KapBeni nach Marken-Nachweis); WebOTP-Zeile `@kapbeni.com #code` geht nicht (Zeilenumbrüche werden
  entfernt, WebView ohne WebOTP) – Autofill nur über `one-time-code`/Tastatur. Şifremi unuttum per E-Mail-Eingabe zeigt
  bewusst keine maskierte Nummer (sonst Konto-Erkundung). Bestehende Kimlik-Verifizierte müssen bei „Yeniden kontrol et“ erst
  die Nummer per SMS bestätigen. Kein nativer App-Code nötig, aber die App bündelt die SPA: **neuer App-Bau nötig** für die neue Maske (App 0.7.0 zeigt bei
  der Kimlik die 409-Meldung; ihr altes GSM-Fenster sendet echte Codes und prüft sie mit einem Feld – funktioniert weiter).
- Benachrichtigungen ohne Auslöser: gespeicherte Suchen (`kayitli_aramalar`, „Yakında“), Preissenkung bei Favoriten,
  Push. Kein Echtzeitkanal (Zähler alle 30 s). Yayın Yönetimi (Askıda/Süresi doldu) meldet dem Verkäufer nichts.
- KI: `mesajKontrol`, `aciklamaOner`, `fiyatOner` hängen am toten NVIDIA-Endpunkt (scheitern still) → auf Claude umstellen
  wie `moderasyonYap`. KI-Moderation markiert Test-İlanlar pauschal riskant (ai_score 35). Claude-Schlüssel-Ablauf in der
  Console prüfen.
- Rate-Limit `/api` 120/min je IP trifft bei CGNAT/Firmen-NAT echte Nutzer; ein 429 auf `/auth/ben` sieht wie abgemeldet
  aus. Die ganze Test-Suite in einem Lauf sprengt die Limits (Dateien einzeln).
- İlan ver erlaubt Gruppenebene („Tümü →“); solche İlanlar fehlen unter Blattkategorien (Burak: nur Blätter oder Gruppe
  beim Blattfilter mitzeigen).
- Stundenbremse (3/30/10/10, Konten < 7 Tage) und Risiko-Gewichte sind Startwerte, im Admin nicht einstellbar.
  Bestandsfotos ohne Foto-Hash (Originale nicht aufbewahrt).
- Suche: PG-Rückfall ohne disjunktive Facetten, Synonyme, Tippfehler; Präfix-Treffer bei echten Wortanfängen („oto“ →
  „otopark“). Marke → Modell abhängig (Araba/Telefon) fehlt. Kategorie-Chips öffnen den Gezgin statt direkt.
- Admin: İl/İlçe-Combobox und Telefon-/VKN-Prüfung in Admin-Formularen; versionierte KVKK-Einwilligungen; ~~Unterlagen-Upload
  für Kurumsal im Frontend~~ (v1.63.0); „Mesaj gönder“ an Kunden; zweistufiges Löschen;
  Yedekleme, Deploy Yönetimi, Test Sunucu sind „Hazırlanıyor“. Mehrere SPA-AdminPanel-Reiter laufen ins Leere (404).
  Muhasebe liest weiter Kundenakten (Özet, İlanlar, Teklifler, IP) — Rolle ggf. einschränken. Destek darf İlanlar
  ausblenden (`ilanlar:duzenle`). Altlast `users.kurumsal_onaylandi` + Route `/kurumsal-onayla` (unbenutzt) entfernen.
  `audit_log` hat 494 verwaiste Zeilen alter Testläufe (behalten oder löschen).
- Teklif ohne Gegenangebot (bräuchte `teklif_karsi` + UI); kein „Teklif Yap“ im Chat.
- `DestekMerkezi.tsx` ruft `/destek/tickets/:id` und `…/mesaj` — dafür gibt es keine API-Routen. Chatbot zeigt bei Fehler
  eine erfundene Ticketnummer. PackagesModal ohne Escape.
- Fehlergrenze (`FehlerGrenze`) nur in Dashboard-Reitern, nicht auf Detail, Keşfet, Profil, Einstellungen.
- Zurück-Taste: Fenster in Dashboard/Settings/Discover und `HizliIlanModal` nutzen `useGeriKapat` noch nicht; von Hand
  getippte App-Adresse (`#/ilan/…`, `#/arama?q=`) wird erst nach Reload ausgewertet.
- Kontolöschung: KVKK-Text nennt Fristen (Archiv 2 Jahre, IP-Log 2 Jahre) noch nicht; Inserat „läuft aus“ (Cron) erzeugt
  keinen Archiv-Snapshot; Aufbewahrung von Bewertungen nach Löschung nur als Entwurf.
- Medien: Bestandsvideos > 60 s (Inserat 14), kein Auto-Kürzen; geänderte Größen/Wasserzeichen nur für neue Uploads
  (Bestand echter Kunden behält das alte, kräftigere Zeichen auch auf `_sm`); AVIF nein; R2 nicht angebunden; Video-Job nach
  7 Tagen nicht wiederholbar.
- `api/src/routes/odeme.js:26` und `agim.js:23` verweisen hartkodiert auf die entfernte Domain `sattimgitti.transas24.com`.
- Meili-Master-Key steht noch in der Git-Historie → in Meilisearch wechseln und in .env/Entegrasyonlar eintragen.
- Kosmetik: Süper-Karte ~3 px breiter als Rasterkarte (KbSlider); `.iv-soon` in kb.css unbenutzt; Durum-Chips auf der
  Startseite nur „Sıfır“; Spannenfelder der Fachfilter nur bei Zahlenwerten im Bestand.

**Daten/Inhalt**
- Alle 31 aktiven Bestands-İlanlar stehen auf `pazarlik=false` (zeigen „Sabit fiyat“, kein Teklif) — Burak entscheidet,
  ob Bestand VHB wird. 4 Alt-Wartende (86, 98, 110, 113) im Block „Eski onay kuyruğu“.
- Konten 73 (Kaya) und 76 (Deniz Oto) ohne Kayıtlı-Angaben (Ticaret sicil, İşletme tel/e-posta) → nicht Kayıtlı.
- Drei İlanlar auf `pasif` (ids 11, 13, 23). Asus Notebook (id=12) ohne `kategori_id`. `ilan_fotograflar` ids 11/13 mit
  Freitext statt Pfad. Verwaiste WebP vom 22.07. unter `/uploads/ilanlar/`. İlanlar 1–8 (users.id=6) und 12 mit externen
  Unsplash/Google-Bildern (ohne Wasserzeichen). İlanlar 103–105 des anonymisierten Kontos 75 (pasif, ohne Foto).
- Telefon id 5/6 Platzhalter; `adresler` speichert Telefon/Name/Typ nicht.
- Kompletter Neu-Seed (`seed-testkunden.js --sil` + neu) nicht ausgeführt (würfelt E2E-Daten neu); Code geprüft.
- `e_devlet_gerekli` für Emlak/Kiralama = false (Altspalte aus der e-Devlet-Zeit, prüfen/entfernen).

**Datenschutz**
- Detailseite verlinkt auf `google.com/maps`.

**Betrieb**
- `kapbeni-live-ref` (:3004) und `/opt/_vergleich` sind temporär und können weg.
- `pm2 reset kapbeni-api` setzt den historischen Restart-Zähler zurück.
- Server ist nachts aus: Nachtjobs laufen über `cron_kayit` beim Start nach (älter als 23 h).
- Notfall Admin ausgesperrt: `UPDATE admin_users SET rol_id=(SELECT id FROM admin_roller WHERE kod='super_admin') WHERE email='<adresse>';`

### 2026-12-10 — Fix 9: Satıcı tipi, Admin-Kontingent, Push-Sprache (v1.116.0, App 0.17.0)
Bericht: `uebergabe/27-fix9-ergebnis.md` (Hauptordner). Freeze `/opt/_archiv/kapbeni-freeze-20261210-031228`.
- **G2 Satıcı tipi:** Meili-Feld `satici_tipi` (bireysel | kurumsal aus `users.hesap_tipi`, filterbar), `GET /api/arama?satici_tipi=`
  mit disjunktiver Facette und PG-Rückfall (`SATICI_TIPI_SQL` in `routes/arama.js`). `kartPuanSql` liefert `satici_tipi` für alle
  Kartenlisten (Whitelist `lib/oeffentlich.js`). Kayıtlı arama (Cron) beachtet `filtreler.saticiTipi`. SPA: Abzeichen „Kurumsal satıcı“
  auf `ProductCard` (`.kb-card .kur`), Keşfet-Filter „Satıcı tipi“, neuer Text in `i18n/<dil>/fix9.ts`. Nach Deploy `scripts/reindex.js`.
- **G5 Admin-Kontingent ohne Zahlung:** Migration `20261210_fix9.sql` (`super_kontingent.kaynak` siparis|admin, `admin_id`, `sebep`,
  `iptal_sebebi`, `iptal_admin_id`, CHECK). `POST /admin/api/super/kontingent` (nur kurumsal, Paket oder freie Menge, Gerekçe ≥ 5,
  admin_log `super.kontingent_tanimla`) und `…/:id/iptal` (nur Admin-Kontingente, admin_log `super.kontingent_iptal`). Admin-Seite
  Süper İlan › Kontenjanlar mit Formular „Ücretsiz kontenjan tanımla“ und „Geri al“ (Recht paketler:duzenle).
- **G7 Push-Sprache:** `lib/pushCeviri.js` liest VORLAGEN aus `Kapbeni_Prod/src/src/lib/bildirimMetin.ts` und `i18n/<dil>/bildirim.ts`
  (Text-Parser, kein eval) und übersetzt Pushes ohne eigene pushMetin-Vorlage (Teklif kabul/red/karşı, Değerlendirme, Satış, Kargo/Banka,
  Kimlik, Kayıtlı arama). `push.metinSec(o, dil)` je Gerät: Vorlage → pushCeviri → Türkisch. Freitext bleibt.
  Achtung: Neue Bildirim-Texte immer als Vorlage in `bildirimMetin.ts` + 6 Sprachen anlegen, dann sind auch die Pushes übersetzt.
- **G8:** Teklif-Push kam bei offener App nur als In-App-Banner (Android zeigt FCM im Vordergrund nicht in der Leiste). Banner für
  Nicht-Chat-Hinweise jetzt 12 s mit eigenem Symbol (`UygulamaIciBildirim.tsx`). Server/Token waren in Ordnung (FCM 200).
- **G10:** Firmen-/Nutzernamen in Details und SellerProfile als `<bdi>` (Punkt von „Ltd. Şti.“ in AR).
- **G1:** `tests/ui/g09.js` an die heutige Oberfläche angepasst (Chromium `/snap/bin/chromium`, Kimlik über `kimlikSicher`,
  Admin lokal :3002, da die öffentliche Admin-Adresse auch vom Server aus per IP gesperrt ist), 51/51.
- Tests: neu `zzzzzzzzzzzzzzz_fix9.test.js` (12). Suite 59 Dateien gegen :3911/:3922 mit MEDYA_R2_TEST: 330 Tests, 324 bestanden, 6 übersprungen, 0 Fehler.
- G3/G4 (zwei Paketsysteme für Gewerbe, `ilan_hakki` nie durchgesetzt) nur analysiert, Empfehlung im Bericht.

### 2026-12-10 — Fix 8b Phase 1: Suchverlauf für Süper-Push, Video-Dateischutz, Adress-Typ (v1.113.0)
Bericht `uebergabe/27-fix8b-ergebnis.md` (Abschnitt „Phase 1“). Migration `api/migrations/20261210_fix8b_1.sql` (Tabelle `arama_gecmisi`, `benzer_super_gonderim.kaynak`, `adresler.tip` mit CHECK).
- **K9.3 Suchverlauf:** `GET /api/arama?gecmis=1` speichert über `benzerSuper.aramaKaydet` nur mit Token und `users.push_benzer_super` (gefalteter Begriff, Kategorie, Stadt, Preisspanne; max. 20 je Nutzer). `arama_log` bleibt ohne Personenbezug. `adayBul` wählt aus Favoriten UND Suchen (gleiche Ausschlüsse, Tageshöchstzahl, Ruhezeit), Titel „Aramana benzer Süper İlan“ (`benzer_super_a*`, 7 Sprachen). 30 Tage (Cron `arama_gecmisi` 04:05), Widerruf und Kontolöschung löschen sofort. `METIN_SURUM` v2-2026-12-10.
- **Video-Dateischutz:** `videoSuper.dosyaKoruma()` vor express.static: Video/Poster ohne aktives Süper 404, Eigentümer signiert `?vs=` (6 h), Cache-Control `private`. nginx unverändert.
- **Adressen:** `adresler.tip` ('teslimat' = İletişim, 'fatura') in POST/PUT/GET.
- Test `zzzzzzzzzzzzzz_fix8b_p1` (6); `zzzzzzzzzzz_fix6` angepasst.

### 2026-12-10 — Fix 8b Phase 2: K5 YZ-Produkterkennung, fehlende Kategorien (v1.114.0, keine App-Version)
Bericht `uebergabe/27-fix8b-ergebnis.md` (Phase 2). Migration `api/migrations/20261210_fix8b_2.sql` (Checks `yz_kategori_onerileri` + `ana_otomatik`/`pasif`/`metin`, Tabelle `yz_metin_kullanim`, site_ayarlari `yz_kategori_benzerlik_esik` 0.85, `_min_guven` 0.80, `_secim_esik` 0.75, `_kullanici_gunluk` 2, `yz_otomatik_ana_aktif`, `yz_metin_aktif`, `yz_metin_gunluk_limit` 20; `yz_bulut_model` → claude-haiku-5-5 mit admin_log).
- `api/src/lib/yzKategori.js`: höchstens zwei Claude-Aufrufe (`ai.claudeYapi`, effort low, json_schema, Zeitlimit, kein Wiederholen, Systemprompt gecacht). Aufruf 1 Produkt → bis 3 Kategorien aus dem Live-Baum, Wahl nur ≥ secim_esik mit Abstand 0,1, sonst Vorschläge. Neuanlage nach Namensregeln, Sperrbegriffen, Dublettenprüfung (Faltung, Stamm, Synonyme, Levenshtein, Übersetzungen, auch inaktive), Bremsen; Aufruf 2 Modellurteil + Übersetzungen. Neue Kategorie sofort aktiv mit `ceviriler`, Taxonomieknoten kaynak 'yz', `yz_kategori_onerileri`, audit_log + admin_log `yz.kategori_olustur`. Keine Websuche. Attrappe nur mit `YZ_TEST_ATTRAPPE=1` + `KAPBENI_TEST_INSTANZ=1`.
- API: `/yz/tani` über die Pipeline, neu `POST /yz/tanimla` (Text, angemeldet, Tageslimit), `/yz/durum` mit `metin`.
- Admin: Liste „YZ tarafından oluşturulan kategoriler“, Pasif yap (`POST /admin/api/yz/oneriler/:id/pasif`), Birleştir hängt Unterkategorien um, neue Schwellen.
- SPA SellModal: „Tanınan ürün → Pfad (%)“, Vorschlags-Chips, schwache Zuordnung nur Vorschlag, YZ-Beschreibung ruft `/yz/tanimla`, Web „Fotoğraftan doldur“ über die Cloud-Stufe (`i18n/*/fix8b_p2.ts`). App-Version in Phase 3.
- Test `zzzzzzzzzzzzzz_fix8b_p2` (9 Fälle).

### 2026-12-10 — Fix 8b Phase 3: K8 „Arka planı kaldır“ nur Süper İlan (v1.115.0, App 0.16.0)
Bericht `uebergabe/27-fix8b-ergebnis.md` (Phase 3). Migration `api/migrations/20261210_fix8b_3.sql` (`ilan_fotograflar.orijinal_url`, `arka_plan_at`).
- Freistellen nur auf dem Gerät, der Server bekommt nur das fertige Bild (weißer Hintergrund). `POST /api/ilanlar/:uuid/fotograflar/:fotoId/arka-plan` (Eigentümer, nur mit aktivem Süper, sonst 403 `arka_plan_super_gerekli`; Original bleibt in `orijinal_url`), `POST …/orijinal` holt es zurück (ohne Süper). Fremde sehen `orijinal_url` nie. PUT, Archiv, Kontolöschung und erneutes Freistellen räumen beide Dateien ab.
- Web: `lib/arkaPlan.ts` + `components/kb/ArkaPlanModal.tsx` (Tippen wählt Objekte, Seç/Önce/Sonra). Modell MediaPipe MagicTouch (`public/modeller/arka-plan/`, Apache-2.0, SHA-256 `e24338a7…cd25`, `LIZENZ.txt`), Laufzeit `@mediapipe/tasks-vision` 0.10.21 (1.x sendet Nutzungsdaten an Google – nicht hochziehen), WASM per Vite-Plugin nach `vendor/mediapipe/`, lazy, kein CDN. SellModal-Knöpfe je Foto beim Bearbeiten, ohne Süper Sperrhinweis; SuperVorteile ohne „Yakında“; Texte `i18n/*/fix8b_p3.ts`.
- App: Plugin `KapBeniArkaPlan` (ML Kit Subject Segmentation, Play-Services-Modul; fehlt es: Download anstoßen, Web-Modell). iOS vorbereitet (Apple Vision, `mobil/README.md`).
- Test `zzzzzzzzzzzzzz_fix8b_p3` (5 Fälle), Suite 58/58.
App-Zeile: - **0.16.0 (vc 46)**, 10.12.2026, Web v1.115.0 (eb4cbe0, `app-v0.16.0`): Plugin `KapBeniArkaPlan` + SPA (K5, K8, K9.3). SHA-256 `88ad32af…7dd7e4`, https://kapbeni.com/indir/KapBeni-0.16.0-test.apk, Symlink → 0.16.0, Sürüm Yönetimi android/test = 0.16.0 (46) mit „Yeni neler var“ in 7 Sprachen (Admin-API, Test-Admin 3 danach aus). Nicht installiert.

### 2026-12-10 — Fix 10: YZ-Modell wieder Opus, Push bei offener App in der Leiste (v1.117.0, App 0.18.0)
Bericht `uebergabe/27-fix10-ergebnis.md`. Freigabe Burak 10.12.2026. Freeze `/opt/_archiv/kapbeni-freeze-20261210-073658`.
- **YZ-Modell:** Burak „bei Opus bleiben“. Migration `api/migrations/20261210_fix10_yz_model_opus.sql`: `site_ayarlari.yz_bulut_model` claude-haiku-5-5 → **claude-opus-5-5** (vorher Opus laut admin_log 3079), admin_log 3632 (yontem SISTEM, sebep). Haiku-Anweisungen in `20261210_fix8b_2.sql` auskommentiert; Standards in `lib/yzBulut.js`, `lib/yzKategori.js` und Admin-Seite auf Opus. Die Moderation (Entegrasyonlar › Claude, `KAPBENI_MOD_MODEL`) ist eine eigene Einstellung und blieb Haiku. K5 mit Opus geprüft: Foto (Espresso) → „Kahve Makinesi“ 0,95 in 5,6 s; `/api/yz/tanimla` (Akkuschrauber) → „Elektrikli El Aletleri“ 0,95 in 4,7 s; keine Kategorie angelegt.
- **App 0.18.0 (vc 48):** `GuvenliPushPlugin.fireNotification` (FCM im Vordergrund) ruft nach dem JS-Ereignis `bildirim/VordergrundBildirim.kt`: eigene Benachrichtigung mit Kanal der Push (Ton/Wichtigkeit vom FCM-Kanal, unbekannt → kb_mesajlar_v1), ic_stat_kapbeni/kb_red, BigPictureStyle bei https-Bild (5 s), Tippen → MainActivity mit Push-Daten + `google.message_id` → `pushNotificationActionPerformed` (gleicher Deep Link wie FCM). Chat: keine Benachrichtigung, wenn `window.__kbAktifKonusma` = Konversation aus `data.link` (WebView-Abfrage, 1,5 s Rückfall). Ohne POST_NOTIFICATIONS nichts (Banner bleibt). Kein neues Plugin. iOS offen (willPresent/presentationOptions mit dem iPhone-Bau).
- SPA nur Kommentare (`lib/push.ts`, `UygulamaIciBildirim.tsx`); Banner bleibt.
- Test neu `zzzzzzzzzzzzzzzz_fix10.test.js` (3). Suite 60 Dateien gegen :3911/:3922 (MEDYA_R2_TEST, YZ_TEST_ATTRAPPE): 333 Tests, 327 bestanden, 6 übersprungen, 0 Fehler.
- Handy (TEST-App 642, Vordergrund): Teklif und Mesaj von 641 erscheinen in der Leiste (Heads-up), Tippen öffnet Tekliflerim bzw. den Chat, Nachricht im offenen Chat ohne Leiste, App im Hintergrund weiter normale FCM-Benachrichtigung (kein Doppel). Bild-Push nicht am Gerät geprüft.
App-Zeile: - **0.18.0 (vc 48)**, 10.12.2026, Web v1.117.0 (dba3523, `app-v0.18.0`, mobil `b76c53b`): Vordergrund-Benachrichtigung. SHA-256 `749c2aee…a87b42` (testhost `468525b5…2d951c`), https://kapbeni.com/indir/KapBeni-0.18.0-test.apk, Symlink → 0.18.0, Sürüm Yönetimi android/test = 0.18.0 (48) mit „Yeni neler var“ in 7 Sprachen (Admin-API, Test-Admin 3 danach aus). TEST-App per adb installiert.

### 2026-12-10 — Fix 11: kayitli_satici zentral, Kimlik-Hinweis im İşletme-Fenster, Sicil Pflicht, Abzeichen, admin_log-Daten, Firmenadresse (v1.118.0 + v1.118.1, keine App-Version)
Bericht `uebergabe/27-fix11-ergebnis.md`. Freigabe Burak 10.12.2026 („Ja, Fix 11“). Freeze `/opt/_archiv/kapbeni-freeze-20261210-091053` (vor Migration und Deploy).
- **N2:** Migration `api/migrations/20261210_fix11_kayitli_satici.sql`: `kb_tckn_gecerli`, `kb_vkn_gecerli`, `kb_kayitli_satici_mi(users)` und Trigger `trg_kayitli_satici` (BEFORE INSERT/UPDATE der Pflichtfelder, `tc_dogrulama_durumu`, `kayitli_satici*`). Der Trigger setzt `kayitli_satici`/`_at`, schreibt `kurumsal_bilgi_gecmisi` (alan kayitli_satici, degistiren sistem) und verwirft direkte Schreibversuche. Er greift bei App-Freigabe, geri-al, Admin, Kontolöschung und SQL. Regel: kurumsal + Kimlik `dogrulandi` + Pflichtfelder (inkl. Sicil, bei esnaf Oda) + VKN-Prüfziffer. Einmalige Bereinigung: 850 (KP-2026-0000830) und 981 (KP-2026-0000961), beide kurumsal ohne Kimlik, true → false. Danach weichen 0 Konten von der Regel ab. `lib/kurumsal.js` `tcKayitli` jetzt nur 'dogrulandi'.
- **N1:** Upload bleibt ohne Kimlik gesperrt (26-K, Burak 08.12.). `IsletmeTamamla` zeigt den Block „Önce kimliğini doğrula“ mit Knopf (Web → Hesabım › Kimlik, App → Kimlik-Ablauf) und sperrt Belge-/Logo-Knöpfe mit Hinweis vorab. GET /isletme meldet 'kimlik' in eksikler + `kimlik_tamam`.
- **N3:** Ticaret/esnaf sicil Pflicht in Kayıt (AuthModal) und `auth.js` kurumsal-kayit (KAYIT_PFLICHT + `kurumsal.pflicht`), bei esnaf auch Oda. Wizard hat Sicil und Oda. v1.118.1: MERSİS im Wizard ohne Sternchen (war nie Pflicht).
- **N5** Abzeichen auf Mağaza-Karten (SellerProfile, kurumsal + firma_adi). **N11** `admin/yetki.js sauber()` Date → ISO; `super.js` kontingent_iptal mit hedefOzet. **N12** GET /adresler stellt die Firmenadresse als virtuelle Fatura-Adresse (salt_okunur) voran, Settings zeigt Hinweis ohne Bearbeiten/Löschen. **N4** Synonyme airfryer/air fryer/fritöz (aramaMetin, SellModal). **N6** Platzhalter KP-2026-0000000. **N13/G11** Kabul-Rückfrage (OnayModal) in Dashboard. **G6** Verkäufername als Link-Knopf, Eigentümer „Mağazamı gör/Profilimi gör“. **G10** `<bdi dir="auto">` in DegerlendirmeSheet, PuanAcilir, Engelliste, ProfileDrawer, Dashboard; N10 Firmenname statt Personenname.
- Texte `i18n/{de,en,ar,ru,uk,az}/fix11.ts` (16 Schlüssel). Tests: neu `zzzzzzzzzzzzzzzzz_fix11` (7), `zzzz_kurumsal`/`f_formulare` angepasst, `zzzz_kimlik_app` Seed fest (testTc begann zeitweise mit 99 → wackelig). Suite 61 Dateien gegen :3911/:3922 grün (429-Dateien einzeln nachgelaufen).
- Testkonto 981: Passwort zufällig neu (nur Hash), token_version 0 → 1, audit_log `test.sifre_yenilendi`.
- Web-Nachtest in Chrome (eigener Tab, test.kapbeni.com, Kurumsal-Testkonto + 641 mit temporärer Kimlik test:f11, danach alles entfernt): N1, N3, N5, N12, N13, Teklif-Red, G6, G10 (AR), 981 ohne Abzeichen, Arka plan kaldır mit temporärem Süper (Airfryer-Foto), YZ-Kategorie Opus (airfryer.jpg → Elektrikli Ev Aletleri 0,85, 6,2 s). Screenshots `uebergabe/27-f11-*.png`.
- Hinweis Runner: `cd X && node … &` liefert die PID der Subshell; Test-Instanzen per `fuser -k 3911/tcp 3922/tcp` beenden, sonst laufen alte Instanzen weiter (EADDRINUSE).

### 2026-12-10 — Fix 12: Preisplan (Süper + Kurumsal-Kontingente brutto), Startaktion „İlk 3 ay ücretsiz“, Bireysel-Admin-Kontingent (v1.119.0, App 0.19.0)
Bericht `uebergabe/27-fix12-ergebnis.md`. Freigabe Burak 10.12.2026 (Preisplan, Option A). Freeze `/opt/_archiv/kapbeni-freeze-20261210-103527`.
- **Preise inkl. KDV (brutto in der DB):** Migration `api/migrations/20261210_fix12_preisplan.sql`: `super_fiyatlari.brutto_fiyat` (NOT NULL, > 0), Süper 1/7/30 Gün = 29/99/349 TL, Kurumsal Başlangıç/Pro/Mağaza+ (5/15/40 Süper hafta, 30 Tage gültig) = 499/1.299/2.999 TL. `fiyat` (netto) = round(brutto/1,2; 2). `kdv_orani` als site_ayari (20). Faktor Auto/Emlak = 1. Alte `paketler` 2–6 aktif=false (nicht gelöscht; Tests schalten sie mit `_hilfe.altPaketlerAc()` kurz ein). İlan hakkı/Abo aus der UI entfernt (`PackagesModal` gelöscht), Anzeigen kostenlos und unbegrenzt.
- `lib/kdv.js`: `satirBrutto`, `nettoAusBrutto` (Netto so, dass round(n×1,2) = brutto), `bruttoPasst` (bei 20 % sind Werte ≡ 3 mod 6 Kuruş nicht erreichbar → Admin lehnt sie ab), `tutarlarBrutto`, `kopfKampanya`. `lib/superIlan.js` rechnet brutto; `fiyatListesi` liefert `fiyat`=brutto, `netto`, `kdv_dahil`, `kampanya`.
- **Gateway:** einzige Änderung in `gateway.odemePayload`: Sammelkasse ohne Kupon mit mehreren Zeilen, deren Σ round(netto×1,2) von Regel 1 abweicht (z. B. 2 × 29 TL = 58,01), geht als eine Zeile `SUPER_SEPET` (Netto aus dem Brutto, „N ilan, toplu satır“). Rechnung bleibt bei Einzelzeilen.
- **Startaktion:** `lib/kampanya.js`, site_ayarlari `kampanya_ucretsiz_acik/_baslangic/_bitis` (Bitiş-Tag zählt mit), `kampanya_super_max_aktif` (5). Admin › Süper İlan › Fiyatlar › Karte „Kampanya: İlk 3 ay ücretsiz“ (ohne Daten: heute bis +3 Monate, admin_log `super.kampanya`). In der Aktion: Süper und Kontingente 0 TL, `odemeBaslat` → `kampanyaBaslat` ohne Gateway, `paket_siparisleri.kampanya=true`, toplam 0 (Check `toplam > 0 OR (kampanya AND toplam = 0)`), fatura_durum 'yok', olay 'kampanya_onay', keine Rechnung über 0 TL. Missbrauchsschutz: kein Gratis-Verlängern eines aktiven Süper, höchstens 5 gleichzeitig aktive Gratis-Süper je Konto, Kurumsal nur ein Gratis-Kontingent mit Restguthaben, dazu Bestell-Limit und Kimlik-Pflicht. UI: Normalpreis + „İlk 3 ay ücretsiz“ / „Kampanya: ücretsiz (… tarihine kadar)“, kein Streichpreis. Auf Staging AUS.
- **Admin-Kontingent** jetzt auch für Bireysel (Gerekçe, admin_log). Paketseite nach Plan §9: Kurumsal sieht nur Kontingente, Bireysel nur Süper, Gäste beide Reiter. Texte `i18n/{de,en,ar,ru,uk,az}/fix12.ts` (28 Schlüssel).
- Tests: neu `zzzzzzzzzzzzzzzzzz_fix12` (8). Suite 62 Dateien gegen :3911/:3922 grün (429-Dateien einzeln nachgelaufen). Testinstanz braucht `KAPBENI_TEST_INSTANZ=1` (sonst Cron doppelt und echte YZ-Aufrufe) und `MEDYA_R2_TEST` als JSON-Konfiguration (nicht „1“); Gateway-Test mit Attrappen-Umgebung 26/26.
- Web-Nachtest in Chrome (test.kapbeni.com, Gast): Paketseite Bireysel/Kurumsal TR + DE, Aktion kurz an (Etiketten sichtbar) und wieder aus. Screenshots `uebergabe/27-f12-*.png`.
App-Zeile: - **0.19.0 (vc 49)**, 10.12.2026, Web v1.119.0 (b1e6011, `app-v0.19.0`): SPA neu gebündelt (Preisplan). SHA-256 `916e1518…56f634` (testhost `a4209da1…956ebd`), https://kapbeni.com/indir/KapBeni-0.19.0-test.apk, Symlink → 0.19.0, Sürüm Yönetimi android/test = 0.19.0 (49) mit „Yeni neler var“ in 7 Sprachen (Admin-API, Test-Admin 3 danach aus). Nicht installiert (Handy vom anderen Agenten belegt).

### 2026-12-10 — Fix 13: Süper-Hak und Startaktion 0 TL in der App, Aktion immer mit Ende, saglayici 'kampanya', Anführungszeichen (v1.120.0, App 0.20.0)
Bericht `uebergabe/27-fix13-ergebnis.md`. Freigabe Burak 10.12.2026 („Ja, Fix 13“). Freeze `/opt/_archiv/kapbeni-freeze-20261210-140251` (vor Migration und Deploy).
- **Süper-Hak in der App:** Einlösen ist kein Verkauf (kein Geldfluss) → `superKasseAc({…, ucretsiz:true})` öffnet die Kasse auch in der App, nur mit den Wegen Hak einlösen bzw. Startaktion. Knöpfe in SuperSahipKutu, Dashboard (İlan-Karte, Paketler-Reiter „İlan seç“) und Paketseite (`appUcretsizYol(hak, kampanya)` in `lib/super.ts`). Ohne kostenlosen Weg neutraler Hinweis „Bu işlem uygulamada kullanılamıyor.“, Kaufweg in der App unverändert (nur Mail-Link). Server: `/super/kontingent-kullan` auch in der Link-Sitzung (IZINLI in `lib/girisBaglantisi.js`, `/super/benim` zeigt dort das Kontingent; der 403 war eine zu enge Sperre). Kimlik-Pflicht (kimlikZorunlu), Besitz und Restguthaben unverändert.
- **Startaktion 0 TL in der App:** `odemeBaslat` lässt App-Anfragen nur bei aktiver Aktion und `h.kampanya` durch (`kaynak='app'`), alles mit Betrag weiter 403 `{web:true}`.
- **Status aktuell:** `superFiyatlar({taze})` mit 30-s-Cache (5 s beim Öffnen von Paketseite/Kasse), Neuladen bei `visibilitychange` und Capacitor `resume`, Ereignis `SUPER_FIYAT_DEGISTI`, Hook `useSuperFiyatlar` (Paketler, SuperKasse, SuperSahipKutu, Dashboard). `/super/fiyatlar` Cache-Control 10 s (vorher 60).
- **Aktion ohne Ende:** Migration `api/migrations/20261210_fix13_kampanya.sql`: Trigger `trg_kampanya_bitis` (AFTER INSERT/UPDATE der drei Schlüssel auf `site_ayarlari`, Funktion `kb_kampanya_bitis_zorla`) setzt bei `acik='1'` ohne gültiges Ende Start (fehlend → heute, Istanbul) und Ende = Start + 3 Monate – auch bei SQL. Begründung: der Admin-Endpunkt deckte SQL/API nicht ab, ein CHECK über mehrere Zeilen ist unmöglich; `lib/kampanya.durum()` leitet beim Lesen zusätzlich ab (`bitis_turetildi`, Admin-Hinweis).
- **0-TL-Kasse:** Schritt „Onay“ statt „Ödeme“, einzelner Schritt ohne Schrittleiste („1. Ödeme“ weg). Kampagnen-Bestellungen `saglayici='kampanya'` (Bestand nachgezogen: 0, CHECK `paket_siparisleri_kampanya_saglayici_check`). Ödemeler, iyzico-Durum, Muhasebe-Umsatz und Faturalar ohne Kampagne; Siparişler-Kachel „· N kampanya (0 TL)“, Badge „Kampanya“, Belege „ödeme yok“.
- **Texte:** TR-Schlüssel ‚Süper‘ und ‚Kimliğimi doğrula‘ → “…” (Quelle + 6 Sprachdateien), veraltete „…“-Schlüssel in hesap.ts, AZ-Werte „…“ → “…”, Server-Meldungen `lib/kurumsal.js` (passten nicht mehr zu den i18n-Schlüsseln → wurden nicht übersetzt) und `lib/fatura.js`, Admin-Texte. Neue Texte `i18n/{de,en,ar,ru,uk,az}/fix13.ts` (3).
- **Geri al:** Admin-Dialog sagt, dass mit verbrauchten Einheiten gestartete Süper-Zeiten bleiben.
- Tests: neu `zzzzzzzzzzzzzzzzzzz_fix13` (7), `zzzzzz_giris_baglantisi` angepasst. Suite 62 Dateien gegen :3911/:3922 (KAPBENI_TEST_INSTANZ=1, MEDYA_R2_TEST als JSON, YZ_TEST_ATTRAPPE, vorher keine alte Instanz) grün (giris_baglantisi und fix11 wegen 429 einzeln nachgelaufen), Gateway-Test mit Attrappen-Umgebung 26/26.
- Deploy `bff4f1e` (v1.120.0). Handy (TEST-App 0.20.0-testhost, Konto 642, temporäre Kimlik test:f13-nachtest): Admin-Kontingent → Paketler-Reiter „İlan seç“ → Kasse ohne Kaufweg → „Süper hakkı kullan“ → Süper aktiv; Aktion per SQL an (Trigger setzte 10.12.2026–10.03.2027) → nach Resume ohne Neustart sichtbar → İlanlarım „Ücretsiz Süper yap“ → Schritte „3. Onay“, 0,00 TL → KB-000943 kaynak app, saglayici kampanya; Aktion aus → nach Resume weg. Danach alles entfernt (İlanlar 1891/1892, Kontingent 38, Bestellung 943, Hareketler), Kimlik zurück, Aktion AUS. Screenshots `uebergabe/27-f13-*.png`.
App-Zeile: - **0.20.0 (vc 50)**, 10.12.2026, Web v1.120.0 (bff4f1e, `app-v0.20.0`, mobil `e47504e`): Süper-Hak/Startaktion in der App, Status nach Resume. SHA-256 `d150888e…2fc2750c64` (testhost `24a4c253…2e53e14da86`), https://kapbeni.com/indir/KapBeni-0.20.0-test.apk, Symlink → 0.20.0, Sürüm Yönetimi android/test = 0.20.0 (50) mit „Yeni neler var“ in 7 Sprachen (Admin-API, Test-Admin 3 danach aus). TEST-App per adb installiert.


### 2026-12-10 — Fix 14: Startaktion – Preise ausgegraut, Hinweis „Yeni kullanıcılar için ücretsiz“, Admin-Vorschau, lesbare Gateway-Sammelzeile (v1.121.0, keine App-Version)
Bericht `uebergabe/27-fix14-ergebnis.md`. Entscheidung Burak 10.12.2026 („Schalter ein → Preise ausgegraut, Für neue Kunden kostenlos“). Freeze `/opt/_archiv/kapbeni-freeze-20261210-171959`.
- **Ein Schalter:** weiter Admin › Süper İlan › Fiyatlar › „Kampanya açık“. `lib/kampanya.oeffentlich()` liefert in `/super/fiyatlar` zusätzlich `fiyat_gizli` (= aktiv) und `hinweis: 'yeni_kullanicilar_ucretsiz'` (`KA.HINWEIS`); aus/abgelaufen → `false`/`null`. Preise bleiben in der API unverändert.
- **Oberfläche (Web + App über dieselbe SPA):** `lib/super.ts` `fiyatGizli()`, `kampanyaBitisMetni()`; Baustein `components/kb/KampanyaHinweis.tsx` (grüner Kasten „Yeni kullanıcılar için ücretsiz“, klein „Kampanya {tarih} tarihine kadar geçerlidir.“, CSS `.kb-kamp-hinweis`, `.kb-kamp-frei`, `.kb-kamp-grau` in `styles/super.css`). In der Aktion: Paketseite (Karten groß „Ücretsiz“, klein grau „Kampanya sonrası: X · KDV dahil“, Vergleichstabelle grau), Kasse (Süre/Paket-Liste, Sepet-Zeilen, Übersicht nur graue Zeile „Kampanya sonrası fiyat (KDV dahil)“, keine Minus-Zeile mehr), Hesabım › Paketler, Süper-Auswahl in İlanlarım (Laufzeit ohne Preis, Summe „Ücretsiz“), SuperSahipKutu (Etikett). „İlk 3 ay ücretsiz“ steht nicht mehr in der Oberfläche. Aktualisierung ohne Neustart über die Fix-13-Logik (`useSuperFiyatlar`, resume/visibilitychange).
- **Rechtlich:** kein Streichpreis, keine Prozentangabe, keine Wettbewerber; Normalpreis bleibt klein/grau als „Kampanya sonrası …“ sichtbar (Preistransparenz). Aktion gilt weiter für alle Konten (keine Einschränkung auf Registrierungsdatum, offene Frage an Burak).
- **Admin:** Kampagnen-Karte mit Abschnitt „Sitede görünüm (web ve uygulama)“ (`kampanyaOnizleme(k)`: Beschreibung + Vorschau Karte an/aus).
- **Gateway (Zusatz Burak):** `gateway.sepetText()` – die Sammelzeile `SUPER_SEPET` heißt jetzt lesbar wie die Rechnungszeilen gruppiert, z. B. „KapBeni Süper İlan 1 Gün × 2, 7 Gün × 1“, aciklama „3 ilan: İlan No …“ (zu lang → „KapBeni Süper İlan × N“, Aufstellung in aciklama). Betrag = Σ Rechnungs-Brutto (toplam) auf den Kuruş; Einzelzeilen unverändert (Text = siparis_kalemleri.ad, tutar = tutar_kurus).
- Texte `i18n/{de,en,ar,ru,uk,az}/fix14.ts` (5 Schlüssel, DE „Für neue Kunden kostenlos“). Test neu `zzzzzzzzzzzzzzzzzzzz_fix14` (7: Flag-Einheit, API an/abgelaufen/aus, UI-Quellen, i18n, Admin, Gateway Text+Summe vs. Rechnung), `fix12` angepasst. Suite 64 Dateien in einem Lauf gegen :3911/:3922 grün (362 Tests, 6 übersprungen; KAPBENI_TEST_INSTANZ=1, MEDYA_R2_TEST als JSON, YZ_TEST_ATTRAPPE, Gateway-Attrappe; vorher keine alte Instanz).
- Deploy `a5fe457` (v1.121.0). Web-Nachtest Chrome (test.kapbeni.com, Gast): Aktion per SQL an → Bireysel TR, Kurumsal TR, DE, AR ausgegraut + Hinweis; aus → ohne Neuladen (visibilitychange) und nach Neuladen normale Preise. Screenshots `uebergabe/27-f14-*.jpg`. Danach Aktion AUS, Daten leer wie vorher. Keine App-Version (mobil/ unverändert; normale APK zeigt es erst mit dem nächsten APK-Bau, testhost sofort).

### 2026-12-10 — Fix 15: Netto und KDV der Gateway-Zeilen = Rechnung (v1.121.1, keine App-Version)
Bericht `uebergabe/27-fix15-ergebnis.md`. Burak 10.12.2026 „Ja, angleichen“. Freeze `/opt/_archiv/kapbeni-freeze-20261210-182858`.
- **Ursache:** Das Gateway kennt keinen KDV-Betrag je Zeile (nur `netto`, `tutar`, Satz); es prüft `tutar = round(adet × netto × 1,2)` und Regel 1 `odenen = round((Σ netto − indirim) × 1,2)`, KDV = tutar − netto. Kap Beni rechnete die Rechnung je Zeile aus dem Brutto (29,00 → 24,17 + 4,83): 29 + 99 + 29 → Σ netto 130,84, nach Gateway-Regel 157,01. Die Sammelzeile schickte daher 130,83 (+ 26,17), die Rechnung zeigte 130,84 + 26,16. Mit dem Vertrag ist 130,84/157,00 nicht darstellbar.
- **Lösung:** `lib/kdv.belgeAusgleich()` – Sammelbestellung ohne Kupon (mehrere Zeilen, Kampagne aus): Beleg-Netto = `nettoAusBrutto(Σ Brutto)`, Differenz (1–2 Kuruş) je Zeile 1 Kuruş Netto → KDV (zuerst die am stärksten aufgerundeten Zeilen, bei Gleichstand die hintere). Brutto je Zeile bleibt der Shop-Preis, Summe unverändert. Eingesetzt in `superIlan.hesaplaSepet` (auch Kasse-Vorschau), Nachweis `siparis_kalemleri.snapshot.ausgleich_kurus`. Beispiel 29 + 99 + 29: 24,17/4,83 · 82,50/16,50 · 24,16/4,84 = 130,83 + 26,17 = 157,00.
- **Gateway** (`odemePayload`): Sammelzeile auch, wenn eine Rechnungszeile einzeln nicht darstellbar ist (round(24,16 × 1,2) = 28,99); Netto = Σ Rechnungs-Netto (Rückfall für ältere Bestellungen: Netto aus toplam). Text wie Fix 14. Mit Kupon unverändert (Einzelzeilen = Rechnungszeilen, Kupon als `indirim_netto`, Kopf folgt Regel 1).
- **`lib/fatura.js`** (Direktweg KolayBi, auf Staging nicht aktiv): Sammelbestellung, deren Zeilen-KDV in KolayBi nicht den bezahlten Betrag ergäbe → Fehler statt falscher Rechnung.
- Bestehende Bestellungen/Rechnungen unverändert, keine Preisänderung, Cankartim-Gateway unverändert. Offen: Steuerberater zum Rundungsausgleich je Zeile; Alternative wäre eine Gateway-Änderung (KDV je Zeile bzw. `kdv_tutar`), nicht gemacht.
- Tests: neu `zzzzzzzzzzzzzzzzzzzzz_fix15` (4: belgeAusgleich, 16 Warenkörbe Text/Brutto/Netto/KDV Gateway vs. Rechnung inkl. Kurumsal und Kupon, Rückfall, Aufräumen), `fix14` angepasst (Brutto aus tutar_kurus). Suite 65 Dateien in einem Lauf gegen :3911/:3922 (KAPBENI_TEST_INSTANZ=1, MEDYA_R2_TEST als JSON, YZ_TEST_ATTRAPPE=1, Gateway-Attrappe; vorher keine alte Instanz): 350 bestanden, 6 übersprungen, 10 Fehler nur durch 429 (kurumsal, medya_r2, fix11) → einzeln nachgelaufen grün (6/9/7).
- Deploy `fe40226` (v1.121.1), Push per Bundle über den lokalen Klon.

### 2026-12-10/11 — E2E3: Geschäftskunde mit 30-Tage-Paket, Rollenwechsel Web/App (v1.121.2, v1.121.3, keine App-Version)
Bericht `uebergabe/27-e2e3-ergebnis.md`. GO Burak 10.12.2026. Freezes `/opt/_archiv/kapbeni-freeze-20261210-*` (vor v1.121.2) und `kapbeni-freeze-20261210-225551` (vor v1.121.3).
- Konto 981 (KP-2026-0000961, Kurumsal, Kimlik bleibt `dogrulandi`, Ref `test:e2e3-bleibt`): Admin-Kontingent 54 (15 × 7 Tage, 30 Tage, Gerekçe „E2E-Test Paket 30 gün“, ohne Zahlung), 6 İlanlar (3 Web, 3 App), 3 Süper aus dem Kontingent mit „Arka planı kaldır“ (2090, 2091, 2250), alle online, `(Örnek ilan – test)`.
- **v1.121.2** `lib/geriTusu.ts`: „ausstehend“ beim Planen sofort erhöhen – „★ Süper yap“ nach dem Veröffentlichen schloss die Kasse sofort wieder.
- **v1.121.3** SellModal-Kategoriesuche mit `tuerkischFalten` („hoparlor“ fand nichts) + Suchwörter `elektrikli-el-aletleri` (matkap, darbeli, vidalama …); `yzTaniHole` fragt `/yz/tanimla` nur mit Titel/Marke/Fototext (sonst 400 im Log); YZ „Wheel“/„Tire“ ohne Fahrzeug-Begriff (< 95 %) keine Kategorie Jant & Lastik – Server `yzTaksonomi.punkte` (FORM/FAHRZEUG) und Handy-Heuristik `ilanAsistan.ts` (Saugroboter und JBL-Lautsprecher landeten bei Araba › Jant & Lastik); Hesabım-Karte: laufendes Süper + Kontingent bricht um (`.alt:has(.kb-spr-etiket)`). Test neu `zzzzzzzzzzzzzzzzzzzzzz_e2e3` (6).
- App: SPA ist in der APK gebündelt (Footer „0.20.0-testhost · Web 1.120.0“) – v1.121.2/.3 erreichen die TEST-App erst mit der nächsten APK; mobil/ unverändert, daher keine App-Version.
- Aufgeräumt: yz_bulut_aktif 0 / Limit 5 (admin_log 5231), 641/642 Kimlik `yok`, risk_bayraklari 65 gelöscht, 642 `push_benzer_super` wieder aus, Test-Admin 3 aus.

### 2026-12-11 — Fix 16: Web-Push, Bilder in Glocke/Hinweis, Kanal Öneriler, OG-Tags, Abzeichen geprüfter Kurumsal-Verkäufer (v1.122.0, v1.122.1, App 0.21.0)
Bericht `uebergabe/27-fix16-ergebnis.md`. GO Burak „bauen fehler ausmerzen“ (Befunde E2E3). Freeze `/opt/_archiv/kapbeni-freeze-20261211-004540` (vor v1.122.0).
- **Web-Push** ohne Fremdpaket (`api/src/lib/webPush.js`: VAPID ES256 + RFC 8291 aes128gcm mit node:crypto). Schlüssel `KAPBENI_VAPID_PUBLIC/PRIVATE/SUBJECT` in `/etc/kapbeni.env` (Sicherung `/etc/kapbeni.env.bak-fix16`). Tabelle `web_push_abonelik` (Migration `20261211_fix16_web_push.sql`, höchstens 10 je Konto, 404/410 löscht), `push_log.web_abo_id` + Dedupe. Endpunkte nur bekannte Push-Dienste über https (kein SSRF). `push.gonderDetay` sendet parallel an FCM und Web, gleiche Schalter/Ruhezeiten, Text in Abo-Sprache (pushCeviri), Produktbild über `kaynak` (`bild.kaynakIlanSql`/`anaFotoSql`). API: `GET /api/bildirimler/web-push/anahtar`, `POST`/`DELETE /api/bildirimler/web-push`. SPA: `public/sw.js` (push → showNotification mit Bild, Klick öffnet/fokussiert die richtige Seite), `lib/webPush.ts` (Erlaubnis nur per Klick in Hesabım › Bildirimler oder Hinweis in der Glocke, Abmelden löscht das Abo).
- **Glocke/Live**: Bild für jede İlan-bezogene Meldung (Teklif, Nachricht, Bewertung, Verkauf), eine Regel „Hauptfoto, sonst erstes“ (= freigestellte Fassung, falls aktiv) auch in teklifler/mesajlar/degerlendirme/favoriler. Teklif/Bewertung/Verkauf lösen `canli.olay` aus → Toast mit Produktbild + Ton (abschaltbar „Sessiz“, nur bei sichtbarer Seite).
- **Kanal `kb_oneri_v1` „Öneriler“** (kb_msg, Importance 4, Name in 7 Sprachen nativ + SPA) für Öneri-Pushes; Server wählt ihn erst ab `push_cihazlari.surum_kodu` ≥ 51, ältere Apps weiter `kb_fiyat_v1`.
- **OG-Tags**: Startseite statisch in `index.html` (`/og-kapbeni.png` 1200×630); `/ilan/<uuid>` und `/satici/<uuid>` per nginx (nicht im Repo, Sicherung `/root/nginx-kapbeni.com.bak-fix16`) an `api/src/routes/og.js`: og:title/description/image (Hauptbild, freigestellt falls vorhanden)/twitter:card, Menschen springen per Skript auf `#/ilan/<id>`. Teilen-Menü nutzt `/ilan/<id>`. v1.122.1: helmet-CSP/COOP der API von dieser Seite entfernt (CSP blockte das Umleitungs-Skript, Fund der Kurz-Verifikation).
- **Wasserzeichen**: „Arka planı kaldır“ setzt kein zweites Zeichen mehr (`bildVarianten(..., { zeichen: false })`, Quelle ist schon das gezeichnete _lg).
- **Hochformat** auf Karten und in der Detail-Galerie: `contain` auf weichem Hintergrund (`.kb-hoch`, IlanResim/`hochformatMarkieren`).
- **Kurumsal-Bremse**: geprüfte Kurumsal-Konten (Kimlik `dogrulandi`, aktiv) mit aktivem Süper-Kontingent dürfen `limit_kurumsal_ilan_saat` (Standard 30, Admin › Limitler) İlanlar/Stunde statt 3; alle anderen unverändert.
- **Abzeichen**: Kurumsal + Kayıtlı + Kimlik `dogrulandi` → ein grüner Block „Kimliği ve kayıtları doğrulanmış kurumsal satıcı“ vor „Yeni üye“ (Detail, Mağaza, App-Webview); schwarzer Chip „Kurumsal satıcı“ bzw. Tag „Kurumsal“ entfällt dann. Einzelverkäufer unverändert, „Nasıl doğrulanır?“ bleibt.
- Texte: `src/i18n/{de,en,ar,ru,uk,az}/fix16.ts` (20 Schlüssel).
- Tests: neu `zzzzzzzzzzzzzzzzzzzzzzz_fix16` (13, u. a. Entschlüsselung wie der Browser, Push-Dienst-Attrappe auf 127.0.0.1), `fix6` (Kanal), `fix7` (Bild auch für Nachrichten). `_hilfe.api()` gibt in der Testinstanz jeder Testdatei eine eigene X-Real-IP aus 198.18.0.0/15 → keine 429 mehr durch das gemeinsame Limit „/api 120/min“ im Gesamtlauf. Gesamtläufe (385 Tests, gegen :3911/:3922): Lauf 1 369 ok / 10 Fehler (9 × 429, 1 × fix7-Erwartung) → Test-IP je Datei + fix7 angepasst; Läufe 2–4 je 379 ok / 0 Fehler / 6 übersprungen; nach v1.122.1 Läufe 5–7 je 379 / 0 / 6. Deploy `433c074` (v1.122.0), `cf83c5e` (v1.122.1).
- **Korrektur zu Fix 15 (10.12.2026):** dort steht „16 Warenkörbe“, richtig sind **15** Warenkörbe.
- **App 0.21.0 (vc 51)**, 11.12.2026, Web v1.122.0 (433c074, `app-v0.21.0`, App-Commit 54e53c4): nativer Kanal `kb_oneri_v1` „Öneriler“ (Name/Beschreibung in 7 Sprachen) + SPA v1.122.0. SHA-256 test `59c98c0b…fa39`, testhost `f8ed3194…290d`, https://kapbeni.com/indir/KapBeni-0.21.0-test.apk, Symlink `KapBeni-test.apk` → 0.21.0, Sürüm Yönetimi android/test = 0.21.0 (51) mit „Yeni neler var“ in 7 Sprachen (Admin-API, Test-Admin 3 kurz, danach aus). Testhost-APK per `adb install -r` auf `innrdmf6e6f6fmfy`: Kanal vorhanden (Importance 4, kb_msg), Öneri-Push an 642 kam in `kb_oneri_v1` als BigPicture an.
- End-Zustand: Kampagne aus, yz_bulut_aktif 0, Test-Admins aus, 642 `push_benzer_super` aus, 981 Kimlik unverändert, keine Web-Push-Abos.

### Fix 17 – Schalter „Orijinal / Beyaz arka plan“ je Foto + einheitliche Auswahl-Optik (11.12.2026, v1.123.0–v1.123.2, App 0.22.0/0.22.1)
- **Schalter je Foto** beim Einstellen und Bearbeiten (Web und App): „Orijinal arka plan“ / „Beyaz arka plan“ unter jeder Kachel, vorher/nachher, jederzeit zurück. Für alle sichtbar; ohne Süper gesperrt (Schloss, „Süper İlan'a özel“, Weg zur Süper-Wahl). Freistellen weiter nur auf dem Gerät (ML Kit/MediaPipe).
- **Süper-Wahl im Foto-Schritt** (`iv-super-hak` „Süper hakkımı kullan (n kaldı)“, Web zusätzlich `iv-super-sec`; App nur Kontingent oder 0-TL-Startaktion) schaltet den Schalter sofort frei. Lokal freigestellt wird vor dem Veröffentlichen, übernommen beim Speichern.
- **Vormerkung statt 403**: neue Spalten `ilan_fotograflar.arka_plan_bekleyen_url/_at` (Migration `20261211_fix17_arka_plan_bekleyen.sql`). `POST …/arka-plan` mit `bekleyen=1` ohne aktives Süper → 202, Datei liegt vorgemerkt; `superIlan.superUzat` übernimmt sie in derselben Transaktion (Kontingent und Zahlung), Original bleibt (`orijinal_url`). `lib/arkaPlanBekleyen.js` (uygula, dosyaSil mit Referenzprüfung, Cron räumt Vormerkungen > 30 Tage). Serverprüfung Süper bleibt; Fremde sehen keine Vormerkung; Archiv/Kontolöschung/Bild-Entfernen nehmen sie mit. Lokal geschnittene Rohbilder (`yerel=1`) bekommen das Wasserzeichen auf dem Server.
- **Einheitliche Auswahl-Optik** zentral am Ende von `styles/kb.css`: nicht gewählt weiß mit grauer Haarlinie und dunkler Schrift, gewählt `--sec:#167A45` mit weißer Schrift (≈ 5,4 : 1) und Haken; Mehrfachauswahl (Teslim şekli) als Kästchen + Hinweis „İkisini birden seçebilirsin.“; gilt für kb-chip/kb-fchip/kb-sec/iv-ch/iv-seg/Sprach-Radios/Schalter; dunkle Dialoge `kb-sec-dk`. Primärknöpfe unverändert.
- v1.123.1: Schalter untereinander (Beschriftung einzeilig). v1.123.2: nach eingelöstem Süper-Hak keine Frage „Süper İlan'a çevirmek ister misiniz?“ mehr (Fund im Handy-Durchklick).
- Texte: `src/i18n/{de,en,ar,ru,uk,az}/fix17.ts` (30 Schlüssel). Tests: neu `zzzzzzzzzzzzzzzzzzzzzzzz_fix17` (6), angepasst `fix8b_p3`, `fix16`.
- Gesamtläufe (391 Tests, gegen :3911/:3922) nach dem letzten Fix (v1.123.2): Läufe 1–3 je 385 ok / 0 Fehler / 6 übersprungen. Deploy `390d173` (v1.123.0), `8fb00a5` (v1.123.1), `6d608dd` (v1.123.2).
- Durchklick Web (981 Kontingent → #2891 „TEST Fix17 Kırmızı Kupa – beyaz arka plan (Web)“, Süper + `_ap`; Gegenprobe 641 gesperrt, AR/RTL geprüft; Web-Push-Knopf/Glocke mit Produktbild/Live-Toast ohne Browser-Erlaubnis) und Handy (642 mit kurzzeitiger Kimlik `test:f17` und Kontingent #105, beides zurückgenommen → #2892 „TEST Fix17 Mavi Vazo - beyaz arka plan App“, Bearbeiten Orijinal↔Beyaz über den Server, Gegenprobe ohne Hak). Bericht `kapbeni/uebergabe/27-fix17-ergebnis.md`.
- **App 0.22.0 (vc 52)** (`app-v0.22.0`, App-Commit 938e9a1, SPA v1.123.1) und **App 0.22.1 (vc 53)** (`app-v0.22.1`, f87f050, SPA v1.123.2). SHA-256 0.22.1 test `b0c733e9…5ed9`, testhost `c49cee97…68ed`; https://kapbeni.com/indir/KapBeni-0.22.1-test.apk, Symlink `KapBeni-test.apk` → 0.22.1, Sürüm Yönetimi android/test = 0.22.1 (53), „Yeni neler var“ in 7 Sprachen (Test-Admin 3 kurz, danach aus). Testhost 0.22.1 per `adb install -r` auf `innrdmf6e6f6fmfy`.
- Offen/Funde außerhalb: İl-Feld (Web) hängt Getipptes an den vorbelegten Ort an („İzmirAnkar“).
- End-Zustand: Kampagne aus, yz_bulut_aktif 0, Test-Admins aus, 981 Kimlik unverändert, 641/642 Kimlik `yok`, keine Web-Push-Abos.
- **Nachtrag Fix 17 (11.12.2026 abends, v1.123.3 `e02d300`, v1.123.4 `c9f1506`)**: `components/Combobox.tsx` (İl, İlçe, Marke, Auswahlmerkmale). Getipptes ersetzt den vorbelegten Wert, statt ihn zu verlängern (vorher „İzmirAnkar“ ohne Vorschläge). Beim Fokus wird markiert, nur solange noch nicht getippt wurde; greift die Markierung nicht (WebView), ersetzt das erste Getippte den alten Wert; Löschen bleibt Löschen. Test in `fix17` ergänzt (7 Tests). Geprüft in Web und App, İl und İlçe.
- Handy-Nachtest des Fixes aus v1.123.2 mit App 0.22.3: 642 (Kimlik `test:f17b`, Kontingent #121, beides zurückgenommen) → #3134 „TEST Fix17b Kupa - Nachtest App“, Süper-Hak + Beyaz übernommen, keine Süper-Frage mehr; Gegenprobe ohne Hak gesperrt; Auswahl-Optik in allen İlan-ver-Schritten geprüft.
- **App 0.22.2 (vc 54)** `app-v0.22.2` (c7b6e23, nur gebaut) und **App 0.22.3 (vc 55)** `app-v0.22.3` (1a4c41d, SPA v1.123.4). SHA-256 test `e2e69467…583b`, testhost `fda5d888…9392`; Symlink `KapBeni-test.apk` → 0.22.3, Sürüm Yönetimi android/test = 0.22.3 (55) (Test-Admin 3 kurz, danach aus), Testhost per `adb install -r`.
- Gesamtläufe nach v1.123.4: Läufe 1–3 je 392 Tests: 386 ok / 0 Fehler / 6 übersprungen. End-Zustand wie oben, 642 Kimlik `yok`.

### 11.12.2026 – Fix 17 Nachtrag 2 und Fix 17d (Web v1.123.5/v1.123.6, App 0.22.4/0.22.5)
- Nachtrag 2 (Burak „Ja, alle drei“): Kategorie-Leiste („Tüm kategoriler“ ohne Auswahl grün, gewählte Kategorie grün mit Haken, aria-pressed), Unterkategorie-Pillen im İlan-ver-Schritt 1 (weiß, graue Linie) und Zustimmungs-Kästchen in Schritt 5 (weiß mit grauer Linie, angehakt grün mit weißem Haken, Fehler rot umrandet) in der Auswahl-Optik. Block „Fix 17 Nachtrag 2“ am Ende von styles/kb.css.
- Fix 17d (dringend): Die zentrale Auswahl-Klasse hieß „kb-sec“, das ist aber auch die <section>-Klasse der Startseite. Folge seit v1.123.0 / App 0.22.x: Startseiten-Abschnitte (Trend Kategoriler, Süper İlanlar …) wurden als Inline-Flex-Knopf mit Rahmen gezeichnet, Layout verzerrt. Burak hatte das App-Update 0.22.3 (android/test, KapBeni-0.22.3-test.apk = normale App com.kapbeni.app) angenommen. Behoben: Auswahl-Klasse heißt jetzt **kb-wahl** (kb-wahl-dk); neuer fix17-Test verhindert Auswahl-Stile auf .kb-sec.
- App 0.22.5 (vc 57) in Sürüm Yönetimi android/test, SHA 04bea0bf…25f; testhost 36e09f9b…3e9 auf dem Handy. App 0.22.4 wurde getaggt, aber nicht veröffentlicht (enthielt noch die Kollision).
- Konto 547 (b.oezarikan@googlemail.com; b.oezarikan@gmail.com gibt es nicht) auf Buraks Wunsch über „Ücretsiz kontenjan tanımla“: Kontingent #137, 10 Einheiten, 30 Tage, Gerekçe „Burak Test Arka plan“. Sonst nichts geändert.
- Test-İlan #3453 „TEST Fix17d Kupa boyanmis“ (642) bleibt.

### 12.12.2026 – Fix 17e (Web v1.123.7, App 0.22.6)
- Burak: gewählter Kategorie-Chip (auch „Tüm kategoriler“) auf Startseite und Keşfet in Markenrot statt grün. Umgesetzt als Variante der Auswahl-Optik: Container-Klasse **kb-wahl-marke** setzt --wahl-an auf --marke-an (#D32F2F); die Regeln „gewählt“ nutzen background:var(--wahl-an,var(--sec)). Gesetzt an KategoriLeiste (.kb-cats) und Keşfet-Unterkategorien (.kb-subcats). Formular-Auswahlen (İlan ver, Filter, Raster/Liste, Hesabım, Zustimmung) bleiben grün.
- Kontrast: Weiß auf --red #E53935 nur 4,2:1, deshalb #D32F2F (5,0:1, AA); Grün #167A45 5,4:1. Im fix17-Test geprüft.
- İlan-ver-Startkarte „Yapay zekâ desteğiyle / Kendim seçerim“: weiß mit grauer Linie, gewählt (Foto-Quelle offen, aria-pressed) grün mit weißem Haken; das feste „on“ ist weg.
- App 0.22.6 (vc 58) in Sürüm Yönetimi android/test (SHA 81a4f6ca…0e33), testhost auf dem Handy (642).

### 12.12.2026 – Fix 18: Kategoriebaum nach Google Product Taxonomy (Web v1.124.0/v1.124.1, keine App-Version)
- Burak GO mit 6 Entscheidungen: Google-Namen nie sichtbar (Google-ID nur intern: Zuordnung, YZ, structured data), eigene Namen in 7 Sprachen; anlegen bis Ebene 3, Ebene 4 nur technisch (bei Bedarf über Admin); 18 Hauptkategorien bleiben Ebene 1; Mode Kadın/Erkek/Çocuk bleibt Ebene und zusätzlich Filter; neu „İş Dünyası & Sanayi“ und „Hizmetler / Özel Ders“ (keine İş İlanları, keine Tier-Sahiplendirme); Prüffälle inaktiv (Kontrolliste), 81 ausgeschlossene Knoten nicht angelegt.
- Migrationen `api/migrations/20270101_01_fix18_schema.sql` (google_id, google_eslesme, kaynak, yol int[] + GIN, kontrol, kontrol_grund, es_anlamlar; level 1–4; Trigger trg_kategori_yol / trg_kategori_yol_alt, „En fazla 4 seviye“), `_02_..._google_taksonomi_seed.sql` (5595 Knoten: normal 5087, pruefen 427, haric 81), `_03_..._kategoriler.sql` (Prüfblock: keine Kategorie-ID geändert, kein İlan umgehängt, geschützte İlanlar unverändert), `_04_..._kontrol_grund.sql` (Prüfgründe TR). Erst auf DB-Kopie, dann echt. Freeze `/opt/_archiv/kapbeni-freeze-20261212-002818`.
- Kategorien vorher 461 (18/118/325), nachher 2112: Ebene 1 20, Ebene 2 303, Ebene 3 1789, Ebene 4 0; 21 inaktiv in der Kontrolliste (Tıbbi ürün 12, Kolluk 3, Etkinlik bileti, Bebek maması, Göğüs pompası, Külçe & Sikke, Sinyal kesiciler, Yabani ot ilacı). Hizmetler 82 Knoten. 1933 mit Google-ID, 1651 mit Synonymen (ASCII-Varianten).
- API: Baum `altKategoriler → detaylar → cocuklar`, Synonyme `es`; Doppelfeld `alt_kategoriler` entfernt (v1.124.1, 1,6 MB → 0,78 MB). Teilbaum-Abfragen über `yol @> ARRAY[id]` (ilanlar, ilanlar-ekstra, arama, benzerSuper). Meili: Kette aus yol, `oz.cinsiyet` aus der Mode-Kategorie, Neuaufbau. OG/JSON-LD: category + google_product_category, `product:category`.
- YZ zweistufig (`lib/yzKategori.js`): Stufe 1 Ebene ≤ 2, dann `teilbaumWahl` (nur Text) im Teilbaum.
- SPA: `data/kategoriAgac.ts` (Ebene 4, Synonyme), SellModal (Suche mit Synonymen, Namenstreffer zuerst, Ebene-4-Wahl), Discover (Pfad bis 4), KategoriGezgini (max. 12 + „+n daha“). Texte `src/i18n/{de,en,ar,ru,uk,az}/fix18.ts`.
- Admin: Filter Kontrolliste/Google/Ebene + Suche, Kennzeichen KONTROL LİSTESİ / G-ID / Ebene, „+ Alt“ bis Ebene 4 mit Google-Zuordnung (`GET /admin/api/kategoriler/:id/google-alt`), Warnung beim Freischalten, admin_log.
- Tests: neu `zzzzzzzzzzzzzzzzzzzzzzzzz_fix18` (7); angepasst `fix8b_p2`, `e2e3`. Gesamtläufe nach dem letzten Fix: Läufe 1–3 je 402 Tests: 396 ok / 0 Fehler / 6 übersprungen.
- Durchklick Web (Keşfet 3 Ebenen, Filter Geschlecht Damen, Admin: Etkinlik Bileti frei und wieder aus, Test-Admin 3 kurz, danach aus) und Handy (Test-App 642: Keşfet 3 Ebenen, İlan ver Suche „akulu matkap“ → Ebene 3, Entwurf verworfen). Screenshots `uebergabe/27-f18-*.jpg`, Bericht `uebergabe/27-fix18-ergebnis.md`.
- Offen: kein Handy-TEST-İlan mit YZ (kein Testfoto auf dem Gerät, private Fotos tabu); Ebene-4-Wahl/„+n daha“ in der App erst mit dem nächsten APK-Bau; Anwalt-Frage Google-Taxonomie (genehmigungen.md Zeile 14).
- End-Zustand: Kampagne aus, yz_bulut_aktif 0, Test-Admins aus, 642 Kimlik unverändert.

## 12.12.2026 – E2E4 gemischter Test (Web + App, Rollenwechsel) – v1.124.2 / v1.124.3, App 0.22.7 / 0.22.8

- Ablauf: Gewerbe 981 (Kontingent 54) verkauft, 641 (Web) und 642 (App) kaufen. Runde A Web 981 → App 642 (İlan 4247), Runde B App 981 → Web 641 (İlan 4329, Gegenangebot 1.700 angenommen; 4331 abgelehnt). Bewertungen beidseitig (212/213, 217/218 yayinda). İlanlar 4247–4249 (Web), 4329–4331 (App), alle online; Süper mit Beyaz: 4247, 4248, 4329.
- Fixes v1.124.2 (`18cbfbf`): F1 Link „Uygulama“ im İlan-Formular öffnet `/#/uygulama` in neuem Tab; F2 Hinweis „yasaklı“ aus der Foto-Erkennung wird im Vorschlagsfeld gezeigt und nach neuem Foto zurückgesetzt; F3 Açıklama-Vorschlag ohne „Kategori: …“; F5 Details zeigt die Beschreibung auch, wenn sie nur im Detail-Endpunkt steht; F6 Bewertungsfenster (DegerlendirmeSheet) liegt außerhalb von `icerik()` – blieb nach dem Senden leer stehen (Web + App).
- Fixes v1.124.3 (`6cb399e` + Release): F2b Cloud-Ergebnis ersetzt „Bu fotoğraftan öneri çıkmadı“; F7 Kategoriesuche im Formular nach Wörtern („kamp cadir“, „bluetooth hoparlor“ fanden nichts); F9 Synonyme gamepad/oyun kolu/joystick → Konsol Aksesuarları, playstation/xbox → Oyun Konsolu.
- F8 (Einstellung, admin_log): `yz_otomatik_alt_aktif`/`yz_otomatik_ana_aktif` = 0, weil die Foto-Erkennung neue Kategorien anlegte; 2586 „Çanta & Aksesuar“ (Gamepad als „Bag“) deaktiviert, 2585 „Bluetooth Hoparlör“ unter Ses Sistemleri bleibt (İlan 4329) – Entscheidung Burak.
- App 0.22.7 (vc 59) und 0.22.8 (vc 60), Sürüm Yönetimi android/test = 0.22.8, `KapBeni-test.apk` → 0.22.8 (SHA 4f2b8b83…5927). Testhost 0.22.8 auf dem Handy, angemeldet als 642.
- Push: kb_mesajlar_v1, kb_teklifler_v1 (Ton kb_msg), Öneri kb_oneri_v1 mit Bild (BigPicture 500×356) an 642 nach Zustimmung in der App, Zustimmung danach per API wieder aus.
- Test `zzzzzzzzzzzzzzzzzzzzzzzzzz_e2e4` (8). Gesamtläufe auf v1.124.3: Läufe 1–3 je 410 Tests: 404 ok / 0 Fehler / 6 übersprungen. Freezes `/opt/_archiv/kapbeni-freeze-20261212-015012` und `-023823`.
- Bericht `uebergabe/27-e4-ergebnis.md`, Screenshots `uebergabe/27-e4-*.png|jpg`.
- End-Zustand: Kampagne aus, yz_bulut_aktif 0 / Limit 5, Test-Admin aus, 641/642 Kimlik „yok“, push_benzer_super 642 aus.

## 12.12.2026 – Fix 19 + E2E5 gemischter Test (Web v1.125.0 / v1.125.1, App 0.23.0 / 0.23.1)

- Burak GO Fix 19: YZ-Kategorieanlage wieder an (`yz_otomatik_alt_aktif`/`_ana_aktif` = 1, admin_log), Anlage-Logik geschärft (`lib/yzKategori.js`: erst Suche im 2112er-Baum inkl. Synonyme und Google-Zuordnung, Sperrbereiche, keine Dubletten, Platz an der fachlich richtigen Stelle, Name in 7 Sprachen, Synonyme inkl. ASCII, Google-ID wenn zuordenbar; `lib/yzTaksonomi.js`: Anlage nur mit Textbeleg, Gamepad-Etiketten). Admin „YZ ile oluşturulan“ mit canlı yol, G-ID, Taşı/Pasif. 2585 bleibt, 2586 „Çanta & Aksesuar“ bleibt pasif, Gamepad → Oyuncu Donanımları.
- Fix 19 Optik: Plus-FAB immer rund (`--plus:54px`, `.flach` 44px), „Adın nasıl görünsün?“ in grüner kb-wahl-Optik (DegerlendirmeSheet), „Bu kategoriye geç“ nur einmal (SellModal), keine Beden bei Kamp (Migration `20270102_01_fix19_yz_kategori_beden.sql`), Keşfet-İl-Filter mit 700 ms Pause. Test `zzzzzzzzzzzzzzzzzzzzzzzzzzz_fix19`.
- E2E5-Fixes v1.125.1: E5-F1 Lücken-Schwelle `min − 0,1` (echte Lücken wurden nie angelegt), E5-F2 Synonym „türk kahvesi“ nur noch „türk kahvesi makinesi“ (Migration `20270102_02_e2e5_turk_kahvesi.sql`), E5-F3 App-Text-Erkennung wartet 50 s, E5-F4 reine Bildbegriffe höchstens 0,74 (nur Vorschlag) und keine lokale Vorwahl bei Unsicherheit, E5-F5 lange Vorschlags-Chips brechen um (`kb-chip-umbruch`). Test `zzzzzzzzzzzzzzzzzzzzzzzzzzzz_e2e5` (5).
- YZ live neu angelegt: 2621 „Nazarlık“ (Ev & Yaşam › Ev Dekorasyonu, G 696) und 2622 „Çay & Kahve Gereçleri“ (Ev & Yaşam › Mutfak Gereçleri & Sofra, G 638), je 7 Sprachen, admin_log 10536/10539. Keine neue Hauptkategorie live (nur im Test).
- İlanlar 981 (alle online): Web 4582 Cezve (Süper+Beyaz), 4583 Nazar, 4584 Kamp Çadırı; App 4585 Cezve (Süper+Beyaz), 4586 Gamepad, 4587 Panasonic Matkap. Kontingent 54: 6 von 15 frei, keine Bestellung/Rechnung.
- Rollenwechsel: Runde A Web 981 → App 642 (4582: Teklif 380, Karşı 420, Kabul, Kargo, Bewertungen beidseitig; 4583: Red), Runde B App 981 → Web 641 (4585: Teklif 1.600, Karşı 1.800, Kabul, Elden, Bewertungen beidseitig; 4586: Red). 4582/4585 danach wieder auf aktif gesetzt.
- Push: 8 Kanäle (kb_msg), Öneri kb_oneri_v1 BigPicture an 642, Zustimmung danach aus. Nach dem Update auf 0.23.1 FCM einmal SERVICE_NOT_AVAILABLE, nach App-Neustart registriert. Web: Glocke mit Bild, Ton kb_msg.mp3, Web-Push-Knopf sichtbar, Erlaubnis nicht erteilt. AR (RTL) Web + App, DE Web.
- App 0.23.0 (vc 61) und 0.23.1 (vc 62), Sürüm Yönetimi android/test = 0.23.1, `KapBeni-test.apk` → 0.23.1. Testhost 0.23.1 auf dem Handy, angemeldet als 642.
- Gesamtläufe auf v1.125.1: erster Durchgang je 1 Fehler (fix5 Punkt 7: 4582/4585 nach SQL-Reset „satildi→aktif“ nicht im Meili-Index), nach `syncListing` Läufe 1–3 je 426 Tests: 420 ok / 0 Fehler / 6 übersprungen.
- Bericht `uebergabe/27-e2e5-ergebnis.md`, Screenshots `uebergabe/27-e2e5-*.png|jpg`.
- End-Zustand: Kampagne aus, yz_bulut_aktif 0 / Limit 5, yz_otomatik_* 1, yz_kategori_kullanici_gunluk 2, Test-Admin aus, 641/642 Kimlik „yok“, push_benzer_super 642 aus.

## 12./13.12.2026 – Fix 20: Araç, Emlak, Kiralama ausgeblendet + Front-Auswahl rot (Web v1.126.0 / v1.126.1, App 0.24.0)

- Burak: „komplet weg Kiralik arac und immobilien … nur ausblenden an front ui und auf der app“, wieder einblenden, wenn geklärt. Nichts gelöscht.
- Schalter in `site_ayarlari` (Standard 0, Migration `20270103_01_fix20_bereiche.sql`): `bereich_arac_goster` (Wurzeln araba, motosiklet, diger-araclar – Motosiklet/Diğer Araçlar seit v1.126.1), `bereich_emlak_goster` (emlak, inkl. Günlük Kiralık / 7464), `bereich_kiralama_goster` (kiralama). Admin: Kategoriler › „Bölüm görünürlüğü“ (`/admin/api/kategoriler/bolumler`, admin_log `kategori.bolum`), Badge „BÖLÜM KAPALI“.
- Zentral `api/src/lib/bereich.js` (Cache 5 s nur in API/Admin-Prozessen): `oeffentlichSql()` blendet İlanlar der Bereiche aus (Listen, Zähler, Detail 404 für Fremde), Kategorien-Baum/flat, Slider, Suche (Meili `ana_kat NOT IN`, Index bleibt vollständig), Vorschläge, Filterfelder. POST/PUT `/api/ilanlar` → 403 `bereich_kapali` („Bu kategoride şu anda ilan verilemiyor.“). YZ: Bereiche inaktiv, Sperrliste (ganze Wörter) + Ähnlichkeit gegen Neuanlage. Schalter 1 = alles wie vorher inkl. „Yakında“.
- İlanlar in den Bereichen (unverändert): Araç 5 (öffentlich war nur 826, Burak, „Aneng SZ303 Ampermetre“ – vermutlich falsch einsortiert, Burak: „So lassen“, nicht umsortiert), Emlak 2, Kiralama 1 (Testkonten); Motosiklet/Diğer Araçlar 0.
- Front-Auswahl rot (`kb.css`, `--wahl-an:var(--marke-an)`): Chips/Toggles für Ansicht, Filter, Sortierung (Startseite, Keşfet, Kategorie, Mağaza, Favoriten). Formular-Auswahlen bleiben grün (`kb-wahl`, `role=radio/checkbox`, `kb-wahl-form`, İlan ver). `kb-sec` nie Auswahl-Stil. AuthModal-Kurumsal-Text ohne Araç/Emlak, solange ausgeblendet. Neue Texte in 7 Sprachen (`i18n/*/fix20.ts`).
- Tests: `zzzzzzzzzzzzzzzzzzzzzzzzzzzzz_fix20` (9, je Schalter 1→0 über Admin-API), `_hilfe.bereicheAc()` für Altdateien (m_durum_marka, y_sabit_fiyat, z_arama, zz_vitrin), lädt den Bereichs-Cache auch im Testprozess.
- Gesamtläufe: auf v1.126.0 je 1 Fehler (z_arama PG-Rückfall: Bereichs-Cache im Testprozess) → Fix 20.1; auf v1.126.1 fix8b_p1/p2 (erste freie Kategorien in Araba/Motosiklet) → Hook (`2ec2ad9`); danach Lauf 1 ein R2-Ausreißer (zzzz_medya_r2, extern), Läufe 2–4 hintereinander je 435 Tests: 429 ok / 0 Fehler / 6 übersprungen.
- Deploy: v1.126.0 (`b327474`), v1.126.1 (`58c166f`, Motosiklet + Diğer Araçlar zu Araç), Test-Commit `2ec2ad9`. Freeze `/opt/_archiv/kapbeni-freeze-20261212-222156`.
- App 0.24.0 (vc 63, `app-v0.24.0`), Sürüm Yönetimi android/test = 0.24.0, `KapBeni-test.apk` → 0.24.0. Handy nicht benutzt (Ders-App), Retest auf dem Handy offen.
- Bericht `uebergabe/27-fix20-ergebnis.md`, Screenshots `uebergabe/27-f20-01…09.png` (inkl. Admin-Karte und Schalter Araç 1 → 0).
- End-Zustand: alle drei Bereichs-Schalter 0, Kampagne aus, yz_bulut_aktif 0 / Limit 5, yz_otomatik_* 1, Test-Admin aus.

## 13.12.2026 – Fix 21: Firmendaten + Fix 22: „İlanlarımı indir“ (Web v1.127.0 / v1.127.1, App 0.25.0)
- Fix 21: Migration `20270104_01_fix21_firmendaten` setzt `sirket_*` (Unvan COMPENDUS BİLİŞİM TEKNOLOJİLERİ İTHALAT VE İHRACAT LTD. ŞTİ., Akdeniz Konutları 7, C-Blok, Kat 3, Daire 5, 33210 Mezitli / Mersin, MERSİS 0211109430300001, VKN 2111094303 / İstiklal, Ticaret Sicil 51048, KEP, info@compendus.com, Tel 0(324) 606 05 23) mit admin_log. Oda leer → Künye-Zeile entfällt. Footer zeigt VKN, Vergi dairesi, MERSİS, Sicil, KEP; Hakkımızda + MERSİS/Sicil; Rechtstexte nur Token gefüllt. Rückfall `data/sirket.ts` (+ `ulke`, `telHref`). Keine Handynummer, keine 0850. Mail/Rechnung (`bilgiMail.js`, `fatura.js`, `belgeHtml.js`) unverändert.
- Fix 22: `POST /api/ilan-disa-aktarim` (nur angemeldet, eigene İlanlar, 3 je 24 h, Link-Sitzungen gesperrt), `GET /:id`, `GET /indir/:token` (Token nur als SHA-256, 15 min, danach `temizle()` jede Minute). Tabelle `ilan_disa_aktarim`, Ablage `/var/lib/kapbeni/ilan-disa-aktarim` (0700). ZIP (`lib/zipYaz.js`, ohne Fremdpaket): `ilanlar.json`, `ilanlar.csv` (BOM, „;“, Formel-Schutz), `ilanlar/<no>-<titel>/foto-NN.jpg` (1200, mit Zeichen) + `foto-NN-filigransiz.jpg` (480, ohne; Originale werden nicht gespeichert). Keine Nachrichten/Teklifler/Bewertungen/Videos/Arşiv. admin_log `ilan.disa_aktarim(_indir)` nur Zähler. UI `components/kb/IlanDisaAktar.tsx` in Hesabım › İlanlarım und Ayarlar › Hesap, Texte `i18n/*/fix22.ts`. App: Teilen-Dialog.
- Fix 22.1 (v1.127.1): Download hinter nginx/Cloudflare zählt über Stream-Ende (`finish` blieb aus); `klasor` null ohne Fotos.
- AGB: kein Verbot, İlanlar woanders zu veröffentlichen (Lizenz nicht exklusiv, nur Laufzeit). Für den Anwalt: Datenbank-Satz in Kullanım Koşulları, Wasserzeichen-Verbote anderer Plattformen.
- Tests `zzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_fix21_22` (8). Gesamtläufe (443 Tests): Lauf 1 (v1.127.0) grün; Lauf 2 ein R2-Ausreißer (zzzz_medya_r2, medya_r2-Zählung 3 statt 4, nicht Fix 21/22); Läufe 3–5 auf v1.127.1 hintereinander je 437 ok / 0 Fehler / 6 übersprungen.
- Deploy v1.127.0 (`2a11152`), v1.127.1 (`b9e0ccd`). Freeze `/opt/_archiv/kapbeni-freeze-20261213-003823`. Chrome-Durchklick mit Testkonto 981 (21 İlanlar, 22 Fotos, 1,9 MB).
- App 0.25.0 (vc 64, `app-v0.25.0`), Sürüm Yönetimi android/test = 0.25.0, `KapBeni-test.apk` → 0.25.0 (+ `-testhost.apk`). Handy nicht benutzt, Retest offen.
- Bericht `uebergabe/27-fix21-22-ergebnis.md`, Screenshots `uebergabe/27-f21-*.jpg`, `27-f22-*.jpg`.
- End-Zustand: Bereichs-Schalter 0, Kampagne aus, yz_bulut_aktif 0 / Limit 5, yz_otomatik_* 1, Test-Admins aus.

## 13.12.2026 – Fix 23: Rechtstexte an den echten Stand, ehrliches Kurumsal-Abzeichen, eigene Musterfotos (Web v1.128.0 / v1.128.1, App 0.26.0)
- Rechtstexte neu (alte Fassungen in `pages/legal/arsiv/`, sha256 in `surumler.json`): kvkk 2.4, acik-riza 2.2, cerez-politikasi 2.2, gizlilik-politikasi 2.2, ilan-verme-kurallari 1.1, kullanim-kosullari 2.3, kunye 1.1, hak-ihlali-bildirimi 2.2, alisveris-ipuclari 1.2, iade-ve-cayma 2.2, kurumsal-uyelik-sozlesmesi 2.2. Automatische Kontrollen ehrlich (Anthropic ABD: İlan-Text, bis 3 Fotos, Chat-Text; markiert nur, Foto-Treffer → `moderasyonda`). KVKK m.9: Server in NL, Empfänger einzeln, Grundlage SCC (noch nicht unterschrieben, `genehmigungen.md` #4). Açık rıza mit Yüz karşılaştırması (KVKK m.6). Çerez-Tabelle nach KVKK-Rehber. 5651 m.9 nicht mehr Grundlage (TMK m.24–25). Keine erfundenen Platzhalter (VERBİS, Gerichtsstand, Paket-Erstattung weggelassen); Yürürlük entfällt ohne Datum.
- Abzeichen Kurumsal „Kimliği doğrulanmış kurumsal satıcı“ (7 Sprachen, `i18n/*/fix23.ts`), Hızlı İlan „otomatik olarak işaretlenir“ statt „reddeder“. Farbe #E53935 bleibt (ΔE2000 8,4 zu letgo #FF3F55).
- Musterfotos: `api/scripts/ornek-gorsel-yenile.js --uygula` ersetzte 107 Fotos in 84 Muster-İlanlar durch eigene „ÖRNEK“-Bilder (1/547/548 ausgeschlossen), Sicherung `/opt/_archiv/kapbeni-ornek-fotos-vor-fix23-20261213023111.tar.gz`. Freeze `/opt/_archiv/kapbeni-freeze-20261213-022936`. Achtung: `seed-testkunden.js` nutzt weiter `seed-fotos/` → nach erneutem Seed das Skript wieder laufen lassen.
- v1.128.1 (`0292da6`): Gesamtlauf auf v1.128.0 3× rot (fix23-Test: echte Schlüssel `kb_ilan_taslak_…` in der Çerez-Tabelle; dazu „uygun güvence“ in KVKK §9 gegen die Regel „nirgends güvence“). Text „aktarım aracı“, Çerez-Dauer „kayıt silinene kadar“, sha256 nachgezogen, Test blendet die Schlüsselnamen aus.
- Tests `zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_fix23` (6). Gesamtläufe auf v1.128.1 3× grün: je 449 Tests, 443 ok / 0 Fehler / 6 übersprungen. Gepusht `0292da6`, Tags `v1.128.0`, `v1.128.1`.
- App 0.26.0 (vc 65, `app-v0.26.0`, SPA v1.128.1), SHA-256 test `c32e1101…7958`, testhost `dff1f218…d606`; https://kapbeni.com/indir/KapBeni-0.26.0-test.apk, Symlink `KapBeni-test.apk` → 0.26.0 (+ `-testhost.apk`), Sürüm Yönetimi android/test = 0.26.0 (65) mit „Yeni neler var“ in 7 Sprachen (Test-Admin 3 kurz, danach aus). Handy nicht benutzt, Retest offen.
- Bericht `uebergabe/28-fix23-ergebnis.md`. Offen für Burak: SCC unterschreiben/melden oder Claude-Moderation abschalten, VERBİS, Paket-Erstattung, Yürürlük-Datum mit Prod.
- End-Zustand: Bereichs-Schalter 0, Kampagne aus, yz_bulut_aktif 0, yz_otomatik_* 1, Test-Admin 3 aus.

## 13.12.2026 – Fix 24: Cayma hakkı und İade talebi für kostenpflichtige Pakete (Web v1.129.0, App 0.27.0)
- GO Burak („ja genauso bauen damit der Kunde und wir rechtlich abgesichert sind“). Grundlage 6502 / Mesafeli Sözleşmeler Yönetmeliği m.15/1-ğ.
- Pflicht-Haken vor jedem Kauf (`components/CaymaOnay.tsx` in `SuperKasse.tsx`): „Hizmetin hemen başlamasını onaylıyorum; başladıktan sonra cayma hakkımın olmadığını biliyorum.“ Server (`routes/odeme.js`) ohne `onaylar.cayma_feragat` → 400 `{alan:'cayma'}` (nicht im Kampagnenweg). Nachweis in `siparis_onaylari` (belge `cayma_feragat`, surum '1', sha256 des TR-Texts, neue Spalten `metin`, `dil`, dazu user, Zeit, IP, UA), geschrieben in `PS.olustur` (Option `cayma`).
- `lib/caymaHakki.js`: Beginn je kalem_tipi (Süper/Sepet sofort, Kurumsal-Kontingent ab 1 Birim, Paket ab 1 İlan hakkı, Kredi ab Ausgabe); İade talebi nur bezahlt, > 0, ≤ 14 Tage, nicht begonnen, ohne İade/Antrag. Tabelle `siparis_iade_talepleri` (Migration `20270105_01_fix24_cayma.sql`, Freeze `/opt/_archiv/kapbeni-freeze-20261213-125120`). `GET /odeme/siparislerim` liefert `iade_talebi`, `POST /odeme/siparis/:no/iade-talebi`. Hesabım › Siparişlerim: „İade talep et“ (`IadeTalepSheet.tsx`), Status-Abzeichen; „İptal et“ (30 %) ausgeblendet, solange ein Antrag möglich ist oder läuft. Admin › İadeler: Block „İade talepleri“ (`/admin/api/iadeler/talepler[/:id]`, Modul finans, Reddet nur mit Grund) – **nur Vermerk, keine Auszahlung**.
- Rechtstexte (Archiv + sha256 in `surumler.json`): mesafeli-satis 2.3, on-bilgilendirme 2.3, iade-ve-cayma 2.3, kullanim-kosullari 2.4, kurumsal-uyelik-sozlesmesi 2.3 (Kurumsal: ungenutzte Pakete 14 Tage vertraglich erstattbar). Übersetzungen `i18n/*/fix24.ts` (22 Schlüssel).
- Tests `zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_fix24` (7); ONAY in odeme/gateway/fix12/fix13 um `cayma_feragat`. Gesamtläufe auf v1.129.0 3× grün: je 456 Tests, 450 ok / 0 Fehler / 6 übersprungen. Gepusht `933f1a2`, Tag `v1.129.0`.
- App 0.27.0 (vc 66, `app-v0.27.0`, SPA v1.129.0), SHA-256 test `3ff38259…30ea`, testhost `3f0decb5…0f65`; https://kapbeni.com/indir/KapBeni-0.27.0-test.apk, Symlink `KapBeni-test.apk` → 0.27.0, Sürüm Yönetimi android/test = 0.27.0 (66) mit „Yeni neler var“ in 7 Sprachen (`/root/kp-f24-surum.js`, Test-Admin 3 kurz, danach aus). Handy nicht benutzt.
- Bericht `uebergabe/28-fix24-ergebnis.md`. Offen für Burak: 30-%-Selbststorno (`musteri_iptal_acik`) widerspricht „begonnen = keine Erstattung“; keine Mail/Push beim Antrag; anteilige Erstattung rechnet der Admin von Hand.
- End-Zustand: Bereichs-Schalter 0, Kampagne aus, yz_bulut_aktif 0, yz_otomatik_* 1, Test-Admin 3 aus.

## 13.12.2026 – Fix 25: Seed-Skripte nur mit eigenen ÖRNEK-Bildern (Web v1.129.1, keine App-Version)
- GO Burak. Nur Staging. Die Seed-Skripte wurden **nicht** neu ausgeführt, die bestehenden Daten sind unverändert.
- Neu `api/src/lib/ornekGorsel.js`: Musterbild aus Fix 23 (Fläche, Pille „ÖRNEK“, Titel, „Örnek görsel · gerçek ürün fotoğrafı değildir“), `KORUNAN` = [1, 547, 548], `ACIKLAMA_GORSEL`, Namensregel `dosyaAdi()` → `<uuid>_ornek<n>_lg.webp`.
- Die folgenden Skripte erzeugen nur noch ÖRNEK-Bilder. Es gibt keinen Fotoordner und keinen Download mehr:
  - `seed-testkunden.js`: 1 Bild, bei archivierten İlanlar 1–3; `platzhalterBild` entfernt; der Beschreibungstext nennt keine Fremdquelle mehr.
  - `testilan-fotolar.js`: Datei `<uuid>_ornek8`.
  - `ornek-ilanlar.js`: Aufruf jetzt `--olustur | --sil` statt `<fotoordner>`, PNG über `POST /api/ilanlar`.
  - `ornek-gorsel-yenile.js`: nutzt die Bibliothek, erzeugt dasselbe Bild wie vorher.
- In `seed-testkunden.js` und `testilan-fotolar.js` gilt der Kontenausschluss jetzt per `id <> ALL(KORUNAN)` statt nur `id<>1`.
- `api/scripts/seed-fotos/` (29 Commons-Fotos ohne Lizenzangabe + `HERKUNFT.md`) ist aus dem Repo entfernt.
- Test `zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_fix25` (4 Tests, nur lesend): keine fremden Bildquellen, Bild-URLs oder Bilddateien in `api/scripts`, İlan-Seeds nur über ornekGorsel, KORUNAN, PNG 1200×900.
- Ausrollen über `deploy.sh patch` mit unterdrücktem Server-Push. main und Tag wurden erst nach 3× grün aus dem lokalen Klon gepusht.
- Gesamtläufe auf v1.129.1 (`/root/f25-3x.sh`, Logs `/root/f25-lauf{1,2,3}.log`): **3× grün**, je 460 Tests, 454 ok / 0 Fehler / 6 übersprungen. Commits `46601c3` (Fix), `ec62748` (Release, Tag `v1.129.1`).
- Offen:
  - 29 bestehende Seed-İlanlar (Konten 71–78, 367) tragen in der Beschreibung noch „Görsel: Wikimedia Commons.“, obwohl ihre Bilder seit Fix 23 eigene ÖRNEK-Bilder sind. Die Daten sind laut Auftrag unverändert.
  - `ornek-ilanlar.js --olustur` legt Dateien nach der normalen Upload-Regel `<uuid>_<n>_lg.webp` an. Danach muss `ornek-gorsel-yenile.js --uygula` laufen, damit der Fix-23-Test grün bleibt.
  - `seed-vitrin-ornek.js` (Slider, kein İlan) liest weiter Unsplash-Entwurfsfotos aus einem lokalen Ordner (Lizenz in `BILDQUELLEN.md`, Fotografen nicht erfasst).
- End-Zustand: Bereichs-Schalter 0, Kampagne aus, yz_bulut_aktif 0, yz_otomatik_* 1, Test-Admin 3 aus, pm2 alle online, Health 200.

## 13.12.2026 – Fix 26: App-Footer Firmendaten, Export nativ teilen, Keşfet-Hinweis, AR-Versionszeile, Bereichs-Sicht nur im Testkontext (Web v1.130.0 / v1.130.1, App 0.28.0)
- App-Footer İletişim mit allen Firmendaten. „İlanlarımı indir“ legt die ZIP in der App ab und teilt sie über `KapBeniCihaz.dosyaPaylas`. Der Keşfet-Hinweis misst die Fußleiste, „Daha fazla“ verdeckt die Zahl nicht mehr. Die AR-Versionszeile hat kein „·“ mehr. Die Bereichs-Sicht wirkt nur im Testkontext: Header `X-KB-Test-Bereich`, 3 s Einschaltverzögerung, die öffentliche API :3001 ignoriert den Header.
- Einmalskript `fix26-gorsel-aciklama.js`: In 29 Seed-İlanlar (Konten 71–78, 367) wurde „Görsel: Wikimedia Commons.“ ersetzt und Meili nachgezogen.
  - Sicherung: `/opt/_archiv/fix26-aciklama-vorher-202612131423.csv`.
  - v1.130.1 (`7815096`) entfernt das Skript aus `api/scripts`, weil die Fix-25-Regel den Suchtext als fremde Bildquelle meldete. Kopie: `/opt/_archiv/fix26-gorsel-aciklama.js`.
- Test `zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_fix26`.
- Commits:
  - `da38770` (Fix) und `a3aaba7` (Release, Tag `v1.130.0`)
  - `7815096` und `14e65cf` (Release, Tag `v1.130.1`)
  - Server-Push unterdrückt. Gepusht wurde aus dem Klon per Bundle, nach 3× grün.
- Gesamtläufe:
  - Erste 3 Läufe auf v1.130.1: 3× rot, je 3 Fehler (gateway K4 + Folgefehler, fix23 Musterfotos). Ursache waren Altlasten abgebrochener v1.130.0-Läufe: Konto 15 behielt `tc_hmac='test-platzhalter-15'`/`dogrulandi`, das Test-İlan 7263 „TEST-MEDYA“ blieb stehen. Aufgeräumt mit `/root/f26-altlast.js` (Konto 15 auf den Freeze-Stand NULL/`yok`). Kein Codefehler.
  - Wiederholung 15:09–15:37 (`/root/f26-3x.sh`, Logs `/root/f26-lauf{1,2,3}.log`): **3× grün**, je 467 Tests, 461 ok / 0 Fehler / 6 übersprungen.
  - Lehre: Bricht ein Gesamtlauf ab, danach Testkonten (TC-Platzhalter) und TEST-İlanlar prüfen.
- App 0.28.0 (vc 67, `app-v0.28.0`, App-Commit `d9a4fc3`, **App-Repo nicht gepusht**, wartet auf Buraks Ja).
  - SHA-256 test `f614abcd…7083`, testhost `7e0be011…a131`.
  - Symlink `KapBeni-test.apk` → 0.28.0.
  - Sürüm Yönetimi android/test = 0.28.0 (67) mit „Yeni neler var“ in 7 Sprachen (`/root/kp-f26-surum.js`, Test-Admin 3 kurz, danach aus).
- Fix-24-Webprüfung (`/root/f26-f24web.js`, Testkonten 71/78, Testmodus ohne Karte, räumt auf):
  - Haken- und İade-Text im Bundle.
  - paket/baslat und super/siparis ohne Haken → 400 `alan:cayma`, keine Bestellung.
  - İade talebi 201, doppelt 409, Admin İadeler zeigt `bekliyor`.
  - Sichtbare Browser-Prüfung offen (Burak in Chrome).
- Bericht `uebergabe/28-fix26-ergebnis.md`.
- End-Zustand: Bereichs-Schalter 0, Kampagne aus, yz_bulut_aktif 0, yz_otomatik_* 1, musteri_iptal_acik an (Standard), Test-Admins aus, paketler 2–6 aus, pm2 alle online, Health 200.
## 20.12.2026 – Fix 27: Süper-Bildirim führt zum İlan, Push-Tipp beim App-Start, Push mit Produktbild, neues Bildirim-Symbol, Süper-Musterkarte (Web v1.131.0, App 0.29.0)
- Süper-Bildirim (`super_yarin`, `super_bitti`, `lib/superIlan.js` `superUzatLink`) verlinkt `/#/ilan/<uuid>?super=uzat` statt `/#/paketler?tip=bireysel`.
  - Migration `api/migrations/20270106_01_fix27_super_bildirim_link.sql` hat 42 alte Meldungen umgebogen (2 ohne passendes İlan blieben).
  - Freeze `/opt/_archiv/kapbeni-freeze-20261220-001504`.
- SPA:
  - `lib/super.ts` merkt das Verlängern (`superUzatMerke`/`superUzatAl`, sessionStorage `kb_super_uzat`, Ereignis `kapbeni:super-uzat`).
  - `SuperSahipKutu` scrollt zur Kutu, hebt sie hervor und öffnet die Kasse. In der App nur auf dem Gratisweg (`appUcretsiz`: Süper-Hakkı oder Startaktion, Google-Play-Regel), im Web immer.
  - Ist das İlan nicht aktiv, zeigt `Details.tsx` einen Hinweis.
  - Glocke: Süper-Meldungen bekommen Bild und `ilan_kapali`.
- Push-Tipp:
  - `lib/push.ts` `pushTipDinle()` hängt den Listener sofort in `main.tsx` ein (vorher erst nach `kaydet()`, deshalb verloren beim Kaltstart). Der Link wird 15 min gemerkt (`kb_push_link`).
  - `App.tsx` wendet ihn erst nach der Sitzungsprüfung an. Für konto-gebundene Ziele (mesajlar, panel, super=uzat) öffnet sich ohne Anmeldung das Login und danach das Ziel.
  - `uygulamaIzleme.pushPing()`.
- Push mit Bild: `push.fcmResim()` wählt aus `ilanId`/`kaynak` das große Foto `_lg` als absolute https-Adresse (`bild.buyukUrl`, `bild.mutlakUrl`), für Mesaj, Teklif und Süper. `webPush.ilanFoto()`.
- Neues kleines Symbol `ic_stat_kapbeni` (Etikett mit Wagen, weiße Silhouette, mdpi…xxxhdpi) aus `mobil/werkzeuge/bildirim_ikon.py`.
- Süper-Musterkarte in Paketler:
  - Foto `public/super/ornek-super-kart.webp` (Ausschnitt aus `hero/kat/elektronik.webp`, BILDQUELLEN).
  - Abzeichen „Örnek“, „Örnek fiyat“, Hinweis „Örnek görünüm. Gerçek bir ilan değildir.“
  - Neue Texte in 7 Sprachen (`i18n/*/fix27_super.ts`).
- `deploy.sh`: Health-Prüfung wartet 45 s statt 15 s. Grund: Der API-Start lädt die CSCA-Masterliste und war direkt nach dem Bauen zweimal langsamer; die Rücksetzung griff korrekt.
- Test `zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_fix27` (7). `zzzzzz_giris_baglantisi` wartet jetzt auf das asynchrone `engellendi`-Log (flackerte in Lauf 4).
- Commits:
  - `5836804` (Fix), `4113278` (deploy.sh), `98f4f1a` (Release, Tag `v1.131.0`), `968dbee` (Test), `d281371` (Test giris_baglantisi).
  - Server-Push unterdrückt. Gepusht wurde aus dem Klon per Bundle.
- Gesamtläufe (`/root/f27-3x.sh`, `/root/f27-lauf{4,5}.sh`, Logs `/root/f27-lauf{1..5}.log`):
  - Lauf 1 rot (2 Video-Tests in `u_medya`): Der parallele App-Bau hatte zur selben Zeit OOM ausgelöst. Die VM hat nur ca. 2,5 GB RAM, deshalb App-Bau und Suite nie gleichzeitig.
  - Lauf 2 und 3 grün (474 Tests, 468 ok, 6 übersprungen).
  - Lauf 4 hatte 1 flackernden Fehler (siehe oben).
  - Lauf 5 grün (474 Tests, 468 ok, 0 Fehler, 6 übersprungen). Damit 3× grün: Läufe 2, 3 und 5.
- App 0.29.0 (vc 68, `app-v0.29.0`, App-Commit `0157a6a`, **App-Repo nicht gepusht**).
  - SHA-256 test `40334777…e680`, testhost `c84fc9c7…adee`.
  - Symlink `KapBeni-test.apk` → 0.29.0.
  - Sürüm Yönetimi android/test 0.29.0 (68), 7 Sprachen (`/root/kp-f27-surum.js`).
  - Gradle unter Windows brauchte `GRADLE_OPTS="-Dorg.gradle.jvmargs=-Xmx2g -Dkotlin.daemon.jvm.options=-Xmx1g"` (mit 4g malloc-Fehler).
- Handytest auf Buraks Gerät (Konto 547, angemeldet, nichts am Konto geändert):
  - Einzelne FCM-Pushes über `/root/kp-f27-pushtest.js` (kein Web-Push, keine Bildirim-Zeile). Die push_log-Testzeilen wurden danach gelöscht.
  - Kaltstart, Hintergrund und Vordergrund funktionieren für Mesaj, Teklif und Süper. Bei Süper öffnete sich die Kasse mit „Süper hakkı kullan (7 kaldı)“; nichts wurde verbraucht.
  - Bild klein und groß, neues Symbol.
  - Fotos `uebergabe/29-fix27-handy/`.
- Bericht `uebergabe/29-fix27-ergebnis.md`.

## 20./21.12.2026 – Fix 31: Dreiertest-Befunde – Anfragelimit je Nutzer, Suite-Daten nie öffentlich, Satıldı-Text, Fehler-Toast, Örnek ohne Favori, CDN-Purge, Zustimmung als Overlay, AR-Slider, Chat optimistisch (Web v1.134.0, App 0.30.0)
- Plan `uebergabe/29-fix31-plan.md`, Bericht `uebergabe/29-fix31-ergebnis.md`, Bilder `uebergabe/29-fix31-bilder/`.
- **Anfragelimit:**
  - `lib/istekSiniri.js` bildet den Schlüssel: Nutzer-ID aus dem JWT, sonst IP. In der Testinstanz `u:<id>|<ip>`.
  - Grenzen pro Minute: `/api` GET 600, Schreiben 120, `/auth/ben` 60.
  - 429 liefert `kod: COK_FAZLA_ISTEK`.
  - Frontend: Banner `CokIstekUyari`, Detailseite `BulunamadiSayfa tur=cok_istek` mit „Tekrar dene“.
- **Suite-Daten:**
  - Migration `20270108_01_fix31_suite_verisi.sql`: Spalte `suite_verisi` an `ilanlar` und `kategoriler`, gesetzt per Trigger bei `application_name LIKE 'kapbeni-suite%'`.
  - Die Suite setzt `PGAPPNAME=kapbeni-suite` (`/root/kp15-suite.sh`, Backup `.vor-fix31`); die Testinstanz setzt es im Pool.
  - Öffentlich ausgefiltert: `listeSql`, kategoriler (`/`, `/flat`, katalog-ceviri, Zählung), Mağaza-Liste und Meili (`suite != true`).
  - `test_verisi` wird bewusst nicht erzwungen, weil Suite-Tests Ilans ohne Foto anlegen.
- **Weitere Punkte:**
  - Satıldı-Text in Dashboard und SatildiSoruKutu.
  - Toast-Art `hata` mit rotem Symbol.
  - Örnek nur noch aus `ornek_vitrin`; Örnek-Detail ohne Favori.
  - Schritt 5 mit kurzer Zustimmung und `HukukOverlay` (HukukSayfasi `gomulu`).
  - RTL: Slider-Pfeile links.
  - Chat optimistisch mit Gönderiliyor / Gönderilemedi.
  - Neue Texte in 7 Sprachen (`i18n/*/fix31.ts`).
- **CDN-Purge:** `lib/cdnTemizle.js`, aufgerufen aus `medyaDepo.sil()`.
  - Wirkt nur mit `KAPBENI_CF_ZONE_ID` + `KAPBENI_CF_PURGE_TOKEN` in `/etc/kapbeni.env`. Ein solches Token gibt es nicht, deshalb ist der Purge inaktiv.
  - Gelöschte Bilder bleiben bis zu 24 h am Edge (`s-maxage=86400`). Offen: Entscheidung Burak.
- **Tests:**
  - Neuer Test `zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_fix31` (12).
  - `zzzzzzzzzzzzzzz_fix9`: Die Regex erlaubt das Meili-Feld `suite`.
- **Commits:** `6592240` (Fix), `31b63cc` (Release, Tag `v1.134.0`), `a3802fb` (Test). Nicht gepusht.
- **Gesamtläufe** (`/root/f31-3x.sh`, 499 Tests):
  - Durchgang 1 (`/root/f31-d1-lauf*.log`):
    - Lauf 1 hatte 1 Fehler (fix9-Quelltest, danach angepasst).
    - Lauf 2 und 3 grün (493 ok, 6 übersprungen).
  - Durchgang 2 (`/root/f31-lauf*.log`):
    - Lauf 1 und 3 grün.
    - Lauf 2 hatte 1 Fehler in `fix8b_p2` „Ratenbremse“. Der Lauf ging über Mitternacht UTC, und die Zählung `olusturma >= CURRENT_DATE` fing neu an. Das ist kein Fix-31-Fehler.
- **App 0.30.0** (vc 69, `app-v0.30.0`, App-Commit `5689b24`, **App-Repo nicht gepusht**):
  - SHA-256 test `20392fe5…7b51`, testhost `36710c38…de38`.
  - Symlinks: `KapBeni-test.apk` → 0.30.0, neu `KapBeni-testhost.apk` → 0.30.0-testhost.
  - Sürüm Yönetimi android/test 0.30.0 (69), 7 Sprachen (`/root/kp-f31-surum.js`). Nicht per adb installiert.

### Fix 32 (21.12.2026, Sitzung 29, Burak „Ja, so lösen“)
- Örnek-Karten ohne Favori-Herz (`ProductCard.tsx`: nur ein schon gemerktes Örnek behält das Herz zum Entfernen). Web v1.134.1. Die App 0.30.0 hat das noch nicht (SPA eingebaut), kommt mit dem nächsten App-Bau.
- Medien-Cache am Cloudflare-Rand 1 h statt 24 h (`medyaDepo.CACHE` s-maxage=3600). Gelöschte Fotos sind so spätestens nach 1 h auch aus dem Rand-Cache weg. Ein Purge-Token gibt es weiter nicht.
- Fix 32b: Demo-Testkunde Emre (KP-2026-0000354, id 367) wurde am 21.12. 00:30 nach 30 Tagen regulär vom Lösch-Cron anonymisiert. `q_testkunden` und `r_musteri` akzeptieren das jetzt und prüfen den Silme-Ablauf kurz am Testkonto Elif (78, wird zurückgesetzt).
- Neuer Test `…_fix32.test.js`. Suite 3× 501 Tests, 495 pass, 0 fail, 6 skip.
- App 0.30.0 per adb auf `innrdmf6e6f6fmfy` installiert und kurz geprüft (Süper-Linie, Süper-Hinweis, Örnek-Detail ohne Mesaj, Teklif, Favori). Bilder in `kapbeni/uebergabe/29-fix31-handy/`.

### App 0.31.0 und Test App ↔ Web (21./22.12.2026, Sitzung 29)
- App 0.31.0 (vc 70, `app-v0.31.0`, App-Commit `bd3e03d`, gepusht) mit SPA Web v1.134.1: Örnek-Karten auch in der App ohne Herz. APK `mobil/KapBeni-0.31.0-test.apk`, SHA-256 `3361e517…7e78`, per adb auf Handy 1. Sürüm Yönetimi nicht geändert.
- Test Verkäufer 642 (App) ↔ Käufer 641 (Web, test.kapbeni.com), İlan 11421 „KBTEST32“: İlan ver, Schritt-5-Overlay (N4), Chat sofort (N6), Teklif + Push, Kabul, Satıldı-Text (M3) mit Käufer – alles OK. Danach İlan gelöscht, Test-Kimlik 641/642 zurück, abgemeldet. Bericht `kapbeni/uebergabe/29-app031-test.md`.

### Fix 33 (22.12.2026, Sitzung 29, Burak „Ja, reparieren“)
- `zzzzzzzzzzzzzz_fix8b_p2` „Ratenbremse“: Die Grenze `yz_kategori_kullanici_gunluk` ist jetzt die heutige Anzahl des Testnutzers statt fest 4. So schlägt der Test nicht mehr fehl, wenn ein Lauf über Mitternacht UTC geht. Nur Test geändert, kein Build/Deploy.
- Mitternacht simuliert (`/root/f33-mitternacht.js`, Nutzer 642 ohne heutige Einträge, Grenze 0): `kullanici_limit`, nichts angelegt, Einstellung zurück.
- Gesamtläufe `/root/f33-3x.sh` (501 Tests): fix8b_p2 in allen Läufen grün. Läufe 1–3 hatten 3/2/1 Fehler in anderen Dateien (`fetch failed`, Video, 429). Ursache: Der Kernel hat um 21:26 und 21:29 UTC wegen Speichermangel Node-Prozesse beendet (`dmesg`). Die betroffenen Dateien (p_arsiv, u_medya, zzzz_app_giris, fix29, fix31, fix8b_p2) einzeln wiederholt: 46/46 grün.
- Hinweis: Die VM hat nur ~4 GB RAM. Gesamtläufe fallen weiter gelegentlich wegen OOM; mehr RAM für VM 102 nur nach Buraks Wort (Proxmox).

### Fix 34 (22.12.2026, Sitzung 29, Burak „bitte offenes abarbeiten“)
- Übersetzungsprüfung AR/RU/UK/AZ (DE/EN nur maschinell): Bericht `kapbeni/uebergabe/29-uebersetzung-pruefung.md`. Kein Text verspricht Käuferschutz, Treuhand, sichere Zahlung oder Sendungsverfolgung.
- 68 klare Fehler korrigiert (Skript `/root/f34-apply.js`, Liste `/root/f34-fixes.json`, je Eintrag genau ein Treffer): AZ duzt jetzt wie TR (22 Stellen, v. a. otp, Push, Öneri), AZ „Satıldı“ einheitlich „Satılıb“, RU/UK Guthaben „единица/одиниця“ statt „права“, 4 Zahlwortfehler, AR „Kampanyalar“ nicht mehr „العروض“ (= Teklif), UK Anrede einheitlich.
- Programmfehler: Schlüssel `Sonra` war doppelt belegt (uygulama.ts „Später“ gewann über fix8b_p3.ts „Nachher“). `ArkaPlanModal` nutzt jetzt `Öncesi`/`Sonrası` mit eigenen Einträgen in fix8b_p3.ts (6 Sprachen).
- Offen (Burak): RU/UK siezen durchgehend (dort üblich); „Süper İlan“ übersetzen oder Marke lassen; AZ „İl“ → „Vilayət“, AZ „Öneri“ → „Tövsiyə“, AZ-Begriff für „hak“ (Muttersprachler).
- Web v1.134.2 (`cd79aa3` Fix, `ca09a0c` Release), Server-Push unterdrückt. Suite `/root/f34-3x.sh` 3× 501 Tests, 495 pass, 0 fail, 6 skip. Dann per Bundle nach GitHub.
- Außerdem: Entwurf Saklama ve İmha Politikası `kapbeni/docs/saklama-imha-politikasi-taslak.md` (nicht veröffentlicht, Anwalt/Burak). Befunde: Nachrichten/Teklifler ohne automatische Löschung, `audit_log` ohne Höchstfrist (enthält IP), keine Löschung für Fatura-Daten nach 10 Jahren.
- TEST-App `mobil/KapBeni-0.31.0-testhost.apk` (SHA-256 `5392ca65…6f27`, nur lokal) auf Handy 1 installiert, damit der Push-Test Buraks Anmeldung in der normalen App nicht berührt.
- RAM VM 102: Proxmox-Agent (21) meldet memory 8192, aber balloon 2048; der Host drückt den Gast auf 2,4–4,7 GiB. Lösung `qm set 102 --balloon 8192`, wartet auf Buraks GO in Sitzung 21.

### Push-Tipp-Test abgemeldet (22.12.2026, Handy 1, Testhost-App 0.31.0, Konto 642)
- Warm, abgemeldet, Link /mesajlar: Anmeldebildschirm, nach Anmeldung öffnet Mesajlar. OK.
- Warm, abgemeldet, Link /ilan/4587: Anzeige öffnet ohne Anmeldung. OK.
- Kaltstart (Push im Hintergrund, Prozess per am kill beendet), angemeldet: Mesajlar öffnet direkt. OK.
- Kaltstart, abgemeldet: Anmeldebildschirm, nach Anmeldung Mesajlar. OK.
- Beobachtung: Nach Anmeldung legt sich der Kimlik-Hinweis (Daha sonra) über das Ziel, Ziel bleibt darunter offen.
- Hinweis: force-stop löscht die Benachrichtigungen der App, darum Kaltstart mit am kill. Skript /root/kp-f35-pushtest.js. Danach abgemeldet, kein Token 642 übrig.

### Fix 35 (22.12.2026, Sitzung 29, Burak „alle Lücken schliessen“)
- **Lasttest** (`/root/lt/lasttest.js`, eigene Instanz 3911, 270 Testkonten, danach alles gelöscht). Anmeldung vorher ~2/s (bcryptjs, ein Kern), jetzt ~13/s (natives `bcrypt@6`, alte Hashes gelten weiter): 50 gleichzeitig höchstens 3,9 s statt 25 s, 100 = 7,9 s, 200 = 15,3 s. İlan mit 3 Fotos unverändert ~2,4/s (Fotoverarbeitung): 10 gleichzeitig 4 s, 50 = 21 s. Nicht gemessen: Internetweg, YZ-Prüfung, Cloud-Ablage der Fotos. `max_memory_restart` der API 512M → 1536M (VM hat jetzt feste 8 GB).
- **Stückzahl**: `ilanlar.stok_adet` (noch da) und `satilan_adet` (verkauft), Migration `20270109_01`. Eine Stelle für „verkauft“: `lib/satis.js satisDus` (Hesabım, Satıldı-Frage, Aldım). Ohne `adet` (alte App) = alles verkauft; Frage/Aldım = 1 Stück. Letztes Stück → `satildi`. `PATCH /ilanlar/:uuid/stok`, `GET /ilanlar/stok-sinir`. UI: `components/kb/AdetSec.tsx` (İlan ver Schritt Fiyat, Zeile unter dem İlan in İlanlarım, Satıldı-Dialog), „7 adet mevcut · 3 adet satıldı“ auf Karte, Detail und in den Eigenschaften; bei Einzelstück nichts. Nicht bei Emlak/Kiralama.
- **Doppelt-Sperre, Grenzen, Pause**: `lib/ilanSinir.js`. Gleiches Foto UND gleicher Titel im eigenen Konto = 409 fest, nur eines = „Farklı ürün, yine de yayınla“ (5/Tag). Zähler `ilan_verme_kaydi` mit Sperre je Konto (parallel und löschen + neu umgehen nichts; 30 Tage, weg bei Kontolöschung). Werte in Admin › Sistem Ayarları: Stück 10/9999, Stunde 10/60, Tag 25/300, aktiv 50/1000 (privat/gewerblich), Pause ab 6 bzw. 25 İlanlar in 5 Min für 24 Std. mit `risk_bayraklari` `hizli_ilan`; „İncelendi“ in Riskli Hesaplar hebt sie auf. Testinstanz: nur mit Kopf `X-Kapbeni-Sinir-Test: 1`.
- **Google Play Integrity**: `lib/appKanit.js`, `/api/app-kanit`, SPA `lib/appKanit.ts`, App `KapBeniKanitPlugin.kt`. Schalter `app_kanit_mod` steht auf 0 (aus). Erst auf 2 stellen, wenn die App im Play Store liegt: Direkt installierte APKs lehnt Google ab. Echter Lauf gegen Google noch nicht getestet. Vorher nötig (Burak): Play Integrity API im Google-Cloud-Projekt 3281189169 aktivieren und in der Play Console verknüpfen.
- Web v1.135.0/1.135.1 auf Staging. Suite `/root/f34-3x.sh` 3× 506 Tests, 500 pass, 0 fail, 6 skip; danach Admin-Test (Pause aufheben) ergänzt, Datei einzeln 6/6. Browser (Handybreite, DE + AR) mit Testkonto geprüft: Stückzahl ändern, 3 von 10 verkaufen, Detail, Doppelt-Hinweis mit „Stückzahl erhöhen“ und „Anderer Artikel“. Testkonto gelöscht.
- App: Play-Integrity-Plugin und Bau nur kompiliert, noch kein neues Release (0.31.0 bleibt; zeigt noch keine Stückzahl).

### Fix 36 (22.12.2026, Sitzung 29, Burak „Streifen einbauen“): Anlass-Streifen und Schneeflocken
- **Streifen**: `components/kb/AnlassStreifen.tsx`, Kalender/Regeln `data/anlass.ts`, Fotos `public/anlass/` (Herkunft `BILDQUELLEN.md`), Texte `i18n/<dil>/fix36.ts`, CSS `.kb-an`. 24 Anlässe, nur nach Datum (Türkei, 00:00). Nur Startseite; Web über dem Kopf, App zwischen Kopf und „Tüm kategoriler“ (Burak; ganz oben läge er unter der Statusleiste). ✕ blendet nur den einen Anlass aus (`kb_anlass_kapali`).
- **Regeln**: Feiertage ab Vortag bis Ende, übrige nur am Tag selbst. An Atatürk-Tagen und am Öğretmenler Günü nie ein Kaufknopf, Gesicht nie verändern. Religiöse Tage 2027–2035 Diyanet, 2036 berechnet (prüfen); ab 2037 in `TAKVIM` ergänzen.
- **Schnee**: `KarYagisi`, Kristalle über die ganze Startseite bis zum Seitenende (`.kb-kar`, position fixed, z 30), nur bei `kar: true` (Kış, Yeni Yıl), nicht klickbar, aus bei „Bewegung reduzieren“. Eigenständige Fassung für andere Seiten: `docs/ui_entwurf/anlass-banner/schneekristalle.js`.
- **Vorschau** auf dem Teststand: `?anlass=ekim29` oder `?anlass=2027-10-29` (im Prod-Bau wirkungslos).
- Geprüft: `*_fix36.test.js`, Tagesabgleich mit der Vorlage 3663 Tage ohne Abweichung, 27 Fälle × 7 Sprachen × 360/1280 px auf der Seite. v1.136.1 ist ein leerer Bau (Schnee fehlte), Schnee ab v1.136.2.
- **App 0.32.1** (vc 72, `app-v0.32.1`, SPA v1.136.3; SHA-256 test `61cfea4d…860a`): Fix 33–36 samt Play-Integrity-Plugin (Server-Schalter weiter 0). Handy 1, normal und TEST installiert. Geprüft: Streifen über der Kategorie-Leiste, Kristalle bis zur Fußzeile; Tippen, Zurück und ✕ nach Neustart mit 0.32.0. Stückzahl in der App nicht geprüft. App-Repo gepusht (22.12.2026, `2a84154`). Auf Buraks Wort („Bereitstellen“, 22.12.2026) als Test-Download: `KapBeni-test.apk` → 0.32.1, Sürüm Yönetimi android/test 0.32.1 (72), 7 Sprachen (`/root/kp-f36-surum.js`), keine Mindestversion.
- Suite einmal mit v1.136.2: 513 Tests, 507 pass, 0 fail, 6 skip; danach nur Oberfläche geändert (`*_fix36` erneut grün).
- Gleicher Auftrag weitergegeben: test.cankartim.com und Cankartim-App an 44, security/remote.compendus.com (nur TR) an 56, Nachfolgerin 57 (security).

### Compendus-Security-Siegel auf Staging (22.12.2026, Burak „Ja, beides“ zu Siegel + Lasttest abends)
- Partner: Sitzung „58-🔴 security.compendus.com Agent“. Eigentumsnachweis `Kapbeni_Prod/src/public/.well-known/compendus-verify.txt` (öffentlich, kein Geheimnis): **nicht löschen**, wird vor jedem Prüflauf gelesen.
- Siegel-Zeile kommt erst nach dem Prüflauf (Footer, lädt nur security.compendus.com, keine Cookies). Danach Çerez-/KVKK-Text prüfen. In der App nicht einbauen, solange Burak es nicht will.
- Lasttest: Mi 23.12.2026, 21:00–21:15 TR (Ausweich Do 24.12. 21:00), nur GET auf öffentliche Seiten, bis 20 Anfragen/s, Abbruch bei 5xx oder p95 > 3 s, Quell-IP 178.224.228.41. In der Zeit kein Deploy und keine Suite; Limits bleiben an. Start erst nach „frei“ von uns.

### 2026-12-22 — Verbotene Produkte hart sperren + UI-Feinschliff (v1.136.4–v1.136.6)

Sitzung „29-🔴 Kapbeni.com> Agent“. Nur Staging.

- **v1.136.4 — Hero-Titel am Handy nicht mehr abgeschnitten.** Lange 3-zeilige Slider-Titel (DE/EN/RU/UK)
  liefen über den oberen Rand des `.kb-slider` (bottom-verankerte `.kb-cap` + `overflow:hidden`). Fix in
  `styles/kb.css` (Mobilblock nach Zeile 1022): höherer Slider `clamp(252px,68vw,300px)`, `.kb-cap{bottom:20px}`,
  kleinere `h1`. Nachgemessen (puppeteer, tr/de/en/ru/uk/az bei 360/392 px): 0 Abschnitte (vorher DE 360 bis +22px).
- **v1.136.5 — Süper-Wahl als Dualblock.** Im Foto-Schritt der İlan-ver-Maske stand „Süper hakkımı kullan /
  Süper İlan seç“ allein unten im Erklärkasten. Jetzt zweispaltig (`.iv-ap-box.iv-ap-dual`): links die
  Hintergrund-Erklärung, rechts die Süper-Wahl. `min-width:0` + `overflow-wrap:anywhere` + volle Knopfbreite
  halten jeden Text im Block (DE/RU bei 360/393 px geprüft, 0 Überlauf); unter 340 px einspaltig.
- **v1.136.6 — Verbotene Produkte hart sperren (Burak).** Problem: Kamera/KI erkannte verbotene Ware schon im
  Kategorie-Schritt, aber der Kunde konnte die Felder trotzdem ausfüllen und das İlan online stellen (Screenshot
  „Deine Anzeige ist online!“ für Zigaretten). Neu **`api/src/lib/yasakliUrun.js`**: `kontrol()` prüft beim
  Anlegen (POST) **und** Bearbeiten (PUT)
  1. **Text** (Titel/Beschreibung) gegen die Verbotsgruppen (`yz_yasakli`) über `yzTaksonomi.yasakliKontrol` —
     billig, immer; fängt mehrwortige Begriffe („av tüfeği“) und exakte Einwort-Titel.
  2. **Titelfoto** per Claude-Vision gegen dieselben Gruppen (Muster wie `moderasyon.gorselKontrol`); das Foto
     wird vorher per sharp auf ~512 px WebP gerechnet. Fail-open: ohne Schlüssel, bei abgeschalteter KI
     (Admin-Schalter `moderasyon_yasakli_gorsel='0'`), unlesbarem Bild oder API-Fehler → keine Sperre, der Text
     greift trotzdem.
  Treffer → **422 kod `yasakli_urun`** (+ `yasakli_grup`, `bilgi_link`); es wird NICHTS angelegt, die Felder
  bleiben beim Kunden (genau wie gewünscht). Protokoll über `auditLog` + `olay` (`ilan.yasakli_red`) — der
  Admin sieht es in der Zeitleiste. **Kein** neuer `moderasyon_ihlaller`-Eintrag, weil dessen `tip`-CHECK nur
  `kufur|cinsel|izinli` erlaubt (Repeat-Offender-Risikoflagge wäre ein späterer Zusatz mit Migration).
  Frontend `SellModal.tsx`: 422 `yasakli_urun` zeigt den Hinweis **übersetzt** (nicht roher türkischer
  Servertext) und hält die Maske offen. Text in **7 Sprachen** (`i18n/*/moderasyon.ts`).
  - Belegt auf Staging (Testkonto 981, kimlik dogrulandi): „Av tüfeği ve fişek“ → 422 „Silah ve mühimmat“,
    nichts angelegt; sauberer Laptop → 201 (Vision-Check lief, nicht blockiert), danach wieder gelöscht.
    Lib direkt: Text „av tüfeği“→Silah, „sigara/rakı“→null (Einwort nur bei exaktem Titel, Foto ist der
    Hauptschutz), Vision auf harmlosem Bild → null in ~1,9 s.
  - **Reihenfolge im POST:** Kimlik-Pflicht (403) und Bereich-Sperre laufen VOR der Verbotsprüfung; die
    Verbotsprüfung läuft VOR der Zustand-/Merkmalsprüfung. Burak prüft den Foto-Positivfall mit der Handykamera.

### 2026-12-23 — Compendus-Siegel-Slots im Footer vorbereitet (Spur B, v1.136.7)

Abstimmung mit „60-🔴 security.compendus.com Agent“ (Siegel-/Leistungen-Umbau; 59 hat an 60 übergeben).
kapbeni.com ist Spur B und geht direkt in den Prod-Bau mit. Einbett-Modell **(a) selbst-injizierend**
(Trusted-Shops-Stil): ein `seal.js` von security.compendus.com baut Siegel + feste Bewertungs-Lasche
selbst, zwei optionale Anker-Divs für die festen Footer-Plätze.

- **Nur Slots, config-gesteuert — nichts lädt/zeigt, solange kein publicId gesetzt ist.**
- `routes/auth.js` `/yapilandirma`: neues Feld `siegel.publicId` aus `site_ayarlari` Schlüssel
  **`siegel_public_id`** (Vorbild `odeme_logolari`). Leer = kein Siegel.
- `components/Footer.tsx`: State `siegelId` aus der Config; ein globaler Loader fügt
  `<script src="https://security.compendus.com/trusted-security/<publicId>/seal.js" data-cmp-tab="right" async>`
  **einmal** ein (gegen Doppel-Einbau gesichert), und zwei Anker-Divs `data-cmp-seal="security"` (links) /
  `="trusted"` (rechts) in einer neuen Siegelzeile über der Fußzeile. **Nur auf der Website** (nicht in der
  App, `IST_APP`), Admin ist eine **eigene App** (`/kapbeniadmin`) und bleibt automatisch frei. Keine CSP auf
  der statischen SPA → externes seal.js wird nicht blockiert.
- `styles/kb.css`: `.kb-ft-siegel` (Security links, Trusted rechts; `min-width:0`, <480 px untereinander).
- **Aktivierung ohne Redeploy:** sobald Sitzung 60 den publicId liefert → `site_ayarlari`-Schlüssel
  `siegel_public_id` setzen. Belegt: leer → `{"publicId":""}`, Testwert → kommt in `/auth/yapilandirma` an
  (danach wieder entfernt).
- **Offen (wartet auf Sitzung 60):** (1) Verify-Token `cs_<hex>` für `https://kapbeni.com/.well-known/compendus-verify.txt`;
  (2) finaler Snippet + publicId (Attributnamen data-cmp-tab/data-cmp-seal evtl. im Feinschliff final); vor dem
  Portal-Scan zusätzlich ein frischer VM-102-Snapshot. Scan läuft readOnly (nur lesende Module), DB sattigitti_db
  als Test-DB bestätigt, Drittdienste passiv (iyzico Sandbox), Lasttest separat Mi 23.12. 21:00 TR.

### 2026-12-23 — Security-Header fürs Compendus-Siegel (Note B→Ziel Grün)

Passiver Portal-Scan (Sitzung „60-🔴 security.compendus.com Agent", Scan #9): **keine kritischen/hohen Funde**,
aber Note B (70/100); grüner Grenzwert fürs Siegel ist 90. Abzüge rein Header-/Hardening, kein Code. Vier Header
am Edge/Origin ergänzt (nginx auf VM 102, **nicht im Repo** — beim Prod-Umzug übernehmen):
- Zwei neue Snippets: **`/etc/kapbeni/sicherheit-header.conf`** (HSTS `max-age=31536000; includeSubDomains`,
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`)
  und **`/etc/kapbeni/csp.conf`** (Content-Security-Policy). Backup `/root/kapbeni.com.nginx.bak-20261223`.
- nginx vererbt `add_header` NICHT in Locations mit eigenem `add_header`. Deshalb beide Snippets per `include`
  in **`location = /index.html`** (das ausgelieferte HTML, auch SPA-Deep-Links über `try_files … /index.html`)
  und in der **og-Location** (`/ilan|/satici`); die Basis-Header zusätzlich auf Server-Ebene. **CSP bewusst NICHT
  auf `/api/`** — dort setzt helmet schon eine (sonst doppelte CSP = Schnittmenge).
- **CSP** (auf die SPA zugeschnitten, im Browser getestet): `default-src 'self'`; `script-src` zusätzlich
  `'wasm-unsafe-eval'` (mediapipe-WASM), `challenges.cloudflare.com` (Turnstile-Login), `security.compendus.com`
  (seal.js), `static.cloudflareinsights.com` (vom CF-Edge injizierter Analytics-Beacon); `style-src 'unsafe-inline'`
  (React-Inline/Tabler); `img-src 'self' data: blob: security.compendus.com`; `connect-src` self + challenges +
  security.compendus + `cloudflareinsights.com`; `frame-src` challenges + security.compendus; `worker-src 'self' blob:`;
  `media-src 'self' blob:`; `frame-ancestors 'self'`, `base-uri 'self'`, `form-action 'self'`, `object-src 'none'`.
- Belegt (öffentlich über Cloudflare): alle 4 Header auf Start + Deep-Link, `/api/` genau EINE CSP. Browser-Test
  (built-in): Start/Kategorien/Slider/Menü/Login-Fenster/Bireysel-Kayıt rendern vollständig, keine CSP-Verstöße
  außer dem CF-Beacon (jetzt erlaubt). Turnstile im Test-Modus (lädt nicht), aber für Live schon freigegeben;
  seal.js-Quelle vorbereitet.
- **Ergebnis Re-Scan #10 (23.12.):** Note **A, 92/100** (grün ≥0 ✓, greenScore.ok=true), alle 4 Header-Befunde weg. Rest nur 2 niedrig/2 info (Geoblocking, KI-Crawler/robots, Soft-404, ai.txt) — optional, blockieren das Siegel nicht.
- **Offen (Buraks Seite):** testssl-Docker-Image auf der Scanner-VM fehlt (TLS-Pflichtmodul); Betreiber-Bewilligung
  im Portal für kapbeni.com (nötig für aktive cms/php-Module + Siegel-`release`). Danach Re-Scan → bei ≥90 →
  release → publicId → in `site_ayarlari.siegel_public_id` eintragen (kein Redeploy).

### 2026-12-23 — Compendus-Siegel live (v1.136.8)
- Die offenen Punkte darüber sind erledigt. Cloudflare-Zone kapbeni.com: Minimum TLS Version 1.0 → **1.2** (auf Buraks
  Auftrag in seinem Dashboard; Rückweg gleiches Feld). openssl: 1.0/1.1 abgelehnt, 1.2/1.3 ok, auch www.
- Scan 14: Note A, 92 Punkte, Siegel freigegeben, gültig bis 23.12.2027. publicId steht in
  `site_ayarlari.siegel_public_id` (leeren = Siegel aus, Cache ca. 10 s, kein Redeploy).
- **seal.js füllt keine Anker**, anders als bei v1.136.7 angenommen: Es setzt einen iframe (340×226, beide Siegel)
  direkt vor das eigene `<script>`. Deshalb lädt `Footer.tsx` das Skript in `.kb-ft-siegel` statt ans Ende von `<body>`
  und bei Sprachwechsel neu. Das Siegel kann TR/DE/EN, sonst TR.
- Geprüft: 1280 und 375 px, TR und DE, kein Überlauf, Konsole ohne Fehler.
- Offen: Die feste Bewertungs-Lasche am Seitenrand gibt es auf security.compendus.com noch nicht; danach hier einbauen.

### 2026-12-23 — robots.txt, ai.txt, echte 404 (v1.136.9)
- **Unbekannte Pfade liefern Status 404** mit der vorhandenen „Sayfa bulunamadı“-Ansicht (vorher 200 mit Startseite).
  Gültige Pfade stehen in `ops/nginx/spa-adressen.conf` (Kopie `/etc/kapbeni/spa-adressen.conf`). **Neue Route oder neuer
  Rechtstext → dort ergänzen und kopieren**, sonst ist der Pfad ohne `#` ein 404. `#/…`-Links sind nicht betroffen.
- `src/lib/pfadAdresse.ts` (erster Import in `main.tsx`): `/kvkk` → `#/kvkk`, `/kategori/x`, `/arama?q=` usw. öffnen jetzt
  die richtige Seite. Zwei Cron-Mails verlinkten auf `/ilanim` (führte nur zur Startseite) → jetzt `#/panel/ilanlarim`.
- `robots.txt` (nginx, weiter alles gesperrt) mit eigenem Block für 7 KI-Bots; `ai.txt` in `public/`.
  Beim Prod-Start entscheidet Burak neu, welche Bots hinein dürfen.
- nginx-Sicherung `/root/kapbeni.com.nginx.bak-20261223-404`. Cloudflare speichert robots.txt bis zu 4 Stunden zwischen.
- Geprüft: 57 Seitennamen, 25 Einzeladressen, 40 Dateien und ein Foto 200; 13 unbekannte 404; Browser ohne neue Fehler.
- Offen: `/dogrula?token=` (Link der E-Mail-Bestätigung aus `hesap-dogrulama.js`) hat in der SPA keine Ansicht, bleibt 200.

### 2026-12-23 — Siegel nur einmal, in der Kurumsal-Spalte (v1.136.10/.11, Burak)
- Fehler: Siegel stand zusätzlich am Seitenende. seal.js hängt den iframe an `<body>`, wenn sein `<script>` vor der Ausführung
  entfernt wurde (Footer wird bei Seiten-/Sprachwechsel neu aufgebaut). Nachgestellt: bis zu 4 zusätzliche Siegel.
- Jetzt direkter iframe auf `/trusted-security/<publicId>/widget?size=220&…&lang=tr|de|en` in `Footer.tsx`, **kein seal.js mehr**.
  Nach 8 schnellen Wechseln genau 1 Siegel. Security-Agent (Sitzung 61) gebeten, seal.js für alle Kunden zu reparieren.
- Offen (Burak): Das Security-Siegel kommt später einzeln in die Lücke unter **Yardım**; braucht eine Einzelausgabe des Widgets.

### 2026-12-23 — Siegel getrennt: Bewertung unter Kurumsal, Sicherheit unter Yardım (v1.136.12, Burak 23.12.)
- `Footer.tsx`: zwei iframes auf `/trusted-security/<publicId>/widget?kind=trusted|security&size=140` (140×180 px), seit
  security.compendus.com v0.95.0 möglich. `siegel_public_id` leeren schaltet beide ab.

### 2026-12-23 — Siegel nebeneinander, Bewertungslasche rechts Mitte (v1.136.13, Burak)
- Ersetzt die Aufteilung aus v1.136.12: `Footer.tsx` zeigt Security links und Trusted rechts, je 140×213 px, ab 1200 px unter den
  Linkspalten neben Logo und ETBİS, darunter in voller Breite mittig.
- Neu `SiegelLasche.tsx` (in `main.tsx`): `/trusted-security/<publicId>/lasche`, 54 px sichtbar, geht mit Maus/Tippen/Tastatur auf.
  Ebene 35: unter Kopfzeile, Menüs und Fenstern. Nicht in der App. `siegel_public_id` leeren schaltet Siegel und Lasche ab.
- v1.136.14: Lasche ging mit der Maus in normalem Chrome nicht auf (Mausereignisse landen im fremden iframe, Seiten-Isolation).
  Jetzt `pointer-events:none` am iframe und eigener Link darüber. Test dafür nur in echtem Chrome aussagekräftig, nicht in der Vorschau.

### 2026-12-23 — Länderfreigabe eingebaut, nur „beobachten“ (v1.136.15, Burak)
- API: `lib/ulkeKapisi.js` als erste Middleware, Baustein `lib/compendus-geo.mjs` (unverändert von security.compendus.com). Regel
  und Modus (off/watch/on) kommen aus dem Security-Panel; **Sperren („on“) schaltet nur Burak dort ein**.
- Adresse `COMPENDUS_GEO_URL` nur in `/etc/kapbeni.env` (enthält Schlüssel). Fehlt sie, kommt jeder durch. Nach dem Eintragen
  `pm2 reload kapbeni-api`. Letzte Regel liegt in `/var/lib/kapbeni/compendus-geo.json`.
- nginx fragt für statische Seiten `/_geo`: `ops/nginx/ulke-kapisi.conf`, `ulke-pruefung.conf`, `ulke-sperre.html` und
  `spa-adressen.conf`, Kopien in `/etc/kapbeni/`. Antwortet die API nicht, bleibt die Seite offen. Nie gesperrt: `/robots.txt`,
  `/.well-known/` (compendus-verify.txt!), `/assets/`, `/sw.js`; Zahlungs- und Anmelde-Rückrufe stehen als Ausnahme im Panel.
- Socket.IO läuft an der Middleware vorbei (nur Live-Zähler, kein Seiteninhalt).

### 2026-12-23 — Compendus-Siegel auch in der App, ohne Lasche (v1.136.16, Burak)
- `Footer.tsx`: Security und Trusted (140×213) unten im App-Fuß, über der Copyright-Zeile. Ohne Netz ausgeblendet. Die
  Bewertungslasche gibt es weiter nur auf der Website. `siegel_public_id` leeren schaltet die Siegel auch in der App ab.
- Erst ab App 0.32.2 sichtbar (die Oberfläche steckt fest im APK).
- **App 0.32.2** (vc 73, `app-v0.32.2`, SPA v1.136.16; SHA-256 test `0bac5525…a93c`, testhost `b6ca6cb8…7adf`), enthält damit auch die
  Sperre verbotener Produkte aus v1.136.4–.6. Geprüft mit der gebündelten Oberfläche in Chrome (TR/DE/AR, 360/412 px): zwei Siegel,
  keine Lasche, kein Überlauf, Tippen öffnet die Prüfseite getrennt, offline ausgeblendet. TEST-App auf Handy 1 installiert,
  Gerätetest bestanden (Siegel scharf, Tippen öffnet Chrome, Zurück führt in die App; offline nur in Chrome geprüft). Noch nicht als Test-Download bereitgestellt (`KapBeni-test.apk` zeigt weiter auf 0.32.1).
- nginx-Sicherung vor der Länderfreigabe: `/root/nginx-bak-20261223-geo`. Panel-Adresse trägt Burak per
  `/usr/local/sbin/kapbeni-geo-adresse.sh` ein (verdeckte Eingabe).

### 2026-12-23 — Kap Beni bei Compendus Security bewerten, nur mit Zustimmung (v1.136.17, Burak: „Ja, mit Zustimmung“)
- Nach dem Absenden einer Bewertung fragt `DegerlendirmeSheet` bei **bestätigtem** Verkauf „Kap Beni’yi de değerlendirmek ister misin?“,
  unabhängig von der Sternzahl. Erst nach „Evet“ gehen `KB-<satis>-A|S`, E-Mail, Vorname und Sprache an security.compendus.com.
  Eine Frage je Person in 180 Tagen, auch nach einem Nein. Testkonten werden nie gefragt.
- `lib/portalDavet.js`, Tabelle `portal_davetleri` (Migration `20270110_01`), `POST /api/degerlendirme/portal-davet`. Cron `portal_davet`
  (alle 10 Min., Wiederholung nur bei Netzfehler/429/5xx, 6 Versuche) und `portal_satici_puani` (04:40, Schnitt und Anzahl der
  sichtbaren Verkäuferbewertungen ohne Testdaten). Kontolöschung entfernt die Einträge.
- **Eingeschaltet seit 23.12.2026** (`COMPENDUS_REVIEWS_KEY` und `COMPENDUS_GEO_URL` sind auf dem Server eingetragen). Neu eintragen: `/usr/local/sbin/kapbeni-bewertung-schluessel.sh` (Quelle `ops/`).
  Vorher KVKK-Ergänzung veröffentlichen (`legal-entwurf/kvkk-ek-portal-degerlendirme.md`, Anwalt). Bei Textänderung `METIN_SURUM` hochsetzen.
- Die App zeigt die Frage erst mit dem nächsten App-Bau nach 0.32.2.

### 2026-12-23 — „Sıfır ve ikinci el“ statt nur „ikinci el“ (v1.136.18, Burak: „Ja, ändern“)
- Kap Beni ist eine İlan-Plattform für neue und gebrauchte Artikel. Seitentitel, Beschreibung, Teilen-Vorschau (`og.js`, `index.html`),
  Fußzeilen-Slogan, Registrierung und zwei Anlass-Banner (Kış, Ramazan Bayramı) in 7 Sprachen angepasst.
  Rechtstexte und reine Produktzustände („Kullanılmış“, „2. el araç ticareti“) unverändert. In der App erst ab dem nächsten Bau.

### 2026-12-23 — Länder-Baustein zählt alle Besucher je Land (v1.136.19, Burak über Security: „erst sammeln woher die Kunden überall kommen“)
- `lib/compendus-geo.mjs` neu (SHA-256 mit LF `86149ad1…bb9a`): je Gerät und Tag einmal, ohne bekannte Bots. IP und Browserangabe nur als
  Prüfwert mit täglich neuem Zufallsschlüssel im Arbeitsspeicher, gemeldet wird nur die Zahl je Land. Modus bleibt „watch“, ohne
  `COMPENDUS_GEO_URL` zählt nichts. Ein API-Prozess. KVKK-Satz im Entwurf `legal-entwurf/kvkk-ek-portal-degerlendirme.md`.

### 2026-12-23 — Portalbewertung: Kontolöschung wird an Compendus Security gemeldet (v1.136.20)
- Beim Anonymisieren (`hesapSilme`) verschwinden nie gesendete Einträge sofort. War etwas gesendet, bleibt nur die Verkaufsnummer als
  `geri_al` stehen, bis `/reviews/withdraw` mit 200 antwortet; bei Ausfall täglich erneut, nie aufgegeben. Migration `20270110_02`.

### 2026-12-23 — Rechtstexte an Compendus Security und Kimlik-Pflicht angepasst (v1.136.21, Burak)
- 11 Texte neu (KVKK 2.5, Açık Rıza 2.3, Çerez 2.3, Gizlilik 2.3, Kullanım 2.5, Üyelik 2.2, Kurumsal 2.4, İlan verme 1.2, Yasaklı ürünler 2.2,
  Hak ihlali 2.3, Künye 1.2); alte Fassungen in `pages/legal/arsiv/`. Neu: Siegel, Portalbewertung mit Zustimmung (Açık Rıza §5), Länderzählung,
  Cloudflare Web Analytics (Beacon wird im Browser geladen, stand bisher nirgends), Produktsperre, Kargo-Nummer, Satış onayı.
- Falsch war: „Nachrichten/Käufe ohne Kimlik“ (seit 08.12.2026 Pflicht für alle Aktionen) und „Server erhält nur das Ergebnis“ (Chipdaten gehen
  zur Prüfung an den Server und werden danach nicht gespeichert; vom Gesicht nur Ergebnis und Ähnlichkeitswert).
- `hesapSilme`: leert jetzt auch Belegprüfwert, Belegart/-land, Geburtsjahr, bestätigte Telefonnummer, Apple-Id und Bildirim-Schlüssel.
- „Taslak“-Reste (Übersetzungen, UI-Prüfung) entfernt. Nicht anwaltlich geprüft; Standart sözleşme (KVKK 9) noch nicht unterschrieben.

### 2026-12-24 — Firmenkonto-Wechsel, Privatgrenzen, Satıldı zurücknehmbar (v1.137.0, Burak: „Ja, bauen“)
- **Satıldı** setzt nur noch der Verkäufer, die 48-Std.-Automatik ist weg. Meldet der Käufer „Evet, aldım“, wird der Verkäufer gefragt
  (`vazgecti` neu); ohne Antwort bleibt die Anzeige online. „Alıcı vazgeçti“ (`GET /ilanlar/:id/satislar`, `PUT /ilanlar/:id/alici-vazgecti`,
  `lib/satis.js satisGeri`) stellt sie wieder online, zählt nicht als neue Anzeige. `satis_kayitlari.iptal_at` sperrt Bewertungen in beide
  Richtungen; abgegebene bleiben (sonst Mittel gegen schlechte Bewertungen). Der Käufer wird informiert und kann erneut melden.
- **Privatkonten:** 15 aktive, 3 Stück je Anzeige, 60 neue in 12 Monaten (`lib/ilanSinir.js`). Verkauftes per „Yeniden yayınla“ zählt als neu.
- **Händler-Erkennung** `lib/ticari.js`: 6 Signale → Hinweis → nach 7 Tagen und 2 Signalen Sperre nur für neue Anzeigen → Mensch entscheidet
  (Admin › Riskli Hesaplar; `POST /firma/itiraz`). Alle Schwellen in Sistem Ayarları, Startwerte sind Annahmen. Meldegrund `ticari_satis`.
- **Firmenkonto** `routes/firma.js`, `components/kb/FirmaModal.tsx`: Wechsel im selben Konto, kein Zurück, `kurumsal_gecis_at` sperrt ein neues
  Privatkonto mit derselben Kimlik. Geschenk 30 Tage `kurumsal_super_5` einmal je Steuernummer (`kurumsal_hediye`, nur HMAC), nur beim Wechsel,
  nicht bei direkter Firmen-Registrierung. Kontoart ändert `PATCH /ayarlar` nicht mehr (409).
- Rechtstexte Üyelik 2.3, Kurumsal Üyelik 2.5, İlan Verme 1.3, KVKK 2.6; Anwaltsfragen in `genehmigungen.md` Nr. 22. Migration `20270111_01`.
- **Offen bei Burak:** kostenlose Anzahl und Monatspreise für Firmen. In der App erst ab dem nächsten Bau nach 0.32.2.

### 2026-12-24 — Firmenkonto: Nachbesserungen aus dem Browser-Test (v1.137.1)
- Geschenkpreis wird inkl. KDV gezeigt (499 TL statt Nettobetrag). Nach „Satıldı“ springt die Liste auf „Yayında değil“, damit
  „Alıcı vazgeçti“ sofort sichtbar ist. Schließen-Knopf in der arabischen Ansicht (RTL) auf der richtigen Seite.
- Browser-Test: `node /opt/kapbeni/api/tests/ui/firma.js` (Handy, Desktop, Admin, 7 Sprachen; räumt selbst auf).
- Länderzählung geprüft (Security, 23.12. 23:31 UTC): Meldungen kommen an, 12 Besuche aus 10 Ländern am ersten Tag, Modus „watch“.

### 2026-12-24 — App 0.33.0 (vc 74, `app-v0.33.0`, SPA v1.137.1)
- Bringt den Stand v1.137.x in die App. SHA-256 test `ecb508aa…b3ef`, testhost `91b20dc3…09a4`. Handy 1: nur TEST-App aktualisiert,
  normale App bleibt 0.32.1; nicht als Test-Download bereitgestellt.
- Am Gerät geprüft (Testkonten 641/642): Anmelden, Anzeige mit Foto, Nachricht hin und zurück, Satıldı mit Käuferwahl, „Alıcı vazgeçti“ (wieder
  online, Bestand 1), Käufer „Evet, aldım“ (Anzeige bleibt online, Verkäufer wird gefragt), Firmenhinweis, Wechselformular (nicht abgesendet).
- Nach „Alıcı vazgeçti“ wird derselbe Käufer absichtlich nicht mehr automatisch gefragt (`lib/satildiSoru.js`).
- Entwürfe von „İlan ver“ liegen je Konto auf dem Gerät. Vor Gerätetests ein Konto ohne fremden Entwurf nehmen.

### 2026-12-24 — Mağazam: Händler-Dashboard, Sammel-Import, Händler-API, Hilfe-Ticket (v1.138.0, Burak 23.12.2026)
- **Oberfläche** `components/kb/Magaza.tsx`, Reiter `#/panel/magaza`, nur `hesap_tipi='kurumsal'`: Übersicht (Anzeigen, Bestand, Verkäufe,
  Bewertung, Süper-Guthaben), Sammel-Upload, API/KI-Agent mit How-to, Hilfe. Texte `i18n/*/magaza.ts`. Pakete/Rechnungen bleiben im Reiter `paketler`.
- **Import** `routes/magaza.js` + `lib/iceAktarim/` (`oku` CSV/XLSX/XML/ZIP bis 5.000 Zeilen, `esle` Spalten erkennen, `indir` Bilder mit
  SSRF-Schutz, `motor` Hintergrundarbeiter, `anahtar`). Der Motor ruft `ilanlar.ilanOlustur` auf: Sperrware, Bildprüfung, Doppelt-Sperre und
  Grenzen gelten auch hier; an der Stunden-/Tagesgrenze wartet er und macht selbst weiter. Gleiche SKU = nur Preis und Bestand.
  Dateien `/var/lib/kapbeni/aktarim` (nicht öffentlich). Formate werden an den Spalten erkannt; fremde Plattformen nie beim Namen nennen.
- **Händler-API** `/api/magaza/v1` (`routes/magazaApi.js`, `openapi.json` offen), Bearer `kbm_…`, nur als Hash, höchstens 5, widerrufbar.
- **Fehlende Kategorien** legt `lib/yzKategori` an (Dubletten-Abgleich, 7 Sprachen), je Firma höchstens `yz_kategori_kurumsal_gunluk`=20 am Tag;
  Admin › YZ Kategori Önerileri, Filter „Toplu yükleme / API“, dort zusammenführen.
- **Hilfe-Ticket** `support_tickets.kaynak='magaza'` (Telefon, Rückruf, Fernwartung, Importprotokoll in `ek`), Mail an info@compendus.com
  (`MAGAZA_DESTEK_EMAIL`), Schlüssel werden geschwärzt, Testkonten lösen keine Mail aus. Zustellung am 24.12. mit einer TEST-Mail geprüft.
- Migration `20270112_01`. Tests `zzzz_ice_aktarim.test.js` (9), Browser `tests/ui/magaza.js` (über `/root/kp-mgz-ui.sh`), ganze Suite 530/0.
- **Offen bei Burak:** kostenlose Anzahl und Monatspreise für Firmen, Programm für Fernwartung. KVKK-Text nennt Import, API und Rückruf noch nicht.

### 2026-12-24 — Händler-API nach der Agentenprobe (v1.138.1)
- Probe auf dem Teststand: ein Claude-Agent (Sonnet) bekam nur den How-to-Text, einen Test-Schlüssel und eine CSV mit 4 Artikeln. 3 online,
  0 Fehlversuche, der Artikel ohne Preis wurde als offen gemeldet statt geraten. Testkonto samt Anzeigen gelöscht.
- Daraus: `openapi.json` mit Antwortfeldern, Fehlercodes, Grenzen und Erklärung der Zustände. `GET /kategoriler` sortiert nach Treffergüte,
  kennt gebeugte Formen („çalışma masası“ → Masa), blättert (`sayfa`, 50 je Seite). `GET /urunler` zeigt Kategorie, Ort, Text, Fotozahl.
- Nicht erprobt: ChatGPT-Actions (nur Doku geprüft: Schema per Adresse und „Bearer“ gehen; Dateiversand nicht dokumentiert, daher im How-to
  „Fotos als Internetadresse“) und Exportdateien aus echten fremden Konten (nur nachgebaute Spalten).
- Hilfe-Mail neu gestaltet: Logo, Anliegen zuerst, Anruf-Knopf, Fehler im Klartext.

### 2026-12-24 — Firmenpakete mit Anzeigenzahl, schonender Sammel-Upload (v1.139.1, Burak „Ja, einbauen“)
- **Pakete** (`super_fiyatlar.ilan_siniri`, im Admin änderbar): Başlangıç 499 TL/250, Pro 1.299 TL/2.000, Mağaza+ 2.999 TL/5.000 Anzeigen
  gleichzeitig; Süper-Wochen unverändert 5/15/40. Der Wert wird beim Kauf in `super_kontingent.ilan_siniri` festgehalten. Stückzahl zählt nicht.
- **Grenze** zentral `lib/firmaPaket.js sinir()` = höherer Wert aus Freimenge und laufendem Paket. Startphase: 1.000 frei
  (`sinir_aktif_kurumsal`). Schalter `firma_paket_acik` (**Standard 0**) → Meldung an alle Firmen, nach `firma_paket_bekleme_gun` (30) gelten
  `sinir_ucretsiz_kurumsal` (50). Der Starttag steht in `site_ayarlari.firma_paket_baslangic`; Ausschalten löscht ihn beim nächsten Lauf.
- **Ablauf** (Cron stündlich `firma_paket`, Zustand `firma_sinir_durum`): 3 Tage vor Paketende Hinweis, über der Grenze `firma_paket_sure_gun`
  (14) Tage Frist, dann pausieren die ältesten (Süper zuletzt; `ilanlar.paket_durak_at`). Nichts wird gelöscht. Größeres Paket holt sie sofort
  zurück (`hemen()` nach Kauf, Geschenk, Admin-Kontingent). Selbst pausierte Anzeigen kommen nicht ungefragt zurück (DB-Trigger).
- **Sammel-Upload** (Burak: „den Server nicht in die Knie gehen lassen“): eigener Dienst `kapbeni-aktarim`, niedrige Priorität, geweckt per
  NOTIFY `kb_aktarim`; `lib/iceAktarim/schonung.js` wartet bei Last > 0,7 je Kern, < 700 MB RAM oder < 3 GB Platte und ruht nach jeder Zeile so
  lange, wie sie gedauert hat. Lesen, Vorschau und Start laufen in Threads (`arbeiter.js`, höchstens 2, 768 MB). Ab 8 Dateien gleichzeitig 503.
  In der Testinstanz arbeitet der Motor weiter in der API. Gemessen: 5.000 Zeilen lesen 1,9 s, API dabei 3,5 ms wie in Ruhe; echter Import mit
  12-MP-Fotos rund 10 Artikel je Minute, `/api/kategoriler` 65 ms (Ruhe 83 ms), Last höchstens 0,9 von 4 Kernen.
- Kurumsal Üyelik Sözleşmesi 2.6 (Anzeigenzahl, 30 Tage Vorlauf, 14 Tage Frist). Migration `20270113_01`. Test `zzzz_firma_paket.test.js` (6).
- Suite schneller: `/root/teil-suite.sh` lässt zwei Teile gleichzeitig laufen (:3911/:3922 und :3931/:3932).
- **Offen:** Tagesgrenze 300 neue Anzeigen → 5.000 brauchen rund 17 Tage (`Sistem Ayarları`). Die Erstattung zählt nur benutzte Süper-Wochen,
  nicht benutzte Anzeigenplätze.

### 2026-12-24 — Keine großen Originale auf dem Server (v1.139.2, Burak: „die Bilder müssen und dürfen nicht groß sein“)
- Stand vorher geprüft: „İlan ver“ (Web/App) speichert schon immer nur `_lg` (höchstens 1200 px) und `_sm` (480 px) als WebP, das Original nie.
  Videos: 720p, höchstens 60 s und 10 MB, Rohdatei nach dem Umrechnen gelöscht (nur nach einem Fehler 7 Tage für „Tekrar dene“).
- Lücke geschlossen: ZIP-Fotos und `POST /magaza/v1/gorseller` lagen bis zu 7 Tage im Original unter `/var/lib/kapbeni/aktarim`. Jetzt heißen sie
  kurz `<name>.ham`; `kapbeni-aktarim` verkleinert sie sofort auf `lg_px` und löscht das Original (`motor.originaleKlein`). Fertiger Import ohne
  Fehler oder abgebrochener Import: Ordner gleich weg. Fotos als `data:`-Text werden nach dem Import aus der Datenbank entfernt.
- Annahme je Foto beim Import/API 25 MB (vorher 10), damit große Kamerafotos verkleinert statt abgelehnt werden. Browser schickt 1920 statt 2560 px.
- Pause im Motor richtet sich nach Rechenzeit statt Dauer (Warten auf die KI-Prüfung belastet uns nicht).

### 2026-12-24 — Animierter Banner für gewerbliche Verkäufer, 3 Monate bis 5.000 Anzeigen (v1.140.0, GO Burak)
- **Banner** `components/kb/KurumsalBanner.tsx` (CSS `.kbk` am Ende von `kb.css`, Texte `i18n/*/firmaaktion.ts`) direkt unter „Trend Kategoriler“. Entwurf
  der UI-Sitzung: `docs/ui_entwurf/banner-kurumsal/animiert/`. Spielt einmal 4,8 s; „Bewegung reduzieren“ = Standbild. Besucher: „Kurumsal hesap aç“
  (AuthModal, Reiter Kurumsal). Firma mit laufendem Zeitraum: Enddatum und „Toplu yükle“ (Mağazam › Toplu yükleme). Angemeldete Privatkonten und
  Firmen nach Ablauf sehen ihn nicht. „Nasıl çalışır?“ nennt Tagesgrenze, Grenze danach und Frist.
- **Aktion** `lib/firmaPaket.js`: Schalter `firma_aktion_acik` (Standard 0, auf dem Teststand an) und `firma_aktion_ilan` (5000). Je Konto wird der
  Zeitraum in `firma_aktion` festgeschrieben: 3 Monate ab Eröffnung des Firmenkontos (Registrierung oder Wechsel), frühestens ab Start der Aktion
  (`site_ayarlari.firma_aktion_baslangic`, setzt der stündliche Lauf). Ausschalten nimmt nur den Banner weg, laufende Zeiträume gelten weiter.
  Grenze = höchster Wert aus Freimenge, Paket und Aktion. 14 Tage vor dem Ende Hinweis (nur wer danach darüber läge), dann wie beim Paket 14 Tage Frist.
- Admin: Karte „Kurumsal kampanya ve ana sayfa bannerı“ unter Süper İlan › Fiyatlar. Migration `20270114_01_firma_aktion.sql`.
- Nebenbei behoben: `lib/super.ts` verwarf `ilan_siniri` und `firma_ucretsiz`, deshalb fehlte die Anzeigenzahl der Firmenpakete im Bezahlfenster.
- `geriTusu`: Aus einem Fenster ein anderes erst öffnen, wenn das eigene zu ist (Muster `danach` im Banner), sonst schließt das Zurück beide.
- Tests `zzzz_firma_paket` (7), Browser `tests/ui/banner.js`. Vertrag: siehe v1.140.1. **Offen:** App erst mit dem nächsten Bau.
- **Bewertungsblock** (GO Burak): `components/kb/BewertungsBlock.tsx` nach `UygulamaBlok`, lädt `block.js` von security.compendus.com. Aussehen, Sprachen und
  Mindestzahl (4 Bewertungen) steuert die Security-Sitzung; bis dahin leer, ohne Lücke. Zeigt Vorname + Anfangsbuchstabe, Text, Datum, Sterne.
  Rechtstexte: siehe v1.140.1.

### 2026-12-24 — Rechtstexte zur 3-Monats-Aktion und zu den angezeigten Bewertungen (v1.140.1, Auftrag Burak)
- `kurumsal-uyelik-sozlesmesi` 2.7, Bölüm 8 „Başlangıç kampanyası“ (Anker `#kampanya`): Beginn, einmal je Konto, 5.000 gleichzeitig, Tagesgrenze, Ende,
  Hinweis 14 Tage vorher, keine Löschung. **Ändert sich `firma_aktion_ilan`, `sinir_aktif_kurumsal` oder `AKTION_AY`, muss dieser Text mit.**
- `kvkk` 2.7, `cerez-politikasi` 2.4, `gizlilik-politikasi` 2.4, `acik-riza` 2.4, `kunye` 1.3: Bewertungsblock auf der Startseite (was gezeigt wird, ab 4,
  12 neueste ohne Sternfilter, Freigabe durch das Unternehmen, IP beim Laden, keine Cookies). Angaben von der Security-Sitzung aus deren Code;
  ändert sich der Block dort, müssen die Texte nachgezogen werden. Alte Fassungen in `arsiv/`. Noch nicht vom Anwalt geprüft.
- `tests/ui/rechtsseiten.js` läuft auf VM 102 nicht (sucht `~/.cache/ms-playwright`).

### 2026-12-24 — Überall destek@compendus.com (v1.140.2, Burak: „keine Mailadresse mit @kapbeni.com“)
- Support-Adresse in Website, Rechtstexten (`sirket_destekEposta`), Hilfe (7 Sprachen), Admin und Ticket-Meldungen; Absender und Antwortadresse der
  automatischen Mails (Resend, Domain compendus.com dort verifiziert): `Kap Beni <destek@compendus.com>`. Migration `20270115_01_destek_eposta.sql`.
- Bleibt: `@test.kapbeni.com` (Testkonten) und die letzte SMS-Zeile „@kapbeni.com #123456“ (Web-Adresse für das automatische Ausfüllen, kein Postfach).
- Test `zzzz_eposta_adresi`. Ältere Fassungen in `legal/arsiv` und alte Migrationen unverändert.
- v1.140.3, `kvkk` 2.8: Bewertungsblock genauer (Schnitt unter 2,9 oder ungültiges Siegel → Block weg, Prüfseite bleibt; Note aus 12 Monaten; fünf
  Ablehnungsgründe; „Doğrulanmış kullanıcı“ = persönlicher Einladungslink, keine Prüfung des Verkaufs). Nie „nur nach bestätigtem Verkauf“ zusagen,
  solange bei Security der Weg für Bestellseiten für Portale offen ist.

### 2026-12-24 — Cankartım-Werbeslider (v1.141.0, Burak: „darunter“, Platz per Screenshot markiert)
- Startseite zwischen Kimlik-Band und „Taze ilanlar“: `components/kb/CankartimSlider.tsx`, `styles/cankartim.css`, Bilder `public/cankartim/`, Texte
  `i18n/*/cankartim.ts` (Übersetzungen von Claude, nicht muttersprachlich geprüft). Zwölf Themen je 6,5 s; Schild „Reklam · cankartim.com“ bleibt.
- Arabisch: Aufbau bleibt ltr, nur Texte rtl. Handybilder im Slider sind türkisch. Test `tests/ui/cankartim.js`.

### 2026-12-24 — App-Oberfläche aktualisiert sich selbst (v1.142.0, App 0.34.0, Burak: neue Werbung ohne neue App-Version)
- `deploy.sh` ruft am Ende `app-paket.sh` auf: baut `dist-app`, `araclar/app-paket.js` veröffentlicht ein signiertes Paket unter
  `/opt/kapbeni-indir/paket/test/` (Manifest + Dateien nach SHA-256; Apps laden nur Geändertes). Zurück: `./app-paket.sh --geri`.
- App ab 0.34.0 (`PaketDeposu.kt`): prüft EC-Signatur, startet die neue Fassung beim nächsten Öffnen oder nach 1 h im Hintergrund; ohne „hazir“
  (`lib/appPaket.ts`) in 30 s zurück zur letzten guten. Nur Web-Dateien, nie nativer Code.
- **Neue native Funktion zwingend nötig?** Dann `Kapbeni_Prod/src/app-paket.json` `min_kod` auf den neuen versionCode heben, sonst SPA mit Rückfall schreiben.
- Schlüssel nur auf dem Server: `/root/.kapbeni/app-paket.key` (0600). Geht er verloren, braucht es eine neue APK. Store-Bau: eigener Kanal `store`, noch nicht gebaut.
- Geprüft auf Buraks Handy (Android 16): Update 1.141.0 → 1.142.0 (6 Dateien, 0,3 MB), Start ohne Internet, verfälschtes Manifest abgelehnt,
  absichtlich kaputte Fassung nach 30 s zurückgenommen und nicht erneut geladen, nächste gute Fassung wieder geholt. `--geri` nur an einer Kopie geprüft.
- **App 0.34.0 (vc 75, `app-v0.34.0`)**: SHA-256 `972832ad…b5de`, auf Buraks Wort („Ja, veröffentlichen“, 24.12.2026) als Test-Download: `KapBeni-test.apk` → 0.34.0, `app_surum` android/test = 0.34.0 (75) mit „Yeni neler var“ in 7 Sprachen (per SQL gesetzt). `KapBeni-testhost.apk` bleibt 0.32.1.

### 2026-12-24 — Werbeslider Compendus Security unter „Taze ilanlar“ (v1.143.0, Burak)
- `components/kb/SecuritySlider.tsx` (eigener Chunk, `lazy`), `styles/security.css`, `public/security/*.webp`, Siegel `src/assets/siegel-ornek/*.svg`,
  Texte `i18n/*/security.ts`; Entwurf `docs/ui_entwurf/banner-security`. Steuerung beider Werbeslider gemeinsam in `lib/werbeSlider.ts` (`ck`/`cg`).
- „Reklam“, „Örnek görünüm“ und „ÖRNEK“ stehen lassen (erfundene Beispiele). Links mit `?lang=` tr/de/en (az → tr, übrige → en). Siegel und Muster bleiben türkisch.
- Test `SLIDER=cg … tests/ui/cankartim.js`. „Taze ilanlar“ lädt endlos nach: Der Slider steht erst nach der letzten Anzeige.

### 2026-12-24 — Siegel und Security-Slider ausgeblendet, „Reklam“ auf Süper İlan (v1.144.0, Burak: „Ja, ausblenden“)
- Schalter `site_ayarlari.siegel_sichtbar` (`0` = aus, `1` = an, Migration `20270116_01`): Bei `0` liefert `/auth/yapilandirma` eine leere
  `siegel.publicId`; Fußzeilen-Siegel, `SiegelLasche` und `SecuritySlider` erscheinen nicht (Web und App). Erst nach der Anwaltsantwort wieder an
  (Güven Damgası Tebliği m.12, `genehmigungen.md` #23). Der Bewertungsblock hängt nicht daran und bleibt sichtbar.
- „Reklam“ (`.kb-badge.rek`, 7 Sprachen, `i18n/*/cankartim.ts`) steht auf jeder Karte mit laufendem Süper direkt über „Süper“; kommt und geht mit
  `listing.super`, nichts von Hand. Pflicht nach Reklam Yönetmeliği m.28/A-2: nie entfernen. `SuperNot` sagt „ücretli reklamlardır“.
- Test `tests/ui/siegel_reklam.js`; `SLIDER=cg … cankartim.js` schaltet den Slider nur in der Testantwort ein.

### 2026-12-24 — Kammer (Oda) in Künye und Footer (v1.144.1)
- „Mersin Ticaret ve Sanayi Odası“ laut Faaliyet Belgesi vom 29.01.2026: Migration `20270117_01_oda.sql` (nur wenn leer) und Rückfall in `data/sirket.ts`.
- Rechtsseiten warteten nicht auf `/api/site/genel` und zeigten beim Direktaufruf den eingebauten Rückfall statt der Admin-Werte:
  `metniYukle()` wartet jetzt auf `sirketYukle()`, höchstens 2,5 s.

### 2026-12-24 — KVKK 2.9: niedriger Schnitt blendet den Bewertungsblock nicht mehr aus (v1.144.2, Burak)
- Compendus Security hat die 2,9-Grenze für den Block von kapbeni.com abgeschaltet (dort v0.114.0, 24.12.2026). KVKK §10 nachgezogen, 2.8 im Archiv.
- Es bleiben: Block erst ab 4 veröffentlichten Bewertungen und nur mit gültigem Sicherheitssiegel. Grund: Reklam Yönetmeliği m.28/B (`genehmigungen.md` #24).
