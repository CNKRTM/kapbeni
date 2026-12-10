import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, mkdirSync, copyFileSync } from 'fs'
import { resolve } from 'path'

// Die Versionsnummer steht genau einmal: in /opt/kapbeni/VERSION. deploy.sh
// erhoeht sie vor dem Bauen, hier wird sie ins Bundle gebacken. So koennen
// Fusszeile und Admin nicht auseinanderlaufen — beide lesen dieselbe Datei.
// Faellt die Datei weg (z. B. beim Bauen ausserhalb des Servers), steht dort
// "dev" statt einer erfundenen Nummer.
function version(): string {
  for (const p of [resolve(__dirname, '../../VERSION'), resolve(__dirname, '../VERSION')]) {
    try { const v = readFileSync(p, 'utf8').trim(); if (v) return v } catch { /* naechster Pfad */ }
  }
  return 'dev'
}

// App-Bau (npm run build:app = Vite-Mode 'app', App-Vertrag 2): gebündelte Oberfläche fuer die
// Android-App (Capacitor). base './', Ausgabe dist-app/, API und Medien absolut auf https://kapbeni.com
// (src/lib/app.ts). In index.html: viewport-fit=cover (Safe Areas) und kein Abruf von kapbeni.com-Pfaden.
// Die Web-Version (Mode 'production') bleibt unveraendert.
function appHtml(): Plugin {
  return {
    name: 'kapbeni-app-html',
    transformIndexHtml(html) {
      return html
        .replace('content="width=device-width, initial-scale=1.0"',
          'content="width=device-width, initial-scale=1.0, viewport-fit=cover"')
        // Wurzelpfade der public-Dateien relativ machen (die WebView liefert dist-app/ als Wurzel aus,
        // relativ bleibt es auch beim Oeffnen aus einem Unterordner korrekt)
        .replace(/(href|src)="\/(?!\/)/g, '$1="./')
    },
  }
}

// Fix 5 (Punkt 1): Selbst gepflegte, nicht gehashte CSS/JS-Dateien aus public/ (z. B. /vendor/tabler-icons/*.css)
// bekamen nach einem Deploy bis zu 4 h die alte Fassung (Cloudflare/Browser: max-age=14400, ohne Versions-Parameter).
// Jetzt haengt an jedem Wurzel-Verweis auf .css/.js in index.html „?v=<VERSION>“; deploy.sh erhoeht die Version
// bei jedem Ausrollen, damit aendert sich die Adresse. Gehashte Vite-Dateien (/assets/…) und Verweise mit „?“ bleiben.
export function versionParameter(html: string, v: string): string {
  return html.replace(/((?:href|src)=")(\/(?!\/|assets\/|src\/)[^"?#]+\.(?:css|js))(")/g,
    (_m, a: string, pfad: string, z: string) => `${a}${pfad}?v=${encodeURIComponent(v)}${z}`)
}

function statischeVersion(): Plugin {
  return {
    name: 'kapbeni-statische-version',
    // 'post': erst nach Vites eigener HTML-Verarbeitung (Public-Dateien werden dort unveraendert durchgereicht)
    transformIndexHtml: { order: 'post', handler: (html) => versionParameter(html, version()) },
  }
}

// Fix 8b (K8): MediaPipe-WASM für „Arka planı kaldır“ selbst hosten (kein CDN). Nur die SIMD-Fassung
// (alle aktuellen Browser/WebViews), aus node_modules/@mediapipe/tasks-vision/wasm nach <outDir>/vendor/mediapipe/.
// Geladen wird sie erst, wenn das Fenster geöffnet wird (lib/arkaPlan.ts).
function mediapipeWasm(): Plugin {
  let outDir = 'dist'
  return {
    name: 'kapbeni-mediapipe-wasm',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir },
    closeBundle() {
      const von = resolve(__dirname, 'node_modules/@mediapipe/tasks-vision/wasm')
      const nach = resolve(__dirname, outDir, 'vendor/mediapipe')
      mkdirSync(nach, { recursive: true })
      for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) copyFileSync(resolve(von, f), resolve(nach, f))
    },
  }
}

export default defineConfig(({ mode }) => {
  const app = mode === 'app'
  return {
    base: app ? './' : '/',
    // App: Dateien liegen im APK, dort kein Cache-Problem → nur die Web-Version bekommt den Parameter
    plugins: [react(), ...(app ? [appHtml()] : [statischeVersion()]), mediapipeWasm()],
    define: {
      __APP_VERSION__: JSON.stringify(version()),
      // Umgebung: Standard 'staging'. Der Prod-Bau setzt KAPBENI_ORTAM=prod
      // (siehe CLAUDE.md, Staging/Prod). Nur bei 'prod' entfaellt das Banner.
      __KAPBENI_ORTAM__: JSON.stringify(process.env.KAPBENI_ORTAM || 'staging'),
      // Version der App-Oberflaeche fuer den Header X-Kapbeni-Istemci (android/<version>)
      __APP_SURUM__: JSON.stringify(process.env.KAPBENI_APP_SURUM || '0.3.0'),
      // Sitzung 24: Build-Schalter Play-Variante. Direkt-APK (Standard): Frage „Süper İlan'a çevirmek ister misiniz?“
      // mit Mail-Link an. KAPBENI_PLAY=1 (Google-Play-Bau) → aus, kein Hinweis auf einen anderen Zahlungsweg.
      __KB_SUPER_MAIL__: JSON.stringify(process.env.KAPBENI_PLAY !== '1'),
    },
    build: {
      outDir: app ? 'dist-app' : 'dist',
      assetsDir: 'assets',
      emptyOutDir: true,
    },
  }
})
