# opencode-subagent-grid

[![Lisans: WTFPL](https://img.shields.io/badge/license-WTFPL-brightgreen.svg)](LICENSE)
[![OpenCode Desktop](https://img.shields.io/badge/OpenCode%20Desktop-plugin-8b7cf6.svg)](https://opencode.ai/docs/)
[![Testler](https://img.shields.io/badge/tests-71%20passed-success.svg)](#geliştirme)

[English](README.md) · **Türkçe**

OpenCode Desktop için canlı, salt-okunur bir **subagent ızgarası**: main oturumu ve tüm subagent oturumlarını otomatik döşenmiş panellerde yan yana izleyin — akan model çıktısı, tool aktiviteleri ve isteğe bağlı verbose modda düşünme + tool girdi/çıktı detaylarıyla.

Her iki görünüm de tamamen salt-okunurdur: prompt yazma, oturum açma/geçme, izin onaylama yoktur. Paneller aktif OpenCode temasını (yerleşik veya plugin temaları, açık/koyu) izler; OpenCode'un kendi DOM yapısını ve stillerini kullanır.

![Subagent Grid ayrı pencere](assets/screenshot-grid.png)

> Ekran görüntüleri gerçek OpenCode Desktop penceresinden bu deponun kendi oturum verileriyle alınmıştır; yan panel ekran görüntüsü sağ yan panele kırpılmıştır.

### Özellikler

#### İki koordineli görünüm

- **Yan panel (A):** Session ekranının yan bölgesinde `Subagent Grid` sekmesi. Komut paletinden `Subagent Grid: Paneli Aç/Kapat` (varsayılan kısayol `mod+shift+g`) ya da panelin `+` menüsünden açılır. Yalnız route edilen oturumun arşivlenmemiş alt subagent'larını gösterir — main zaten ana sohbette görünür. Metinler OpenCode'un kendi markdown renderer'ıyla (`ctx.ui.Markdown`) çizilir.
- **Ayrı pencere (B):** `Subagent Grid: Pencerede Aç` komutuyla açılır. Ayrı bir Electron `BrowserWindow`'da **main + tüm subagent'lar** birlikte görünür. Pencere aile köküne sabitlenir; kökten veya herhangi bir çocuktan tekrar açmak mevcut pencereyi öne getirir. Tema, dil ve ayar değişimleri açık pencerelere canlı yayılır.

![Subagent Grid yan panel](assets/screenshot-panel.png)

#### Canlı paneller ve otomatik dizilim

- Her panel **son assistant turunu** (son user mesajından sonrasını) canlı gösterir.
- Karolar satırlara boş hücre bırakmayacak şekilde dengelenir: 5 panel `[3, 2]`, 7 panel `[3, 2, 2]`, 12 panel `[4, 4, 4]` olur. `maxColumns` ve `minPaneWidth` dar genişlikte kolon sayısını sınırlar.
- Panel başlığı: solda durum göstergesi + oturum başlığı ve altında modelin görünen adı (`ModelInfo.name`; bulunamazsa `provider/id`); sağda `MAIN`/`SUB` etiketinin altında agent görünen adı (`AgentInfo.name`, ör. `General`).
- Oturum durumu: `running`, `error` (idle + `outcome === "failed"`) veya `idle`; hatalı bir tool çağrısı yalnız ilgili tool satırını işaretler, tüm paneli kırmızı yapmaz.
- Kompakt tool satırları araç adını, durumunu ve kısa detayını gösterir. Düşünme/reasoning ve tool girdi/çıktı/hata detayları verbose mod açılmadıkça gizlidir.

#### Verbose modu

**Settings → Subagent Grid → Ayrıntılı çıktı (verbose)** açıkken OpenCode'un kendi timeline'ı gibi her aşama görünür:

- düşünme/reasoning blokları,
- tool girdi, çıktı ve hata blokları (blok başına en fazla 8.000 karakter),
- ayrı pencerede snapshot'lar arasında event overlay'i ile canlı akan reasoning ve tool girdisi.

![Ayrı pencerede verbose çıktı](assets/screenshot-verbose.png)

#### Tema desteği

- Yan panel OpenCode'un canlı CSS değişkenlerini doğrudan miras alır.
- Ayrı pencere aktif temanın çözülmüş CSS'ini (`#oc-theme` token'ları + hesaplanmış kök değişkenleri + aktif `data-theme` kimliğine bağlı plugin tema stilleri), `themeId` değerini alır ve kökünde `data-theme`, `data-color-scheme`, `lang` özniteliklerini eşitler. Yerleşik temalar, plugin temaları (ör. Dracula Vivid markdown renkleri) ve açık/koyu geçişleri canlı yansır.
- `prefers-reduced-motion` tercihine uyar, scroll bölgelerini klavyeyle odaklanabilir tutar ve panel durumunu yalnız renge dayandırmaz.

#### Ayarlar

**Settings → Subagent Grid**:

| Ayar | Varsayılan | Açıklama |
|---|---|---|
| Boşta subagent'ları göster | açık | Kapalıyken yalnız main, çalışan ve hatalı paneller görünür. |
| Maksimum kolon | 4 | Otomatik ızgara kolonları için üst sınır (1–4). |
| Minimum pane genişliği | 240 px | Dar alanlarda daha az kolon kullanılır (UI 160/200/240/320/400 px sunar). |
| Ayrıntılı çıktı (verbose) | kapalı | Düşünme, tool girdi/çıktı/hata detayları ve ara adımları göster. |

Tipografi OpenCode'un kendi ölçeğidir (14px gövde, 13px small); ölçek/zoom ayarı yoktur. Ayarlar plugin global store'unda (`plugin.opencode-subagent-grid.settings`) saklanır ve her iki görünüme canlı yayılır.

### Kurulum

Plugin, önceden derlenmiş `gui-experimental.cjs` dosyasını içerir; kullanmak için build gerekmez.

#### 1. npm (önerilen)

npm registry üzerinden kurup global config'e OpenCode'un paket-plugin CLI'ı ile ekle:

```sh
opencode plugin add @babico/opencode-subagent-grid
```

GitHub'dan doğrudan npm'in Git paket specifier'ı ile de kurabilirsin:

```sh
opencode plugin add github:babico/opencode-subagent-grid
```

Veya global OpenCode config klasöründe npm ile manuel kur:

```sh
cd ~/.config/opencode
npm install @babico/opencode-subagent-grid
```

Ardından `~/.config/opencode/opencode.json(c)` içindeki `plugins` dizisine `"@babico/opencode-subagent-grid"` ekle:

```jsonc
{
  "plugins": [
    "@babico/opencode-subagent-grid"
  ]
}
```

OpenCode paket plugin'lerini global config üzerinden yönetir; Desktop aynı sunucudan `./gui-experimental` bundle'ını otomatik yükler.

#### 2. Global plugin klasörüne kopyala

```sh
git clone https://github.com/babico/opencode-subagent-grid.git \
  ~/.config/opencode/plugins/opencode-subagent-grid
```

OpenCode Desktop global plugin klasörünü tarar ve plugin'i otomatik yükler.

#### 3. Alternatif: herhangi bir klasörden yükle

```sh
git clone https://github.com/babico/opencode-subagent-grid.git \
  ~/Projects/opencode-subagent-grid
```

`~/.config/opencode/opencode.json` içindeki `plugins` dizisine yolu ekle:

```jsonc
{
  "plugins": [
    "/home/USER/Projects/opencode-subagent-grid"
  ]
}
```

Config değişiklikleri OpenCode tarafından canlı izlenir; genellikle yeniden başlatma gerekmez. Plugin `./gui-experimental` export'u ile `gui-experimental.cjs` dosyasını sunar.

#### Gereksinimler

- OpenCode Desktop 2.x (2.5.1 ile test edildi)
- Geliştirme için Bun ve Node uyumlu ortam

### Kullanım

1. Bir veya daha fazla subagent'ı çalışan bir oturum aç.
2. Yan panel için komut paletinden `Subagent Grid: Paneli Aç/Kapat` çalıştır (veya `mod+shift+g`).
3. Main + subagent ızgarası için `Subagent Grid: Pencerede Aç` komutunu çalıştır.
4. Görünürlük, kolon, panel genişliği ve verbose çıktı için **Settings → Subagent Grid** sayfasını aç.
5. Panel gövdeleri en altta olduğun sürece yeni çıktıya otomatik kayar; yukarı kaydırdıktan sonra "En son çıktıya git" butonu görünür.
6. `Subagent Grid: Open in Window`, aynı komutun İngilizce etiketidir.

#### Sınırlar ve davranış

- Her panel yalnız son turu tutar; en fazla 5 mesaj sayfası (sayfa başına 20 mesaj) geri okunur; daha eski içerik gizli olarak işaretlenir.
- Sınırlar: panel başına 200 öğe, metin bloğu başına 16.000 karakter, verbose tool bloğu başına 8.000 karakter, kompakt tool detayında 80 karakter.
- Aile keşfi oturum ağacını özyinelemeli dolaşır (sayfa boyutu 200), arşivlenmiş oturumları ve alt ağaçlarını hariç tutar, tekrar eden kursorlara karşı korumalıdır.
- Silinmiş/kayıp kök oturumda pencere "Sunucu kullanılamıyor" durumuna geçer ve yeniden dener; yeniden bağlanmada tam resnapshot alınır.

### Nasıl çalışır?

- **Ortak çekirdek:** `src/shared/` iki görünümün de kullandığı saf mantığı barındırır — tipler, tiling, aile BFS'i, view-model türetimi, ayar normalizasyonu, ayar şeması, latest runner, eşzamanlılık ve event sabitleri. İki görünüm de aynı Solid `view/` bileşenlerini çizer.
- **OpenCode-native görünüm:** `src/view/opencode/` OpenCode v2.5.1 kaynağından kopyalanmış CSS dosyalarını içerir (`tokens-colors`, `tokens-theme`, `theme`, `collapsible`, `basic-tool`, `markdown`, `message-part` + markdown SVG'leri; OpenCode MIT lisanslıdır). Panel DOM'u OpenCode'un kendi yapısını kullanır (`data-component="text-part"`, `data-component="markdown"`, `data-component="tool-part-wrapper"` → `collapsible` → `tool-trigger`). Yan panel host'un canlı stillerini, ayrı pencere kopyalanmış dosyaları enjekte eder.
- **Ayrı pencere renderer'ı:** Solid bundle (`dist/standalone/renderer.js`) + bağımlılıksız hafif markdown fallback'i (başlık, liste, alıntı, divider, kod bloğu, satır içi kod/bold/italic/link, task list checkbox'ları; tablo, iç içe liste ve setext başlık kapsam dışı). `preload.cjs` yalnız `onState` ve `ready` kanallarını `contextBridge` ile açar.
- **Pencere B veri akışı:** `main` process seçilen sunucu endpoint'ine taze authenticated client ile bağlanır, event'lere abone olur ve panel başına 180 ms throttle'lı snapshot yeniler (tek uçuş + eski snapshot koruması). Aile uzlaştırması 150 ms debounce'ludur ve tek kuyrukta serileştirilir. Verbose açıkken `session.reasoning.*` ve `session.tool.input.*` event'leri snapshot aralarında pane modeline overlay edilir, kalıcı veri gelince temizlenir. Yeniden bağlanma 1500 ms sonra tam resnapshot alır.
- **Ayrı pencere asset'leri:** Desktop plugin main bundle'ı `new Function(...)` ile çalıştığından `__dirname` yoktur; `index.html`, `preload.cjs` ve `renderer.js` `?raw` ile GUI bundle'ına gömülür ve `app.getPath("userData")/opencode-subagent-grid/standalone/` altına temp dosya + rename ile (symlink takip etmeden), dizin kontrolü ve içerik bütünlüğü doğrulamasıyla çıkarılır.
- **Güvenlik:** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`, `webviewTag: false`, `allowRunningInsecureContent: false`; sıkı CSP (`default-src 'none'`); navigasyon ve yeni pencere engelli; yalnız `webContents` eşleşen Ipc gönderenleri kabul edilir; sunucu credential'ları `main`'de kalır.
- **Ipc sözleşmesi:** `src/contract.ts` `@babico/opencode-subagent-grid.window.v5` (`open` / `preferences`) tanımlar. Input şeması değiştiğinde id artırılmalıdır; host Ipc istemcilerini id'ye göre plugin reload'ları arasında önbelleğe alır.

### Proje yapısı

```text
opencode-subagent-grid/
├── assets/                     # README ekran görüntüleri
├── src/
│   ├── gui.tsx                 # Plugin.define: definition + setup + main
│   ├── definition.ts           # i18n, ikon, global ayar store'u
│   ├── contract.ts             # GridWindow Ipc sözleşmesi (v5)
│   ├── i18n.ts                 # İngilizce / Türkçe metinler
│   ├── shared/                 # saf mantık: types, tiling, family, viewmodel, settings, schema, events, concurrency, latest
│   ├── view/                   # ortak Solid bileşenleri + stiller + OpenCode'dan kopya CSS
│   ├── window/                 # A: panel, ayar UI, setup kayıtları, tema toplama
│   ├── main/                   # B: aggregator, window manager, serial kuyruk, api, index
│   └── standalone/             # B renderer entry, index.html (CSP), preload.cjs
├── scripts/                    # standalone asset kopyalama scripti
├── test/                       # bun test birim testleri (12 dosya)
├── gui-experimental.cjs        # Desktop'ın yüklediği önceden derlenmiş bundle (npm/git)
├── dist/standalone/            # üretilen standalone asset'leri (gitignored; bundle'a gömülür)
├── vite.config.ts              # GUI bundle config + standalone asset guard
├── vite.standalone.config.ts   # standalone renderer config
├── package.json
├── LICENSE
├── README.md
├── README.tr.md
└── .github/workflows/ci.yml    # bun install + test + build
```

### Geliştirme

```sh
bun install --offline   # veya bun install
bun test
bun run build
```

- `bun test` — 12 dosyada 71 test / 1.718 assertion (tiling, family, viewmodel, settings, latest, serial, richtext, theme, contract, i18n, toolicon, aggregator).
- `bun run build` — standalone renderer'ı derler, asset'leri kopyalar, ardından GUI bundle'ını (kök dizinde `gui-experimental.cjs`) üretir. Yalnız GUI build'i standalone asset'leri yoksa net bir guard hatası verir.
- `bun run build:standalone` — yalnız standalone renderer'ı derler ve asset'lerini kopyalar.
- `npm pack --dry-run` — npm tarball'ını doğrular (`gui-experimental.cjs`, `src`, `assets`, iki README ve `LICENSE`; test veya `node_modules` yok).
- Değişiklikten sonra OpenCode Desktop bundle değişince plugin'i canlı yeniden yükler.
- Tanılama: `OPENCODE_SUBAGENT_GRID_DEBUG=1` iken `userData/opencode-subagent-grid/debug.log` içine açılış/tercih/inceleme satırları yazılır (1 MB ile sınırlı); hatalar `ctx.log`'a gider.

### Notlar

- Bu resmi bir OpenCode plugin'i değildir; OpenCode'un deneysel GUI plugin API'sini (`@opencode/plugin/gui`, `@opencode/plugin@2.4.4` ile Desktop 2.5.1'de test edildi) kullanır.
- Verbose modu ham tool girdi/çıktı/hata içeriğini gösterir; hassas veri içerebilir, yalnız ara adımları incelemek istediğinizde açın.
- Ayrı pencere salt-okunurdur ve renderer'ında ağ erişimi yoktur; tüm sunucu iletişimi Electron main process'te yürür.

### Lisans

[WTFPL](LICENSE) — *Do What The Fuck You Want To Public License*.

```text
DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE
Version 2, December 2004

0. You just DO WHAT THE FUCK YOU WANT TO.
```
