import { useState, useEffect } from "react";
import { AnimatePresence } from "framer-motion";
import {
  getAuthToken,
  setAuthToken,
  useHealthCheck,
  type AuthUser,
} from "@workspace/api-client-react";
import Home from "./pages/Home";
import AuthPage from "./pages/Auth";
import GamingUI from "./components/GamingUI";
import ToolHealthBanner from "./components/ToolHealthBanner";
import { useT, useLang, LANGS } from "./i18n";

const EMAIL_KEY = "nexus_user_email";

export default function App() {
  const t = useT();
  const { lang, setLang } = useLang();
  const [jobId, setJobId] = useState<string | null>(null);
  const [currentFormat, setCurrentFormat] = useState<string>("mp4");
  const [token, setToken] = useState<string | null>(() => getAuthToken());
  const [email, setEmail] = useState<string>(
    () => localStorage.getItem(EMAIL_KEY) ?? ""
  );
  const [showAuth, setShowAuth] = useState(false);

  const { data: health } = useHealthCheck();
  const authRequired = health?.authRequired === true;
  const mustLogin = authRequired && !token;

  const reset = () => {
    setJobId(null);
    setCurrentFormat("mp4");
  };

  const handleAuthenticated = (user: AuthUser) => {
    setToken(getAuthToken());
    setEmail(user.email);
    localStorage.setItem(EMAIL_KEY, user.email);
    setShowAuth(false);
  };

  const handleLogout = () => {
    setAuthToken(null);
    setToken(null);
    setEmail("");
    localStorage.removeItem(EMAIL_KEY);
    reset();
  };

  // Keyboard shortcut: N for new
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "n" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA") {
          e.preventDefault();
          reset();
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  return (
    <GamingUI.ToastProvider>
      <div className="min-h-screen bg-[#0a0a1a] text-[#e0e0ff] relative overflow-hidden">
        {/* Background Geometric Pattern */}
        <div className="bg-geometric-light fixed inset-0 pointer-events-none z-0" />

        {/* Scanline effect */}
        <div className="fixed inset-0 pointer-events-none z-10 opacity-[0.03]"
          style={{
            backgroundImage: "repeating-linear-gradient(0deg, transparent, transparent 2px, white 2px, white 3px)",
          }}
        />

        {/* Content */}
        <div className="relative z-20">
          {/* Header */}
          <GamingUI.Header
            jobId={jobId}
            onReset={reset}
          />

          {/* Main Content */}
          <main className="container mx-auto px-4 py-8 max-w-5xl">
            {mustLogin || showAuth ? (
              <AuthPage
                initialMode={mustLogin ? "login" : "register"}
                onAuthenticated={handleAuthenticated}
                onCancel={mustLogin ? undefined : () => setShowAuth(false)}
              />
            ) : (
              <>
                <div className="flex items-center justify-end gap-3 mb-4 text-xs font-body">
                  <label className="flex items-center gap-1.5 text-[#8888aa]">
                    <span className="sr-only">Language</span>
                    <select
                      value={lang}
                      onChange={(e) => setLang(e.target.value as typeof lang)}
                      className="px-2 py-1.5 bg-[#12122a] border border-[#2a2a4a] rounded text-[#8888aa] hover:text-white"
                      aria-label="Language"
                    >
                      {LANGS.map((l) => (
                        <option key={l.code} value={l.code}>{l.label}</option>
                      ))}
                    </select>
                  </label>
                  {token ? (
                    <>
                      <span className="text-[#8888aa]">{email}</span>
                      <button
                        onClick={handleLogout}
                        className="px-3 py-1.5 border border-[#2a2a4a] rounded text-[#8888aa]
                                   hover:text-white hover:border-[#e94560]/50 transition-all"
                      >
                        {t("app.logout")}
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => setShowAuth(true)}
                      className="px-3 py-1.5 border border-[#2a2a4a] rounded text-[#8888aa]
                                 hover:text-white hover:border-[#e94560]/50 transition-all"
                    >
                      {t("app.loginRegister")}
                    </button>
                  )}
                </div>

                <ToolHealthBanner />
                <AnimatePresence mode="wait">
                  <Home
                    key={jobId || "home"}
                    jobId={jobId}
                    onJobStart={(id, format) => {
                      setJobId(id);
                      setCurrentFormat(format);
                    }}
                    currentFormat={currentFormat}
                  />
                </AnimatePresence>
              </>
            )}
          </main>

          {/* Footer */}
          <footer className="border-t border-[#2a2a4a] py-6 mt-12">
            <div className="container mx-auto px-4 text-center">
              <p className="text-[#8888aa] text-sm font-body">
                <span className="font-display text-[#e94560] text-xs">NEXUS</span>{" "}
                CONVERTER v{health?.version ?? ""} &mdash; {t("app.footerPowered")}
              </p>
              <p className="text-[#555577] text-[10px] font-body mt-1">
                <kbd className="px-1 bg-[#1a1a2e] rounded">N</kbd> {t("app.footerNew")}
              </p>
            </div>
          </footer>
        </div>
      </div>
    </GamingUI.ToastProvider>
  );
}
