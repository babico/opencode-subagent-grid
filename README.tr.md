# opencode-subagent-grid

[![Lisans: WTFPL](https://img.shields.io/badge/license-WTFPL-brightgreen.svg)](LICENSE)
[![OpenCode Desktop](https://img.shields.io/badge/OpenCode%20Desktop-plugin-8b7cf6.svg)](https://opencode.ai/docs/)
[![Testler](https://img.shields.io/badge/tests-74%20passed-success.svg)](#geliştirme)

[English](README.md) · **Türkçe**

OpenCode Desktop (Rune 2.6.1 V2) için canlı, salt-okunur bir **subagent ızgarası**: main oturumu ve tüm subagent oturumlarını otomatik döşenmiş panellerde yan yana izleyin — akan model çıktısı, tool aktiviteleri ve isteğe bağlı verbose modda düşünme + tool girdi/çıktı detaylarıyla.

Her iki görünüm de tamamen salt-okunurdur: prompt yazma, oturum açma/geçme, izin onaylama yoktur. OpenCode'un yerel `@opencode/ui` node'larıyla çizilirler; bu nedenle aktif OpenCode temasını (yerleşik veya plugin temaları, açık/koyu) ve ayarlarını otomatik izlerler; çizilen metinler host dil kataloglarını kullanır.

![Subagent Grid ayrı pencere](assets/screenshot-grid.png)

> Ekran görüntüleri gerçek OpenCode Desktop penceresinden bu deponun kendi oturum verileriyle alınmıştır; yan panel ekran görüntüsü sağ yan panele kırpılmıştır.

### Özellikler

#### İki koordineli görünüm

- **Yan panel (A):** Session ekranının yan bölgesinde `Subagent Grid` sekmesi. Komut paletinden `Subagent Grid: Paneli Aç/Kapat` (varsayılan kısayol `mod+shift+g`) ya da panelin `+` menüsünden açılır. Yalnız route edilen oturumun arşivlenmemiş alt subagent'larını gösterir — main zaten ana sohbette görünür. Metinler OpenCode'un yerel markdown node'u (`ui.markdown`) ile çizilir.
- **Ayrı pencere (B):** `Subagent Grid: Pencerede Aç` komutuyla açılır. Ayrı bir Rune yardımcı penceresi (`AddWindow` + `Windows.Open`) **main + tüm subagent'ları** birlikte gösterir. Tek bir yardımcı grid penceresi vardır: aynı ailedeki bir oturumdan tekrar açmak mevcut pencereyi öne getirir/günceller, farklı bir aileden açmak pencereyi o ailenin köküne geçirir. Tema ve ayar değişimleri host'un semantik token'ları ve ortak plugin store'u üzerinden canlı yayılır; pane ve ayar içeriği host locale'iyle yeniden çizilir (sabit katkı başlıkları plugin reload'unda güncellenir).

![Subagent Grid yan panel](assets/screenshot-panel.png)

#### Canlı paneller ve otomatik dizilim

- Her panel **son assistant turunu** (son user mesajından sonrasını) canlı gösterir.
- Karolar satırlara boş hücre bırakmayacak şekilde dengelenir: 5 panel `[3, 2]`, 7 panel `[3, 2, 2]`, 12 panel `[4, 4, 4]` olur. `maxColumns` ve `minPaneWidth` dar genişlikte kolon sayısını sınırlar.
- Panel başlığı: solda durum göstergesi + oturum başlığı ve altında modelin görünen adı (`ModelInfo.name`; bulunamazsa `provider/id`); sağda `MAIN`/`SUB` etiketiyle agent görünen adı (`AgentInfo.name`, ör. `General`).
- Oturum durumu: `running`, `error` (idle + `outcome === "failed"`) veya `idle`; hatalı bir tool çağrısı yalnız ilgili tool satırını işaretler, tüm paneli kırmızı yapmaz.
- Kompakt tool satırları araç adını, durumunu ve kısa detayını gösterir. Düşünme/reasoning ve tool girdi/çıktı/hata detayları verbose mod açılmadıkça gizlidir.

#### Verbose modu

**Settings → Subagent Grid → Ayrıntılı çıktı (verbose)** açıkken OpenCode'un kendi timeline'ı gibi her aşama görünür:

- düşünme/reasoning blokları,
- tool girdi, çıktı ve hata blokları (blok başına en fazla 8.000 karakter),
- her iki görünümde snapshot'lar arasında event overlay'i ile canlı akan reasoning ve tool girdisi.

![Ayrı pencerede verbose çıktı](assets/screenshot-verbose.png)

#### Tema desteği

- Her iki görünüm de semantik token'ları (`bg-base`, `surface-1`, `text-strong`, `status-danger`, …) kullanan yerel Rune UI node'larıdır; yerleşik temalar, plugin temaları (ör. Dracula Vivid markdown renkleri), açık/koyu geçişleri ve azaltılmış hareket/zaman tercihleri otomatik uygulanır.
- Durum bilgisi renge ek olarak metin/etiketlerle de verilir; panel gövdeleri dikey kaydırılabilir ve en altta kaldığınız sürece en yeni çıktıya yapışır.

#### Ayarlar

**Settings → Subagent Grid**:

| Ayar | Varsayılan | Açıklama |
|---|---|---|
| Boşta subagent'ları göster | açık | Kapalıyken yalnız main, çalışan ve hatalı paneller görünür. |
| Maksimum kolon | 4 | Otomatik ızgara kolonları için üst sınır (1–4). |
| Minimum pane genişliği | 240 px | Dar alanlarda daha az kolon kullanılır (UI 160/200/240/320/400 px sunar). |
| Ayrıntılı çıktı (verbose) | kapalı | Düşünme, tool girdi/çıktı/hata detayları ve ara adımları göster. |

Tipografi OpenCode'un kendi ölçeğidir; ölçek/zoom ayarı yoktur. Ayarlar host plugin store'unda (`settings` global store) saklanır ve her iki görünüme canlı yayılır.

### Kurulum

Plugin, Rune 2.6.1 Psychoscript GUI plugin klasörü olarak gelir (`gui/plugin.toml` + `gui/init.js` + `gui/locales/*.json` + `gui/icons/grid.svg`); kullanmak için build gerekmez.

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

OpenCode paket plugin'lerini global config üzerinden yönetir. Paket `./gui-experimental` → `./gui/plugin.toml` export eder; OpenCode Desktop bunu Rune 2.6.1 GUI parçası olarak yükler.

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

Config değişiklikleri OpenCode tarafından canlı izlenir; genellikle yeniden başlatma gerekmez. Plugin `./gui-experimental` export'u ile `gui/plugin.toml` sunar.

#### Gereksinimler

- OpenCode Desktop Rune 2.6.1 (V2), GUI plugin contract 1.14+
- Geliştirme/build için Bun

### Kullanım

1. Bir veya daha fazla subagent'ı çalışan bir oturum aç.
2. Yan panel için komut paletinden `Subagent Grid: Paneli Aç/Kapat` çalıştır (veya `mod+shift+g`).
3. Main + subagent ızgarası için `Subagent Grid: Pencerede Aç` komutunu çalıştır.
4. Görünürlük, kolon, panel genişliği ve verbose çıktı için **Settings → Subagent Grid** sayfasını aç.
5. Panel gövdeleri en altta kaldığın sürece yeni çıktıya yapışır; yukarı kaydırarak eski çıktıyı okuyabilirsin.
6. `Subagent Grid: Open in Window`, aynı komutun İngilizce etiketidir.

#### Sınırlar ve davranış

- Her panel yalnız son turu tutar; en fazla 5 mesaj sayfası (sayfa başına 20 mesaj) geri okunur; daha eski içerik gizli olarak işaretlenir.
- Sınırlar: panel başına 200 öğe, metin bloğu başına 16.000 karakter, verbose tool bloğu başına 8.000 karakter, kompakt tool detayında 80 karakter.
- Aile keşfi oturum ağacını özyinelemeli dolaşır (sayfa boyutu 200), arşivlenmiş oturumları ve alt ağaçlarını hariç tutar, tekrar eden kursorlara karşı korumalıdır.
- Silinmiş/kayıp kök oturumda görünüm "Sunucu kullanılamıyor" durumuna geçer ve yeniden dener; yeniden bağlanmada tam resnapshot alınır.

### Nasıl çalışır?

- **Ortak çekirdek:** `src/shared/` iki görünümün de kullandığı saf mantığı barındırır — tipler, tiling, aile BFS'i, view-model türetimi, ayar normalizasyonu ve event sabitleri. `src/main/aggregator.ts` hem panelin hem pencerenin kullandığı throttle'lı snapshot/event-overlay durum makinesini içerir.
- **V2 GUI girişi:** `src/plugin/init.ts`, `gui/init.js` olarak paketlenir (host'un yüklediği CommonJS modül; `require("@opencode/plugin")` ve `require("@opencode/ui")` Rune tarafından sağlanır). `plugin.defineWindow` çağırır; panel, yardımcı pencere, komutlar, session-panel menü öğesi ve ayar sayfası kaydeder. `gui/plugin.toml` id `babico-opencode-subagent-grid`, contract `1.14`, global `settings` store'u ve `windows` capability'sini bildirir.
- **Host veri adaptörü:** `src/plugin/host-api.ts`, `Server.RequestAsync` (`GET /api/session`, `/api/session/active`, `/api/session/:id/message`, `/api/model`, `/api/agent`) ve `Server.OnEvent` session event sinyallerini aggregator API'sine eşler; reconnect ve plugin dispose abort davranışını yönetir.
- **Yerel görünüm katmanı:** `src/plugin/view.ts` `ui.*` ağaçları kurar (`ui.row`/`ui.col`, `ui.markdown`, `ui.icon`, `ui.badge`, `ui.settingsList`/`ui.settingsRow`, `ui.switch`, `ui.select`). Tema renkleri semantik token'lardır; metinler `gui/locales/en.json` ve `tr.json` dosyalarından host `I18n` servisiyle gelir.
- **Pencere B veri akışı:** iki görünüm `(server, kök oturum)` başına tek aggregator paylaşır; çocuk oturumlar aile köküne çözülür. Aggregator 180 ms throttle'lı snapshot yeniler, pane isteklerini tek uçuşta yürütür, aile uzlaştırmasını 150 ms debounce eder, `session.reasoning.*` / `session.tool.input.*` event'lerini snapshot aralarında overlay eder ve 1500 ms sonra tam resnapshot alır.
- **Store / dil / tema yayılımı:** ayarlar host `Store.Value` global store'unu kullanır; iki görünümün render'ı `view.Memo` anahtarına store sürümü, redraw sinyal sürümü, genişlik ve locale id'yi katar, böylece canlı değişimler timer olmadan yeniden çizilir.
- **Güvenlik ve yetkiler:** plugin salt-okunurdur (yalnız GET istekleri ve event abonelikleri), host'un yerel panel/pencere API'lerini kullanır (özel Electron `BrowserWindow`, preload veya IPC yoktur) ve yalnız `capabilities = ["windows"]` ister. Rune plugin'i etkinleştirmeden önce kullanıcıya kaynağı ve istediği yetkiyi gösterir.

### Proje yapısı

```text
opencode-subagent-grid/
├── assets/                     # README ekran görüntüleri
├── gui/
│   ├── plugin.toml             # Rune GUI plugin manifesti (id, contract 1.14, store'lar, capability'ler)
│   ├── init.js                 # OpenCode Desktop'ın yüklediği derlenmiş CommonJS GUI bundle'ı
│   ├── icons/grid.svg          # panel/ayar/menü ikonu
│   └── locales/en.json, tr.json
├── src/
│   ├── plugin/
│   │   ├── init.ts             # plugin.defineWindow girişi (gui/init.js olarak paketlenir)
│   │   ├── setup.ts            # katkılar, controller kaydı/ref-counting, pencere/panel bağlantısı
│   │   ├── host-api.ts         # Server.RequestAsync / Server.OnEvent adaptörü
│   │   └── view.ts             # ızgara, paneller ve ayarlar için yerel ui.* kurucuları
│   ├── main/aggregator.ts      # throttle'lı snapshot + canlı overlay durum makinesi
│   ├── shared/                 # saf mantık: types, tiling, family, viewmodel, settings, events
│   ├── view/tool-icons.ts      # tool ikon eşlemesi
│   └── i18n.ts                 # İngilizce / Türkçe mesaj katalogları (gui/locales ile eşitlenir)
├── test/                       # bun test birim testleri (11 dosya)
├── package.json                # exports ./gui-experimental -> ./gui/plugin.toml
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

- `bun test` — 11 dosyada 74 test / 1.847 assertion (aggregator, family, viewmodel, settings, tiling, host-api, setup, view, manifest, i18n, toolicon).
- `bun run build:standalone` — `src/plugin/init.ts` dosyasını `gui/init.js` olarak paketler (CommonJS; `@opencode/plugin` ve `@opencode/ui` host modülleri external kalır). Ayrı/standalone pencere aynı bundle tarafından `AddWindow` ile çizildiğinden ayrı bir Electron renderer build'i yoktur.
- `bun run build` — `build:standalone` takma adı.
- `npm pack --dry-run` — npm tarball'ını doğrular (`gui`, `src`, `assets`, iki README ve `LICENSE` dahil; test veya `node_modules` yok).
- OpenCode Desktop `gui/` dosyaları değişince plugin'i canlı yeniden yükler (veya **Settings → Extensions → Plugins → Reload**).
- Manifest kontrolleri: `gui/plugin.toml` sürümü `package.json` ile uyumlu, `gui/locales/*.json` `src/i18n.ts` ile eşit (`test/manifest.test.ts` kapsar).

### Notlar

- Bu resmi bir OpenCode plugin'i değildir; OpenCode Desktop'un Rune 2.6.1 için deneysel GUI plugin API'sini (`@opencode/plugin@2.6.1`, contract 1.14) kullanır. Eski `@opencode/plugin/gui` ön-derlenmiş `.cjs` bundle API'si Rune 2.6 tarafından artık desteklenmiyor.
- Verbose modu ham tool girdi/çıktı/hata içeriğini gösterir; hassas veri içerebilir, yalnız ara adımları incelemek istediğinizde açın.
- Her iki görünüm de salt-okunurdur; prompt/oturum değiştirme kontrolleri yoktur. Yardımcı pencere host'un tema, dil ve ayar değerlerini miras alır.

### Lisans

[WTFPL](LICENSE) — *Do What The Fuck You Want To Public License*.

```text
DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE
Version 2, December 2004

0. You just DO WHAT THE FUCK YOU WANT TO.
```
