import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

/**
 * App languages.
 * `ar` = Tunisian Arabic (default), `fr`, `en`.
 * RTL is on for `ar` only. The choice is kept in localStorage.
 */
export type Lang = "ar" | "fr" | "en";

export const LANGS: Array<{ code: Lang; label: string; short: string }> = [
  { code: "ar", label: "العربية (تونس)", short: "تونسي" },
  { code: "fr", label: "Français", short: "FR" },
  { code: "en", label: "English", short: "EN" },
];

export const DEFAULT_LANG: Lang = "ar";
const LANG_KEY = "nexus_lang";

export function isRTL(lang: Lang): boolean {
  return lang === "ar";
}

export function storedLang(): Lang {
  try {
    const raw = localStorage.getItem(LANG_KEY);
    if (raw === "ar" || raw === "fr" || raw === "en") return raw;
  } catch {
    // storage may be blocked
  }
  return DEFAULT_LANG;
}

export function applyLang(lang: Lang): void {
  document.documentElement.lang = lang === "ar" ? "ar-TN" : lang;
  document.documentElement.dir = isRTL(lang) ? "rtl" : "ltr";
  document.title =
    lang === "ar"
      ? "NEXUS CONVERTER — تحويل الوسائط"
      : lang === "en"
        ? "NEXUS CONVERTER — Media conversion"
        : "NEXUS CONVERTER — Conversion de médias";
}

interface LangContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const LangContext = createContext<LangContextValue | null>(null);

function fill(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_m, name: string) =>
    vars[name] !== undefined ? String(vars[name]) : `{${name}}`
  );
}

export function translate(
  lang: Lang,
  key: string,
  vars?: Record<string, string | number>
): string {
  const dict = DICTS[lang] ?? DICTS.ar;
  const template = dict[key] ?? DICTS.en[key] ?? DICTS.fr[key] ?? key;
  return fill(template, vars);
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => storedLang());

  useEffect(() => {
    applyLang(lang);
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // best effort
    }
  }, [lang]);

  const value: LangContextValue = {
    lang,
    setLang: setLangState,
    t: (key, vars) => translate(lang, key, vars),
  };

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): LangContextValue {
  const ctx = useContext(LangContext);
  if (!ctx) {
    return {
      lang: DEFAULT_LANG,
      setLang: () => {},
      t: (key, vars) => translate(DEFAULT_LANG, key, vars),
    };
  }
  return ctx;
}

export function useT(): LangContextValue["t"] {
  return useLang().t;
}

/* ─── Dictionaries ────────────────────────────────────────────────────────── */

