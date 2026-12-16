# Değişiklik Günlüğü

Bu projenin dikkate değer değişiklikleri bu dosyada tutulur.

Biçim [Keep a Changelog 1.1.0](https://keepachangelog.com/tr/1.1.0/) temellidir;
sürümleme [Semantic Versioning](https://semver.org/lang/tr/) izler.

> **Not:** Bu dosya elle tutulur; sürüm çıkarırken `Unreleased` maddeleri yeni sürüm
> başlığı altına taşınır. `tools/release-notes.mjs` bu dosyayı okuyup kullanıcıya
> dönük sürüm notunu üretir (chore/refactor/test/ci/docs maddeleri sürüm notuna girmez).
> Sürüm notu ile changelog arasındaki fark: changelog teknik olabilir, sürüm notu
> "benim için ne değişti" dilinde yazılır.

## [Unreleased]

_(henüz yayınlanmadı)_

## [5.1.2] - 2026-12-16

### Added
- **Tarayıcıda tam ekran video.** "Oyun/video ya da tarayıcıda tam ekran
  video öndeyken parlaklık %100" seçeneği (varsayılan kapalı) açıkken
  Chrome/Zen'de eklentisiz Windows medya oturumu kanıtı aranır: öndeki tam
  ekran pencere tam olarak `chrome.exe`/`zen.exe` olmalı, oynayan medya
  oturumu pencereyle eşleşmeli ve oturum başlığı öndeki sekme başlığıyla
  birebir eşleşmelidir. Başlık yalnız bellekte karşılaştırılır.
- **Belirsiz oturumda yükseltme yok.** Desteklenmeyen ya da belirsiz medya
  oturumu, duraklatılmış/durmuş oynatma, başka sekmede çalan video ve başlık
  uyumsuzluğu fail-closed reddedilir. Sıradan F11 yükseltme almaz; ancak
  aynı sekmede video oynarken F11 kullanılırsa oynatıcının kendi tam
  ekranından Windows sinyaliyle ayrılamaz, bu yaklaşık sinyalin bilinen
  sınırıdır.
- **Müzik/bilinmeyen türde sıkı korroborasyon.** Tür `Music` ya da
  `Unknown` ise birebir başlık eşleşmesine ek olarak başlık bölümünün tam
  olarak YouTube, Netflix, Vimeo ya da Twitch olması gerekir; YouTube Music
  her durumda reddedilir.

### Fixed
- **Elle parlaklık oynatma ve çıkış turunda korunur.** Boost sırasında elle
  yapılan değişiklik aynı oturumda yeniden %100 yapılmaz; pencereye/video
  çıkış turunda da ne geri dönüş ne olağan adım bu değeri ezmez. Bastırma
  çıkışta temizlenir ve normal otomasyon bir sonraki turda devam eder.
  Elle değişiklik yoksa çıkışta boost öncesi değer bir kez geri yazılır.

## [5.1.1] - 2026-12-15

### Changed

- Küçük pencerelerde parlaklık kadranı, durum ve otomatik ayarlar yan yana.
  Profil işlemleri sağda, geçmiş kayıtları sola hizalı.
- Hızlı panelde parlaklık ile hedef birlikte görünür. Klavye odağı belirginleşti.
- Türkçe ve İngilizce tanıtım sayfaları güncellendi. Ekran görüntüleri
  uygulamadan üretiliyor; sıcak ton örneği klavyeyle de kullanılabiliyor.

## [5.1.0] - 2026-12-13

"Yazmadıysak yazıldı demeyiz"

Bu sürüm onaylı **optik enstrüman** arayüzünü, gerçek tıklama QA setini, sürüm
tutarlılığı kapısını, altı RustSec düzeltmesini ve dürüstlük odaklı davranış
düzeltmelerini bir araya getirir.

### Added
- **Sürüm tutarlılığı kapısı.** `tools/check-version.mjs`; `package.json`,
  `package-lock.json` (kök ve `packages[""]`), `src-tauri/Cargo.toml`,
  `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json` ve CHANGELOG başlığını
  tek sürümde doğrular. Eksik/okunamayan alan ve etiket uyuşmazlığı kapıyı
  kapatır; etiket denetimi yalnız GitHub `GITHUB_REF_TYPE=tag` olayında çalışır.
- **CI tarayıcı QA işi.** Windows CI'ya kök `npm ci`, mevcut birim/token/güvenlik
  kontrolleri, derleme, `qa` içinde kilitli `npm ci` ve yerel Playwright ile
  Chromium kurulumunu izleyen `qa/run.mjs` işi eklendi. İş yalnız okuma
  yetkisiyle (`contents: read`) çalışır.
- **Sade kadran ve Sıkı yoğunluk.** Ayarlar → Görünüm'de kadran **Tam/Sade**
  seçilir; Sade yalnız uygulanan değeri ve kısa durum satırını gösterir.
  **Sıkı** yoğunluk küçük pencerede boşlukları sıkar; 760×600'de profil
  düzenleyici taşması ayrı düzeltmeyle giderildi.

### Changed
- **Onaylı optik enstrüman yerleşimi.** Tek pencere; üst çubukta dört Türkçe
  sekme (Durum · Profiller · Geçmiş · Ayarlar), kadran/ray tabanlı Durum ve
  gruplu Ayarlar. İşlevsel OpenCode/Windows tema uygulaması korunur.
- **Kamera kadansı netleşti.** 60 sn'lik tur her seferinde kamerayı açmaz:
  `manuel`/`flyout` taze örnek ister, arka plan turları paylaşılan kadansa uyar
  (varsayılan 5 dk; pil %30/20/10 altında 10/20/30 dk). Başarısız deneme 30 sn
  içinde yinelenmez; bayat örnek taze sayılmaz ve `auto`/`light` kararı zaman
  yedeğine düşer — uydurma lux üretilmez.
- **Kadran bilinmeyen değerde 0 göstermez.** İlk okuma gelmeden rakam `—`
  olur, geçiş animasyonu başlamaz; alt etiket hedefi ve etkin kısıtları yazar,
  grafik etiketleri hizalanır.
- **Dondurma/oyun parlaklığı gerçek medya ile sınırlı.** Varsayılan kapalı;
  allowlist işe-devam listesidir, boost uygunluğu değildir. Kilit/duraklatma
  geri yazımı erteler ve başarısızlığı açıkça loglar; kullanıcının fiziksel
  ayarı ezilmez.
- **Duraklatma ve uyku tavanı kalıcı.** Boş tavan önceki geçerli değeri korur
  (yoksa 15); geçerli sıfırdan büyük değere yapay taban eklenmez. 00:00–01:30
  dışında hedef `0` yazılmaz; pencerede açık `0` korunur.
- **Lisans ve profil sınırları çalışma anında uygulanır.** Ücretsiz kullanıcıda
  bağlı profil `apps` listesini korur ama yalnız sistem hedefi uygulanır; harici
  DDC yazımı tek/bilinmeyen monitörde de Pro ister, ücretsizde WMI yedeği dener.
  Monitör Kelvin yazımı `written`/`deferred`/`unchanged`/`unsupported`/`failed`
  sözleşmesini kullanır. `written` sürücünün kabulüdür; DDC readback
  yapılmadığından "doğrulandı" denmez. `deferred`/`unsupported`/`failed`
  önbelleğe yazılmaz, doğal kadansla yeniden denenir; elle seçimde yazılımsal
  gamma yedeğine düşülür.
- **Profil kaydı ve log geri alma dürüst.** `saveDraft` tema sonucunu bekler;
  başarısız sonuçta `appliedKey` yazılmaz. Log temizleme Rust snapshot/restore,
  500 satır halkası ve temizleme sırasında gelen yeni satırların korunmasıyla
  tamamlanır.

### Fixed
- **Dondurma nedeni flyout'ta görünür ve dürüst (`88c71c7`, `d43cf38`).**
  `#freeze-note` gerçek nedeni metin olarak yazar; `.fx[data-freeze]` türü
  `none`/`paused`/`locked`/`game`/`app`/`fullscreen`dir. "Bugün" duraklatması,
  kullanıcı kilidi, işletim sistemi kilidi, korunan uygulama ve tam ekran kendi
  gerçeğini söyler. `game` yalnız `isGenuineMediaApp` doğrularsa kullanılır;
  keyfi engelli exe "oyun" sayılmaz. Oyun/video boost'u kapalıyken "dokunmuyor",
  açıkken yalnız "%100'e ayarlanabilir" denir. Yoğun HDR/hata düzeninde not tek
  satır nowrap ellipsis olur, tam metin `title`da kalır.
- **Parlaklık yarışı dış yazımı ezmez (`c3b1d64`, `d43cf38`).** Tur içi
  `brightness_get` revizyonu okumadan önce alınır ve yazımdan hemen önce
  yeniden denetlenir; bekleyen tur sırasında flyout/kısayol yazdıysa okuma
  bayattır — üzerine yazılmaz, "bilinen" değer ya da `skipReason` sayılmaz.
  Kısayol bilinmeyen parlaklıktan adım atmaz; geçersiz/eksik `brightness_set`
  onayı kayıt güncellemez; gerçek `0` onayı korunur; 00:00–01:30 dışında `0`
  hedefi kelepçelenir. Genel "Geri al" log geri yükleme token'ını tüketmez;
  20-20-20 bildirim damgası yalnız `notifyReady` sonrası vurulur.
- **20-20-20 bildirimi 15 dakikada bir.** Aynı tür sistem bildirimi
  `shouldNotify` ile sınırlanır: 5 dk erteleme sonrası bant yeniden görünür ama
  OS bildirimi tekrarlamaz. Bildirim hazır değilken damga vurulmaz, pencere boşa
  yanmaz.
- **Profil düzenleyici ve Kontrol satırları küçük pencerede taşmaz.**
  `#profile-editor` dikey akışta küçülmez; 760×600/800×600'de etiketler kaydet
  çubuğunun altına inmez. v5 yeniden yazımında düşen `.diag-*` stilleri geri
  geldi, Kontrol kartı hizalı okuma satırlarına döndü. QA senaryosu gerçek
  tıklamayla 760/800/1040/1280 geometrisini doğrular.

### Security
- **Altı RustSec uyarısı giderildi.** Geçişli `cookie` 0.18.3, `serde_json`
  1.0.157 ve `url` 2.5.9 sürümlerine çekildi; `ed25519-dalek` 3.0'a taşınıp
  `curve25519-dalek` 5.1.0'a ulaştı. `license.rs` API'si değişmedi. Yeni kilitte
  bu altı kayıt yok; kalan `cargo audit` çıktısı uyarı düzeyindeki
  bakımsız/yanked kayıtlardır ve bu sürümde kapatılmadı.

### Removed
- Çalışma anında görsel palet/şablon seçici, `templates.css` katmanı ve
  `scene.ts` WebGL no-op katmanı emekliye ayrıldı; eski kayıtlı palet/şablon
  anahtarları yalnız atıl kalır, kullanıcı verisi silinmez.

## [3.9.1] - 2026-12-01

"Boş kartlar gerçek veriyle doldu"

### Added
- **Günlük özet + saatlik çubuklar.** `Otomatik ayar` kartının alt yarısı
  boştu (ölçüldü: 282 px kutu / 111 px içerik). Artık "bugün 12 tur ·
  2 tema değişimi · ort. %44 · 1 dondurma" ve saatlik ortalama çubukları
  gösteriliyor. Veri yoksa "bugün henüz tur yok" — uydurma yok.
- **`Durum` kartına sıcak ton satırı.** Kart içeriğinden 216 px büyüktü;
  sıcak tonun anlık değeri ve Kelvin karşılığı eksikti.

### Fixed
- **`stats_summary` hiç yüklenmiyordu.** Yalnız Geçmiş sekmesi açılınca
  okunuyordu; artık panel de 60 sn'de bir tazeliyor.
- **Çubuklar SVG'yi taşıyordu.** Son çubuk `x=160 + 11` → 171, kutu 160.
  Geometri saf fonksiyona taşındı (`barGeometry`) ve sınır test edildi.
- **`Durum` satırları dipte boşluk bırakıyordu.** Satırlar kart boyuna
  yayıldı; `dergi` şablonunda ise bütçe için özet ve sıcak ton satırı gizli.

## [3.9.0] - 2026-11-29

"Arayüz karakteri — şablon kromu gitti"

### Changed
- **Bölüm etiketleri artık cümle düzeninde.** Her kartta tekrarlanan
  ALL-CAPS + geniş harf aralıklı + "—" çizgili mikro etiket (29 yerde) yapay
  zekâ şablonu kromuydu; Linear/Raycast/Warp'ta karşılığı yok. Yerine sakin
  12,5 px etiket geldi.
- **Kart gölgeleri kaldırıldı.** Her kutuya aynı gölgeyi basmak "kart kiti"
  izi veriyordu; yüzey artık neredeyse düz.
- **Dock sekmesi zıplamıyor.** Aktif çipin -4 px kalkması ve ağır gölgesi
  kaldırıldı; geçiş artık yalnız renkle anlatılıyor.
- **Hero rakamı optik olarak sıkıldı** (320 ağırlık, -0.045em).

### Removed
- **`hero-why` satırı** ("otomatik çalışıyor"): `hero-explain` cümlesi aynı
  bilgiyi (kilit/duraklatma/dondurma dahil) zaten veriyordu. Tek yerde söyle.

## [3.8.1] - 2026-11-27

"Tam ekran geçişi artık kaçmıyor"

### Fixed
- **Tam ekran geçişi kaçabiliyordu.** Kullanıcı Alt-Tab yapıp hemen
  (2,5 sn içinde) videoyu tam ekrana alınca parlaklık artmıyor, ancak bir
  sonraki 60 saniyelik turda düzeliyordu. Sebep: sinyal gözcüsü değişimi
  kapıya takılınca `lastSignal`'i yine de güncelliyordu, böylece o değişim
  bir daha **hiç denenmiyordu**. Artık kapı reddederse değişim *bekliyor*
  olarak kalır ve kapı açılınca uygulanır (`watchStep`, regresyon testli).
- **Olay kapısı 5 sn → 2,5 sn.** En kötü durum gecikmesi 6 sn'den 3,5 sn'ye
  indi; fırtına koruması korunuyor (5 hızlı Alt-Tab ≈ 1 sn → tek tick).

## [3.8.0] - 2026-11-27

"Anlık tepki — 60 saniye beklemesi bitti"

### Added
- **Olay tabanlı uyanma.** Karar artık dakikalık turu beklemiyor: ön plan
  penceresi değişince (oyuna/videoya geçiş, kilit ekranı) **~30 ms** içinde
  karar veriliyor. Üç katman birbirinin yedeği:
  1. Win32 kancası (`SetWinEventHook` + WTS oturum bildirimi) — ~30 ms,
  2. 1 saniyelik yedek gözcü (`src/signals.ts`) — kanca ölürse ≤1 sn,
  3. mevcut 60 saniyelik tur — taban.
- **Sinyal gözcüsü** (`src/signals.ts`, 10 test): exe / tam ekran / boşta
  eşiği / kilit değişimini karşılaştırır. Boşta süresi 10 dk ve 30 dk
  eşiklerinde "kova"ya indirgenir (her saniye tick tetiklemesin).

### Fixed
- **Alt-Tab fırtınasında çift tick.** Kanca ve yedek gözcü ayrı sayaçlar
  kullanıyordu; 5 hızlı Alt-Tab iki tick üretiyordu (2 sn arayla). Artık tek
  ortak kapı: olay tick'leri arası en az 5 sn (`eventAllowed`).

## [3.6.3] - 2026-11-22

"Tanıtım sitesi yenilendi"

### Changed
- **Tanıtım sitesi sıfırdan yeniden yazıldı.** Önceki tasarım dört yapay zekâ
  izi taşıyordu (krem + terracotta palet, gazete kolonu estetiği, ALL-CAPS
  eyebrow etiketleri, monospace veri etiketleri) ve ürünün kendi dilinden
  gelmiyordu. Yeni yön: **karanlık oda, tek ışık** — sayfa neredeyse siyah,
  parlayan tek şey uygulamanın kendi ekranı.
- Site artık **dokuz gerçek uygulama ekranı** gösteriyor (dört değil) ve dört
  anlamlı hareket var: karanlık odada ekranın uyanması, kaydırdıkça odanın
  kararması, gün eğrisinin çizilmesi, gece değerlerinin sayması.
- Tipografi tek self-hosted değişken fonta taşındı (Bricolage, 79 KB);
  hiyerarşi renkten değil ağırlık/genişlik/boyuttan geliyor.

### Fixed
- **Hero'daki açılış animasyonu ekranı karartıyordu.** "Parlaklık kanıtı" için
  1 → 0.38 yapılmıştı ve ekran görüntüsü kalıcı olarak gri kalıyordu. Artık
  sahne karanlık başlar, ekran uyanır ve tam parlaklıkta kalır.

## [3.6.2] - 2026-11-21

"Kontrast listesi taşması + tanıtım sitesi"

### Fixed
- **Kontrast listesinde uzun rozet oranın üstüne biniyordu.** `soluk-tema`
  satırında `2.3:1` ile "okunaksız" rozeti üst üste geliyor, sayı okunmuyordu.
  Sebep sabit 62 piksellik sütun: dokuz harfli etiket + 20 piksel iç boşluk
  sığmıyordu. Sütun artık içeriğe göre esniyor (`minmax(64px, auto)`), rozet
  komşu sütuna taşamıyor. Hata tanıtım sitesi için ekran görüntüsü alınırken
  ortaya çıktı — kullanıcı da görecekti.

### Added
- **İki dilli tanıtım sitesi** (`site/`, yayın `gh-pages`): TR + EN tek
  kaynaktan üretiliyor, kaydırdıkça dört ışık fazında ton değiştiriyor
  (şafak/öğlen/akşam/gece), ekran görüntüleri gerçek uygulamadan.

## [3.6.1] - 2026-11-19

"Boşta dönüşü artık dakikalar değil saniyeler sürüyor"

### Fixed
- **Boşta dönüşünde ekran dakikalarca karanlık kalıyordu.** Boşta kalınca hedef
  −15 (30 dk üstünde −25) düşüyor; kullanıcı döndüğünde eski yol dakikada bir
  tur başına en fazla 8 puan yükseldiği için parlaklık **dakikalarca** düşük
  kalıyordu. Dönüş artık 5 küçük adımda ~3,5 saniyede hedefe çıkıyor
  (`engine.rampSteps` + `orchestr.rampBrightnessTo`); adımlar 700 ms aralıkla
  yazılır, her adım `lastWritten`'ı günceller (dış müdahale sanılmaz). Fark 2
  puandan küçükse tek adım — gereksiz ara değer yok. Harici monitörlere yine
  turun ilk değeri gider (DDC/CI üzerinde ek yazma yapılmaz).

## [3.6.0] - 2026-11-19

"Uyanma sonrası kalıcılık, HDR dürüstlüğü, global kısayol"

### Fixed
- **Uykudan dönünce ekran sarılığı ve parlaklık sıfırlanabiliyordu.** Sürücü
  uyku sırasında gamma rampasını ve monitör parlaklığını unutuyor; uygulama
  bunu fark etmiyordu (`gamma::recover()` yalnız açılışta çalışıyordu). Artık
  iki tur arasındaki anormal boşluk uyku sayılıyor (`engine.wakeGap`), dönüşte
  monitör listesi tazeleniyor, sarılık kuvvetle yeniden yazılıyor ve kamera
  önbelleği geçersizleştiriliyor. Açılışta (`lastAct=0`) tetiklenmez.
- **DDC/CI geçici hatasında o tur kaybediliyordu.** Monitör uyanırken, HDR
  geçişinde veya sürücü meşgulken gelen hata artık **bir kez** (120 ms sonra)
  yeniden deneniyor. Kalıcı hatalar (fiziksel DDC tanıtıcısı yok, Pro kapısı)
  yeniden denenmez — boşuna tur yavaşlatılmaz.
- **HDR açıkken parlaklık çalışmayınca sebebi görünmüyordu.** HDR açık bir
  monitörde DDC/CI yazımı başarısız olursa hata metni artık sebebi söylüyor
  ("HDR açık: bu monitör DDC/CI parlaklığını reddedebilir"). HDR kapalıyken
  metin aynen kalır. Tanılamadaki HDR satırı da parlaklığı anıyor.

### Added
- **Global parlaklık kısayolu: Ctrl+Alt+↑ / Ctrl+Alt+↓ (±5).** Flyout kapalıyken
  de çalışır; eski Ctrl+Alt+M/P/L yalnız ana pencere odaktayken çalışıyordu.
  Kısayol öğrenilen parlaklık ofsetini (`brightOffset`) değiştirmez; yalnız o
  anki değeri kaydırır ve bunu "kendi yazımız" olarak işaretler (15 dk saygı
  penceresi açılmaz). Kısayol kombinasyonu başka uygulamada kayıtlıysa uygulama
  düşmez, yalnız loglanır.
- **winget dağıtımı hazırlığı:** `tools/winget-manifest.mjs` (sürüm + SHA256'dan
  3 YAML üretir) ve `WINGET.md` (yayın/güncelleme akışı, inceleme sürecinin
  bizim kontrolümüzde olmadığı notu).

### Changed
- `Ctrl+Alt+↑/↓` dışındaki kısayolların yalnız pencere odaklı olduğu arayüz
  ipucunda açıkça yazıyor.

## [3.5.1] - 2026-11-18

### Fixed
- **Discord "Diğer" grubunda görünüyordu.** Adaptör `chat` grubunu döndürüyor
  ama arayüzde karşılığı yoktu; bilinmeyen gruplar "Diğer" başlığına düşüyordu.
  Artık **Sohbet** başlığı var (Terminaller → Editörler → Sohbet → Notlar).

## [3.5.0] - 2026-11-18

"Açılış düzeltmesi, akıllı otomasyon, daha çok uygulama"

### Fixed
- **Açılışta çıkan cmd penceresi ve bozuk arayüz.** `HKCU\...\Run` içinde
  geliştirici derlemesi (`target\debug\smart-screen.exe`) kayıtlıydı. Debug
  build konsol alt sistemini kullanır (**cmd penceresi**) ve `devUrl`e bağlıdır
  (**vite yoksa boş ekran**). Artık:
  - "Açılışta başlat" **kurulu** exe'yi yazar, dev yolunu asla.
  - Değer **tırnaklı** yazılır (`"...\smart-screen.exe"`) — boşluklu yolda
    Windows yolu bölmesin.
  - Uygulama açılışta kaydı **kendi onarır**: dev yolu veya yanlış exe
    görürse kurulu sürümle değiştirir. Kullanıcı bunu kendi düzeltemezdi
    (düzeltmek için uygulamayı açması gerekiyor, o da bozuk açılıyordu).

### Added
- **Boşta kalınca parlaklık düşer.** 10 dakika giriş yoksa hedef −15 puan,
  30 dakikada −25 (taban %20). Kullanıcı dönünce hemen geri gelir. Yalnız
  otomatik modda; kilitli/dondurulmuş durumda dokunulmaz.
- **Kademeli pil tasarrufu.** Tek eşik (%20) yerine 4 kademe: %30/20/10 →
  kamera turu 5/10/20 dk, parlaklık adımı 8/6/4/3. Şarjdayken hiç kısıt yok.
- **Medya oynatılırken sarılık azalır.** VLC, mpv, MPC-HC, PotPlayer, Kodi
  öndeyse otomatik sarılık 7 puan düşer — videoda renk sadakati bozulmasın.
- **3 yeni uygulama:** Discord, GitHub Desktop, Typora (toplam 9 adaptör).
  Uygulamalar kartı artık `chat` grubunu da gösteriyor.

### Notes
- Discord/GitHub Desktop/Typora ayarlarını kapanışta yazar; kart "yeniden
  başlat" rozeti gösterir (dürüst bilgi).
- Yeni ayarlar: `ss:idleDim`, `ss:mediaWarmth` (ikisi de varsayılan açık).
- 327 Rust + 28 frontend testi, `qa/run.mjs`, 6 denetim aracı PASS.
- Yerleşim hatası: sarılık eğrisindeki "şu an" noktası SVG kenarından
  kırpılıyordu (gece yarısına yakın saatlerde) — `audit-templates` yakaladı.

## [3.4.1] - 2026-11-11

"Uygulama listesi dürüstlüğü" - 3.4.0'ın canlı doğrulamasında çıkan üç yanlış
bilgi ve bir veri güvenliği açığı.

### Fixed
- **Kurulu olmayan uygulama "kurulu" görünüyordu.** `installed` hesabı "ayar
  dosyası var **ya da üst klasörü var**" diye bakıyordu; `%APPDATA%` her zaman
  var olduğu için JetBrains hiç kurulu değilken "JetBrains IDE · değer
  okunamadı" yazıyordu. Artık kararı adaptör veriyor (`installed()`).
- **Obsidian "bilinmiyor" diyordu.** `appearance.json` boşken (`{}`) Obsidian
  varsayılanı **sistemi takip et**'tir. Arayüz artık "sistemi takip ediyor"
  yazıyor, kırmızı uyarı vermiyor.
- **VS Code'un kendi teması "bilinmiyor" (uyarı) görünüyordu.** Kullanıcının
  mağaza teması (ör. `One Dark Pro Darker`) bir hata değil; kart artık
  "kendi teman" diyor (nötr). Yazarken o tema hatırlanmaya devam ediyor.
- **Çok dosyalı adaptörlerde yedek açığı.** Obsidian birden fazla kasaya,
  JetBrains birden fazla ürüne yazıyor; çekirdek yalnız `locate()`in verdiği
  **tek** dosyayı yedekliyordu. Diğer dosyalar yedeksiz değişiyor ve "Geri al"
  onları kurtaramıyordu. `Adapter::targets()` eklendi: her hedef yedeklenir,
  geri alma hepsini döndürür.

### Notes
- JetBrains artık yalnız gerçek `laf.xml` dosyası varsa "kurulu" sayılıyor;
  IDE kurulu ama hiç görünüm ayarı değiştirilmemişse kartta "ayar dosyası yok"
  yazar (dosya **yaratılmaz**).
- 309 Rust testi (2 yeni: VS Code "kendi teman", Obsidian "sistem").

## [3.4.0] - 2026-11-08

"Sarılık ve akıllı otomasyon" - ekran sarılığı artık kameranın ölçtüğü ışığı
*ve tonunu* kullanıyor, geçişler yumuşak, tepsi menüsü gerçek bir kontrol paneli.

### Added
- **Sarılık eğrisi yumuşatıldı.** Çapalar aynı, aralarındaki geçiş artık
  `smoothstep` — her çapada oluşan "tak" sesi gibi parlaklık/sarılık sıçraması
  bitti.
- **Kameranın ölçtüğü ton kullanılıyor.** Loş oda sarılığı artırır, aydınlık oda
  azaltır; **sıcak** ışıklı oda (tungsten) sarılığı düşürür (ekranı ayrıca
  sarartmak "portakal çorbası" yapıyordu), **soğuk** ışık (floresan) artırır.
  Kamera yoksa davranış eskisiyle aynı.
- **Hız sınırı (otomatik kipte):** hedef tur başına en fazla 6 puan kayar.
  Elle seçim (kaydırıcı, Kelvin, hazır çipler) anında uygulanır.
- **"Şu an" satırı:** `şu an %34 · 4300 K · otomatik` — kullanıcı gerçekte ne
  uygulandığını görüyor (önce yalnız ayarladığı sayıyı görüyordu).
- **"Gece en fazla %62 · şiddet %70"** — şiddetin çarpan olduğu ve gece tepesini
  nasıl ölçeklediği yazılı.
- **24 saatlik sarılık eğrisi önizlemesi** (küçük grafik, kesikli tavan çizgisi,
  "şu an" noktası). Veri backend'den gelir — TS'te ikinci bir eğri kopyası yok.
- **JetBrains IDE desteği** (IntelliJ, PyCharm, WebStorm, GoLand, CLion, Rider,
  RustRover…): tüm kurulu ürünlerin `laf.xml` dosyasına yazılır.
- **Windows Terminal Preview** ve klasör kurulumu, VS Code türevleri
  (VSCodium Insiders, Positron, Trae), Zed Preview, Sublime Text 3 desteği.
- **Uygulama temaları kartı gruplandı**: Terminaller / Editörler / Notlar.
- **Tepsi menüsü yenilendi:** durum başlığı, "Yeniden ölç", **Sarılık** alt
  menüsü (Otomatik/Sabit/Kapalı + Artır/Azalt), **Duraklat** alt menüsü
  (30 dk / 1 saat / Bugün kapat / Devam et), Kilitle.

### Fixed
- **VS Code kullanıcı teması iki yönde de korunuyor.** Önce yalnız koyu yönde
  hatırlanıyordu; açık temaya geçerken kullanıcının açık teması kayboluyordu.
  Artık "terk edilen" modun tercih alanına yazılıyor.
- **Pro etkinleştirilince harici monitör beklemiyordu.** Lisans girildikten
  sonra ekran, bir sonraki parlaklık değişimine kadar eski değerde kalıyordu
  (gece tavanı hedefi sabitlediğinde hiç yazılmıyordu). Artık anında uygulanır.
- **Tepsi menüsü yalan söylemiyor.** Eski kod tıklama anında işareti yerel
  olarak çeviriyordu; frontend isteği reddederse işaret yanlış kalıyordu.
  Artık işaretler yalnız gerçek durumdan (`ss:state`) geliyor.
- XML düzenleyici: JetBrains `laf.xml` yalnız `theme` değerini değiştirir;
  XML bozulursa **hiç yazılmaz**.

### Changed
- `warmth_auto` komutu `tone` argümanı alıyor (opsiyonel — eski çağrılar
  bozulmaz). Yeni `warmth_curve` komutu önizleme verisini üretir.

### Notes
- Sarılık modeli ölçümle **ağırlıklı** birleşiyor (0.55 eğri + 0.45 ölçüm);
  önceki toplamsal kaydırma (±22 puan) loş odada gün ortasında bile aşırı
  sarartıyordu.
- 308 Rust + 25 frontend testi, `qa/run.mjs`, 6 denetim aracı, clippy/fmt temiz.

## [3.3.0] - 2026-11-03

"Uygulama temaları" - smart-screen artık yalnız OpenCode'u değil, kurulu diğer
uygulamaları da açık/koyu moda geçiriyor. Varsayılan **kapalı**.

### Added
- **Windows sistem teması** (ücretsiz): `AppsUseLightTheme` +
  `SystemUsesLightTheme` yazılır ve `WM_SETTINGCHANGE` yayınlanır — Explorer,
  Başlat, Ayarlar ve sistemi takip eden uygulamalar **anında** döner.
- **Uygulama adaptörleri** (Pro): Windows Terminal, VS Code (Code / Insiders /
  VSCodium / Cursor / Windsurf), Sublime Text, Zed, Obsidian. Kart her
  uygulamanın şu anki modunu, canlı olup olmadığını ve varsa hatasını gösterir.
- **Geri al**: her yazmadan önce `<dosya>.ss-backup` alınır; "Geri al" dosyaları
  bayt bayt eski hâline döndürür. **Pro kapısı yok** — lisans bitse de çalışır.
- Tanılamaya "Uygulama temaları" kontrolü: kaç uygulama algılandı, biri bozuk mu
  (tanılama **yazmaz**, yalnız okur).
- `qa/run.mjs` senaryosu: varsayılan kapalı, Pro kapısı, seçimin backend'e
  gittiği (`__appThemeCalls`).

### Fixed (birleştirmede yakalanan gerçek hatalar)
- **VS Code kullanıcının kendi temasını eziyordu.** `One Dark Pro Darker` gibi
  mağaza temaları `Default Dark Modern` ile değiştiriliyor, geri dönüş yoktu.
  Artık ilk yazmada o anki tema `preferredDarkColorTheme` olarak saklanıyor ve
  koyu tura dönünce kullanıcının kendi teması geri geliyor.
- **Windows Terminal "ayar dosyası yok" diyordu** — dosya vardı, `theme` anahtarı
  yoktu (WT'nin varsayılanı `system`). `Adapter::peek` eklendi: arayüz artık
  "sistemi takip ediyor" diyor, "bilinmiyor" değil.
- **"Geri al" hedefleri açık bırakıyordu.** Döngü bir sonraki mod değişiminde
  dosyaları yeniden yazıyor, kullanıcı "geri aldım ama geri geldi" diyordu.
  Geri alma artık anahtarları da kapatır (yönetmeyi bırakır).
- **"Geri al" Pro kapısına takılıyordu.** Kullanıcı lisansı bitince kendi
  dosyasını kurtaramıyordu; yedeği de biz oluşturmuştuk. Kapı kaldırıldı.

### Changed
- `THIRD-PARTY.md`: `tauri-plugin-dialog` eklendi (v3.2'de girmişti, listede
  yoktu), Rust doğrudan bağımlılık sayısı 14 → 15.

### Notes
- Tema için dosya/API sunmayan uygulamalara (Chrome, Firefox, Discord, Slack,
  JetBrains) **yazılmaz**; onlar Windows teması açıkken kendiliğinden uyarlar.
  Bu sınır kartta yazıyor.
- Ayar dosyası olmayan uygulama için dosya **yaratılmaz** (sürpriz yok).
- Yorumlar korunur: `settings.json` cerrahi metin düzenlemesiyle değişir;
  parse edilemeyen dosyaya hiç yazılmaz.

## [3.2.0] - 2026-11-03

"Güven ve dayanıklılık" - uygulamanın ne yaptığını söylemesi (kamera, tanıtım,
kısayollar), ayarların kaybolmaması (yedek/sıfırla) ve durumun tepsi simgesinden
okunması.

### Added
- **Kamera ifşası.** "Durum" karosunda tek satır: *"ışık: kamera, 5 dk'da bir
  tek kare · diske yazılmaz"* (pil düşükken 15 dk). Tam cümle `title`da. Uygulama
  yıllardır 5 dakikada bir webcam'den tek kare okuyordu ama arayüzde "kamera"
  kelimesi **hiç** geçmiyordu.
- **Tanılamada kamera kontrolü.** "Sistemi kontrol et" artık kamerayı açar, tek
  kare alır, kapatır. Okunamıyorsa satır **uyarı** (kırmızı değil): ışık ölçümü
  zaman moduna düşer, uygulama çalışmaya devam eder.
- **Ayar yedeği** (Ayarlar → Gelişmiş → Yedekleme): *Yedek al* tüm `ss:` 
  anahtarlarını sürüm alanlı tek JSON'a yazar; *Yedekten geri yükle* dosyayı
  doğrular (`app`/`version` uymazsa **hiçbir şey yazılmaz**); *Ayarları sıfırla*
  iki aşamalı onayla temizler. Lisans Rust deposunda olduğu için silinmez.
- **İlk açılış tanıtımı**: üç maddede ne yaptığı, kamerayı nasıl kullandığı ve
  verinin cihazda kaldığı. `ss:onboarded` ile bir kez gösterilir, Esc kapatır.
- **Klavye kısayolları** (pencere odaklıyken): `Ctrl+Alt+M` ölç ·
  `Ctrl+Alt+P` duraklat · `Ctrl+Alt+L` kilit. Durum sayfası altbilgisinde ipucu;
  form alanında yazarken ve tanıtım açıkken susar.
- **Gece penceresi özeti**: iki sayı kutusunun yanında *"22:00–06:00 · 8 saat"*;
  gece yarısını saran aralık doğru hesaplanır, başlangıç = bitiş ise "kapalı".
- **Tepsi ipucu (tooltip)** artık durumu söylüyor: `smart-screen · %42 · ss-dusk
  · duraklatıldı` (ya da "bugün kapalı" / "kilitli" / "otomatik").
- `THIRD-PARTY.md`: 14 Rust + 5 npm doğrudan bağımlılığın lisansı ve kaynağı
  (sürümler `cargo metadata` / `npm ls` çıktısından; uydurma yok).

### Fixed
- **Kısayol ipucu ızgarayı bozuyordu.** `#page-panel` bento'da grid kabı; akışta
  duran altbilgi 4. satırı açıp hero'yu 42px kısaltıyordu (1040×740'da hero
  içeriği kırpılıyordu). Altbilgi artık sayfanın alt nefes payına mutlak konumla
  yerleşiyor: yer kaplamıyor, içeriği örtmüyor.
- **Kamera notu iki satıra taşıyordu** ve "Durum" karosunun alt satırını
  kırpıyordu (251px genişlik). Metin tek satıra indirildi; QA bunu ölçüyor.
- `qa/audit-accent.mjs` palet dilimlerini artık `engine.ts`ten okuyor (v3.1'de
  `orchestr.ts`ten taşınmıştı) ve "Günün rengi" varsayılanı AÇIK olduğu için
  testin başlangıç durumunu kendisi kuruyor.

### Changed
- `qa/audit-*.mjs` senaryoları "dönen kullanıcı" kuruyor (`ss:onboarded=1`);
  tanıtım modal olduğu için kapatılmazsa bütün tıklamaları örtüyordu. Tanıtımın
  kendisi ayrı senaryoda (`onboard: false`) test ediliyor.
- Yeni komut `settings_export` / `settings_import` + `tauri-plugin-dialog`.
  Diyalog `spawn_blocking` içinde açılır (ana thread beklemez), iptal hata değil.

## [3.1.0] - 2026-11-01

"Satışa hazır" — elle güncelleme denetimi, kendi kendine akan tema, Pro
satın alma akışı ve yeni uygulama ikonu.

### Added
- **Güncellemeyi elle denetle** (Ayarlar → Gelişmiş → Hakkında). Zamanlanmış
  kontrol 24 saatte bir ve açılıştan 10 sn sonra çalışıyordu; "yeni sürüm çıktı
  mı?" diye bakmak isteyen kullanıcının pratikte uygulamayı yeniden başlatmaktan
  başka yolu yoktu. Yeni düğme anında denetler, sonucu ("güncel" / "yeni sürüm
  var") ve son kontrol saatini gösterir.
- **Pro satın alma akışı.** Lisans kartı artık üç adımlı ve anlaşılır:
  ne dahil (ücretsiz ✓ / Pro ●), **Anahtarım var** (girişe odaklanır) ve
  **Pro'yu al** (satın alma sayfasını açar). Anahtar girişinde **Enter**
  etkinleştirir. Pro etkinken bu düğmeler ve özellik listesi gizlenir.
- `tools/license-batch.mjs` — sipariş listesinden (csv/txt) toplu anahtar üretir,
  `email,date,key` CSV'si yazar. Var olan çıktı dosyasının üzerine **yazmaz**
  (anahtar kaybı olmasın), `--dry-run` ile önizleme verir.
- `tools/license-check.mjs` — gelen anahtarı **özel anahtar olmadan** doğrular
  (gömülü açık anahtar); destek için "bu anahtar bizim mi?" sorusunu cevaplar.
- `tools/make-icon.mjs` + `assets/icon.svg` — ikonun tek kaynağı SVG; araç
  Playwright ile çizip `src-tauri/icons/` altındaki tüm PNG'leri, `icon.ico`
  (16–256) ve Store logolarını üretir. `--check` eksikleri listeler.

### Changed
- **"Günün rengi" artık varsayılan AÇIK.** Uygulamanın kendi teması da saate
  göre akıyor (sabah aydınlık, gündüz nötr, akşam sıcak, gece derin). Elle
  seçim 10 dk korunur; kapatan kullanıcı için ayar yerinde.
- **Yeni uygulama ikonu**: ekran çerçevesi + ışık sensörü, arkasında gündüz→gece
  geçişini anlatan hâle. 32px ve 16px'te okunur kalacak şekilde sadeleştirildi.
- Palet seçimi motoruna taşındı (`engine.paletteForHour`), böylece `npm test`
  saat aralıklarını doğruluyor: gece asla açık palet seçilmiyor, etiket ile
  palet çelişmiyor.
- Otomatik palet değişimi artık toast çıkarmıyor (saat başı bildirim gürültüsü).

### Fixed
- Palet değişimi toast'ı otomatik değişimde de çıkıyordu; artık yalnız elle seçimde.

## [3.0.3] - 2026-11-01

"Yerleşim" — kullanıcı iki ekran görüntüsüyle bildirdi: dergi ve sahne
şablonlarında üst bölüm bozuk. İki kök neden bulundu, ikisi de yıllardır oradaydı.

### Fixed
- **Dergi şablonunda satır tanımı tersti.** `grid-template-rows: minmax(0,1fr)
  auto` üst satırı esnek, alt satırı içerik yapıyordu; hero satırı 66px'e iniyor,
  190px'lik hero satırını taşıp alt kartların üstüne biniyordu. Artık üst satır
  `auto` (içerik kadar), alt satır `minmax(180px, 1fr)`.
- **Dergi hero'sunun `min-height`'ı ölü kuraldı.** `[data-template="dergi"]
  .hero` (0,2,0) özgüllükteydi, `#page-panel > .hero { min-height: 0 }` (1,1,0)
  onu eziyordu. `#page-panel` id'siyle yazıldı, kural artık gerçekten uygulanıyor.
- **Kısa pencerede hero içeriği kartların üstüne biniyordu.** Yükseklik ≤720px
  olunca (mola bandı açıkken 1512×560 gibi) ızgara satırı 120px'e iniyor, hero
  gövdesi 260px kalıyordu. Bu aralıkta sayfa dikey akışa geçiyor: kartlar içeriği
  kadar yer alır, sığmazsa kaydırır. 740px ve üstünde ızgara aynen kalıyor.
- **Kısa pencerede alt kartlar 76px'e eziliyordu** (başlık görünür, içerik yok).
  Alt satıra 180px taban verildi.

### Added
- `qa/audit-templates.mjs` §3b: **şablon geometrisi** denetimi — 4 şablon ×
  4 pencere boyutu, mola bandı açıkken. Hero kabından taşarsa veya komşu panelle
  çakışırsa FAIL. Gerçek hata geri konup doğrulandı: düzeltme kaldırıldığında
  4 şablonun hepsinde "hero içeriği kabından taşıyor" veriyor, geri konunca PASS.
- `qa/cdp-localstorage.mjs --size WxH`: çalışan uygulamayı farklı pencere
  boyutunda emüle edip kare alır (gerçek pencere değişmez).

## [3.0.2] - 2026-10-31

"Toparlama" — kod incelemesi + canlı ekran taraması: 9 davranış hatası, 3 UI hatası.

### Fixed
- **Gece tavanı fiilen çalışmıyordu.** `finalTarget` tavanı uyguladıktan sonra
  alt sınırı (01:31–07:00 arası 25) uyguluyordu; kullanıcı tavanı 15 yapsa da
  ekran 25'te kalıyordu. Rust tarafı da `min_brightness`'ı yeniden hesaplayıp
  hedefi yukarı çekiyordu. Tavan artık alt sınırı kırpıyor ve kırpılmış değer
  `decide_brightness`'a açıkça geçiyor (`next_brightness_with_floor` + test).
- **Hero eğrisi eski 0–45 ölçeğindeydi.** Çapalar `warmth_auto` ile uyuşmuyordu
  (gerçek tepe 88, çizilen 40) ve `data-warm` yanlış değer taşıyordu. Çapalar
  backend ile birebir, ölçek 0–100, geometri gerçek viewBox (264×84, eksen 82).
- **Duraklatma/kilit oyun parlaklığını geri almıyordu.** Video sırasında %100'e
  çıkan parlaklık "1 saat duraklat" veya "Kilitli" sonrası %100'de takılı
  kalıyordu. İki erken dönüşte de `gameBoostOff()` çağrılıyor.
- **Profil kartı kayıttan sonra bayat kalıyordu.** Render imzası yalnız
  `id:ad` idi; mod/tema/ofset değişince kart eski değeri gösteriyordu. İmza
  kartta görünen tüm alanları kapsıyor.
- **Tray "1 saat"/"Bugün" işaretleri gerçek durumla senkron değildi.** Tıklama
  anında ters çevriliyordu; frontend isteği reddettiğinde (bugün kapatma
  etkinken saatlik duraklatma) işaret yalan söylüyordu. Artık `ss:state`
  yayınından okunuyor.
- **Profil "Uygula" başarısız yazmayı başarı sayıyordu.** `appliedKey` promise
  beklenmeden atanıyordu; `cli.json` yazılamazsa arayüz ve disk log uygulanmamış
  temayı "uygulanmış" gösteriyordu. Artık yalnız başarılı yazmada güncelleniyor.
- **Okuma profili öğrenilmiş tercihe yazılıyordu.** Geçici kip tema niyeti
  değildir; `ss-dusk` öğrenilip akşam sahnenin `ss-night` kararını ezip kalıcı
  hale geliyordu (`pickTheme(..., { learn: false })`).
- **Sıcak ton açıkken çıkışta ekran sarı kalıyordu.** Tray "Çıkış" `gamma_restore`
  çağırmıyordu; artık rampa geri yazılıyor.
- **Flyout'tan yapılan parlaklık değişikliği "dış müdahale" sayılıyordu.**
  `lastWritten` güncellenmediği için döngü 15 dk saygı penceresi açıyor,
  otomasyon sessizce duruyordu.
- **Yarım kalan kimlik göçü kalıcı hale geliyordu.** Kilitli bir dosya
  kopyalanamazsa bile işaret yazılıyor, eksik veri (localStorage) bir daha
  denenmiyordu. Artık kopyalanamayan varsa işaret yazılmaz; sonraki açılış
  yalnız eksikleri tamamlar.
- **"HDR ayarlarını aç" yanlış sayfayı açıyordu** (gece ışığı). Artık
  `ms-settings:display-advanced`.
- **Ofset düğmeleri çöp kalibrasyon verisi yazıyordu.** Taslak ofsetini
  değiştirip global (eski) ofsetle öğreniyordu; öğrenme artık kayıtta, doğru
  tabanla.

### Changed
- **Hero içeriği dikeyde ortalanır.** 360px'lik kartın alt yarısı boş
  kalıyordu (maximize pencerede bariz).
- **Tek monitörde monitör kartı içeriği kadar yer kaplar** (`align-self: start`
  + `max-height`), altında ölü boşluk kalmaz.
- **Uzun monitör hata metni kendi satırında okunur** (eskiden "DDC/CI bu
  monitorda çalışmıyor (OSD'den …" diye kırpılıyordu).

### Added
- `qa/cdp-localstorage.mjs --screenshot <yol>` — çalışan uygulamadan anlık kare
  (canlı UI doğrulaması; QA kareleri stub veriyle çalışır).

## [3.0.1] - 2026-10-31

"Cila" — sahada bulunan üç davranış hatası ve eksik geri alma yolları.

### Fixed
- **Uygulamaya bağlı profil teması hiç uygulanmıyordu.** Bağlı profil, o
  uygulama ön plana geldiği turda devralmalı; ama tema kapısı 10 dk + 3 bağımsız
  tur istiyordu. Kullanıcı uygulamalar arasında geçtikçe bekleyen karar her turda
  sıfırlanıyor, sayaç 3'e ulaşmıyordu. Canlı log: 40 tur boyunca `want=` gidip
  geldi, `applied` sabit kaldı. Bağlı profil artık **niyet** sayılıyor
  (`engine.isIntentTheme`, testli).
- **"Geri getir" boş uygulama listesini doldurmuyordu.** Profil zaten var olduğu
  için hiçbir şey yapmıyordu ("kazayla sildim" durumu). Artık tohum adını taşıyan
  profilin **boş** `apps` listesini doldurur; dolu listeye ve diğer alanlara
  dokunmaz.
- **Programatik liste değişikliği ekrana yansımıyordu.** Engelli/izinli listeler
  yalnız kurulumda çiziliyordu; "geri getir" diske yazsa da ekranda boş kalıyordu.
  Yeni `syncLists` kancası ikisini de tazeler.
- **Tanılama, sıcak tonu "kapalı" gösterebiliyordu.** Açılışta ilk tur
  çalışmadan "Sistemi kontrol et"e basılırsa `auto` kipte bile "rampa yazılmadı"
  deniyordu. Artık yazmadan, uygulanacak değer hesaplanıp raporlanıyor.
- **Tohum profiller kendi ailemizden.** `İş` → `ss-dusk`, `Film` → `ss-night`
  (`catppuccin-macchiato`/`vesper` değil). Var olan profiller **ezilmez**.

### Added
- **"Varsayılan listeleri geri getir"** (Ayarlar → Uygulamalar): iki listeyi
  fabrika değerine döndürür, toast'tan "Geri al" ile eski hâle dönülür.
- **Uygulama etiketi silmede "Geri al"** — "×" artık tek tıkla geri alınabilir.
- `src/store.test.ts` (7 test): tohum listesi geri getirme, sınır, idempotency,
  girdi mutasyonu yok.
- `qa/cdp-localstorage.mjs`: çalışan WebView2'ye DevTools protokolüyle bağlanıp
  localStorage okur/yazar (canlı veriyi elle leveldb düzenlemeden kurtarmak için).

## [3.0.0] - 2026-10-30

"Derinlik" — planın son katmanı: sıcak ton artık gerçekten ısıtıyor, kimlik
ürünün adıyla uyumlu, sahne şablonu gerçek bir ışık katmanı çiziyor.

### Added
- **Sahne WebGL ışık katmanı** — yalnız `sahne` şablonunda; renkler palet
  değişkenlerinden okunur, `prefers-reduced-motion` ve gizli pencerede durur,
  WebGL yoksa sessizce CSS degradesine düşer (`qa/audit-scene.mjs` denetler).
- **Harici monitör renk sıcaklığı otomatik** — sıcak ton şiddeti destekli harici
  monitörlerin kendi VCP 0x0C ayarına da yazılır (0 → 6500 K, 100 → 3000 K,
  100 K adım). Pro kapılı.
- **Windows gece ışığı algılama** — açıksa kendi gamma'mız yazılmaz (çifte
  sararma yok); okunamıyorsa "bilinmiyor" denir, tahmin edilmez.
- Kontrol kartında "Windows gece ışığı" satırı.

### Changed
- **Uygulama kimliği** `com.smartscreen.app` → `com.titanlion72.smart-screen`.
  Pencere durumu ve WebView2 profili (palet/şablon/ayarlar) açılışta yeni ada
  **kopyalanır**; eski klasör silinmez (geri alma tek adım).
- **Otomatik tema artık yalnız kendi (`ss-*`) temalarımızdan** seçilir. Öğrenilmiş
  tercih eski yerleşik temaları (`zenburn`, `catppuccin-*`) otomatik yola geri
  sokamaz; sahnenin istediği modu da değiştirmez.

### Fixed
- **Sıcak ton artık saf beyazı da ısıtıyor.** Eğri tepe noktayı kimlikte
  bırakıyordu; beyaz ekranın büyük kısmı olduğu için ısınma görünmüyordu
  ("sıcak ton işlevsiz" şikâyetinin ölçülebilir sebebi). `warmth=70` mavi kanalı
  %75 girişte %38 kısıyor (hedef en az %18), sürücüden geri okunarak doğrulandı.
- **`monitor_set_color_temp` lisans kapısı yoktu** — ücretsiz sürüm harici
  monitöre renk sıcaklığı yazabiliyordu. Artık `license::require_pro` ile kapalı.
- **Gece kuralı artık teste bağlı** — 1440 dakika × 4 ışık seviyesi taranıyor;
  gece penceresinde açık tema dönerse test düşer.

## [2.11.1] - 2026-10-29

Canlı log'da yakalanan sessiz kilitlenme: kamera okunamadığında otomatik tema
hiç değişmiyordu.

### Fixed
- **Tema kapısı kamera yokken asılı kalıyordu.** "Aynı karar 3 bağımsız turda
  görülmeli" sayacı yalnız kamera ölçümüyle ilerliyordu; kamera okunamayınca
  (zaman moduna düşüldüğünde) sayaç `1/3`te donuyor, parlaklık uygulanırken tema
  hiç değişmiyordu. Artık kamera yokken de her tur sayılıyor, tema değişiyor.
- Kural `engine.isIndependentTurn` saf fonksiyonunda; `npm test` ile korunuyor.

## [2.11.0] - 2026-10-29

"Günlüğü aç" — destek akışının eksik halkası; artık raporu kopyaladıktan sonra
dosyayı aramak gerekmiyor.

### Added
- **"Günlüğü aç" düğmesi** (Ayarlar → Kontrol) — `smart-screen.log` dosyasını
  varsayılan editörde açar; dosya henüz yoksa klasörünü açar. Açılan yol toast'ta
  görünür. Rapordan bağımsızdır: ilk kurulumda da çalışır.
- `open_log` komutu (`src-tauri/src/lib.rs`) — yol sunucu tarafında hesaplanır,
  komut parametre almaz (yol geçişi yüzeyi yok). `logger::log_path` artık `pub`.

### Changed
- **"Günün rengi" dwell kararı saf fonksiyona taşındı** (`engine.autoPaletteDue`).
  Kapalı/dwell/sınır/aynı palet/saat geri alma durumlarının hepsi `npm test` ile
  doğrulanıyor; önceden yalnız gözle görülebiliyordu.

### Fixed
- `tools/release-manifest.mjs` bilinmeyen seçeneği sessizce yutuyordu; bu yüzden
  v2.10.0'un `latest.json` dosyası boş `notes` ile yayınlandı. Artık bilinmeyen
  seçenek hata verir, `--notes-file` UTF-8 markdown okur ve `--notes` ile birlikte
  verilemez.

### CI
- İş akışları Node 24'e çekildi; Node 20 `.ts` test dosyasını çalıştıramıyordu.

## [2.10.0] - 2026-10-29

"Kontrol" — bir şey çalışmıyorsa **neden** çalışmadığı artık log'da değil, uygulamanın içinde.

### Added
- **Kontrol (tanılama) kartı** — Ayarlar'da, Gelişmiş'in hemen üstünde: parlaklık, sıcak ton, HDR, monitörler, tema, açılış, lisans ve günlük tek tıkla ölçülür.
- Her satırda durum noktası, sade dille neden ve yalnız sorunlu satırda "ne yapmalı" ipucu var.
- **"Raporu kopyala"** — sürüm, işletim sistemi, tarih, tüm satırlar ve o anki düzen/palet düz metin olarak panoya.
- Tanılama QA aracı (`qa/audit-diagnostics.mjs`) kartın görünürlük, koşu, pano, yan etkisizlik, `warmth=0` ve hata yolunu kalıcı denetler.

### Changed
- Parlaklık testi ekrandaki değerin aynısını yazar (görünür değişiklik yok); sıcak ton kapalıyken gamma rampası hiç yazılmaz.

### Fixed
- **"Günün rengi" kendi kendini kilitliyordu** — otomatik palet değişimi elle seçim sayılıp 10 dakikalık dwell penceresini başlatıyordu.
- **Tanılama hatasından sonra aynı rapor boş liste bırakıyordu** — hata sonrası önbellek imzası sıfırlanmıyordu; damga dolu, satırlar boş kalıyordu.

## [2.9.0] - 2026-10-29

Güvenlik + iki kullanıcı şikâyeti + Grok botunun açtığı PR'lar.

### Security
- **Yerel güvenlik kapısı** (`tools/security-check.mjs`, `npm run check:security`):
  7 kural — sır taraması (S1), kimlik dosyası (S2), kabuk komut enjeksiyonu (S3),
  statik sunucuda yol geçişi (S4), sıkı CSP (S5), en az yetki (S6), bağımlılık
  CVE'leri (S7). CI'da zorunlu; ihlal varsa birleştirme yok.
- **Kapının kendi testi** (`qa/security-selftest.mjs`): 5 ihlal sınıfının gerçekten
  yakalandığını kanıtlar (temiz taban PASS, her ihlal FAIL).
- **Üretim CSP'si sıkılaştırıldı:** `localhost:1420` üretimden çıktı (yalnız
  `devCsp`'de), `object-src`/`base-uri`/`frame-ancestors`/`form-action` eklendi,
  `script-src`/`style-src` açıkça `'self'`. Geliştirme CSP'si ayrı tanımlı.
- **`qa/run.mjs` yol geçişi açığı kapatıldı** — Grok botunun PR'ları 8 statik
  sunucudan 5'ini düzeltmişti; kapı kalan 1'ini yakaladı (`run.mjs`).
- Bağımlılıklar: `zip` 4.6.1 → 9.1.3 (3 RustSec açığı, biri kritik 9.1),
  `tokio` 1.53.2 → 1.54.1, `tauri-plugin-updater` 2.14.0 → 2.14.1,
  `vite` 8.3.5. `cargo audit` ve `npm audit` temiz.
- `.gitignore`: `.env`, `.env.*`, `*.p12`, `*.pfx` eklendi (`!.env.example` hariç).
- `SECURITY.md` bağlayıcı kural tablosuna dönüştürüldü + sır sızması müdahale planı.
- **Log zaman biçimi birleştirildi.** Üç Rust yazıcı UTC+nanosaniye, JS yerel saat
  yazıyordu; aynı dosyada iki zaman dilimi satırları sıralanamaz kılıyordu.
  `logger::now_local()` (yerel, saniye) tek biçim — `orchestr.localIso` ile aynı.

### Fixed
- **"Hangi paleti seçersem seçeyim ilk temadaki sarı her yerde var."** Kök neden:
  `[data-accent]` blokları `--accent`ı **global** eziyordu ve seçim kalıcıydı; bir kez
  Şampanya seçen kullanıcı 12 paletin hepsinde altın görüyordu. Artık vurgu **palet
  başına** saklanıyor (`ss:accents`), varsayılan "Palet rengi" (`--accent-base`).
  Bir palette seçilen renk başka palette sızmaz, geri dönünce hatırlanır.
- **"Yeniden ölç" çalışmıyor gibiydi.** Ölçüm çalışıyordu ama veri aynıysa render
  önbelleği listeyi yeniden çizmiyor ve hiçbir geri bildirim vermiyordu. Artık döner
  simge + sonuç toast'ı ("12 tema ölçüldü · 2 okunaksız") var; hata da toast'a düşer.

### Added
- `qa/audit-accent.mjs`: 12 palet × vurgu izolasyonu × palet hafızası × kontrast
  butonu × "Günün rengi" — kalıcı regresyon testi.
- **"Günün rengi"** (Ayarlar → Görünüm, varsayılan kapalı): saate göre palet
  kendiliğinden döner — sabah `fildisi`, gündüz `kagit`, akşam `gunbatimi`,
  gece başı `obsidyen`, gece `gece`. Elle yaptığın seçim 10 dk korunur
  (dwell), sonra saat dilimine döner. Saat dilimi eşlemesi tek yerde
  (`orchestr.paletteForHour`) ve QA bu eşlemeyi kaynaktan okuyup doğrular.

## [2.8.0] - 2026-10-28

Kullanıcı geri bildirimi turu: **"renk çoğalsın, bento ile sahne ayrışsın, oyunda
parlaklık tam olsun, toast yok, kontrast denetimi anlaşılmıyor."** Beşi de yapıldı.

### Added
- **12 renk paleti** (7 → 12): Okyanus, Lavanta, Gün batımı, Kum, Buz. Hepsi
  `palette.css`te; kontrastları WCAG eşiklerinden geçiyor (48 ölçüm).
- **Oyun/video sırasında %100 parlaklık** (Ayarlar → Oyun ve video, varsayılan
  açık): tam ekran oyun/video/PDF açıkken ekran tam parlaklığa çıkar, çıkınca
  eski değere döner. Kilit ekranında uygulanmaz; anahtar kapatılınca boost
  hemen geri alınır.
- Toast artık anlamlı eylemleri bildiriyor: düzen/palet seçimi, 1 saat
  duraklatma ve "bugün" kapatma (ikisinde **Geri al** düğmesi).
- `qa/audit-flyout.mjs` matrisi palet listesini `palette.css`ten keşfediyor:
  48 kare (4 şablon × 12 palet).

### Changed
- **Bento artık gerçekten mozaik.** v2.6/v2.7'de yalnız yüzey değişiyordu
  (cam kapanır, kutu dolar); ızgara sahne ile aynıydı — "fark yok" hissi
  buradan geliyordu. Artık Durum sayfası 12 sütunlu asimetrik ızgarada: hero
  iki satır boyunca büyük karo, sağında monitörler, altta geniş "otomatik
  ayar" ve iki satıra yayılan vurgulu "durum" karosu.
- **Kontrast denetimi açıklaması yeniden yazıldı.** Liste bu ekrandaki 12
  paleti değil, **OpenCode tema dosyalarını** ölçüyor (uygulama OpenCode
  temasını da değiştiriyor). Eşikler artık metinde yazılı: 7+ çok iyi,
  4.5 iyi, 3 sınır, altı okunaksız.
- `tools/check-tokens.mjs` paletleri CSS'ten keşfediyor — yeni palet eklemek
  denetim dışında kalamıyor. `qa/run.mjs` de beklenen palet sayısını sabit
  tutmuyor.

### Fixed
- **Mozaik alan adı olarak `auto` kullanılamaz:** CSS anahtar kelimesi olduğu
  için eşleşmiyor, karolar sessizce 67px'lik şeritlere düşüyordu.
- Mozaik kuralları `#page-panel .asym > .span-side { grid-column: auto }`
  tarafından eziliyordu (aynı özgüllük, kaynak sırası kazanır); blok dosya
  sonuna taşındı.
- Flyout/konsol şablonunda sürüm "V2.7.0" görünüyordu (uppercase mirası);
  sürüm numarası artık büyütülmüyor.

## [2.7.0] - 2026-10-28

Şablon sistemi artık yarım değil: **flyout (tepsi paneli) ve ana pencerenin üç sayfası
da şablonu giyiyor.** Renk tek dosyada toplandı; 4 şablon × 7 palet her yerde aynı
sözleşmeyle çalışıyor.

### Added
- **Flyout şablon katmanı** (`src/flyout-templates.css`): bento mozaik, sahne cam +
  vurgu ışıması, dergi hairline + serif, konsol mono ızgara + LED. 340×420'de dikey
  kaydırma ve kırpılma yok.
- **Flyout görünüm senkronu:** ana pencerede seçilen şablon/palet `ss:state` ve
  `localStorage` (`ss:template`, `ss:designTheme`) ile flyout'a geçer; geçersiz değer
  `bento`/`obsidyen`'e düşer. Pencere odağa gelince tazelenir.
- **Sayfa yerleşimleri:** Profiller'de usta-ayrıntı (kartlar | editör), dergi'de tek
  kolon editoryal akış; Geçmiş'te bento mozaik özet şeridi, dergi'de tam genişlik
  grafik + altında kayıtlar, konsol'da dar sağ kolon; Ayarlar'da konsol varyantı.
- Test: `qa/audit-flyout.mjs` (4 şablon × 7 palet karesi) ve `qa/audit-templates.mjs`
  sayfa matrisi (4 şablon × 4 sekme; yatay taşma ve kırpılma assert'i).

### Changed
- **Renk tek kaynak:** `src/palette.css` — 7 palet + obsidyen kökü. `styles.css` ve
  `flyout.css` bunu `@import` eder; `tools/check-tokens.mjs` ölçümü bu dosyadan yapar.
- Profiller'de editör kendi içinde kayar; **Kaydet çubuğu hep görünür**
  (bento/sahne/konsol). Dergi bilinçli olarak sayfa akışında kaydırır.
- Flyout'taki sabit mavi ışıma paletin vurgu rengine bağlandı.
- Ayarlar uzun bir form olduğu için tek okunur kolonda kalır; şablon kimliği kart
  dili + tipografiden gelir.

### Fixed
- Tek kolona inen düzenlerde `.span-side`'ın `grid-column: 2`si örtük ikinci kolon
  açıyordu — Geçmiş/dergi iki kolonda kalıyordu.
- Geçmiş'te grafik (300 px) ve kayıtlar (260 px) taban yükseklikleri tek kolonda
  taşırıyordu; dergi'de grafik geniş + yassı, kayıtlar altında.

## [2.6.1] - 2026-10-27

v2.6.0 yayınlandıktan sonra uygulama **kendi penceresinde** açıldı ve iki görsel kusur
hemen sırıttı — QA bunları ölçmüyordu, çünkü ikisi de "boşluk" hatasıydı, "taşma" değil.

### Fixed
- **Büyük pencerede hero'nun yarısı boştu.** 1936×1048'de metin tepede, eğri dipte
  kalıyordu (~190px ölü boşluk). Geniş ekranda hero iki kolona döndü (metin solda, eğri
  sağda) ve rakam 60px'te oyuncak gibi kalmak yerine 64–104px arası ölçekleniyor.
- **İçerik şeridi 1180px'e sıkışıyordu** — 1920'de kenarlarda ~370px ölü boşluk vardı.
  `min(1500px, 96vw)`.
- **Hero satırı `fr` ile şişiyordu:** üst satır artık `min(40vh, 360px)` ile sınırlı,
  büyüyen pay alt satırdaki kartlara gidiyor.
- **1000×720'de sayfa 501px kaydırıyordu.** Tek kolon eşiği 1020 → **900px**: yaygın
  bir boyutta gereksiz yere tek kolona düşüyordu. Artık 1000'de de ızgara → 0px.
- **Dergi şablonunda alt yarı boştu.** Kapak düzeni: hero kalan yüksekliği alır, alt
  bölüm içeriği kadar kalır.

### Added
- **`qa/audit-templates.mjs`** — 4 şablon × 6 boyut matrisi + 7 palet karesi; taşma
  ve kırpılma ölçer. `qa/run.mjs` yalnız 800×600 ölçüyordu, bu yüzden "geniş ekranda
  boşluk" sınıfı hata hiçbir assert'e takılmıyordu.

## [2.6.0] - 2026-10-27

Kullanıcı: *"senden bir öncekiler asla benzemeyen"*, *"en iyi landingpage gibi"*,
*"3B sahneli ama yormayan"*, **birden fazla tasarım şablonu + renk kombinasyonu**.
Bu sürüm görünümü iki bağımsız eksene ayırır: **4 düzen × 7 palet = 28 görünüm**,
hepsi aynı DOM üzerinde.

### Added
- **4 düzen (şablon).** Ayarlar › Görünüm'den seçilir, `data-template` ile `<html>`'e
  yazılır, kalıcıdır. Varsayılan **Bento**.
  - **Bento** — asimetrik mozaik, dolu yüzeyler, kalın yarıçap; 1040×740'ta Durum
    sayfası **kaydırmıyor** (hero + monitörler yan yana, altta üç kart).
  - **Sahne** — cam hero + 3B paralaks + yüzen dock (v2.3'ün rafine hâli).
  - **Dergi** — masthead, serifdisplay, kart yok yalnız hairline kurallar, kâğıt dokusu,
    üst hizalı ince gezinme.
  - **Konsol** — mono readout, 1px ızgara, LED noktaları, hareket yok.
- **2 yeni palet:** **Kâğıt** (nötr sıcak açık + kiremit) ve **Grafit** (nötr soğuk
  koyu + gök mavisi). Toplam 7 palet.
- **Şablon seçici** (Ayarlar › Görünüm): her kart şablonun geometrisini 3 blokla
  gösteren iskelet önizleme taşır.
- **`tools/check-tokens.mjs`** — tasarım sisteminin bekçisi: bileşen katmanında
  (`templates.css`) ham renk yasak, 7 paletin 4 kritik kontrast oranı WCAG 2.1 ile
  ölçülür. `npm run check:tokens`, CI'da çalışır.

### Changed
- **Görünüm artık Gelişmiş'in içinde değil.** Ürünün kimliği oradaydı ama kapalı bir
  `<details>` içinde saklıydı; kimse bulamıyordu. Ayarlar sayfasında kendi kartına taşındı.
- **Fildişi paletinin vurgusu koyulaştırıldı** (`#a8763c` → `#94632d`): beyaz metinle
  oranı 3.80 idi, AA sınırı 4.5'in altında. Artık 4.95.
- Durum sayfası 1040×740'ta kaydırmıyor; kartlar kendi içinde kayar, tam liste Geçmiş'te.
- Monitör satırı dar kolonda iki satıra iner (ad kırpılması bitti: "Generic PnP Monitor").

### Fixed
- **Toast bir düğmenin üstüne denk gelince onu süresiz kilitliyordu.** Fare toast'ın
  üzerinde durdukça sayaç duruyordu (WCAG 2.2.1 gereği) ama duraklama sınırsızdı;
  altındaki düğme tıklanamıyordu. Artık duraklama en fazla 12 saniye.

## [2.5.0] - 2026-10-27

Kullanıcı iki şeyi net söyledi: *"pek stabil çalışmıyor, bazen durduk yere çok kısık bazen
durduk yere çok parlak"* ve *"sıcaklık tonu işlevsiz gibi"*. Bu sürüm yeni özellik değil,
**güven sürümü**: her iki şikâyetin kök nedeni ölçüldü ve kurallar test edilebilir hâle
getirildi (`src/engine.ts` + 12 birim testi, `decide.rs` 24 saat simülasyonu).

### Fixed
- **Parlaklık artık sıçramıyor.** Tur başına en fazla 8 puan yazılır; hedefe uçurum
  yok. Tema değişimi parlaklığı hedefe sıçratmıyor, kademeli yaklaşıyor (`decide::next_brightness`).
- **Kilit ekranı / kapalı ekran artık ayar turu değil.** `lockapp.exe` önde olduğu turda
  hiçbir yazma yapılmaz; parlaklık okuması 0 geldiğinde (ekran kapanması) yazma atlanır.
  "Durduk yere çok kısık" bunun sonucuydu: kilitte 0 okunuyor, uyanınca o 0'a yazılıyordu.
- **Dış müdahale saygı görüyor.** Yazdıktan sonraki 90 sn içinde okunan değer ±6'dan fazla
  saparsa (kullanıcı ya da başka bir yazılım) 15 dk boyunca dokunulmaz. WMI'ın bir tur
  gecikmeli yansımasına karşı 250 ms sonra doğrulama okuması yapılır — yanlış pencere açılmaz.
- **Işık seviyesi histerezli.** Eşik etrafındaki ±6 gürültü sahneyi oynatmıyor; ton için son
  üç ölçümün medyanı kullanılıyor. Tek gürültülü kamera karesi artık tema değiştiremiyor.
- **Tema değişimi frenlendi.** En az 10 dk bekleme + 3 bağımsız ölçüm (pil modunda 2).
  Kamera önbelleğinden dönen aynı kare "ikinci ölçüm" sayılmıyor (eski hâlde sayılıyordu —
  tema arka arkaya zıplıyordu).
- **Sıcak ton gerçekten uygulanıyor.** Şiddet ölçeği 0-45'ten **0-100**'e taşındı ve yüzde
  artık *tavan* değil *şiddet*: otomatik eğri (saat + ışık) bununla çarpılır. Kanal eğrisi
  kübikleştirildi (`warm_channel`), böylece %70 "biraz sarı" değil gerçekten sıcak.
  Mevcut kullanıcının %35 ayarı bir kez %70'e taşınır (`warmScale=2` işareti).
- **Sıcak ton yazımı doğrulanıyor.** `SetDeviceGammaRamp` sürücü tarafından sessizce
  reddedilebiliyor; yazımdan sonra rampa geri okunur, fark büyükse log'a
  `sıcak ton sürücüde tutmadı: warmth=… beklenen mavi=%… okunan=%…` düşer.
- **Yanlış "tam ekran" dondurması.** `applicationframehost.exe` (UWP çerçevesi) ve kabuk
  pencereleri (Başlat, arama, XAML) tam ekran boyutunda görünüp ayarı donduruyordu. Artık
  `SHQueryUserNotificationState` ile ayrıştırılıyor: gerçek tam ekran oyun/video dondurur,
  kabuk katmanı dondurmaz.

### Changed
- **Öğrenilen parlaklık artık delta.** Mutlak değer değil, hedefe göre fark (−20..+20)
  öğrenilir; en az 3 gözlem **ve** 3 farklı gün gerekir. Eski `prefs.json` kayıtları
  (mutlak değer) göçte silinir, tema tercihleri korunur (`STORE_VERSION=2`).
- **Parlaklık yazımı doğrulanır.** Yazma sonrası okunan değer ±2 dışındaysa 3 kez denenir,
  olmuyorsa "sürücü parlaklığı uygulamadı: yazılan X, okunan Y" hatası yüzeye çıkar.
- **Log damgası yerel saat + ofset** (`2026-10-27T14:32:05+03:00`). Eski UTC (`Z`) damgası
  ile saatler karışıyordu; yeni satırlarda `read=`/`written=` alanları var (geriye uyumlu).
- **Okunaksız kombinasyon kapısı.** Açık temada çok kısık, koyu temada çok parlak hedef
  okunabilir aralığa çekilir; gece tavanı ve okuma kipi verildiyse kullanıcı niyeti korunur.

## [2.4.3] - 2026-10-26

v2.4.2'yi kurup açtım: pencere **yine 816×639** geldi. Sebep `tauri-plugin-window-state` —
son pencere boyutunu hatırlıyor, yani yeni varsayılan (1040×740) mevcut kurulumlara
**hiç ulaşmıyordu**. Paket yayınlandıktan sonra fark edildi.

### Fixed
- **Eski 800×600 penceresi bir kez büyütülüyor:** `winstate` modülü, kayıtlı boyut tam
  olarak eski varsayılana eşitse (800×600) ve pencere maksimize değilse 1040×740 yapar,
  işaret dosyası bırakır ve bir daha çalışmaz. Kullanıcının kendi seçtiği boyutlara
  dokunulmaz (`kullanici_boyutu_korunur` testi).

## [2.4.2] - 2026-10-26

Kullanıcı v2.4.1'i açtı, ilk bakışta iki şey sırıttı: uygulama **800×600** açılıyor
(hero + monitörler ekranı doldurup gerisi aşağıda kalıyor) ve içerik dock'un dibine
sıfıra dayanıyor. Ayrıca 1920'de sol kolon kısa kalıp yine ölü boşluk bırakıyordu.

### Changed
- **Varsayılan pencere 1040×740** (min 760×600). 800×600'de ilk açılış sıkışıyordu.
- **Hero yatay yerleşime geçti:** parlaklık solda, eğri sağda. Dikey yığında hero
  383px yer kaplıyordu; artık 226px — 740px pencerede alt sıralar da görünüyor.
- **Durum sayfası dengelendi:** "Otomatik ayar" kartı sol kolona (olay akışının altına)
  taşındı. Sağda tek "Durum" kartı kaldığı için 1920'de sol altta oluşan ölü boşluk kapandı.
- Otomatik ayar kartında düğmeler tek satırda, ölçüm bilgisi altında hairline ile.

### Fixed
- **İçerik dock'a sıfıra dayanıyordu:** sayfa altındaki nefes payı 16 → 24px,
  dock üstüne 8px boşluk.
- **760/800px'te hero eğrisi metnin üstünden geçiyordu:** alçak pencerede eğri
  96px'e *büyüyordu* (ters mantık). Artık 56px'e küçülüyor, metne 84px pay bırakılıyor.
- **Geçmiş özet şeridi tutarsızdı:** iki hücre "—", biri "henüz yok" yazıyordu.
  Üçü de "—"; altında tek satır "İlk ölçümden sonra dolar" (yeni `#sum-hint`).

## [2.4.1] - 2026-10-26

Kullanıcı maksimize pencerede ekran görüntüsü gönderdi: *"şöyle bi bakınca düzeltmişsin
gibi görünüyo mu... şu boşlukları kaç kere söylemem lazım"*. Haklıydı — 720/800/1000 px
test ediyordum, **1920'ye hiç bakmamıştım**.

### Fixed
- **Maksimize pencerede devasa boşluk:** içerik 1920px'e yayılıyor, sol kolon kısa
  kalıp sağda ~400px ölü alan bırakıyordu. İçerik şeridi **1180px** ile sınırlandı
  ve ortalandı.
- **Hero eğrisi 6 kat geriliyordu:** saat etiketleri SVG içindeydi; geniş pencerede
  devasa ve okunmaz oluyordu. Etiketler SVG dışına alındı (00 · 06 · 12 · 18 · 24).
- **Geçmiş sayfasında alt yarı boştu:** grafik artık kalan yüksekliği dolduruyor.
- **"Durum" kartı "-" gösteriyordu** (ekran kilitliyken tur donuyor): artık
  "Henüz ölçülmedi" / "ilk ölçümde seçilir" gibi anlamlı boş durum metni var.
- **Geçmiş özet kartları "-"** → "henüz yok" + açıklama; boş grafiğe
  "Henüz grafik verisi yok" yazısı.
- Monitörler paneli artık **tam genişlik** (yarım kolonda kısa kalıp boşluk bırakıyordu);
  altında dengeli iki kolon: olay akışı | durum + otomatik ayar.

### Notes
- `qa/audit-shots.mjs` artık **1920×1040 ve 1440×900** boyutlarını da yakalıyor —
  bu sınıf hata bir daha gözden kaçmasın.

## [2.4.0] - 2026-10-26

Kullanıcı: *"hala bozuk, bi de birden fazla tema desteği ekle. 3-4 farklı tasarım
olsun premium şekilde... aynı zamanda da codebase incele"*.

### Added
- **5 premium görünüm teması** (Ayarlar → Gelişmiş → Görünüm):
  **Obsidyen** (sıcak kömür + şampanya) · **Gece** (lacinivert + buz gümüşü) ·
  **Orman** (koyu yeşil + adaçayı) · **Gül** (erik + gül kurusu) ·
  **Fildişi** (aydınlık kâğıt + bronz — ilk açık tema).
  Seçim kalıcıdır; kartlarda gerçek palet önizleme şeridi vardır.
- `qa/audit-shots.mjs` + `qa/theme-shots.mjs`: 3 pencere boyutunda tüm sekmeleri ve
  5 temayı yakalayan görsel denetim araçları (geliştirici).

### Changed
- **Hero tek kolona indi:** iki kolonlu düzenin sol yarısı boş kalıyordu; rakam,
  hedef ve eğri artık tam genişlikte akıyor.
- Hero cam plakası, arka ışıma ve dock artık **tema değişkenlerinden** türetiliyor
  (`color-mix`) — sabit koyu renkler fildişi temayı kırıyordu.
- Scrollbar temaya uyuyor (Windows'un gri varsayılanı gitti).

### Fixed
- **Monitör adı ham cihaz yolu gösteriyordu** (`\\.\DISPLAY1`) → "Dahili ekran 1".
- **Animasyon anahtarı yalan söylüyordu:** okuma profili kapanınca ayar `false`
  oluyor ama düğme "açık" kalıyordu; artık her render'da eşitleniyor.
- **Sarılık kaydırıcısı her olayda iki kez yazıyordu** (gamma 2×) → tek çağrı.
- **Bozuk `ss:profiles` JSON'u pencereyi düşürüyordu** → dizi değilse boş listeye düşer.
- Eğri noktası tüm temalarda şampanya kalıyordu (çift CSS tanımı) → accent türevi.
- Profiller sayfasındaki geliştirici notu ("kart: ad • özet...") kaldırıldı.
- Tema kartları vurgu rengi bölümünün üstüne biniyordu → sabit yükseklik + `overflow`.

### Notes
- Kod tabanı incelemesi (15 bulgu) yapıldı; kullanıcıyı etkileyen 6'sı bu sürümde
  kapatıldı. Kalanlar (log biçiminin 3 yerde ayrıştırılması, sarılık çapa tablosunun
  3 kopyası, TS karar katmanının testsizliği) v2.5 için kayıtlı.

## [2.3.2] - 2026-10-26

Kullanıcı geri bildirimi: *"ui çok bozuk, bir kontrol etsen iyiydi"*. Haklıydı —
2.3.0/2.3.1'in ekran görüntülerine bakmadan yayınlamıştım.

### Fixed
- **Hero her sekmede görünüyordu:** büyük durum kartı `#page-panel`'in dışında
  tanımlıydı; Ayarlar ve Profiller'de ekranın yarısını boş yere kaplıyordu.
  Artık yalnız Durum sekmesinde.
- **Hero eğrisi karmaşıktı:** üç eğri (ışık/parlaklık/sarılık) üst üste biniyor,
  "00/12/24" etiketleri çizgilerle çakışıyordu. Tek anlamlı eğri kaldı: **gün
  boyunca ekran sarılığı**, çapa noktaları `decide.rs`'in gerçek `warmth_auto`
  eğrisiyle birebir aynı; "şu an" kesikli çizgiyle işaretli.
- **Yatay kaydırma çubuğu:** `.hero-glow` katmanı `inset: -56px -36px` ile 36px
  taşıyordu → 0'a çekildi. QA artık bunu ölçüyor.
- **Geliştirici notu ekranda:** Profiller sekmesinde "kart: ad • özet • tema
  şeridi • aktif vurgu" yazıyordu — kaldırıldı.

### Notes
- `qa/run.mjs`: "hero yalnız Durum'da görünür" assert'i eklendi; yatay taşma
  ölçümü zaten vardı ve bu hatayı ilk kez yakaladı.

## [2.3.1] - 2026-10-26

v2.3.0'ın yayın sonrası incelemesinden çıkan düzeltmeler (sürüm notu: ilk 2.3.0
kurulumunu yaptıysan bunu da kur — ışık göstergesi yanlış ölçekteydi).

### Fixed
- **Işık göstergesi yanlış ölçekteydi:** kamera parlaklığı 0–255 aralığında gelirken
  0–1000 sanılıp 10'a bölünüyordu; nokta hep eğrinin en alt çeyreğinde kalıyordu.
- **Açılış hatası artık pencereyi düşürmüyor:** ilk çizim ve periyodik yenileme
  `try/catch` ile sarıldı; bir bölüm patlarsa hata olay akışına yazılır, uygulama açık kalır.
  (2.3.0'daki "api is not defined" çökmesinin sınıfı sistemik olarak kapatıldı.)
- **Hero eğrileri artık çiziliyor:** yalnız noktalar taşınıyordu, eğri çizgileri sabit
  kalıyordu; 24 saatlik eğriler ölçüme göre yeniden üretiliyor.
- **Hareket azaltma ayarı sonradan değişince** paralaks yeniden başlıyor (restart gerekmiyor).
- `#pf-name` yanlış türde (`HTMLButtonElement`) çağrılıyordu.

### Notes
- `qa/run.mjs`: **bayat `dist/` koruması** eklendi — `src/` daha yeniyse test
  başlamadan durur ve `npm.cmd run build` hatırlatır. 2.3.0'daki çökmenin QA'da
  görünmemesinin en olası nedeni eski `dist` ile test edilmesiydi.

## [2.3.0] - 2026-10-26

v2.3 turu — "premium 3B sahne". Arayüz bu kez **mekânsal dille** yeniden yazıldı;
önceki kart yığını ve sol ray tamamen kalktı. Bu tur da final değildir.

### Changed
- **Tek sahne, katmanlı derinlik:** sol dikey ray kaldırıldı; gezinme ekranın alt
  ortasında **yüzen cam dock**. Sahne gerçek 3B (`perspective: 1200px`); hero
  katmanları farklı Z düzlemlerinde (ışıma −80px, cam plaka −20px, içerik 0,
  yansıma +10px). Sayfalar derinlikten öne süzülerek açılır.
- **Premium palet:** sıcak obsidyen zemin (`#0a0908` → `#262019`), **şampanya**
  vurgu (`#d8b98a`) + bakır; hairline'lar altın tonunda. Mavi ağırlıklı koyu tema gitti.
- **Tipografi:** 64px/300 ağırlık dev parlaklık rakamı, sıkı harf aralığı, tüm
  sayılarda `tabular-nums` (değer oynarken genişlik zıplamaz).
- **Asimetrik yerleşim:** eşit kart ızgarası yerine geniş ana kolon + ince yan kolon.
- **Fare paralaksı:** hero katmanları imlece göre hafifçe döner (rAF + ~30 fps sınırı;
  `prefers-reduced-motion` açıksa kapalı).
- **Hero eğrisi gerçek veriye bağlandı:** ışık/parlaklık/sarılık noktaları sabit
  değerlerden kurtuldu; gün içi saate ve son ölçüme göre konumlanır.
- **Vurgu renkleri** yeni palete taşındı: Mavi · Yeşil · Gül · Şampanya (dördü de
  eksiksiz tanımlı; "Mavi" seçilince tema gerçekten değişiyor).

### Fixed
- **Uygulama açılışta çöküyordu:** monitör satırı yenilenirken tanımsız değişkene
  erişim (`api is not defined`) pencereyi düşürüyordu; QA bunu görmemişti.
- **Yüzen dock içeriği örtüyordu:** alttaki düğmeler/paneller tıklanamıyordu. Dock
  artık kendi alanında (fixed değil, akışta).
- **Toast'lar dock'ı kapatıyordu:** sağdaki iki sekmeye 4 saniye tıklanamıyordu.
- **Profil çubuğu ("Kaydet/Çoğalt/Sil") üstteki düğmeleri örtüyordu** → yapışkanlık
  kaldırıldı.
- Monitör satırında **aynı bilgi iki rozet** olarak yazılıyordu ("dahili" + "dahili
  panel") → tek rozet.
- Monitör hatası metni 52px'e sıkışıp kırpılıyordu → sütun düzeni düzeltildi.
- Geçmiş'e **`source=vcp/vcp`** gibi iç jargon sızıyordu → insan diline çevrildi.
- "normal / nötr" ışık değerleri Türkçeye çevrilmiyordu.
- İkincil metin kontrastı WCAG AA altındaydı (`--text-4`) → eşiğin üstüne çekildi.
- Aktif dock sekmesinde odak halkası görünmüyordu (aynı rengin üstüne aynı renk).
- Sekmelerde **ok tuşlarıyla gezinme** ve roving tabindex eklendi (WAI-ARIA tabs).

### Notes
- `qa/run.mjs`: senaryolar arası `localStorage` sızıntısı giderildi (önceki senaryonun
  3 profili `#pf-add`'i devre dışı bırakıyordu).

## [2.2.0] - 2026-10-26

v2.2 turu — "anlaşılır dil + geri bildirim + tatlı arayüz". Bu tur da final değildir.

### Added
- **Bilgi mimarisi sadeleşti:** 4 sekme yerine 3 sekme + 1 ayar alanı — `Durum`,
  `Profiller`, `Geçmiş`, `Ayarlar`; "Ritim" adı kalktı, içeriği Ayarlar'a taşındı.
- **Toast/geri bildirim sistemi** (`src/toast.ts`, kendi kendine mount): `toast.ok`,
  `toast.info`, `toast.err`, `toast.action` (Geri al), `toast.busy`; sağ-alt, yeni üstte,
  ekranda en fazla 2 bildirim, kuyruk; başarı 4 sn, hata 6 sn, aksiyonlu bildirim
  kendiliğinden kapanmaz; hover/focus'ta sayaç durur; `role="status"`/`role="alert"`,
  `aria-live` desteği, Esc ve × ile kapatma, otomatik kapanan bildirime focus taşınmaz.
- **Sessiz eylemlere geri bildirim:** profil kaydet/uygula/çoğalt/sil (+Geri al), lisans
  etkinleştir/kaldır, uygulama bağla/kaldır, "Windows açılışında başlat", kalibrasyon,
  log temizle (+Geri al), "otomatik"e alma, güncelleme kurulumu artık toast üretir.
- **Renk sıcaklığı Kelvin ile:** 2500–6500 K kaydırıcı (sol sıcak), 100 K adım, sürekli
  gradyan, büyük değer "4200 K" + altında ad ("Florasan"), hazır çipler
  (2500 Mum · 2700 Ampul · 3400 Halojen · 4200 Florasan · 5500 Gündüz),
  "6500 K'ye dön" ve Esc ile geri alma.
- **Hero'da zincir eğrisi:** ışık → parlaklık → sarılık ilişkisini gösteren ince, canlı
  güncellenen SVG eğri (tek "wow" noktası).
- **Kaydedilmemiş değişiklik göstergesi:** profil editöründe yapışkan "Kaydet /
  Kaydedilmedi" çubuğu.
- Disabled düğmelerde nedeni görünür; Pro kapısı uyarısı düğmeden erişilebilir.

### Changed
- **Dil sözlüğü uygulandı:** kip/mod/kaynak → "Çalışma biçimi"; sıcak ton/ton/renk →
  "Ekranı sarılaştırma"; şiddet → "Sarılık düzeyi"; kalibrasyon → "Öğrenilen tercih";
  dondurma/kilit → "Ayar yapılmıyor" (+ nedeni); tur → "Ölçüm"; WCAG/AAA/FAIL →
  "çok iyi / iyi / sınır / okunaksız"; wmi/ddc/donanımsal/yazılımsal →
  "dahili panel / harici" + "monitörün kendi ayarı / programla yapılıyor";
  Otostart → "Windows açılışında başlat".
- Tasarım dili: 3 kademeli zemin merdiveni, kartlarda 2 katmanlı yumuşak gölge ve ince
  üst ışık kenarı, yalnız sol rayda cam yüzey (`backdrop-filter`), hero'da ≤3°
  perspektif; 180 ms varsayılan hareket, `prefers-reduced-motion` desteği.
- Erişilebilirlik: `:focus-visible` her yerde görünür, `forced-colors: active` ve
  `prefers-contrast: more` desteği, sidebar'da roving tabindex + ok tuşları, sidebar
  etiketi her genişlikte görünür (ikon-only mod kalktı).
- Geçmiş sekmesi ham backend dökümü yerine insan dilinde zaman çizelgesi gösterir.
- HDR açıkken renk sıcaklığı kontrolü soluk ama yerinde kalır; altında tek satır neden
  ve "HDR ayarlarını aç" bağlantısı bulunur.

### Fixed
- `accent-picker` seçilen vurgu rengini artık kalıcı yazar (yeniden açılışta sıfırlanmaz).
- Okuma profili kapandığında tema ve animasyon geri gelir.
- `sleep-cap` ipucu metni kodun tersini yazıyordu → düzeltildi.
- `#break-text` artık güncelleniyor.
- `pf-add` sınırda nedensiz devre dışı kalmıyor, Pro uyarısı erişilebilir.
- `break-switch` sessiz değil, değişiklik bildiriliyor.
- Profil kartına tıklama "seç" ve "uygula" olarak ayrıldı (sürpriz uygulama yok).
- `editorDirty` artık çiziliyor → kaydedilmemiş değişiklik uyarısı görünüyor.
- Log temizleme `window.confirm` yerine toast + Geri al kullanıyor.
- `pause-btn` ve `day-off-btn` aynı `pauseUntil` alanını paylaşıp birbirini iptal ediyordu →
  ayrı durumlar.
- `autoLock` iki yönlü çalışıyor (uygulama kapanınca kilit açılır); "Film" tohum
  profilinde `autoLock` kapalı.
- Yanlış bilgi veren metinler düzeltildi: gece tavanı "bu tavanın altına inmez" →
  "gece bu değerin üstüne çıkmaz"; "canlı önizleme" yalnız etkisi olan kipte yazılıyor.
- İngilizce sızıntılar temizlendi ("bright/cool", "dark/dim", ham `wmi`/`ddc` rozetleri).
- Metin taşması/kırpma giderildi (hero'da çift etiket, uzun tema adı, boş form alanları).

### Removed
- "Ritim" sekmesi adı ve Bugün'deki profil çipleri (Profiller'de mevcut).
- Geçmiş'teki `lic-mini` (lisans durumu Ayarlar'da).
- Üç ayrı durum düğmesi → tek "Otomatik ayar" seçici (Açık · 1 saat · Bugün · Kilitli).
- Ham jargon rozetleri ve kullanıcıya gösterilen kısaltmalar (`VCP`, `DDC`, `WMI`,
  `rampa`, `invoke`).

## [2.1.0] - 2026-10-25

[karşılaştırma](https://github.com/TitanLion72/smart-screen/compare/v2.0.0...v2.1.0)

### Added
- **Tepside hızlı panel (flyout):** 340×420, çerçevesiz, her zaman üstte; parlaklık
  kaydırıcısı + ±10, dört hızlı eylem, Ayarlar bağlantısı; dışına tık veya ESC kapatır.
- **Pencere-arası olay köprüsü:** `ss:action` (measure / pause-1h / day-off / lock /
  open-main / brightness-set) ve `ss:state` (1 sn throttle); ana pencere tek doğru kaynak.
- **Sağ tık tray menüsü:** Ayarlar · 1 saat duraklat · Bugün kapat · Çıkış.
- **Otomatik güncelleme:** `tauri-plugin-updater` + `process`, `installMode: passive`,
  minisign imza doğrulaması; açılıştan 10 sn sonra ve günde bir kontrol; güncelleme
  bandı + "Ertele" (24 saat); onaysız yeniden başlatma yok.
- **`tools/release-manifest.mjs`:** `latest.json` + `.sha256` üretir.
- **HDR farkındalığı:** `GET_ADVANCED_COLOR_INFO` bit-1 ile tespit; HDR açıkken sıcak ton
  uygulanmaz; `unwarm_device` ısıtma öncesi orijinal rampaya döner (kalibrasyon ezilmez);
  monitör satırında HDR rozeti + neden satırı, HDR değişimi sonraki turda yakalanır.
- **Donanımsal renk sıcaklığı altyapısı (VCP 0x0C):** MCCS caps parser (0x0C / 0x0B /
  0x14-User), `K = 3000 + değer × artış`, 2500–6500 kelepçe, >250 K eşik, 10 dk hız
  sınırı, 3 hatada o monitörde kapatma; destek yoksa yazılımsal gamma'ya düşer.
- **Açık kaynak hazırlığı:** `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`,
  issue/PR şablonları, GitHub topics; 32 kaynak dosyaya SPDX başlığı
  (`tools/add-spdx.mjs`, `--check`).

### Changed
- Tray sol tık artık menüyü değil hızlı paneli açar.
- Lisans MIT → **GPL-3.0-or-later**; README'de GPLv3 §6(d) Corresponding Source açıklaması,
  Hakkında kartında sürüm + lisans + kaynak bağlantısı.
- Flyout parlaklık yazımı ana pencerenin durumunu da günceller.
- `CloseRequested` ve `Focused(false)` olayları pencere etiketine göre filtreleniyor;
  `window-state` flyout geometrisini kaydetmiyor.

### Fixed
- Tray toggle yarışı: açık panel kapanmıyordu → 300 ms autohide damgası + saf fonksiyon
  + 3 test.
- Güncelleme ertelemesi bandı 48 saat sonra dönüyordu → 24 saat.
- HDR sonradan açılınca sıcak ton takılı kalıyordu.
- `gamma.rs` hata kıyası HDR'de elenen cihazları saymıyordu.
- `kelvin_to_value` sabit üst sınır ve yanlış `last_write` değeri.
- Geçici DDC hatası kalıcı "desteklenmiyor" olarak işaretleniyordu.
- Flyout "Ayarlar" için eksik `core:window:allow-show` / `allow-set-focus` izinleri.
- Opener kapsamı yalnız `ms-settings` olduğu için GPL kaynak bağlantısı ölüydü.
- QA'da flyout taşma kontrolü ve kurulum yolu testi eksikti.

### Removed
- Ölü `flyout_show` komutu ve kullanılmayan `ColorTempInfo.kelvin` alanı.

### Security
- Güncelleme yükü yalnız proje özel anahtarıyla imzalanmışsa kabul edilir; `latest.json`
  ele geçirilse bile imzasız paket yükletilemez.
- Git geçmişinde `.pem`, `.key`, `.env` sızıntısı tam tarandı — bulunamadı; bağımlılık
  lisansları GPL ile uyumlu (MIT/Apache/BSD/ISC/Zlib/MPL-2.0).

## [2.0.0] - 2026-10-24

[karşılaştırma](https://github.com/TitanLion72/smart-screen/compare/v1.0.0...v2.0.0)

### Added
- **Arayüz sıfırdan:** sol ray + dört bölüm (Bugün / Ritim / Profiller / Geçmiş),
  119 id'lik DOM sözleşmesi (`index.html` başındaki `<!-- SÖZLEŞME -->` bloğu),
  serbest boyutlandırma (min 720×560).
- **"Şu an" hero kartı:** gerçek/hedef yüzde, mod rozeti, sonraki değişim saati,
  neden satırı; monitör satırları, zamanlı duraklatma (1 saat / Bugün kapat),
  24 saatlik ton şeridi.
- **Frontend bölünmesi:** `main.ts` 123 satır boot + `orchestr.ts` (durum ve tick, DOM'suz)
  + `panels.ts` (render); bağımlılık tek yönlü.
- **CI:** `.github/workflows/ci.yml` — fmt / clippy / test, `cargo-audit`, frontend build.
- `LICENSE` (MIT) ve README güncellemesi.

### Changed
- Tüm komutlar `async`; uzun işler `spawn_blocking` ile ana thread dışında.
- `ps.rs` 15 sn zaman aşımı; `monitor.rs` tek tarama (`snapshot()`) ve tanıtıcı sızıntısı
  kapatıldı.
- Lisans bellek önbelleği; `prefs`/`logger`/`theme` yazmaları `Mutex` + `.tmp-<pid>` ile
  atomik; `gamma.rs` `OPS` kilidi; crash log append + 64 KB rollover.
- Sessiz hata yutma bitti; `tick` yeniden giriş koruması ve `pendingCount` sıfırlaması.
- Pencere serbest boyutlandırılabilir oldu (`resizable: true`).

### Fixed
- `#risk-band` / `#risk-text` hiç render edilmiyordu → `renderRisk()` eklendi (FAIL temada
  bant + "Güvenli temaya dön").
- QA taşma assert'i etkisizdi → gerçek `scrollWidth` ölçümü.
- Dondurulan tur sayacı şişiyordu (bağlı profil notu öneki).
- `#warm-range` üst sınırı 100 iken durum 60'a kelepçeleniyordu → max 60.
- `#day-off-btn` etkin durumu `pausedNow()` ile hesaplanıyor.
- Ölü `if (!S.editorDirty)` koşulu ve soğuk açılışta anlamsız `pushUndo` kaydı.
- QA gece koruması assert'i artık `localStorage ss:sleepStart` ile kalıcılığı ölçüyor.
- Sil düğmesinde eksik `aria-label`; `renderAudit` gereksiz yeniden kurulum yapmıyor.
- CSP `connect-src`'e dev HMR (`localhost:1420`, `ws://localhost:1420`) eklendi.

### Security
- CSP dolduruldu, `withGlobalTauri` kapatıldı, capabilities daraltıldı
  (`opener:allow-open-url` + `ms-settings` kapsamı).

## [1.0.0] - 2026-10-20

[karşılaştırma](https://github.com/TitanLion72/smart-screen/compare/v0.10.0...v1.0.0)

### Added
- **Offline lisans (Ed25519):** `license.rs`; anahtar = `SS-` + Crockford Base32
  (u16 BE + `v1|email|tarih` + 64 B imza); `status` / `activate` / `deactivate`,
  atomik depo, gömülü Pro açık anahtarı.
- **Ayarlar'da Lisans kartı** (etkinleştirme, durum, kaldırma).
- **`tools/license-gen.mjs`:** satıcı anahtar üreteci.

### Changed
- **Pro kapıları:** harici monitöre yazma lisanssızken reddedilir; sınıflandırma
  kaybında fail-open (dahili panel yanlış engellenmez); okuma ve dahili panel serbest.
- Ücretsiz sürüm: 3 profil + uygulama bağlama kapalı; mevcut kullanıcının fazla
  kayıtları silinmez.
- Sürüm numarası 1.0.0'a çekildi — satışa hazır ilk sürüm.

### Security
- Özel anahtar repoya girmez (`.gitignore`: `*.pem`).
- E2E: gerçek özel anahtarla üretilen anahtar, Rust tarafındaki gömülü açık anahtarla
  doğrulandı.

## [0.10.0] - 2026-10-19

[karşılaştırma](https://github.com/TitanLion72/smart-screen/compare/v0.9.0...v0.10.0)

### Changed
- **Monitör-başına sıcak ton:** `gamma.rs` içinde `ORIGINAL: HashMap<device, Ramp>`,
  `CreateDCW` ile her ekran için ayrı yakalama/uygulama/geri yükleme; cihaz başına
  `.bin` dosyası ve eski tek dosyadan migrasyon. Komut imzaları değişmedi.
- Otomatik karar harici monitörlere de yazılıyor (deadband 3, tek hata logu,
  `monWriteChain` ile sıralı yazma).
- Hotplug: odakta ve dakikalık turda monitör listesi değişimi yakalanıyor.

## [0.9.0] - 2026-10-18

[karşılaştırma](https://github.com/TitanLion72/smart-screen/compare/v0.8.1...v0.9.0)

### Added
- **`monitor.rs` monitör katmanı:** `EnumDisplayMonitors` + `MONITORINFOEXW` ve
  `QueryDisplayConfig` ile dahili/harici ayrımı (eDP/LVDS/UDI_EMBEDDED dahili sayılır).
- Harici monitörlerde DDC/CI (`SetMonitorBrightness`), dahili panelde WMI; DDC hatası
  satır içinde gösterilir, sessiz düşüş yok; tek ekran + sınıflandırma kaybında WMI
  son şans.
- Üç yeni komut: `monitor_list`, `brightness_get_monitor`, `brightness_set_monitor`
  (eski komutlar değişmedi).
- Panelde **Monitörler** kutusu: seçim, kaydırıcı (change/debounce), −/+ düğmeleri,
  hata durumunda kilit; yazmalar serileştirildi.

## [0.8.1] - 2026-10-17

[karşılaştırma](https://github.com/TitanLion72/smart-screen/compare/v0.8.0...v0.8.1)

### Fixed
- `brightness_set` u8 hatası (float 82.5 → tam sayıya yuvarlanıyor).
- `loadNumber` 0 değeri korunuyor.

## [0.8.0] - 2026-10-17

[karşılaştırma](https://github.com/TitanLion72/smart-screen/compare/v0.7.0...v0.8.0)

### Changed
- Cilalama turu: Wave 1 (B1–B27 bulguları), Wave 2 (durum/async/erişilebilirlik),
  Wave 3 (dokümantasyon).
- Gerçek README ve `cargo clippy` temizliği.

[Unreleased]: https://github.com/TitanLion72/smart-screen/compare/v2.1.0...HEAD
