import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import pkg from "../package.json";
import { isDesktop } from "./capabilities";
import { translateApp, useAppLanguage } from "./i18n";

const repo = pkg.repository.url.replace(/\.git$/, "");

export function AboutDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lang = useAppLanguage();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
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