const fr: Record<string, string> = {
  "app.tagline": "Conversion de médias",
  "app.logout": "DÉCONNEXION",
  "app.loginRegister": "CONNEXION / INSCRIPTION",
  "app.footerPowered": "Propulsé par yt-dlp & FFmpeg",
  "app.footerNew": "Nouvelle conversion",
  "header.new": "Nouveau",
  "header.newButton": "NOUVEAU",
  "header.systemOk": "SYSTÈME OK",
  "header.degraded": "DÉGRADÉ",
  "header.online": "EN LIGNE",
  "header.installed": "✓ Installé",
  "header.missing": "✗ Manquant",
  "header.menu": "Menu",
  "quality.label": "Qualité",
  "quality.best": "BEST",
  "progress.done": "Terminé",
  "progress.error": "Erreur",
  "progress.converting": "Conversion",
  "progress.processing": "EN COURS",
  "progress.speed": "Vitesse: {speed}",
  "progress.failedTry": "La conversion a échoué. Veuillez réessayer.",
  "home.done": "CONVERSION TERMINÉE",
  "home.failed": "CONVERSION ÉCHOUÉE",
  "home.running": "CONVERSION EN COURS",
  "home.doneFile": "Conversion terminée — {file}",
  "home.fileReady": "fichier prêt",
  "home.playFile": "LIRE LE FICHIER",
  "home.download": "TÉLÉCHARGER",
  "home.retry": "RÉESSAYER",
  "home.failedGeneric": "La conversion a échoué",
  "home.title1": "CONVERTISSEUR",
  "home.title2": "MÉDIA",
  "home.hero": "Téléchargez et convertissez vos médias depuis n’importe quel site web en un clic",
  "home.heroNote": "Collez une page de site connu, une page web ordinaire qui contient une vidéo ou un audio, ou le lien direct vers un fichier. Les sites qui demandent une connexion (compte requis) ne peuvent pas être lus sans identifiants.",
  "home.directMedia": "Lien direct .mp4/.mp3/.m3u8",
  "home.embeddedPage": "Page avec vidéo intégrée",
  "home.ctrlEnter": "pour lancer",
  "home.tabUrl": "LIEN URL",
  "home.tabUpload": "UPLOAD FICHIER",
  "home.dropHere": "Déposez votre fichier ici",
  "home.urlLabel": "URL du média",
  "home.urlPlaceholder": "Collez n’importe quel lien : page vidéo, fichier .mp4/.mp3/.m3u8…",
  "home.analysing": "ANALYSE",
  "home.analyse": "ANALYSER",
  "home.duration": "Durée: {time}",
  "home.noMedia": "Aucun média détecté sur cette page. Essayez le lien direct du fichier.",
  "home.format": "Format",
  "home.convertingButton": "CONVERSION EN COURS...",
  "home.convertButton": "LANCER LA CONVERSION",
  "home.dragDrop": "Glissez-déposez un fichier ici",
  "home.orClick": "ou cliquez pour parcourir — Vidéo / Audio",
  "home.failStart": "Échec du démarrage de la conversion",
  "home.failUpload": "Échec de l'upload",
  "feat.allSitesTitle": "Tous les sites",
  "feat.allSitesDesc": "1000+ sites connus, pages web ordinaires et liens directs",
  "feat.realtimeTitle": "Temps réel",
  "feat.realtimeDesc": "Progression en direct via SSE",
  "feat.cleanTitle": "Auto-nettoyage",
  "feat.cleanDesc": "Fichiers temporaires supprimés automatiquement",
  "auth.login": "CONNEXION",
  "auth.register": "INSCRIPTION",
  "auth.loginHint": "Connectez-vous pour convertir vos médias.",
  "auth.registerHint": "Créez un compte gratuit. 5 conversions par jour.",
  "auth.email": "Email",
  "auth.password": "Mot de passe",
  "auth.passwordHint": "6 caractères minimum",
  "auth.wait": "PATIENTEZ...",
  "auth.signIn": "SE CONNECTER",
  "auth.createAccount": "CRÉER LE COMPTE",
  "auth.continueGuest": "Continuer sans compte",
  "auth.unknownError": "Erreur inconnue",
  "banner.title": "YouTube donne moins de formats",
  "banner.note": "Ces outils manquent ou sont anciens sur ce serveur.",
  "banner.label": "État des outils YouTube",
  "banner.updating": "MISE À JOUR EN COURS...",
  "banner.update": "METTRE À JOUR LES OUTILS",
  "banner.doneFailed": "Mise à jour terminée avec {count} échec(s)",
  "banner.doneOk": "Outils mis à jour",
  "banner.failed": "La mise à jour a échoué",
  "player.audioFile": "Fichier audio",
  "player.playing": "Lecture en cours...",
  "player.ready": "Prêt",
  "player.pause": "Pause",
  "player.play": "Lecture",
  "player.loading": "Chargement...",
  "player.loadError": "Impossible de charger le média. Le fichier est peut-être corrompu ou dans un format non supporté.",
  "player.fullscreen": "Plein écran",
  "player.download": "TÉLÉCHARGER",
  "errorBoundary.title": "ERREUR CRITIQUE",
  "errorBoundary.note": "Une erreur inattendue a provoqué le crash de l’application.",
  "errorBoundary.details": "Détails",
  "errorBoundary.unknown": "Erreur inconnue",
  "errorBoundary.retry": "RÉESSAYER",
  "errorBoundary.reload": "RECHARGER LA PAGE",
  "apiError.labelUnavailable": "Serveur API indisponible",
  "apiError.labelRefused": "Connexion refusée par le serveur",
  "apiError.labelTimeout": "Délai d'attente dépassé",
  "apiError.labelNotFound": "Serveur introuvable",
  "apiError.labelGeneric": "Erreur de connexion",
  "apiError.hintPort": "Vérifiez que le serveur API est démarré sur le bon port.",
  "apiError.hintRefused": "Le serveur API refuse les connexions. Redémarrez-le avec ./start.sh",
  "apiError.hintTimeout": "Le serveur met trop de temps à répondre. Vérifiez votre connexion.",
  "apiError.hintAddress": "L'adresse du serveur est incorrecte.",
  "apiError.hintRetry": "Redémarrez l'application et réessayez.",
  "apiError.close": "Fermer",
  "apiError.retry": "RÉESSAYER",
  "apiError.details": "Détails techniques",
};

