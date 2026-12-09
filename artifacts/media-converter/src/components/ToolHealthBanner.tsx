import { useState } from "react";
import { motion } from "framer-motion";
import { useHealthCheck, useUpdateTools } from "@workspace/api-client-react";
import { useToast } from "./GamingUI";

/**
 * Shows why YouTube may offer fewer formats, directly in the page.
 * The user can fix it with the update button, without reading server logs.
 */
export default function ToolHealthBanner() {
  const { data: health, refetch } = useHealthCheck();
  const updateTools = useUpdateTools();
  const { toast } = useToast();
  const [lastResults, setLastResults] = useState<string[]>([]);

  const warnings = health?.youtube?.warnings ?? [];

  const handleUpdate = async () => {
    setLastResults([]);
    try {
      const data = await updateTools.mutateAsync();
      const lines = data.results.map(
        (result) => `${result.ok ? "✓" : "✗"} ${result.message}`
      );
      setLastResults(lines);
      await refetch();
      const failed = data.results.filter((result) => !result.ok).length;
      toast(
        failed > 0
          ? `Mise à jour terminée avec ${failed} échec(s)`
          : "Outils mis à jour",
        failed > 0 ? "error" : "success"
      );
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "La mise à jour a échoué",
        "error"
      );
    }
  };

  if (warnings.length === 0) return null;

  return (
    <motion.section
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-2xl mx-auto mb-6 rounded-xl border border-[#ffaa00]/40 bg-[#ffaa00]/5 p-4"
      aria-label="État des outils YouTube"
    >
      <div className="flex items-start gap-2 mb-3">
        <span className="text-[#ffaa00] text-sm mt-0.5">⚠</span>
        <div className="flex-1">
          <h2 className="font-display text-xs tracking-widest text-[#ffaa00] uppercase">
            YouTube donne moins de formats
          </h2>
          <p className="text-xs font-body text-[#8888aa] mt-1">
            Ces outils manquent ou sont anciens sur ce serveur.
          </p>
        </div>
      </div>

      <ul className="space-y-2 mb-4">
        {warnings.map((warning) => (
          <li key={warning.code} className="text-sm font-body text-[#e0e0ff]">
            {warning.message}
            {warning.command && (
              <code className="block mt-1 px-2 py-1 bg-[#0a0a1a] border border-[#2a2a4a] rounded text-[11px] font-mono text-[#8888aa] overflow-x-auto">
                {warning.command}
              </code>
            )}
          </li>
        ))}
      </ul>

      {lastResults.length > 0 && (
        <ul className="space-y-1 mb-4 text-xs font-body text-[#8888aa]">
          {lastResults.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}

      <button
        onClick={handleUpdate}
        disabled={updateTools.isPending}
        className="w-full sm:w-auto px-5 py-2.5 bg-[#ffaa00] text-[#0a0a1a] font-display text-xs tracking-wider
                   rounded-lg hover:bg-[#ffbb33] disabled:opacity-50 disabled:cursor-not-allowed transition-all
                   flex items-center justify-center gap-2"
      >
        {updateTools.isPending ? (
          <>
            <span className="w-3 h-3 border-2 border-[#0a0a1a]/30 border-t-[#0a0a1a] rounded-full animate-spin" />
            MISE À JOUR EN COURS...
          </>
        ) : (
          "METTRE À JOUR LES OUTILS"
        )}
      </button>
    </motion.section>
  );
}
