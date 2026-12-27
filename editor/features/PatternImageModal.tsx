import { useEffect, useState } from "react";
import { renderPatternCard } from "../lib/shareCard";
import { Modal } from "../components/ui/Modal";
import { Button } from "../components/ui/Controls";
import { useT } from "../state/index";
/** 图案图片对话框：把当前选区生成 PNG 预览，可直接保存。 */
export function PatternImageModal({ info, onClose }: { info: Parameters<typeof renderPatternCard>[0]; onClose: () => void }) {
  const t = useT();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true; let objectUrl: string | null = null;
    void renderPatternCard(info).then((blob) => { if (!alive || !blob) return; objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); });
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [info]);
  return (
    <Modal open title={t("patternImage.title")} onClose={onClose}>
      <div className="flex flex-col gap-3">
        {url ? <img src={url} alt="pattern" className="w-full rounded-lg border border-white/[0.06]" /> : <div className="grid h-40 place-items-center rounded-lg bg-black/25 text-xs text-slate-500">…</div>}
        <div className="flex justify-end"><Button onClick={onClose}>{t("common.done")}</Button></div>
      </div>
    </Modal>
  );
}