const en: Record<string, string> = {
  "app.tagline": "Media conversion",
  "app.logout": "LOG OUT",
  "app.loginRegister": "LOG IN / SIGN UP",
  "app.footerPowered": "Powered by yt-dlp & FFmpeg",
  "app.footerNew": "New conversion",
  "header.new": "New",
  "header.newButton": "NEW",
  "header.systemOk": "SYSTEM OK",
  "header.degraded": "DEGRADED",
  "header.online": "ONLINE",
  "header.installed": "✓ Installed",
  "header.missing": "✗ Missing",
  "header.menu": "Menu",
  "quality.label": "Quality",
  "quality.best": "BEST",
  "progress.done": "Done",
  "progress.error": "Error",
  "progress.converting": "Conversion",
  "progress.processing": "PROCESSING",
  "progress.speed": "Speed: {speed}",
  "progress.failedTry": "The conversion failed. Please try again.",
  "home.done": "CONVERSION COMPLETE",
  "home.failed": "CONVERSION FAILED",
  "home.running": "CONVERSION IN PROGRESS",
  "home.doneFile": "Conversion complete — {file}",
  "home.fileReady": "file ready",
  "home.playFile": "PLAY FILE",
  "home.download": "DOWNLOAD",
  "home.retry": "RETRY",
  "home.failedGeneric": "The conversion failed",
  "home.title1": "MEDIA",
  "home.title2": "CONVERTER",
  "home.hero": "Download and convert your media from any website in one click",
  "home.heroNote": "Paste a known site page, an ordinary web page with a video or audio, or a direct file link. Sites that require a login cannot be read without credentials.",
  "home.directMedia": "Direct link .mp4/.mp3/.m3u8",
  "home.embeddedPage": "Page with embedded video",
  "home.ctrlEnter": "to start",
  "home.tabUrl": "URL LINK",
  "home.tabUpload": "FILE UPLOAD",
  "home.dropHere": "Drop your file here",
  "home.urlLabel": "Media URL",
  "home.urlPlaceholder": "Paste any link: video page, .mp4/.mp3/.m3u8 file…",
  "home.analysing": "ANALYSING",
  "home.analyse": "ANALYSE",
  "home.duration": "Duration: {time}",
  "home.noMedia": "No media found on this page. Try the direct file link.",
  "home.format": "Format",
  "home.convertingButton": "CONVERTING...",
  "home.convertButton": "START CONVERSION",
  "home.dragDrop": "Drag & drop a file here",
  "home.orClick": "or click to browse — Video / Audio",
  "home.failStart": "Could not start the conversion",
  "home.failUpload": "Upload failed",
  "feat.allSitesTitle": "Every site",
  "feat.allSitesDesc": "1000+ known sites, ordinary web pages and direct links",
  "feat.realtimeTitle": "Real time",
  "feat.realtimeDesc": "Live progress via SSE",
  "feat.cleanTitle": "Auto-cleanup",
  "feat.cleanDesc": "Temporary files removed automatically",
  "auth.login": "LOG IN",
  "auth.register": "SIGN UP",
  "auth.loginHint": "Log in to convert your media.",
  "auth.registerHint": "Create a free account. 5 conversions per day.",
  "auth.email": "Email",
  "auth.password": "Password",
  "auth.passwordHint": "6 characters minimum",
  "auth.wait": "PLEASE WAIT...",
  "auth.signIn": "LOG IN",
  "auth.createAccount": "CREATE ACCOUNT",
  "auth.continueGuest": "Continue without an account",
  "auth.unknownError": "Unknown error",
  "banner.title": "YouTube gives fewer formats",
  "banner.note": "These tools are missing or old on this server.",
  "banner.label": "YouTube tools status",
  "banner.updating": "UPDATING...",
  "banner.update": "UPDATE TOOLS",
  "banner.doneFailed": "Update finished with {count} failure(s)",
  "banner.doneOk": "Tools updated",
  "banner.failed": "The update failed",
  "player.audioFile": "Audio file",
  "player.playing": "Playing...",
  "player.ready": "Ready",
  "player.pause": "Pause",
  "player.play": "Play",
  "player.loading": "Loading...",
  "player.loadError": "Cannot load the media. The file may be corrupted or in an unsupported format.",
  "player.fullscreen": "Fullscreen",
  "player.download": "DOWNLOAD",
  "errorBoundary.title": "CRITICAL ERROR",
  "errorBoundary.note": "An unexpected error crashed the app.",
  "errorBoundary.details": "Details",
  "errorBoundary.unknown": "Unknown error",
  "errorBoundary.retry": "RETRY",
  "errorBoundary.reload": "RELOAD PAGE",
  "apiError.labelUnavailable": "API server unavailable",
  "apiError.labelRefused": "Connection refused by the server",
  "apiError.labelTimeout": "Request timed out",
  "apiError.labelNotFound": "Server not found",
  "apiError.labelGeneric": "Connection error",
  "apiError.hintPort": "Check that the API server runs on the right port.",
  "apiError.hintRefused": "The API server refuses connections. Restart it with ./start.sh",
  "apiError.hintTimeout": "The server takes too long to answer. Check your connection.",
  "apiError.hintAddress": "The server address is wrong.",
  "apiError.hintRetry": "Restart the app and try again.",
  "apiError.close": "Close",
  "apiError.retry": "RETRY",
  "apiError.details": "Technical details",
};

