/// <reference types="vite/client" />

/** Wird in vite.config.ts aus /opt/kapbeni/VERSION eingesetzt. */
declare const __APP_VERSION__: string
/** 'staging' oder 'prod', aus KAPBENI_ORTAM beim Bauen. */
declare const __KAPBENI_ORTAM__: string
/** Version der Android-App-Oberfläche (KAPBENI_APP_SURUM beim Bauen, Standard 0.3.0). */
declare const __APP_SURUM__: string
/** Sitzung 24: App fragt „Süper İlan'a çevirmek ister misiniz?“ (Mail mit Login-Link). KAPBENI_PLAY=1 → false. */
declare const __KB_SUPER_MAIL__: boolean
