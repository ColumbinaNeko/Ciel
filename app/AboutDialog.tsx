import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import pkg from "../package.json";
import { isDesktop } from "./capabilities";
import { translateApp, useAppLanguage } from "./i18n";
import { newerRelease } from "./releaseCheck";

const repo = pkg.repository.url.replace(/\.git$/, "");

export function AboutDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lang = useAppLanguage();
  const [failed, setFailed] = useState(false);
  const [check, setCheck] = useState<"idle" | "checking" | "current" | "failed" | "available">("idle");
  const [version, setVersion] = useState("");
  const request = useRef<AbortController | null>(null);
  async function checkUpdates() {
    if (request.current) return;
    const controller = request.current = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10000);
    setCheck("checking");
    try {
      const project = repo.replace("https://github.com/", "");
      const res = await fetch("https://api.github.com/repos/" + project + "/releases?per_page=30", {
        signal: controller.signal, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
      });
      if (!res.ok) throw new Error(String(res.status));
      const tag = newerRelease(pkg.version, await res.json());
      setVersion(tag ?? "");
      setCheck(tag ? "available" : "current");
    } catch {
      setCheck("failed");
    } finally {
      window.clearTimeout(timer);
      request.current = null;
    }
  }
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => { request.current?.abort(); el.close(); };
  }, []);

  return (
    <dialog ref={dialog} className="cm-about" role="dialog" aria-modal="true"
      aria-labelledby="about-title" onCancel={onClose}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div>
        <button aria-label={translateApp(lang, "about.close")} onClick={onClose}>×</button>
        <img src="/ciel.png" alt="" width="64" height="64" />
        <h2 id="about-title">Ciel</h2>
        <p>v{pkg.version} · {pkg.license}</p>
        <button className="cm-update" disabled={check === "checking"} onClick={checkUpdates}>
          {translateApp(lang, check === "checking" ? "about.checking" : "about.check")}
        </button>
        <div aria-live="polite">
          {check === "current" && <p>{translateApp(lang, "about.current")}</p>}
          {check === "failed" && <p>{translateApp(lang, "about.checkFailed")}</p>}
          {(check === "available" || check === "failed") && (
            <a href={repo + "/releases"} target="_blank" rel="noopener noreferrer" onClick={event => {
              if (!isDesktop()) return;
              event.preventDefault();
              invoke("ciel_open_repository", { releases: true }).catch(() => setFailed(true));
            }}>{translateApp(lang, "about.releases")} {check === "available" && version} ↗</a>
          )}
        </div>
        <a href={repo} target="_blank" rel="noopener noreferrer" onClick={event => {
          if (!isDesktop()) return;
          event.preventDefault();
          invoke("ciel_open_repository").catch(() => setFailed(true));
        }}>GitHub · {repo.replace("https://github.com/", "")} ↗</a>
        {failed && <p role="alert">{translateApp(lang, "about.error")}<br />{repo}</p>}
      </div>
    </dialog>
  );
}