/** Tunisian Arabic (Derja), written in Arabic script. */
const ar: Record<string, string> = {
  "app.tagline": "تحويل الوسائط",
  "app.logout": "خروج",
  "app.loginRegister": "دخول / تسجيل",
  "app.footerPowered": "يخدم بـ yt-dlp و FFmpeg",
  "app.footerNew": "تحويل جديد",
  "header.new": "جديد",
  "header.newButton": "جديد",
  "header.systemOk": "النظام لباس",
  "header.degraded": "النظام ناقص",
  "header.online": "متصل",
  "header.installed": "✓ موجود",
  "header.missing": "✗ ناقص",
  "header.menu": "القائمة",
  "quality.label": "الجودة",
  "quality.best": "الأحسن",
  "progress.done": "كمل",
  "progress.error": "غلطة",
  "progress.converting": "التحويل",
  "progress.processing": "قاعد يحوّل",
  "progress.speed": "السرعة: {speed}",
  "progress.failedTry": "التحويل فشل. عاود المحاولة.",
  "home.done": "كمل التحويل",
  "home.failed": "التحويل فشل",
  "home.running": "التحويل قاعد يمشي",
  "home.doneFile": "كمل التحويل — {file}",
  "home.fileReady": "الملف واجد",
  "home.playFile": "شغّل الملف",
  "home.download": "نزّل",
  "home.retry": "عاود المحاولة",
  "home.failedGeneric": "التحويل فشل",
  "home.title1": "محوّل",
  "home.title2": "الوسائط",
  "home.hero": "نزّل وحوّل الوسائط متاعك من أي موقع في كبسة وحدة",
  "home.heroNote": "حطّ صفحة من موقع معروف، ولا صفحة عادية فيها فيديو ولا صوت، ولا رابط مباشر لملف. المواقع اللي تطلب دخول بالحساب ما تنجمش تتقرى بلا معرفات.",
  "home.directMedia": "رابط مباشر .mp4/.mp3/.m3u8",
  "home.embeddedPage": "صفحة فيها فيديو مضمّن",
  "home.ctrlEnter": "باش تبدأ",
  "home.tabUrl": "رابط URL",
  "home.tabUpload": "رفع ملف",
  "home.dropHere": "فلّت الملف متاعك هنا",
  "home.urlLabel": "رابط الوسائط",
  "home.urlPlaceholder": "الصق أي رابط: صفحة فيديو، ملف .mp4/.mp3/.m3u8…",
  "home.analysing": "قاعد يحلّل",
  "home.analyse": "حلّل",
  "home.duration": "المدة: {time}",
  "home.noMedia": "ما لقينا حتى وسائط في الصفحة هذي. جرّب الرابط المباشر للملف.",
  "home.format": "الصيغة",
  "home.convertingButton": "التحويل قاعد يمشي...",
  "home.convertButton": "ابدأ التحويل",
  "home.dragDrop": "اسحب وفلّت ملف هنا",
  "home.orClick": "ولا انقر باش تختار — فيديو / صوت",
  "home.failStart": "ما نجمش يبدأ التحويل",
  "home.failUpload": "الرفع فشل",
  "feat.allSitesTitle": "كل المواقع",
  "feat.allSitesDesc": "أكثر من 1000 موقع معروف، صفحات عادية وروابط مباشرة",
  "feat.realtimeTitle": "في الوقت الحقيقي",
  "feat.realtimeDesc": "التقدّم يتحدّث مباشرة",
  "feat.cleanTitle": "تنظيف أوتوماتيكي",
  "feat.cleanDesc": "الملفات المؤقتة تتحذف وحدها",
  "auth.login": "دخول",
  "auth.register": "تسجيل",
  "auth.loginHint": "ادخل باش تحوّل الوسائط متاعك.",
  "auth.registerHint": "اعمل حساب مجاني. 5 تحويلات في النهار.",
  "auth.email": "البريد الإلكتروني",
  "auth.password": "كلمة السر",
  "auth.passwordHint": "6 أحرف على الأقل",
  "auth.wait": "استنى شوية...",
  "auth.signIn": "ادخل",
  "auth.createAccount": "اعمل الحساب",
  "auth.continueGuest": "كمّل بلا حساب",
  "auth.unknownError": "غلطة ما نعرفوهاش",
  "banner.title": "يوتيوب يعطي صيغ أقل",
  "banner.note": "الأدوات هذي ناقصة ولا قديمة في السيرفر هذا.",
  "banner.label": "حالة أدوات يوتيوب",
  "banner.updating": "قاعد يحدّث...",
  "banner.update": "حدّث الأدوات",
  "banner.doneFailed": "التحديث كمل مع {count} فشل",
  "banner.doneOk": "الأدوات تحدّثت",
  "banner.failed": "التحديث فشل",
  "player.audioFile": "ملف صوت",
  "player.playing": "قاعد يلعب...",
  "player.ready": "واجد",
  "player.pause": "وقف",
  "player.play": "شغّل",
  "player.loading": "قاعد يحمّل...",
  "player.loadError": "ما نجمش يحمّل الوسائط. الملف يمكن يكون فاسد ولا الصيغة ما تخدمش.",
  "player.fullscreen": "ملء الشاشة",
  "player.download": "نزّل",
  "errorBoundary.title": "غلطة كبيرة",
  "errorBoundary.note": "غلطة ما كانتش متوقعة كسرت التطبيق.",
  "errorBoundary.details": "التفاصيل",
  "errorBoundary.unknown": "غلطة ما نعرفوهاش",
  "errorBoundary.retry": "عاود المحاولة",
  "errorBoundary.reload": "عاود حمّل الصفحة",
  "apiError.labelUnavailable": "سيرفر API ما يخدمش",
  "apiError.labelRefused": "السيرفر رفض الاتصال",
  "apiError.labelTimeout": "الطلب فات الوقت المحدد",
  "apiError.labelNotFound": "ما لقيناش السيرفر",
  "apiError.labelGeneric": "غلطة في الاتصال",
  "apiError.hintPort": "ثبّت اللي سيرفر API يخدم على البورت الصحيح.",
  "apiError.hintRefused": "سيرفر API يرفض الاتصالات. عاود شغّلو بـ ./start.sh",
  "apiError.hintTimeout": "السيرفر قاعد يتأخر برشا باش يجاوب. ثبّت الاتصال متاعك.",
  "apiError.hintAddress": "عنوان السيرفر غالط.",
  "apiError.hintRetry": "عاود شغّل التطبيق وجرّب مرة أخرى.",
  "apiError.close": "سكّر",
  "apiError.retry": "عاود المحاولة",
  "apiError.details": "التفاصيل التقنية",
};

export const DICTS: Record<Lang, Record<string, string>> = { ar, fr, en };
