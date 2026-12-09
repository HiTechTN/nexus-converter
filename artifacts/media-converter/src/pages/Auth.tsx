import { useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import { useT } from "../i18n";
import {
  setAuthToken,
  useLogin,
  useRegister,
  type AuthUser,
} from "@workspace/api-client-react";

interface AuthPageProps {
  initialMode?: "login" | "register";
  onAuthenticated: (user: AuthUser) => void;
  onCancel?: () => void;
}

/** Small login / register card. The token is kept in localStorage. */
export default function AuthPage({
  initialMode = "login",
  onAuthenticated,
  onCancel,
}: AuthPageProps) {
  const t = useT();
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const login = useLogin();
  const register = useRegister();
  const pending = login.isPending || register.isPending;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");

    try {
      const mutation = mode === "login" ? login : register;
      const result = await mutation.mutateAsync({
        email: email.trim(),
        password,
      });
      setAuthToken(result.token);
      onAuthenticated(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.unknownError"));
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-md mx-auto"
    >
      <div className="glass-card rounded-xl p-6 sm:p-8">
        <h2 className="font-display text-xl tracking-wider text-center mb-1">
          {mode === "login" ? t("auth.login") : t("auth.register")}
        </h2>
        <p className="text-xs font-body text-[#8888aa] text-center mb-6">
          {mode === "login" ? t("auth.loginHint") : t("auth.registerHint")}
        </p>

        <div className="flex justify-center gap-1 mb-6">
          {(["login", "register"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setMode(tab);
                setError("");
              }}
              className={`px-4 py-2 font-display text-xs tracking-widest rounded-lg transition-all ${
                mode === tab
                  ? "bg-[#e94560] text-white"
                  : "bg-[#12122a] text-[#8888aa] border border-[#2a2a4a] hover:text-white"
              }`}
            >
              {tab === "login" ? t("auth.login") : t("auth.register")}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="auth-email"
              className="block text-xs font-display tracking-widest text-[#8888aa] mb-2 uppercase"
            >
              {t("auth.email")}
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full px-4 py-3 bg-[#0a0a1a] border border-[#2a2a4a] rounded-lg text-white
                         font-body text-sm focus:outline-none focus:border-[#e94560]"
              placeholder="vous@exemple.com"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-xs font-display tracking-widest text-[#8888aa] mb-2 uppercase"
            >
              {t("auth.password")}
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              autoComplete={
                mode === "login" ? "current-password" : "new-password"
              }
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full px-4 py-3 bg-[#0a0a1a] border border-[#2a2a4a] rounded-lg text-white
                         font-body text-sm focus:outline-none focus:border-[#e94560]"
              placeholder={t("auth.passwordHint")}
            />
          </div>

          {error && (
            <p className="text-sm font-body text-[#e94560]" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={pending}
            className="w-full px-6 py-3 bg-[#e94560] text-white font-display text-sm tracking-widest
                       rounded-lg hover:bg-[#d63850] disabled:opacity-50 disabled:cursor-not-allowed
                       transition-all flex items-center justify-center gap-2"
          >
            {pending ? (
              <>
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                {t("auth.wait")}
              </>
            ) : mode === "login" ? (
              t("auth.signIn")
            ) : (
              t("auth.createAccount")
            )}
          </button>
        </form>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="mt-4 w-full px-4 py-2 text-xs font-body text-[#8888aa] hover:text-white transition-colors"
          >
            {t("auth.continueGuest")}
          </button>
        )}
      </div>
    </motion.div>
  );
}
