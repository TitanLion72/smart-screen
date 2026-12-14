// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   smart-screen — tanıtım sitesi v2 metinleri (site/v2/content.mjs)

   TEK KAYNAK, iki dil. `tools/site2-build.mjs` buradan iki HTML üretir.

   Kurallar:
   - Uydurma yok. Her sayı koddan: decide.rs (eğri/tavan), store.ts (3/6
     profil), monitor.rs (DDC), engine.ts (Kelvin), license.rs.
   - Pazarlama sıfatı yok; ölçülebilir ifade var.
   - Fiyat yok (Pro fiyatı belirlenmedi).
   - Cümle düzeninde mikro etiket; ALL-CAPS yok.
   - İngilizce çeviri değil, İngilizce yazılmış.
   ═══════════════════════════════════════════════════════════════════ */

const REPO = "https://github.com/TitanLion72/smart-screen";
const LATEST = `${REPO}/releases/latest`;
const RELEASES = `${REPO}/releases`;
const LICENSE = `${REPO}/blob/main/LICENSE`;
const CHANGELOG = `${REPO}/blob/main/CHANGELOG.md`;
const SIGNING = `${REPO}/blob/main/CODE-SIGNING.md`;

export const LANGS = Object.freeze(["tr", "en"]);

/** Girişteki `hero.webp` ayrı; `overview.webp` Durum sayfasının tamamı. */
export const SHOT_FILES = Object.freeze([
  "overview.webp",
  "monitors.webp",
  "warmth.webp",
  "contrast.webp",
  "profiles.webp",
  "themes.webp",
  "history.webp",
  "diagnostics.webp",
]);

