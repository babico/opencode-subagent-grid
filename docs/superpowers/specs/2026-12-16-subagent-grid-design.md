# OpenCode Subagent Grid — Tasarım Dokümanı

Tarih: 2026-12-16
Proje dizini: `~/Projects/opencode-subagent-grid`
Plugin paketi / id: `opencode-subagent-grid`

## Amaç (neden)

OpenCode Desktop'ta bir session çalışırken, main session'ın ve onun subagent session'larının
canlı model çıktılarını tmux panelleri gibi tek bakışta görmek istiyoruz. Şu an subagent'lar
ayrı session'lar olarak açılıyor; kullanıcı hangisinin ne ürettiğini aynı anda göremiyor.

Bu plugin iki görünüm sunar:

- **A — Yan panel (GUI plugin paneli):** Session ekranının yan bölgesinde, o session'ın
  subagent'larını otomatik döşenmiş canlı panellerde gösteren bir sekme. Main pane yan panelde
  gösterilmez (main konuşma zaten ana ekranda görünür); main yalnızca B penceresinde bulunur.
- **B — Ayrı tam pencere:** Aynı grid görünümünü, plugin'in Electron `main` tarafıyla açılan
  bağımsız bir pencerede tam ekran gösterir.

Her iki görünüm de **salt izleme**dir: prompt yazma, tıklayıp session açma, izin onaylama,
kopyalama gibi etkileşim yoktur. Sadece model çıktıları canlı akar ve panel sayısına göre
dizilim otomatik değişir.

## Hedefler

- Main session + o session'ın tüm descendant subagent session'ları aynı ızgarada görünür.
- Pane sayısına (1 + subagent sayısı) göre otomatik karo dizilimi; yeni subagent gelince
  dizilim kendiliğinden güncellenir.
- Her pane'de: başlıkta `MAIN` / `SUB` etiketi, agent adı, session başlığı, running/idle
  durumu; gövdede son turun canlı model çıktısı (streaming metin + kompakt tool aktivite
  satırları).
- A: session'a bağlı yan panel; kullanıcı session değiştirince o session'ın ailesini gösterir.
- B: açıldığı session'a sabitlenmiş ayrı bir pencere; aynı session için ikinci kez açılırsa
  mevcut pencere öne getirilir.
- Açık/koyu tema ve uygulamanın font/diline uyum; Türkçe + İngilizce arayüz metinleri.
- **Ayarlar sayfası:** Kullanıcı Settings içindeki plugin sayfasından görünüm ayarlarını
  değiştirebilir; değişiklikler kaydedilir ve açık A/B görünümlerine canlı yansır.
- Desktop'ı fork etmeden, resmi GUI plugin API'siyle çalışır.

## Hedef olmayanlar

- Session'larla etkileşim (prompt gönderme, izin yanıtlama, pane'den session açma/tab
  oluşturma, model seçme) yok.
- Kendi backend'i, veritabanı, ayrı sunucu yok; veri OpenCode server'ından gelir.
- Geçmiş session arşivi tarayıcısı değil; yalnızca o anki session ailesi.
- Mobil özel grid görünümü hedef değil (panel `mobile` tanımlamaz; dar ekran davranışı host'un
  varsayılanına kalır).
- OpenCode Desktop kaynak kodunu değiştirmek yok.

## Kısıtlar ve ortam

- OpenCode Desktop V2. `@opencode/plugin` devDependency'i Desktop'ın kullandığı SDK sürümüne
  pinlenir (bu makinedeki örnek/CLI ile 2.4.4; builder Desktop sürümüyle uyumu doğrular, API
  farkı varsa 2.4.4 tipleri esas alınır). Build + plugin'in Desktop'ta yüklenmesi kabul
  kapısıdır. GUI plugin API'si deneysel: `@opencode/plugin/gui` (`./gui-experimental` export'u,
  tek CJS bundle, Vite preset `@opencode/plugin/gui/vite`).
- Plugin paketi Desktop tarafından `~/.config/opencode/opencode.json(c)` içindeki `plugins`
  listesinden yüklenir (global config). Mevcut `~/.config/opencode/opencode.json` üzerinde
  değişiklik yapmadan önce kullanıcıdan açık onay alınmalı (AGENTS.md kuralı).
- Paylaşılan modüller: window bundle'ında `solid-js` ve `@opencode/*` dışarıda kalır (app
  sağlar); standalone pencere bundle'ı kendi bağımlılıklarını içerir.
- Native split-pane API'si yok: panel host'un yan bölgesine (`region: "side"`) eklenir; tam
  pencere B'de Electron `main` içinden `BrowserWindow` olarak açılır.
