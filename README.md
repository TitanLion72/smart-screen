# smart-screen

Laptop ortam ışığına göre **OpenCode temasını + laptop ekran parlaklığını** ayarlayan tray uygulaması.
Oyun / video / PDF açıkken veya kilitliyken hiçbir şeye dokunmaz. Göz sağlığı odaklı:
20-20-20 hatırlatması, gece parlaklık tavanı, okuma profili, sıcak ton.

- Platform: Windows (Tauri v2, Rust backend, vanilla TS frontend)
- Tek pencere, serbest boyutlandırılabilir (min 760×600): üst çubukta dört
  Türkçe sekme (**Durum / Profiller / Geçmiş / Ayarlar**)
- Yayınlar: [GitHub Releases](https://github.com/TitanLion72/smart-screen/releases/latest)

## Kurulum (kullanıcı)

1. [En son release](https://github.com/TitanLion72/smart-screen/releases/latest) sayfasından
   `smart-screen_<sürüm>_x64-setup.exe` indir.
2. Çift tıkla, kur. Görev çubuğunun tepside bir simge belirir.
3. Pencere açılır → sağ üstte **«Otomatik çalışıyor»** yazar. **«Şimdi yeniden ayarla»**
   düğmesiyle ilk turu başlatabilirsin.

> **SmartScreen uyarısı normaldir.** Kurulum dosyası bugün Authenticode ile imzalı
> değil (seçenekler ve maliyetler: [`CODE-SIGNING.md`](CODE-SIGNING.md)), bu yüzden
> Windows "bilinmeyen yayıncı" diyebilir →
> **Ek bilgi → Yine de çalıştır**. Dosyanın doğruluğunu release sayfasındaki `.sha256`
> ile kontrol edebilirsin:
> `Get-FileHash .\smart-screen_*_x64-setup.exe -Algorithm SHA256`
>
> Güncelleme paketi ayrıca minisign ile imzalıdır (uygulama içi doğrulama); bu,
> kurulum dosyasının Authenticode imzasıyla aynı şey değildir.

OpenCode temasını değiştirirken `cli.json` (`~/.config/opencode/cli.json`) içine
yazılan **yalnızca** `theme.name` ve `theme.mode` alanlarıdır; diğer ayarlar
bozulmaz (sert bir test var).

## Günlük kullanım (kısa)

Arayüz **tek pencere**: dört sekme üst çubuktadır (Durum · Profiller · Geçmiş ·
Ayarlar). Sekmeler arasında fareyle tıklayabilir ya da ok tuşlarını
kullanabilirsin. Ayarlar içinde Ekran · Otomasyon · Görünüm · Sistem grupları
arasında geçiş yapılır.

| Bölüm | Ne işe yarar |
|---|---|
| **Durum** | Merkezdeki büyük rakam gerçek parlaklık; altında ulaşılmak istenen değer ve sonraki değişim saati, **neden böyle** satırı, ışık→parlaklık→sarılık eğrisi (canlı); monitör satırları; otomatik ayar seçici (**Açık / 1 saat / Bugün / Kilitli**); son olaylar; güncelleme varsa band |
| **Profiller** | İş/Film gibi paketler; kart tıklayınca yalnız düzenlenir, uygulamak için ayrı **Uygula**; kaydedilmemiş değişiklik "Kaydedilmedi" ile gösterilir; bir profili uygulama listesine bağlayabilirsin (`code.exe` gibi) |
| **Geçmiş** | Bugünün özeti + 12 saatlik grafik + **insan dilinde** zaman çizelgesi ("18:40 · akşam temasına geçildi · %42") |
| **Ayarlar** | Gruplu düzen (Ekran · Otomasyon · Görünüm · Sistem): çalışma biçimi, **ekran rengi sıcaklığı (Kelvin)**, ekranı sarılaştırma, gece koruması, 20-20-20 mola, okuma profili, uygulama listeleri; **Görünüm**'de yoğunluk ve **uygulama temaları** (Windows sistemi + Windows Terminal / VS Code / Sublime / Zed / Obsidian); **Kontrol**'de tek tıkla sistem tanılaması (Windows gece ışığı dâhil); **Gelişmiş** altında okunabilirlik denetimi, **yedekleme** (ayarları dışa/içe aktar, sıfırla), Windows açılışında başlat, lisans ve Hakkında |

İlk açılışta üç maddelik kısa bir tanıtım çıkar (kamera, otomatiğin sınırları,
verinin cihazda kaldığı); "Anladım" deyince bir daha görünmez.

Kısayollar (pencere odaklıyken): **Ctrl+Alt+M** ölç · **Ctrl+Alt+P** duraklat ·
**Ctrl+Alt+L** kilit. Her yerde çalışan: **Ctrl+Alt+↑ / Ctrl+Alt+↓** parlaklık ±5
(flyout kapalıyken de).

Her eylem geri bildirim verir: kaydet/sil/etkinleştir gibi işlemlerde **toast** çıkar,
silme ve kayıt temizlemede **Geri al** sunulur; yalnız kaydırıcı ve anında görünen
değişiklikler sessizdir.

**Görsel dil:** tek kimlikli **optik enstrüman** yerleşimi — üst çubukta dört
Türkçe sekme, Durum'da kadran ve geniş ray, gruplu Ayarlar. Çalışma anında
görsel palet/şablon seçici yoktur; eski kayıtlı palet/şablon anahtarları yalnız
atıl kalır. İşlevsel OpenCode/Windows tema uygulaması ve Ayarlar → Görünüm'deki
uygulama temaları korunur. Hareket azaltma (`prefers-reduced-motion`) açıksa
geçiş animasyonları kapanır.

**Tepsi (tray):** sol tık **hızlı panel**i açar (parlaklık, hızlı eylemler, Ayarlar);
sağ tık menüsünde: durum başlığı (`smart-screen · %28 · ss-dusk · otomatik`),
**Yeniden ölç**, **Sarılık** alt menüsü (Otomatik / Sabit / Kapalı · Artır / Azalt),
**Duraklat** alt menüsü (30 dakika · 1 saat · Bugün kapat · Devam et), **Kilitle**,
Ayarlar ve Çıkış. Hızlı panel dışına tıklayınca veya ESC ile kapanır.

Otomatik kurallar:

- Dakikada bir bakar, kamerayı en fazla 5 dk bir açar (pil %20 altıysa 15 dk).
- Kameradan yalnız **tek kare** okur; görüntü **diske yazılmaz**, hiçbir yere
  gönderilmez. Bu satır Durum kartında da yazar.
- Aynı kararı 2 kez onaylamadan değiştirmez (titreşim olmaz).
- **Boşta kalınca parlaklık düşer**: 10 dk giriş yoksa −15, 30 dk'da −25
  (taban %20). Kullanıcı dönünce hemen geri gelir.
- **Pil kademeli**: %30/20/10 altında kamera turu 10/20/30 dk'ya seyrelir,
  parlaklık adımı küçülür. Şarjdayken kısıt yok.
- **Video oynatılırken** (VLC, mpv, MPC-HC, PotPlayer, Kodi) sarılık 7 puan
  azalır — renk sadakati bozulmasın.
- Gece 00:00–01:30 dışında parlaklığı %0'a çekmez.
- Kilitliyse / "Sabit" moddaysa / oyun-video-PDF açıkken hiçbir şeye dokunmaz.

## Tarayıcıda tam ekran video

**Ayarlar → Oyun ve video → "Oyun/video ya da tarayıcıda tam ekran video
öndeyken parlaklık %100"** seçeneği bu davranışı açar; **varsayılan kapalı**.
Açıkken Chrome/Zen'de eklentisiz, Windows medya oturumuna dayalı yaklaşık bir
kanıt aranır: öndeki pencere tam olarak `chrome.exe` ya da `zen.exe` olmalı,
monitörü kaplayan tam ekran bir pencere olmalı ve Windows'ta bu pencereye ait,
oynayan bir medya oturumunun başlığı öndeki sekme başlığıyla (site/tarayıcı
ekleri ve okunmamış-sayı öneki ayıklandıktan sonra) birebir eşleşmelidir.
Başlıklar yalnız bellekte karşılaştırılır; sayfa içeriği, görüntü ve ses
okunmaz, başlık loga ya da webview'a gönderilmez. Kanıt yoksa ya da
belirsizse yükseltme yapılmaz (fail-closed): başka sekmede/uygulamada oynayan
video, duraklatılmış oturum, başlık uyumsuzluğu, desteklenmeyen tarayıcı ya
da oturum ve pencere kimliği eşleşmemesi yükseltme almaz.

- **Müzik/bilinmeyen tür:** Medya türü `Music` ya da `Unknown` bildiren
  oturumlar yalnız başlık birebir eşleşmesine ek olarak sıkı site
  korroborasyonu varsa geçer: sekme ya da oturum başlığında ayraçla ayrılmış
  bir bölümün tam olarak **YouTube, Netflix, Vimeo ya da Twitch** olması
  gerekir ("YouTube hakkında" gibi gevşek geçişler yetmez). YouTube Music
  her durumda reddedilir; başlık tek başına hiçbir zaman yeterli değildir.
- **F11 belirsizliği:** Sıradan F11 (oynayan eşleşen video olmayan sayfa)
  yükseltme almaz. Ancak aynı sekmede video zaten oynarken F11 ile tam
  ekrana geçilirse, Windows bu durumu oynatıcının kendi tam ekranından
  ayıramaz; iki durum da "monitörü kaplayan pencere + oynayan eşleşen
  oturum" görünür. Bu yüzden tam ekranın F11 mü yoksa oynatıcının tam
  ekranı mı olduğu kesin söylenemez — algılama yaklaşık bir sinyaldir.
- **Elle değişiklik korunur:** Oynatma sırasında parlaklığı elle
  değiştirirsen aynı oturumda %100 yeniden yazılmaz. Çıkış turunda da elle
  değer; ne eski değere dönüş yazımı ne de o turun olağan otomatik adımı
  tarafından ezilir. Bastırma çıkışta temizlenir ve normal otomasyon
  bir sonraki turda kaldığı yerden devam eder. Elle değişiklik yoksa
  çıkışta boost öncesi değer bir kez geri yazılır.

## Ekran sarılığı (otomatik)

Sarılık iki sinyalle sürülür: **saat** ve **kameranın ölçtüğü ışık** (parlaklık +
ton). Kamera yoksa yalnız saat eğrisi geçerlidir.

| Sinyal | Etki |
|---|---|
| Saat | 08:00–15:00 arası %0, akşam yükselir, 23:00–05:00 tepede (%88) |
| Loş oda | Sarılığı artırır (gece gibi davranır) |
| Aydınlık oda | Azaltır |
| **Sıcak** ışık (tungsten, sarı ampul) | **Azaltır** — oda zaten sıcak, ekranı ayrıca sarartmak renkleri bozar |
| **Soğuk** ışık (floresan, kuzey) | **Artırır** — ısıtmak göz için doğru |

- Eğri yumuşak (smoothstep): çapa saatlerinde ani sıçrama yok.
- Otomatik kipte değişim **tur başına en fazla 6 puan** — ekran "aniden sarardı"
  hissi yok. Elle seçim (kaydırıcı/Kelvin/çipler) anında uygulanır.
- Ayar ekranında **"şu an %34 · 4300 K · otomatik"**, **"gece en fazla %62"** ve
  24 saatlik sarılık eğrisi önizlemesi görünür. "%70" bir *çarpan*dır: gece
  tepesini ölçekler, tavan değil.
- Windows gece ışığı açıksa bizim rampa yazılmaz (çifte sararma olmasın).

## Uygulama temaları

OpenCode dışındaki uygulamaları da açık/koyu moda geçirebilir. **Varsayılan
kapalı**; Ayarlar → Görünüm → "Uygulama temaları"ndan açılır.

| Hedef | Ne yapar | Sürüm |
|---|---|---|
| **Windows teması** | Explorer, Başlat, Ayarlar ve sistemi takip eden uygulamalar anında döner | ücretsiz |
| **Windows Terminal** | `settings.json` → `theme`; açık sekmeler yeniden başlatmadan döner | Pro |
| **VS Code** (Code/Insiders/VSCodium/Cursor/Windsurf) | Tema yazar; **kendi seçtiğin tema hatırlanır**, koyu tura dönünce geri gelir | Pro |
| **Sublime Text**, **Zed**, **Obsidian**, **JetBrains IDE**, **Discord**, **GitHub Desktop**, **Typora** | Tema yazar (Obsidian'da tüm kasalar, JetBrains'te tüm kurulu ürünler) | Pro |

Güvenlik sınırları:

- Her yazmadan önce `<dosya>.ss-backup` alınır; **Geri al** dosyaları bayt bayt
  eski hâline döndürür (Pro kapısı yok — lisans bitse de çalışır).
- `settings.json` yorumları korunur (cerrahi düzenleme). Parse edilemeyen dosyaya
  **hiç** yazılmaz; satırda hata görünür, diğerleri etkilenmez.
- Ayar dosyası olmayan uygulama için dosya **yaratılmaz**.
- Değer değişmiyorsa yazılmaz (dosya mtime'ı bile değişmez).
- **Chrome, Firefox, Discord, Slack, JetBrains** için yazılmaz — tema API'si yok;
  Windows teması açıkken kendileri uyarlar.

## Monitörler

Panel'deki **Monitörler** kutusu bağlı ekranları listeler ve her birinin
parlaklığını elle ayarlamanı sağlar.

| Ekran | Yol | Not |
|---|---|---|
| Dahili (laptop paneli) | WMI `WmiMonitorBrightness` | Her zaman çalışır |
| Harici (HDMI/DP/USB-C) | DDC/CI (`SetMonitorBrightness`, VCP 0x10) | Monitörün OSD menüsünde DDC/CI **açık** olmalı |

DDC/CI desteklenmiyorsa veya OSD'den kapatılmışsa satırda net hata görünür
(hata 31); sessizce başka yola düşülmez. Tek ekranlı kurulumda sınıflandırma
kaybolursa WMI son şans olarak denenir.

> Bilinen sınır: harici monitörlerde **sıcak ton**, monitör VCP 0x0C'yi desteklemiyorsa
> yalnız gamma rampasıyla (yazılımsal) uygulanır. Uygulama monitörü bir kez yoklar:
> destekliyorsa ayar monitörün kendisinde yapılır ("Monitörün kendi ayarı"), desteklemiyorsa
> "Programla yapılıyor" notu görünür.

**Ekran rengi sıcaklığı:** Ayarlar'da **2500–6500 K** aralığında seçilir (sol sıcak, sağ
gündüz). Hazır çipler: Mum · Ampul · Halojen · Florasan · Gündüz. Tek tıkla 6500 K'ye
dönülebilir, Esc son değere döndürür. Kaydırıcı sürüklenirken canlı uygulanır; monitör
yazımı 150 ms bekletilir ki donanım yorulmasın.

**HDR:** HDR açık bir monitörde yazılımsal sıcak ton uygulanmaz (Windows rampaları
HDR'da yok sayar). Uygulama bunu tespit eder, monitör satırında `HDR` rozeti gösterir
ve neden uygulamadığını yazar. Parlaklık DDC üzerinden çalışmaya devam eder.

## Otomatik güncelleme

Uygulama açılıştan 10 sn sonra ve günde bir kez `latest.json` üzerinden yeni sürüm
kontrol eder. Güncelleme varsa **Durum** sekmesinde tek satır band çıkar: *"v2.2.1
hazır — şimdi kur?"*. Kurulum yalnız senin onayınla başlar ve uygulamayı yeniden
başlatır; "Ertele" 24 saat susturur. Güncelleme paketi ayrıca minisign ile imzalıdır
(uygulama içi doğrulama), kurulum dosyasının Authenticode imzası yoktur.

## Sorun giderme (Kontrol)

Ayarlar → **Kontrol** kartı, "bir şey çalışmıyor" dendiğinde log istemeden cevap verir:
parlaklık okuma/yazma, sıcak ton sürücüsü, HDR, monitörler, OpenCode teması, açılışta
başlatma, lisans ve günlük tek tıkla ölçülür. Her satırda durum ve sade neden, yalnız
sorunlu satırda "ne yapmalı" ipucu bulunur.

**"Raporu kopyala"** düz metin raporu panoya yazar (sürüm, işletim sistemi, tarih,
satırlar, o anki çalışma biçimi/tema). Raporda Pro lisans e-postası görünebilir; herkese açık
bir yere yapıştırmadan önce kontrol et.

**"Günlüğü aç"** `smart-screen.log` dosyasını varsayılan editörde açar; dosya henüz
yoksa klasörünü açar. Rapordaki "son satır" ile günlüğün ayrıntısını yan yana
okumak için: önce kopyala, sonra aç.

Testler görünür değişiklik yapmaz: parlaklık testi ekrandaki değerin **aynısını**
yazar, sıcak ton kapalıyken gamma rampası **hiç yazılmaz**.

## Tarihçe ve plan

- [`ROADMAP.md`](ROADMAP.md) — sürüm sırası, her adımın kabul ölçütü ve geri alma yolu.
- [`PLAN-v3.md`](PLAN-v3.md) — tasarım sistemi + karar motorunun (v2.5–v3.0) gerekçeli arşivi.
- [`CHANGELOG.md`](CHANGELOG.md) — sürüm sürüm ne değişti.
- [`HANDOFF.md`](HANDOFF.md) — her turun kalıcı dersleri ve bilinen sınırlar.

## Veri yolları ve kimlik

Uygulama kimliği **`com.titanlion72.smart-screen`**. v3.0 öncesi kurulumların
verisi (`com.smartscreen.app`) açılışta **kopyalanır**, silinmez; geri almak için
kimliği eski değere çevirmek yeter.

## Lisans (freemium + Pro)

| Sürüm | Kapsam |
|---|---|
| **Ücretsiz** | Otomatik tema/parlaklık (dahili panel), sıcak ton, 3 profil, 20-20-20 molası, geçmiş/istatistik |
| **Pro** | Harici monitör DDC kontrolü (parlaklık + renk sıcaklığı VCP 0x0C; elle + otomatik), 6 profil, uygulama bağlı profiller |

- Etkinleştirme: **Ayarlar → Lisans → "Anahtarım var"** → anahtarı yapıştır →
  **Enter** ya da *Etkinleştir*.
- Satın alma: **Pro'yu al** düğmesi satın alma sayfasını açar. Adres
  `src/catalog.ts` içindeki `PURCHASE_URL` sabitinde — ödeme sağlayıcı
  (Lemon Squeezy / Polar / Gumroad / kendi sayfan) seçilince **tek satır**
  değişir. Lisans offline olduğu için uygulama sunucuya bağlanmaz.
- Lisans offline doğrulanır (Ed25519 imzası, sunucu yok, makineye bağlı değil).
- Kapı backend'de: harici monitöre yazma lisanssızken reddedilir; okuma ve
  dahili panel her zaman serbesttir.

### Satış akışı (satıcı)

```bash
# 1) Siparişleri topla: her satır bir e-posta (isteğe bağlı ikinci alan tarih)
node tools/license-batch.mjs --orders siparisler.csv --out anahtarlar.csv

# 2) Anahtarları müşterilere gönder (kendi aracın / e-posta şablonun)

# 3) Destek: gelen anahtar bizim mi?
node tools/license-check.mjs --csv anahtarlar.csv
node tools/license-check.mjs SS-XXXXX-XXXXX-…
```

- `license-batch` var olan çıktı dosyasının **üzerine yazmaz** (anahtar kaybı
  olmasın); `--dry-run` ile önizleme alınır.
- `license-check` **özel anahtar gerektirmez** — gömülü açık anahtarla imzayı
  doğrular, e-posta ve tarihi yazar. "Bu anahtar sizin mi?" sorusunu
  uygulamayı açmadan cevaplar.

### Tek anahtar üretimi (satıcı)

```bash
node tools/license-gen.mjs --email musteri@ornek.com
```

Özel anahtar `%USERPROFILE%\.config\opencode\smart-screen-license-private.pem`
konumunda tutulur ve **asla repoya girmez** (`.gitignore`: `*.pem`). Açık
anahtar `src-tauri/src/license.rs` içinde gömülüdür. Anahtar biçimi ve
doğrulama mantığının tanımı `license.rs` başlık yorumundadır.

## Geliştirme

```bash
npm.cmd install        # bağımlılıklar
npm.cmd run tauri dev  # dev pencere

# Testler
npm.cmd test                       # karar motoru + store + orkestrasyon
cd src-tauri; cargo test; cd ..    # backend testleri (`-- --ignored` sürücü testi)
npm.cmd run build                  # tsc + vite → dist/
npm.cmd run check:version          # sürüm kaynakları + CHANGELOG tutarlı mı

# Tarayıcı QA (Playwright yerel ve kilitli)
cd qa
npm.cmd ci
npm.cmd exec playwright install chromium
node run.mjs                       # gerçek tıklama + görsel/işlevsel QA
```

- `npm.ps1` execution policy'de engelli; projede hep `npm.cmd` kullan.
- Rust: `cargo fmt --check` ve `cargo clippy -D warnings` temiz.
- Sıcak ton: `gamma.rs` — `SetDeviceGammaRamp` sessiz reddettiği için rampa
  monotonluk + ±32768 kontrolünden geçer; yazımdan sonra geri okunur. Eğri
  tepe noktayı da kısar (saf beyaz ısınmadan "sıcak ton" görünmezdi).
  `cargo test -- --ignored live_apply_and_restore` sürücüye gerçekten yazar,
  geri okur ve mavi kanalın ≥ %18 düştüğünü doğrular.
- Harici monitör yazımı `monitor.rs` (parlaklık) ve `colortemp.rs` (VCP 0x0C
  renk sıcaklığı) üzerinden; **ikisi de** `license::require_pro` kapısına bağlı.
- Windows gece ışığı `nightlight.rs` ile **yalnız okunur** (belgesiz registry
  blob'u, bilinmeyen şema → "bilinmiyor"). Açıkken kendi gamma'mız yazılmaz.
- Çalışma anında palet/şablon katmanı yoktur (`templates.css` ve `scene.ts`
  emekli). Eski kayıtlı palet/şablon anahtarları okunmaz ama silinmez; kullanıcı
  profili, prefs, log ve lisans verisi korunur.

## Veri yolları

| Dosya | Konum | İçerik |
|---|---|---|
| `smart-screen.log` | `~/.config/opencode/` | Her turdan bir satır, 500 satırda döner |
| `smart-screen-prefs.json` | `~/.config/opencode/` | Öğrenilen tema/parlaklık tercihleri (v3: yalnız `ss-*` temaları) |
| `smart-screen-gamma-<DISPLAYn>.bin` | `~/.config/opencode/` | Monitör başına sıcak ton öncesi rampa (kalibrasyon korunur); eski tek dosya açılışta taşınır |
| Temalar (`ss-paper`/`ss-dusk`/`ss-night`) | `~/.config/opencode/themes/` | Uygulama açılışta eksikse kurar, var olana dokunmaz |
| `cli.json`, `opencode.json` | `~/.config/opencode/` | Tema seçimi buraya öğretilir; diğer alanlar bozulmaz |

## Tema üretme (bakım)

```bash
node tools/themes.mjs              # ss-* temaları üretir + ölçer (PASS koşulu)
node tools/extract-theme-colors.mjs # yerleşik tema renklerini src/theme-colors.json'a yazar
```

Her iki betik de WCAG karşılaştırmasını yapar; `PASS` almadan commit/paket açmayın.

## Paketleme

```bash
# Güncelleme imzası için anahtar şart (yoksa build hata verir):
$env:TAURI_SIGNING_PRIVATE_KEY = "$env:USERPROFILE\.tauri\smart-screen-updater.key"
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "<anahtar şifresi>"

npm.cmd run tauri build           # nsis/*-setup.exe + msi + *.sig (updater artefaktları)
node tools/release-notes.mjs --version 2.1.0 --out release-notes.md
node tools/release-manifest.mjs --version 2.1.0 --notes-file release-notes.md \
  --base-url https://github.com/TitanLion72/smart-screen/releases/download/v2.1.0
```

`release-manifest.mjs` kökte `latest.json` üretir (updater'ın okuduğu dosya) ve her
installer için `.sha256` yazar. `latest.json` ve `.sig` dosyaları **release'e yüklenmeli**,
yoksa otomatik güncelleme çalışmaz.

**Yayından sonra imza kapısı.** `tauri build`'in `.sig` üretmesi "yayındaki dosya
updater tarafından kabul edilir" demek **değildir**; yanlış anahtar ya da karışmış
bir yükleme ancak indirirken belli olur. Yayınlanan dosyayı indirip updater'ın
kendi doğrulamasını koş:

```powershell
# latest.json + indirilen installer: sürüm, url ve Ed25519 (minisign) imzası
node tools/updater-signature.mjs --manifest latest.json --file .\indirilen-setup.exe --selftest

# ya da doğrudan .sig dosyasıyla (npm run verify:updater -- <dosya> <sig>)
node tools/updater-signature.mjs .\indirilen-setup.exe .\setup.exe.sig
```

`--selftest` aynı koşuda tek baytı bozulmuş bir kopyayı **bellekte** denetler ve
reddedilmesini şart koşar: "imza geçerli" diyen araç, her şeye geçerli diyen
araçtan böyle ayrılır (diske bozuk dosya yazmaz).

Çıkış kodu 0 = imza geçerli, 1 = geçersiz, 2 = kullanım/eksik dosya. Bu araç
**Authenticode sormaz** (`verify:signature` onu yapar); updater'ın baktığı
`tauri.conf.json` içindeki gömülü `pubkey` ile `.sig` eşleşmesini denetler.
Yanlış `.sig` de reddedilir (key id aynı olsa bile imza tutmaz).

> **Anahtar yedeği kritik:** `smart-screen-updater.key` kaybolursa mevcut kullanıcılara
> güncelleme yayınlanamaz. İki kopya tut (biri çevrimdışı); anahtar ve şifresi repoya
> girmez (`*.key` `.gitignore`'da).

Sürümler CI doğrulamasından sonra manuel push + release komutlarıyla açılır;
`AGENTS.md`/`HANDOFF.md` güncellemeleri her sürüm notuna temel olur.

## Tanıtım sitesi

Yayın: <https://titanlion72.github.io/smart-screen/> (kaynak dal `gh-pages`).
Site **`main` içinde `site/v2/` altında** geliştirilir; `gh-pages` yalnız üretilmiş
çıktıyı taşır. Böylece `HANDOFF`/`PLAN-*`/`REKABET-*` gibi dahili belgeler
yayına girmez.

Tasarım yönü: **"karanlık oda, tek ışık"**. Sayfa neredeyse siyah (`#05070a`);
parlayan tek şey ürünün kendi ekranı. Vurgu (`#ffbe86`) yalnız etkileşim ve
"şu an" için. Hiyerarşi renkten değil **ağırlık + genişlik + boyuttan** gelir
(tek değişken font, self-hosted Bricolage, 79 KB).

**Bilinçli olarak yok** — bunlar v1'in yapay zekâ izleriydi ve `site2-check`
geri sızmalarını yasaklar: ALL-CAPS harf aralıklı eyebrow etiketleri, monospace
veri etiketleri, saç teli kural + gazete kolonu estetiği, krem + terracotta
palet, her bölümde fade-up girişi.

```
site/v2/
  content.mjs     TR + EN metin (TEK KAYNAK)
  curve.mjs       sıcak ton eğrisi; decide.rs ile birebir (birim testli)
  template.mjs    HTML iskeleti (semantik, hreflang, JSON-LD)
  assets/         site.css, site.js, icon.svg, fonts/, shots/*.webp
  dist/           ÜRETİLEN çıktı (commit edilir; diff'te görünür)
```

**Dört hareket** — hepsi ürünün davranışını gösterir, süs değil:
1. Açılış: karanlık odada ekran uyanır (0.15 → 1).
2. Kaydırma: oda kararır (`--room`), sabah → gece.
3. Gün eğrisi çizilir; "şu an" noktası **gerçek saate** konur.
4. Gece değerleri bir kez sayar (%62 · 4300 K · 3,5 sn).

`prefers-reduced-motion` açıkken dördü de kapanır, içerik **son hâlinde** görünür.

Akış:

```powershell
npm.cmd run site:build     # site/v2/dist üret (--check bayatlığı yakalar)
npm.cmd run site:check     # parity, AAA kontrast, bağlantı, bütçe, estetik yasağı
npm.cmd run site:shots     # 9 gerçek uygulama karesi + og.png (önce npm run build)
npm.cmd run site:publish   # gh-pages'e tek commit (--dry-run ile prova)
```

`site:check --smoke` Playwright ile 360/768/1440 px'te taşma, JS kapalı hâli,
`prefers-reduced-motion` ve dil geçişini denetler; `--base <url>` ile canlı
üzerinde de koşar.

Ekran görüntüleri **gerçek uygulamadan** alınır (`tools/site2-shots.mjs`):
deterministik stub, hedef kartı ölçer, 2× ölçekte WebP üretir. Üç kapı var:
seçici var mı, öğe görünür alanda mı, öğenin **metni** var mı. Seçici koddan
kalkarsa araç gürültülü biçimde durur — sessizce boş görsel yayınlamaz.

> **Kural:** site metinlerini `site/v2/content.mjs` dışında düzenleme; `dist/`
> elle düzenlenirse `site:check` bayat çıktı olarak yakalar.

## Kod imzalama (Authenticode)

Kurulum dosyaları **bugün imzasız** — SmartScreen "bilinmeyen yayıncı" uyarır.
Seçenekler, maliyetler ve karar: [`CODE-SIGNING.md`](CODE-SIGNING.md).

Sertifika elde edildiğinde derleme sonrası iki komut yeter:

```powershell
npm.cmd run sign -- --pfx C:\sertifika.pfx --password "<şifre>"   # imzala + doğrula
npm.cmd run sign -- --thumbprint <SHA1>                           # depodaki sertifikayla
npm.cmd run verify:signature -- <dosya>                           # release öncesi kapı
```

- `sign-artifacts.mjs` NSIS setup + MSI + uygulama exe'sini imzalar, RFC3161 zaman
  damgası almadan bırakmaz; sertifika verilmezse hata verir (sessiz imzasız release yok).
- `verify-signature.mjs` imza durumu, yayıncı ve damgayı okur; doğrulanamazsa
  sıfırdan farklı çıkar. `--expect <ad>` ile yayıncı adı da denetlenir.
- `.pfx`/`.key`/`.pem` repoya girmez; imza anahtarı değişirse SmartScreen itibarı
  sıfırdan başlar.

## Lisans

Kaynak kodu **GNU GPL v3** (veya sonrası) altındadır — tam metin `LICENSE`
dosyasında. Bu, yazılımı özgürce çalıştırma, inceleme, değiştirme ve paylaşma
hakkını garanti eder; değiştirilmiş sürümler de aynı lisansla paylaşılmalıdır
(copyleft). v2.0.0 ve öncesi sürümler MIT lisansıyla yayınlanmıştı; bu değişiklik
sonraki sürümler için geçerlidir.

Üçüncü taraf bileşenler ve lisansları: [`THIRD-PARTY.md`](THIRD-PARTY.md).

Uygulamanın kendisi freemium'dur: temel göz konforu özellikleri ücretsiz, Pro
(harici monitör kontrolü, 6 profil, uygulama bağlı profiller) lisans anahtarıyla
açılır. GPL, yazılımı satmayı yasaklamaz; Pro anahtarı geliştirmeyi desteklemenin
yoludur. Kod açık olduğu için kapıyı kaldıran fork'lar mümkündür — bu lisansın
bilinçli bir sonucudur.

Bağımlılıklar: Tauri 2, serde, windows 0.62, nokhwa, chrono, ed25519-dalek.
Tüm bağımlılıklar izin verici lisanslıdır (MIT / Apache-2.0 / BSD / ISC / Zlib /
MPL-2.0) ve GPL-3.0 ile uyumludur.

### Kaynak kodu (GPL uyumu)

Yayınlanan her kurulum dosyası için **Corresponding Source**, aynı sürümün git
etiketindedir:
`https://github.com/TitanLion72/smart-screen/tree/v<sürüm>`

Kurulum paketiyle birlikte kaynağı ayrıca göndermeye gerek yoktur; genel ağ
üzerinden ücretsiz erişim GPLv3 §6(d) koşulunu karşılar. Kaynağı değiştirip
dağıtırsan aynı yükümlülük senin için de geçerlidir.

Katkı kuralları: [CONTRIBUTING.md](CONTRIBUTING.md) · Güvenlik:
[SECURITY.md](SECURITY.md) · Davranış: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