const tr = {
  meta: {
    title: "smart-screen — ışığa göre ekran ayarı",
    description:
      "Windows için tepsi uygulaması. Ortam ışığını kamerayla ölçer, ekran parlaklığını ve sıcak tonu buna göre ayarlar. Oyun, video ve kilitli ekranda dokunmaz.",
    ogAlt: "smart-screen uygulamasının Durum ekranı",
  },

  nav: {
    how: "Sıcak ton",
    features: "Özellikler",
    faq: "Sorular",
    download: "İndir",
    langSwitch: "English",
  },

  hero: {
    title: "Ekranın ışığı odaya uysun.",
    lead: "smart-screen, Windows’ta ekran parlaklığını ve sıcak tonu ortam ışığına ve saate göre ayarlar. Kamera kullanılamazsa saatle devam eder.",
    ctaDownload: "Windows için indir",
    ctaSource: "Kaynak kodu",
    trust: [
      "Kamera görüntüsü diske yazılmaz",
      "Hesap açılmaz",
      "Telemetri yok",
      "GPL-3.0",
    ],
    screenNote: "Durum ekranı",
    screenAlt: "Parlaklık kadranı, uygulanan %51 ile hedef %54’ü ve son otomatik ayarı gösteriyor.",
  },

  stops: {
    title: "Sıcak ton gün içinde nasıl değişir?",
    lead: "Örnek eğri, varsayılan sıcak ton ayarıyla yalnız saati kullanır. Odanın ışığını veya monitörünün ayarını ölçmez.",
    timeLabel: "Örnek saat",
    warmthLabel: "Sıcak ton şiddeti",
    kelvinLabel: "Yaklaşık renk sıcaklığı",
    controlLabel: "Günün saatini seç",
    resetLabel: "Yerel saate dön",
    items: [
      {
        hour: "06:00",
        title: "Sabah",
        body: "Gün aydınlanırken sıcak ton şiddeti %39’a iner.",
      },
      {
        hour: "12:00",
        title: "Gündüz",
        body: "Saat eğrisinde ek sıcak ton yoktur: %0.",
      },
      {
        hour: "18:00",
        title: "Akşam",
        body: "Sıcak ton geri gelir; şiddet %27’ye ulaşır.",
      },
      {
        hour: "23:00",
        title: "Gece",
        body: "Varsayılan ayarla sıcak ton şiddeti %62’ye ulaşır.",
      },
    ],
  },

  gallery: {
    title: "Uygulamanın içinden",
    lead: "Ekran görüntülerini tam boy açmak için seç.",
    items: [
      {
        file: "overview.webp",
        caption: "Durum: kadran, otomatik ayarlar ve monitörler.",
        alt: "Durum sayfası, parlaklık kadranı ve monitör listesi",
      },
      {
        file: "monitors.webp",
        caption: "Dahili ve harici monitörler.",
        alt: "Monitör listesi, ekran başına parlaklık ve bağlantı durumu",
      },
      {
        file: "warmth.webp",
        caption: "Sıcak ton ve renk sıcaklığı ayarları.",
        alt: "Ekran ayarlarında sıcak ton ve Kelvin kontrolleri",
      },
      {
        file: "contrast.webp",
        caption: "OpenCode temalarının kontrast denetimi.",
        alt: "Kontrast denetiminde tema listesi, okunabilirlik oranları ve sonuçlar",
      },
      {
        file: "profiles.webp",
        caption: "Farklı işler için kayıtlı profiller.",
        alt: "Profiller sayfasında kayıtlı profiller ve düzenleme alanı",
      },
      {
        file: "themes.webp",
        caption: "OpenCode temaları ve renk önizlemeleri.",
        alt: "Ayarlar’da renk önizlemeleriyle OpenCode teması seçimi",
      },
      {
        file: "history.webp",
        caption: "Uygulama kararlarının geçmişi.",
        alt: "Geçmiş ekranında parlaklık grafiği ve zaman çizelgesi",
      },
      {
        file: "diagnostics.webp",
        caption: "Kamera ve monitörler için tanılama.",
        alt: "Tanılama kartı: kontrol satırları ve durum rozetleri",
      },
    ],
  },

  bounds: {
    title: "Neye dokunmaz",
    lead: "Kilit, duraklatma ve koruma kuralları otomatik ayarların önüne geçer.",
    touchTitle: "Otomasyon açıkken",
    untouchTitle: "Varsayılan olarak bekler",
    touch: [
      "Parlaklığı ışığa ve saate göre ayarlar.",
      "Sıcak tonu ayrı yönetir; kapattığında kalibrasyonu geri yükler.",
      "Hedef parlaklığı ve kararın nedenini Durum ekranında gösterir.",
    ],
    untouch: [
      "Oyun ön plandayken.",
      "Video oynatıcı ön plandayken.",
      "İzin listesi dışındaki bir uygulama tam ekrandayken.",
      "PDF okuyucu ön plandayken.",
      "Ekran kilitliyken veya otomasyona ara verdiğinde.",
    ],
  },

  features: {
    title: "Ekranını nasıl yönetir?",
    lead: "Windows tepsisinden otomasyonu yönet, profillere geç veya parlaklığı elle değiştir.",
    items: [
      {
        name: "Işığı kamerayla okur",
        body: "Ortalama ışık ve tonu cihazda hesaplar. Taze kamera ölçümü yoksa saati kullanır.",
      },
      {
        name: "Parlaklık tavanı",
        body: "Gece için bir üst sınır seç. Uygulama ekranı bu sınırın üzerine çıkarmadan ayarlar.",
      },
      {
        name: "Hızlı erişim",
        body: "Sistem tepsisinden yeniden ölç, otomasyona ara ver veya parlaklığı değiştir.",
      },
      {
        name: "Sıcak ton",
        body: "Renkleri saate ve ışığa göre ısıt, sabit bir sıcak ton seç veya özelliği kapat.",
      },
      {
        name: "OpenCode ve Windows temaları",
        body: "OpenCode temasını ve Windows’un açık veya koyu modunu değiştirebilir. Kontrast denetimi, okunabilirliği düşük çıkan OpenCode temalarını otomatik seçimin dışında tutabilir.",
      },
      {
        name: "Profiller",
        body: "Parlaklık ve çalışma biçimini kaydet. Ücretsizde üç profil var; Pro’da altı profil ve uygulamaya bağlama açılır.",
      },
      {
        name: "Harici monitörler",
        body: "Monitörleri ücretsiz listele ve oku. Uyumlu harici monitörleri DDC/CI üzerinden ayarlamak için Pro gerekir.",
      },
      {
        name: "20-20-20 molası",
        body: "Gözlerini dinlendirmek için hatırlatma al. Ekran kilitliyken veya bilgisayar boştayken uyarı çıkmaz.",
      },
    ],
  },

  facts: {
    title: "Kurulum ve gizlilik",
    rows: [
      { k: "Kurulum", v: "GitHub sürüm sayfasındaki smart-screen_…_x64-setup.exe dosyasını seç." },
      {
        k: "İmza",
        v: "Kurulum dosyası Authenticode imzalı olmadığı için Windows bilinmeyen yayıncı uyarısı gösterebilir.",
      },
      { k: "Bütünlük", v: "Her sürümde .sha256 var; Get-FileHash ile doğrulanır." },
      { k: "Güncelleme", v: "Uygulama içi. Paket minisign ile imzalı ve indirmede doğrulanır." },
      { k: "Gizlilik", v: "Kamera görüntüsü yazılmaz, ağa gitmez. Telemetri ve hesap yok." },
      { k: "Kaldırma", v: "Windows Ayarları’ndan kaldırabilirsin. Sıcak tonu kapatarak ekran kalibrasyonunu geri yükleyebilirsin." },
    ],
  },

  plans: {
    title: "Ücretsiz ve Pro",
    lead: "Dahili ekran otomasyonu ücretsiz. Pro ile daha fazla profil ve uyumlu harici monitör denetimi açılır.",
    freeTitle: "Ücretsiz",
    proTitle: "Pro",
    free: [
      "Işığa ve saate göre parlaklık",
      "Otomatik sıcak ton ve gece tavanı",
      "OpenCode teması ve Windows sistem teması",
      "Üç profil",
      "Kontrast kapısı",
      "20-20-20 hatırlatması",
    ],
    pro: [
      "Altı profil",
      "Harici monitör parlaklığı (DDC/CI)",
      "Uyumlu harici monitörlerde renk sıcaklığı (DDC/CI)",
      "Uygulamaya bağlı profil ve uygulama başına tema",
    ],
    note: "Pro lisans anahtarı uygulama içinde, çevrimdışı doğrulanır.",
  },

  faq: {
    title: "Sorular",
    items: [
      {
        q: "Kamera ne görüyor, nereye gidiyor?",
        a: "Görüntüden yalnız ortalama parlaklık ve renk tonu hesaplanır. Kamera görüntüsü diske yazılmaz veya ağa gönderilmez.",
      },
      {
        q: "Kamera ne sıklıkla açılır?",
        a: "Arka planda normalde beş dakikada bir. Pil %30, %20 ve %10’un altına düşünce aralık sırasıyla 10, 20 ve 30 dakikaya çıkar. Elle yeniden ölçersen taze kare ister.",
      },
      {
        q: "HDR açıkken parlaklık neden çalışmıyor?",
        a: "Bazı monitörler HDR açıkken DDC/CI parlaklık komutunu kabul etmez. Monitör satırını ve sistem tanılamasını kontrol edebilirsin.",
      },
      {
        q: "Harici monitörüm listede ama parlaklığı değişmiyor. Neden?",
        a: "DDC/CI monitörün kendi menüsünden kapalı olabilir ya da kabloda taşınmıyor olabilir. Ücretsiz sürümde yazma kapalıdır; okuma ve listeleme açıktır.",
      },
      {
        q: "Oyun oynarken ekranı değiştirir mi?",
        a: "Varsayılan olarak oyun, video ve PDF öndeyken otomatik ayar bekler. Oyun ve video için parlaklık artırmayı ayrıca açabilirsin; kilit ve duraklatma kuralları yine geçerlidir.",
      },
      {
        q: "Nasıl kaldırırım?",
        a: "Windows Ayarları’nda Yüklü uygulamalar bölümünden kaldırabilirsin. Önce sıcak tonu kapatarak ekran kalibrasyonunu geri yükleyebilirsin.",
      },
      {
        q: "Uygulama İngilizce mi?",
        a: "Şu an yalnız Türkçe. Bu site iki dilli; uygulama arayüzü Türkçe.",
      },
    ],
  },

  closing: {
    title: "smart-screen’i indir",
    lead: "GitHub sürüm sayfasından Windows x64 kurulum dosyasını al. Arayüz Türkçe.",
    cta: "Windows için indir",
    secondary: "Tüm sürümler",
  },

  footer: {
    tagline: "Ortam ışığına göre ekran parlaklığı ve sıcak ton.",
    license: "GPL-3.0-or-later, © 2026 TitanLion72",
    links: [
      { label: "GitHub", href: REPO },
      { label: "Sürümler", href: RELEASES },
      { label: "Değişiklik günlüğü", href: CHANGELOG },
      { label: "Lisans", href: LICENSE },
      { label: "Kod imzalama", href: SIGNING },
    ],
  },
};