- Veri erişimi:
  - Window tarafında `ctx.servers.get(serverId)?.data` reactive store'u:
    `data.session.root(id)`, `data.session.family(id)`, `data.session.get(id)`,
    `data.session.status(id)`, `data.session.message.list(id)`, `data.on(...)` event'leri.
    Subagent session'larının bilgileri/mesajları için gerekli sync çağrıları
    (`data.session.sync(...)`, `data.session.message.sync(...)`) yapılmalı; builder exact
    imzaları kurulu `@opencode/client` tiplerinden doğrular.
  - `main` tarafında `ctx.serverEndpoints.get(serverId)` (url + headers) vardır; B penceresi
    için her bağlantıda bundan taze client kurulur (`ctx.client` kullanılmaz).
- Dosya sistemi güvenliği: `/tmp` kullanılmaz (RAM tmpfs); geçici/build işleri repo içi veya
  `$HOME/.cache/opencode/tmp`.

## Değerlendirilen yaklaşımlar

1. **GUI plugin yan panel (A)** — desteklenen, en hızlı yol; canlı veri store'a doğrudan
   erişim; ancak yan bölge genişliği sınırlı, tam ekran değil.
2. **GUI plugin + ayrı tam pencere (B)** — `main` process + Electron `BrowserWindow`; gerçek
   tmux hissi; daha fazla hareketli parça (IPC, veri köprüsü, asset yükleme).
3. Bağımsız görüntüleyici (tarayıcı/ayrı uygulama, HTTP API) — reddedildi: Desktop'ın içinde
   olmaz, ayrı bağlantı/auth yönetimi gerekir.
4. Desktop'ı fork etmek — reddedildi: bakım yükü, güncellemelerle kırılgan.

Kullanıcı **A ve B'nin ikisini de** seçti. C ve fork elendi.

## Mimari

Tek plugin paketi; üç katman:

```
src/
  gui.tsx            Plugin.define: definition + setup (window) + main
  definition.ts      i18n, ikon, settings store deklarasyonu
  contract.ts        GridWindow Ipc (open / preferences, id ...window.v5)
  i18n.ts            tr + en metinler
  window/            A: Panel/Command/MenuItem/SettingsPage, panel.tsx, settings.tsx, theme.ts
  main/              B: Window yöneticisi, aggregator, serial kuyruk, api, index.ts
  shared/            Saf mantık: types, tiling, family, viewmodel, settings, settings-schema,
                     latest, events, concurrency
  view/              Solid bileşenleri (Pane, Grid, MarkdownText, ToolIcon, richText) +
                     styles.css + opencode/*.css (OpenCode v2.5.1'den kopya)
  standalone/        B renderer entry (main.tsx), index.html (CSP), preload.cjs
test/                bun test birim testleri
```

- **Ortak view-model:** Hem A hem B, aynı saf fonksiyonlarla `PaneModel[]` üretir ve aynı
  Solid `view/` bileşenlerini kullanır. A'da veri kaynağı reactive `data` store'u; B'de `main`
  process'in pencerelere gönderdiği snapshot'lar. `tileColumns(count, width, minPaneWidth, maxColumns)`
  ve `buildPaneModel(...)` saf fonksiyonlar olarak unit test edilir.
- **İki Vite build'i ve build sırası:** `bun run build` sırasıyla standalone Vite config'ini
  (`dist/standalone/index.html` + `renderer.js` + `preload.cjs` + markdown SVG'leri; `solid-js`
  bu build'de bundle'a girer), `scripts/copy-standalone-assets.mjs` kopyalamasını ve GUI bundle'ını
  (`gui-experimental.cjs`, preset `gui()`) çalıştırır. Tek başına `vite build` yalnız GUI
  bundle'ını üretir; standalone asset'leri yoksa guard plugin net hata verir. `package.json`
  `exports["./gui-experimental"]` doğru dosyayı gösterir.

### Pane kimliği ve içerik modeli

- **Aile kimliği:** Görünen kapsam her zaman aile köküdür: **main** = aile kökü session
  (`data.session.root(routed.id)` / API'de üst zincirin kökü), **subagent paneleri** = kökün
  tüm descendant'ları. Route edilen session bir subagent olsa bile grid aynı aileyi gösterir.
  B penceresi de aile köküne sabitlenir; harita anahtarı `<server id>\n<root id>`'dir, kökten
  veya çocuğundan açmak aynı pencereyi odaklar. Kök henüz çözülemediyse komut kısa bir
  yükleme gösterir; çözülemezse hata toast'ı verir ve pencere açmaz.
- **Aile keşfi:** Store'daki `family()` yalnız bilinen/yüklü session'ları döndürdüğü için tek
  başına yeterli değildir. Keşif kökten başlayan özyinelemeli BFS'tir: her session için
  `parentID=<id>` filtresiyle çocuklar sayfalama kursoru bitene kadar çekilir (plugin sayfa
  boyutu varsayılanı 200). Arşivlenmiş/silinmiş session'lar grid'e girmez; arşivlenmiş çocuğun
  alt ağacı hiç taranmaz. Kursor tekrarı veya sayfa tavanı sayfalamayı güvenli biçimde durdurur.
  `session.created`/`session.forked` event'leri ilgili aileyi uzlaştırır; yeniden bağlanmada tam
  keşif tekrarlanır. A'da aile API-first (`discoverFamily` + `session.remember`) bulunur ve
  mesajlar `message.sync`/`loadMore` ile (en fazla 4 ek sayfa) çekilir; B'de `main` aynı BFS'i
  API üzerinden yapar. İki görünüm de aynı saf `flattenFamily(...)` fonksiyonunu kullanır.
  `main` tarafında aile keşfi/yenilemeleri tek kuyrukta serileştirilir; eski bir snapshot yeni
  aile listesini ezemez. Arşivlenen/silinen session'ın paneli kaldırılır; silinen ebeveynin alt
  ağacı da düşer.
- **Sıralama ve sınırlar:** Paneller main önce, sonra subagent'lar oluşturulma sırasına göre
  (eskiden yeniye) dizilir. Tamamlanmış subagent'lar görünür kalır, `idle` ile ayırt edilir.
  Yeni subagent eklenince ızgara yeniden hesaplanır. Her pane yalnız son assistant turunu
  tutar; mesaj geçmişi son user mesajı sınırına kadar sayfa sayfa (sayfa başına 20 mesaj, en
  fazla 5 sayfa) geri okunur, sınır bulunamazsa gösterilen en eski içerikten başlanır ve pane
  başında "daha eski içerik gösterilmiyor" satırı görünür. Pane başına gösterilen öğe/metin
  miktarı sınırlanır (en fazla 200 öğe; tek metin bloğu 16.000 karakter; verbose tool
  girdi/çıktı/hata bloğu 8000 karakter; kompakt tool detayı 80 karakter) ve sınır aşılırsa
  "…kısaltıldı" satırı eklenir.
- **Pane başlığı:** solda durum noktası + iki satırlı başlık bloğu (üstte 13px medium
  session başlığı, altında 9px muted model görünen adı); sağda dikey sütunda üstte
  `MAIN`/`SUB` etiketi, altında 10px agent görünen adı (`AgentInfo.name`, ör. "General";
  bulunamazsa id'nin ilk harfi büyütülmüş hali; agent yoksa "Agent"). Model etiketi katalogdan çözülen
  `ModelInfo.name`'dir (ör. "DeepSeek V4.1 Flash 1214 (1M)"); bulunamazsa `providerID/id`
  yedeği; model yoksa gizli. Durum eşlemesi:
  - `running` (vurgulu/canlı): session'ın execution'ı sürüyor (`data.session.status(id) === "running"`; execution started→ended arası).
  - `error` (kırmızı): session idle ve kalıcı `SessionInfo.outcome === "failed"`. Durum her
    snapshot/store güncellemesinde outcome'dan türetilir; böylece grid hata oluştuktan sonra
    açılsa bile doğru görünür. Yeni run başlayınca `running` olur, run bitince outcome
    güncellenir.
  - `idle` (varsayılan, soluk): `succeeded`, `interrupted` ve diğer tüm haller.
  - Turn içindeki tek tool hatası pane'i kırmızı yapmaz; yalnızca ilgili tool satırı
    "başarısız" görünür.
- **Pane gövdesi:** Session'ın **son assistant turu** (son user mesajından sonrası):
  - Streaming/final assistant metinleri — A panelinde uygulamanın kendi markdown görünümü
    (`ctx.ui.Markdown`, timeline ile aynı renderer); B standalone penceresinde aynı
    `data-component="markdown"` DOM yapısı + OpenCode'un `markdown.css` kurallarıyla hafif
    fallback (başlık, liste, alıntı, divider, satır içi kod/bold/italic/link, kod bloğu;
    tablo/task list/iç içe liste kapsam dışı). Tool çağrılarına göre sıralı.
  - Tool aktiviteleri kompakt satır: araç adı + durum (hazırlanıyor / çalışıyor / tamamlandı /
    hata); verbose kapalıyken tool çıktıları gösterilmez.
  - Reasoning/thinking içeriği ve tool input/output/error detayları yalnız `verbose` açıkken
    gösterilir. B penceresinde verbose açıkken `session.reasoning.*` ve
    `session.tool.input.*` delta'ları snapshot aralarında canlı overlay edilir; snapshot
    kalıcı veriyi getirince overlay temizlenir.
  - Henüz metin yokken running ise "çalışıyor…" benzeri soluk bir gösterge.
  - İçerik alttan akar; kullanıcı yukarı kaydırmadıysa yeni çıktıda otomatik en alta takip
    eder (stick-to-bottom). Mouse wheel ile kaydırma serbesttir (session etkileşimi değil).
- **Boş durum:** B penceresinde hiç subagent yoksa yalnızca main pane tüm alanı doldurur.
  A yan paneli main'i göstermediği için subagent yokken "Henüz subagent yok" mesajı görünür.
- **Metin dili:** Model çıktıları olduğu gibi gösterilir; UI etiketleri i18n ile tr/en.

### Otomatik dizilim (A ve B ortak)

Saf `tileColumns(count, containerWidth, minPaneWidth, maxColumns)` fonksiyonu:

- `count = 1` → 1 kolon.
- Genel kural: `cols = ceil(sqrt(count))`, sonra kapasite sınırları uygulanır:
  - `cols <= floor(containerWidth / minPaneWidth)` (minPaneWidth ~ 240px; en az 1).
  - Üst sınır 4 kolon (daha kalabalıkta satırlar eklenir, ızgara dikey kaydırılır).
- Satırlar boş hücre bırakmayacak şekilde dengelenir (`tileRows`): satır sayısı
  `r = ceil(count / cols)`, her satıra `floor(count/r)` veya artan kalan kadar `+1` karo
  düşer; satırdaki karolar satır genişliğini eşit paylaşır (flex).
- Örnekler (geniş kapsayıcı): 1→[1], 2→[2], 3→[2,1], 4→[2,2], 5→[3,2], 6→[3,3],
  7→[3,2,2], 8→[3,3,2], 9→[3,3,3], 10→[4,3,3], 13→[4,3,3,3]. Bu örnekler
  containerWidth'in ilgili kolon sayısını taşıyabildiği (≥ cols × minPaneWidth)
  varsayımıyla geçerlidir; dar/0 genişlikte 1 kolona düşer ve bu sınırlar test edilir.
- Pane sırası: `[main, ...subagents]` (A'da main hariç); satır-major yerleşim.
- Izgara kapsayıcısı taşarsa dikey scrollbar; her satıra minimum yükseklik (ör. 160px)
  verilir.

### Ayarlar

Global `Store.global` (`settings`, `plugin.<id>.settings`) şeması:

| Alan | Tip / aralık | Varsayılan | Etki |
|---|---|---|---|
| `showIdleSubagents` | boolean | `true` | `false` iken main + running/error subagent'lar görünür; `idle` subagent'lar gizlenir (dizilim görünen sayıya göre hesaplanır). |
| `maxColumns` | tam sayı 1–4 | `4` | `tileColumns` üst kolon sınırı. |
| `minPaneWidth` | tam sayı 120–480 px | `240` | `tileColumns` min karo genişliği; UI'da 160/200/240/320/400 (+mevcut değer) seçenekleri sunulur. |
| `verbose` | boolean | `false` | Açıkken reasoning (düşünme) blokları ve tool girdi/çıktı/hata detayları da gösterilir; kapalıyken yalnız metin + kompakt tool satırları. |

Tipografi ve ölçek ayarı yoktur: pane içeriği OpenCode'un kendi `--font-size-base` (14px) ve
`--font-size-small` (13px) değerlerini kullanır; kullanıcı ölçek/zoom uygulanmaz. Eski
`fontSize` ayarı şema, IPC, i18n ve koddan tamamen kaldırılmıştır. Store şeması ile IPC girdi
şeması `src/shared/settings-schema.ts` içindeki tek `GridSettingsSchema`'dan türetilir.

- Okuma/yazmada `normalizeSettings` değerleri varsayılan + aralığa clamp eder; bozuk/eksik alanlar
  varsayılana düşer.
- `SettingsPage` (`id: "subagent-grid"`, ikon grid, arama `entries`) host bileşenleriyle
  (`SettingsLayout`, `SettingsSection`, `SettingsRow`, `Switch`, `Select`) çizilir; her değişiklik
  anında store'a yazılır.
- A, ayarları reactive store'dan okur; B, `open`/`preferences` Ipc girdisiyle ayarları alır ve
  `GridState` içinde renderer'a taşır. Host penceresinde ayar değişince sahip olduğu açık B
  pencerelerine canlı yayılır; sahip kapanınca son değerler dondurulur (tema/dil ile aynı kural).
- Filtreleme ve dizilim iki görünümde de ortak `Grid` bileşeninde `visiblePanes` +
  `tileColumns` ile yapılır; böylece A ve B birebir aynı davranır.

### A — Yan panel (window `setup`)

- `Panel` kaydı `region: "side"`, sabit id `grid`; varsayılan genişlik ~560px (host
  sürüklemeyi kendisi hatırlar). `list(input)` tab'ı `input.open` içinde `"grid"` varsa
  döndürür; `render` grid bileşenini `props.session` ile render eder. `(serverId, sessionId)`
  anahtarı değişince panel alt ağacı keyed remount ile yenilenir; devam eden istekler
  `createLatestRunner` + `AbortSignal` ile iptal edilir.
- `MenuItem` (`menu: "session.panel"`) ile panel başlatıcı olarak listelenir; kendi 16px grid
  ikonu `icons` ile tanımlanır (app icon adlarına güvenilmez).
- `Command`'lar:
  - `toggle-grid`: paneli açar/kapatır (kısayol örn. `mod+shift+g`; kullanıcı değiştirebilir).
  - `open-grid-window`: B penceresini açar (aşağıda).
  - `enabled`: routed session varken.
- Veri akışı: `ctx.servers.get(session.server.id)?.data` store'u üzerinden aile üyeleri ve
  mesajlar reactive okunur; aile keşfi API-first (`discoverFamily`) yapılıp sonuçlar
  `session.remember` ile store'a yazılır, mesajlar `message.sync` + en fazla 4 ek `loadMore`
  sayfasıyla yüklenir (en fazla 6 eşzamanlı istek). Aileye yeni session katılınca/çıkınca ve
  mesaj event'lerinde otomatik güncellenir; store kaynaklı yeniden hesaplamalar 150 ms
  throttle edilir.
- **Sahiplik ve iptal:** Panelin reactive kapsamı her zaman routed session'ın
  `(serverId, aile kökü)` çiftine bağlıdır. Route/server/aile değişince önceki aileye ait
  devam eden sync/sayfalama istekleri iptal edilir veya sonuçları request-id/`AbortSignal`
  ile yok sayılır (stale veri yayınlanmaz); event abonelikleri ve memo'lar `onCleanup` ile
  bırakılır. Panel kapanınca/plugin cleanup'ta tüm sync ve abonelikler temizlenir.

### B — Ayrı tam pencere (main `setup`)

- **Ön koşul — Desktop spike:** B'nin ilk uygulama adımı küçük bir spike'tır: plugin `main`'i
  içinden `new BrowserWindow(...)` açıp paketlenmiş bir HTML + `preload` dosyasını
  (`contextIsolation: true`, `contextBridge`) yükleyebildiğimizi, iki yönlü IPC ve
  renderer-ready el sıkışmasının çalıştığını, pencere kapatma / plugin reload / disable
  temizliğini Desktop'ta doğrular. Bu, SDK'nın belgelenmiş bir özelliği değil özel Electron
  entegrasyonudur. Asset'ler paket dizininden güvenilir yüklenemezse `main`, kendi bundle'ına
  gömülü standalone HTML/preload metinlerini `app.getPath("userData")/opencode-subagent-grid/<version>/`
  altına yazar ve oradan yükler. Spike başarısız olursa B iptal/ertelenir ve kullanıcıya açıkça
  bildirilir; A tek başına teslim edilir.
- **Renderer güvenliği:** `BrowserWindow` `contextIsolation: true`, `sandbox: true`,
  `nodeIntegration: false`, `webSecurity: true`, `webviewTag: false`,
  `allowRunningInsecureContent: false`, `spellcheck: false` ile açılır. Standalone HTML'de sıkı
  CSP meta etiketi (`default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline';
  img-src 'self' data:`) bulunur. `will-navigate` engellenir,
  `setWindowOpenHandler` her şeyi reddeder; pasif görünümde dış link yoktur (gerekirse yalnız
  açık kullanıcı eylemiyle `shell.openExternal`). Preload köprüsü dar bir kanal listesidir;
  her IPC mesajında gönderen `webContents.id` eşleşmesi ve girdi şeması doğrulanır. Renderer'a
  server credential'ları/endpoint header'ları verilmez; tüm ağ erişimi `main`'dedir.
- `main` tarafında `Map<familyKey, BrowserWindow>` tutulur; `familyKey = <server id>\n<root id>`
  (aile kökü). `open-grid-window` komutu `Ipc` üzerinden `main`'e `{ serverId, sessionId }`
  gönderir; `main` kökü çözer (gerekirse API'den) ve yoksa `new BrowserWindow(...)` oluşturur
  (örn. 1280×800, min 640×480); pencere başlığı kök session başlığı + "Subagent Grid".
- Aynı aile için tekrar açılırsa mevcut pencere `show()` + `focus()` edilir. Pencere
  kapanınca map'ten düşer ve event aboneliği/buffer'ları temizlenir. Plugin kapanınca
  (cleanup) açık pencereler ve tüm abonelikler kapatılır.
- **Eşzamanlı açılışlar:** `main` açma isteklerini aile bazında tekilleştirir (single-flight):
  kök çözümü + pencere oluşturma sırasında gelen ikinci istek aynı promise'i bekler; aynı anda
  açılan iki pencere oluşmaz. Pencere oluşturma hatası, `closed` veya `render-process-gone`
  durumunda map/pending kaydı temizlenir; sonraki istek yeniden dener.
- Renderer: `dist/standalone/index.html` + `renderer.js` + `preload.cjs` (paylaşılan Solid `view/`
  bileşenleriyle derlenmiş grid). Desktop plugin `main` bundle'ı `new Function(...)` ile
  değerlendirildiği için `__dirname` yoktur: standalone dosyaları GUI bundle'ına `?raw` ile
  gömülür; `main` her açılışta bunları `app.getPath("userData")/opencode-subagent-grid/standalone/`
  altına atomik (temp dosya + `renameSync`), symlink takip etmeyen biçimde yazar, dizin türünü
  ve dosya içeriği bütünlüğünü doğrular, pencere oradan yükler. Sayfa doğrudan server'a auth'lu
  istek atmaz; `main` ile preload köprüsü üzerinden konuşur.
- **Server kapsamı ve endpoint:** Seçilen server için endpoint
  `ctx.serverEndpoints.get(serverId)` ile alınır; `main` bu endpoint'in `url` + `headers`
  bilgisiyle her bağlantıda taze bir authenticated `OpenCode.make(...)` client'ı kurar.
  `ctx.client` kullanılmaz (yalnız sidecar'a aittir). Endpoint yoksa/uyumsuzsa komut açık bir
  hata toast'ı gösterir ve pencere açmaz; açık pencerede endpoint sonradan kaybolursa "server
  kullanılamıyor" durumu görünür. Yeniden bağlanmada endpoint bilgisi tekrar okunur
  (credential/url değişmiş olabilir). Ana test hedefi yerel sidecar'dır. Yalnız aileye ait
  session event'leri işlenir; silinmiş/kayıp kök `unavailable` durumuna geçer ve reconnect
  denemeleri devam eder.
- **Snapshot + event protokolü:** Pencere açılırken `main` önce event akışına abone olur,
  sonra aile ağacını ve her pane için son tur snapshot'ını çeker (yukarıdaki sınırlarla), canlı
  akışa geçer. `session.text.delta`, `session.tool.*`, `session.execution.*`, `session.status`
  gibi event'ler ilgili pane için **geçersizleştirme sinyali**dir; `main` o session'ın mesaj
  snapshot'ını throttle'lı (180 ms, session başına tek uçuşta, in-flight sırasında gelenler
  için trailing refresh) yeniden çeker ve pane modelini authoritative snapshot'tan üretir.
  Verbose açıkken `session.reasoning.*` ve `session.tool.input.*` event'leri snapshot
  aralarında geçici overlay olarak pane modeline bindirilir; snapshot'ta kalıcılaşan veri
  overlay'i temizler (çift metin oluşmaz). Aile değiştiren event'ler (`session.created`,
  `session.deleted`, `session.archived/unarchived`, `session.moved`, `session.renamed`,
  `session.forked`) 150 ms debounce'lu aile uzlaştırmasını tetikler; `session.revert.*`
  içerik değiştirdiği için pane yenilemesi tetikler. Aile keşfi/yenilemeleri tek kuyrukta
  serileştirilir. Kopma, yeniden bağlanma veya plugin reload'ında pencere içeriği atılır;
  abonelik yeniden kurulur, `session.active()` + aile + mesaj tam snapshot'ı alınır (event
  replay'e güvenilmez; 1500 ms sonra reconnect). Bağlantı yokken "bağlantı bekleniyor" durumu
  görünür. A'da canlı güncellemeleri uygulamanın reactive data store'u yapar; biz yalnız
  aile/mesaj sync'ini sağlar ve aynı saf view-model dönüşümlerini kullanırız.
- Pencere aile köküne sabittir: uygulamada başka session'a geçmek B'yi değiştirmez.
- **Tema, dil ve ayarlar:** Açan host penceresi, pencereyi açarken
  `{ theme: "light" | "dark", themeId, themeCss, locale, settings }` anlık görüntüsünü IPC ile
  `main`'e geçirir ve bu pencere o host penceresinin sahibi olur. Sahip pencere açıkken
  tema/dil/ayar değişimlerini açık B penceresine yayınlar; sahip kapanırsa değerler son bilinen
  haliyle dondurulur (pencere kullanılabilir kalır). `themeCss` (`#oc-theme` içeriği + host
  computed kök değişkenleri + aktif `data-theme` kimliğine birebir bağlı plugin tema stilleri;
  en fazla 500.000 karakter) yalnız tema değişince Ipc'den gönderilir. Renderer tema CSS'ini
  `#oc-theme-runtime` stiline yazar, kökte `data-theme` / `data-color-scheme` / `lang` ve
  azaltılmış hareket tercihinde `data-motion="reduce"` eşitler. İlk state gelene kadar OS
  `prefers-color-scheme` fallback'i (#161616 / #ffffff) kullanılır. Font: uygulamanın font
  ailesi erişilebilirse o, değilse sistem UI font stack'i. Panel uygulamanın canlı tema
  token'larını miras alır. Tanılama logları (`debug.log`) yalnız
  `OPENCODE_SUBAGENT_GRID_DEBUG=1` iken yazılır.

### Görsel tasarım

- Izgara aralarında 1px ayırıcı çizgi; tmux benzeri sade, uygulamanın tema renklerine uyumlu.
- Tüm renk/tipografi OpenCode'un kendi tasarım token'larından gelir (`--v2-background-*`,
  `--v2-text-*`, `--v2-border-*`, `--v2-font-family-*`, `--font-size-*`, `--line-height-*`).
  OpenCode v2.5.1 kaynağından birebir alınan stil dosyaları `src/view/opencode/` altında
  vendored'dır (`tokens-colors.css`, `tokens-theme.css`, `theme.css`, `collapsible.css`,
  `basic-tool.css`, `markdown.css`, `message-part.css`). Panel uygulamanın canlı stillerini
  kullanır; standalone pencere aynı dosyaları enjekte eder.
- Pane içeriği native DOM yapısını kullanır: metin `data-component="text-part"` +
  `data-component="markdown"` (panelde `ctx.ui.Markdown`, standalone'da native markdown
  kurallarıyla), tool satırı `data-component="tool-part-wrapper"` →
  `data-component="collapsible"` → `data-slot="collapsible-trigger"` →
  `data-component="tool-trigger"` (`basic-tool-tool-*` slotları). Panelde ikonlar
  `ctx.ui.Icon` ile uygulamanın kendi ikon setinden gelir.
- Kullanıcı ölçek/zoom ayarı yoktur; tipografi OpenCode varsayılanıdır (14px gövde,
  13px small).
- **Tema desteği:** Panel, uygulamanın canlı tema CSS'ini (`#oc-theme` + `:root` token'ları)
  doğrudan miras aldığı için seçili OpenCode temasını (yerleşik veya plugin teması, light/dark)
  otomatik izler. Host penceresi aktif tema CSS'ini (`#oc-theme` içeriği + hesaplanmış kök
  değişkenleri + aktif `data-theme` kimliğine bağlı plugin tema stilleri, ör. Dracula Vivid'in
  markdown başlık/vurgu/kod renkleri) okuyup `open`/`preferences` Ipc girdisindeki `themeCss`,
  `themeId` ve `theme` alanlarıyla `main`'e, oradan `GridState` ile standalone pencereye taşır.
  Standalone pencere `#oc-theme-runtime` stilini uygular ve kökte `data-theme` /
  `data-color-scheme` özniteliklerini eşitlediği için plugin tema seçicileri de eşleşir;
  `#oc-theme`/kök öznitelik değişimleri `MutationObserver` ile izlenip açık pencerelere canlı
  yayınlanır.
- Pane: ince başlık çubuğu (~28px) + scroll edilebilir gövde; MAIN panesinde hafif vurgu
  rengi/çerçeve veya rozet farkı.
- Renkler: uygulamanın CSS değişkenleri varsa onlar (builder doğrular), yoksa mevcut
  renkten türetilen nötr/şeffaf yüzeyler; standalone pencere için aynı CSS + sistem tema
  fallback'leri. Font: uygulama fontu; standalone'da sistem font stack.
- Metin tipografisi okunaklı, kod blokları monospace; başlıklar `text-overflow: ellipsis`.

## Test ve doğrulama

- **Unit testler (saf fonksiyonlar):** `tileColumns` örnekleri (1..15, dar container, NaN/0
  sınırları + invariant taraması); view-model: assistant turu seçimi, tool durumu eşleme,
  durum eşlemesi (`outcome: failed/succeeded/interrupted` + running), trim/fallback kuralları,
  verbose reasoning + tool input/output/error; aile düzleştirme/keşif (iç içe torunlar,
  sayfalı aile, arşiv/silinen hariç tutma, arşivli alt ağacı taramama, kursor tekrarı
  koruması); ayarlar (`normalizeSettings` clamp/varsayılan); tema plugin stili filtreleme;
  contract şema paritesi + Ipc id; i18n anahtar paritesi; aggregator yenileme (event
  fırtınasında throttle/tek uçuş, run ortasında açılış, snapshot'ın son hali kazanır,
  reconnect'te sıfırdan snapshot, aile değişiminde uzlaştırma, canlı overlay, değişmeyen
  pane referansının korunması, kayıp kök `unavailable`, aile dışı event'lerin yok sayılması).
  Test runner: `bun test` (TS desteği yerleşik).
- **Build:** `bun run build` sırasıyla standalone Vite build'ini, asset kopyalama scriptini
  (`index.html`, `preload.cjs`, markdown SVG'leri) ve GUI Vite build'ini çalıştırır; çıktılar
  `gui-experimental.cjs` ve `dist/standalone/*`'dır. Tek başına GUI `vite build` asset
  eksikse net hata verir.
- **Desktop spike (B için ilk kapı):** B UI'ı yazılmadan önce `main`'den `BrowserWindow` +
  paketlenmiş HTML + preload + IPC el sıkışması + kapatma/reload/disable temizliği gerçek
  Desktop'ta doğrulanır.
- **Manuel Desktop E2E (kullanıcı/ajan):** plugin global config'e eklendikten sonra:
  1. Settings > Extensions > Plugins listesinde plugin görünür.
  2. Bir session'da birden fazla subagent çalıştırılır; panel açıldığında main + subagent'lar
     görünür, çıktılar canlı akar.
  3. Subagent sayısı değişince dizilim otomatik değişir (ör. 1→2, 2→3 karo).
  4. `open-grid-window` ile tam pencere açılır; kökten veya bir çocuğundan ikinci çağrı yeni
     pencere açmaz, mevcut pencereyi odaklar; canlı akış pencerede de sürer.
  5. Subagent'sız session'da yalnız main tüm alanı kaplar.
  6. Run ortasında grid/pencere açıldığında metin gösterim sınırları içinde eksiksiz/çiftsiz
     akar (kesik geçmiş/sınır aşımı görünür işaretlenir); bağlantı kesilip döndüğünde içerik
     sıfırdan doğru gelir; hata ile biten run'ın ardından açılan pane kırmızı/error görünür ve
     yeni run başlayınca temizlenir.
  7. İç içe subagent (subagent'ın subagent'ı) ve 50+ üyeli sayfalı aile (mock/unit + mümkünse
     canlı) doğru listelenir; endpoint'i olmayan server için komut hata toast'ı verir.
  8. Açık/koyu tema, dil ve ayar değişimi (ör. maxColumns, showIdleSubagents, verbose) sahip
     pencere açıkken hem A hem B'ye canlı yansır; sahip kapanınca son değerler korunur.
     Settings > Subagent Grid sayfası tüm ayarları (showIdleSubagents, verbose, maxColumns,
     minPaneWidth) gösterir ve kalıcı olarak kaydeder.
     Panel daraltma/genişletme, pencere kapatma, plugin reload/disable temiz çalışır;
     konsolda hata yok.

## Kurulum (uygulama sonrası)

- Proje `~/Projects/opencode-subagent-grid`'de yaşar; `npm install`/`bun install` + build.
- `~/.config/opencode/opencode.json` içindeki `plugins` dizisine proje yolu eklenir. Bu
  canlı config değişikliği, kullanıcıdan açık onay alınmadan yapılmaz.
- Geliştirme: `vite build --watch`; GUI plugin rebuild'de otomatik reload olur (server
  entry yoksa restart gerekmez).

## Builder'a kalanlar (karar verilecek ayrıntılar)

- Kurulu SDK tiplerinden kesin import yolları ve alan adları (`SessionMessageInfo` alt
  tipleri, event payload'ları, `Ipc`/preload kullanımı, `ctx.main` komut bağlantısı).
- Desktop spike sonucuna göre B penceresinde standalone asset'lerin/preload'un paket
  dizininden mi yoksa `app.getPath("userData")` altına çıkarılarak mı yükleneceği.
- `main` tarafında seçilen server'a abone olmak için endpoint üzerinden client'ın
  `event.subscribe` iterator'ı mı yoksa `/api/event` SSE mi kullanılacağı (event-tetikli
  snapshot yenileme protokolüne uyarak).
- `data.session.sync(..., { children: true })`'in yalnız ilk seviyeyi yüklemesi nedeniyle
  A'da özyinelemeli keşif için API `session.list(parentID, cursor)` kullanımı (data store'a
  `remember` ile beslenir).
- Test runner ve paket yöneticisi seçimi (bun/npm), TypeScript/JS tercihi.
- Uygulama tema CSS değişken adları ve kullanılabilir app icon isimleri (doğrulanamazsa
  kendi SVG ikonu ve nötr renkler).
- Pencere boyut/pozisyon hatırlama (opsiyonel; v1 için zorunlu değil).
- `SessionMessageInfo` içinden "son assistant turu" çıkarımının kesin alan eşlemesi.