const en = {
  meta: {
    title: "smart-screen — a display that follows the light",
    description:
      "A Windows tray app. It measures ambient light with the camera and adjusts screen brightness and warmth. It leaves games, video and the lock screen alone.",
    ogAlt: "The status screen in the smart-screen app",
  },

  nav: {
    how: "Warmth",
    features: "Features",
    faq: "FAQ",
    download: "Download",
    langSwitch: "Türkçe",
  },

  hero: {
    title: "A screen that follows the light.",
    lead: "smart-screen adjusts your Windows display’s brightness and warmth to the light in the room and the time of day. If the camera is unavailable, it uses the clock.",
    ctaDownload: "Download for Windows",
    ctaSource: "Source code",
    trust: [
      "Camera frames are never written to disk",
      "No account",
      "No telemetry",
      "GPL-3.0",
    ],
    screenNote: "Status screen",
    screenAlt: "The brightness dial shows 51% applied, a 54% target and the latest automatic adjustment.",
  },

  stops: {
    title: "How warmth changes through the day",
    lead: "This example uses the clock and the default warmth setting. It doesn’t measure your room or read your display.",
    timeLabel: "Example time",
    warmthLabel: "Warmth strength",
    kelvinLabel: "Approx. color temperature",
    controlLabel: "Choose a time of day",
    resetLabel: "Use local time",
    items: [
      {
        hour: "06:00",
        title: "Morning",
        body: "Warmth eases down to 39% as the day begins.",
      },
      {
        hour: "12:00",
        title: "Daylight",
        body: "At midday, the clock-based curve adds no warmth: 0%.",
      },
      {
        hour: "18:00",
        title: "Evening",
        body: "Warmth returns and reaches 27%.",
      },
      {
        hour: "23:00",
        title: "Night",
        body: "With the default setting, warmth reaches 62%.",
      },
    ],
  },

  gallery: {
    title: "Inside the app",
    lead: "Select any screenshot to open it at full size.",
    items: [
      {
        file: "overview.webp",
        caption: "Status: dial, automatic settings and monitors.",
        alt: "Status page with the brightness dial and monitor list",
      },
      {
        file: "monitors.webp",
        caption: "Built-in and external monitors.",
        alt: "Monitor list showing per-display brightness and connection status",
      },
      {
        file: "warmth.webp",
        caption: "Warmth and color temperature settings.",
        alt: "Display settings with warmth and Kelvin controls",
      },
      {
        file: "contrast.webp",
        caption: "Contrast check for OpenCode themes.",
        alt: "Contrast check listing themes, readability ratios and results",
      },
      {
        file: "profiles.webp",
        caption: "Saved profiles for different tasks.",
        alt: "Profiles page with saved profiles and the editing area",
      },
      {
        file: "themes.webp",
        caption: "OpenCode themes with color previews.",
        alt: "OpenCode theme selection with color previews in Settings",
      },
      {
        file: "history.webp",
        caption: "A history of the app’s decisions.",
        alt: "History screen showing a brightness chart and activity timeline",
      },
      {
        file: "diagnostics.webp",
        caption: "Camera and monitor diagnostics.",
        alt: "Diagnostics card: check rows with status badges",
      },
    ],
  },

  bounds: {
    title: "What it leaves alone",
    lead: "Lock, pause and protection rules take priority over automatic settings.",
    touchTitle: "When automation is on",
    untouchTitle: "When it waits by default",
    touch: [
      "Adjusts brightness to the light and time of day.",
      "Controls warmth separately and restores calibration when you turn warmth off.",
      "Shows the brightness target and the reason for it on the status screen.",
    ],
    untouch: [
      "A game is in the foreground.",
      "A video player is in the foreground.",
      "A full-screen app isn’t on the allowlist.",
      "A PDF reader is in the foreground.",
      "The screen is locked or you’ve paused automation.",
    ],
  },

  features: {
    title: "How it manages your display",
    lead: "Manage automation, switch profiles or adjust brightness from the Windows system tray.",
    items: [
      {
        name: "Reads the light with the camera",
        body: "It calculates average light and tone on your device and uses the clock when no fresh camera reading is available.",
      },
      {
        name: "Night brightness limit",
        body: "Set an upper limit for brightness at night, and the app adjusts the screen without going above it.",
      },
      {
        name: "Quick controls",
        body: "Take a fresh reading, pause automation or change brightness from the system tray.",
      },
      {
        name: "Warmth",
        body: "Let warmth follow the light and time, choose a fixed level or turn it off.",
      },
      {
        name: "OpenCode and Windows themes",
        body: "Switch OpenCode themes and Windows light or dark mode. The contrast check can keep low-contrast OpenCode themes out of automatic selection.",
      },
      {
        name: "Profiles",
        body: "Save brightness and automation settings. Free includes three profiles; Pro gives you six and lets you link them to apps.",
      },
      {
        name: "External monitors",
        body: "List monitors and read their settings for free. Adjusting a compatible external monitor over DDC/CI requires Pro.",
      },
      {
        name: "20-20-20 breaks",
        body: "Get a reminder to look away from the screen. Reminders wait while the computer is idle or locked.",
      },
    ],
  },

  facts: {
    title: "Installation and privacy",
    rows: [
      { k: "Installer", v: "Pick the smart-screen_…_x64-setup.exe file on the GitHub release page." },
      {
        k: "Signature",
        v: "The installer has no Authenticode signature, so Windows may show an unknown publisher warning.",
      },
      { k: "Integrity", v: "Every release ships a .sha256 file; verify with Get-FileHash." },
      { k: "Updates", v: "In-app. The package is signed with minisign and verified on download." },
      { k: "Privacy", v: "Camera frames are not written and not uploaded. No telemetry, no account." },
      { k: "Uninstall", v: "Uninstall from Windows Settings. You can restore display calibration by turning warmth off first." },
    ],
  },

  plans: {
    title: "Free and Pro",
    lead: "Automation on the built-in display is free. Pro adds more profiles and control of compatible external monitors.",
    freeTitle: "Free",
    proTitle: "Pro",
    free: [
      "Brightness from light and time",
      "Automatic warmth and night ceiling",
      "OpenCode theme and Windows system theme",
      "Three profiles",
      "Contrast gate",
      "20-20-20 reminder",
    ],
    pro: [
      "Six profiles",
      "External monitor brightness over DDC/CI",
      "Color temperature on compatible external monitors (DDC/CI)",
      "Apps bound to profiles and per-app themes",
    ],
    note: "The app verifies a Pro license key offline.",
  },

  faq: {
    title: "Questions",
    items: [
      {
        q: "What does the camera see, and where does it go?",
        a: "The app extracts average brightness and color tone from the image. It doesn’t save camera frames or send them over the network.",
      },
      {
        q: "How often does the camera open?",
        a: "Normally every five minutes in the background. Below 30%, 20% and 10% battery, that interval grows to 10, 20 and 30 minutes respectively. A manual measurement requests a fresh frame.",
      },
      {
        q: "Why does brightness not work with HDR on?",
        a: "Some monitors reject DDC/CI brightness commands while HDR is on. Check the monitor row and the diagnostics panel for details.",
      },
      {
        q: "My external monitor is listed but does not change.",
        a: "DDC/CI may be off in the monitor's own menu, or the cable may not carry it. In the free build writing is locked; reading and listing still work.",
      },
      {
        q: "Does it change the screen while I play?",
        a: "By default, automation waits when a game, video player or PDF reader is in front. You can opt in to a brightness boost for games and video; lock and pause rules still apply.",
      },
      {
        q: "How do I uninstall it?",
        a: "Open Installed apps in Windows Settings to uninstall. Turn warmth off first if you want to restore display calibration.",
      },
      {
        q: "Is the app in English?",
        a: "The app interface is currently Turkish only. This site is bilingual.",
      },
    ],
  },

  closing: {
    title: "Get smart-screen",
    lead: "Find the Windows x64 installer on the GitHub release page. The app interface is in Turkish.",
    cta: "Download for Windows",
    secondary: "All releases",
  },

  footer: {
    tagline: "Screen brightness and warmth that follow the light in the room.",
    license: "GPL-3.0-or-later, © 2026 TitanLion72",
    links: [
      { label: "GitHub", href: REPO },
      { label: "Releases", href: RELEASES },
      { label: "Changelog", href: CHANGELOG },
      { label: "License", href: LICENSE },
      { label: "Code signing", href: SIGNING },
    ],
  },
};

export const CONTENT = Object.freeze({ tr, en });
export const DOWNLOAD_URL = LATEST;
export const REPO_URL = REPO;
