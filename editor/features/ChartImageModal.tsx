import { useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "../components/ui/Modal";
import { Button, SegmentedControl, Toggle } from "../components/ui/Controls";
import { t } from "../i18n/core";
import { downloadBlobFile, safeFileStem } from "../lib/chartExport";
import { compactBanner, drawImagePage, planImage, refoldImage } from "../render/chartImage";
import { loadBitmap, pickAccent, type VideoExportSource } from "../render/videoExport";

export default function ChartImageModal({ source, onClose }: { source: VideoExportSource; onClose: () => void }) {
  // Snapshot the document when opened. Playback updates must not redraw the sheet.
  const [doc] = useState(source);
  const [fold, setFold] = useState<"2" | "4" | "8">("4");
  const [snap, setSnap] = useState(false);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [art, setArt] = useState<{ cover: ImageBitmap | null; accent: string }>();
  const cover = art?.cover;
  const accent = art?.accent ?? "";
  useEffect(() => {
    const controller = new AbortController();
    let bitmap: ImageBitmap | null = null;
    if (!doc.backgroundUrl) setArt({ cover: null, accent: pickAccent(null) });
    else void loadBitmap(doc.backgroundUrl, controller.signal).then(image => {
      if (controller.signal.aborted) image?.close();
      else {
        const accent = pickAccent(image);
        bitmap = image ? compactBanner(image) : null;
        setArt({ cover: bitmap, accent });
      }
    });
    return () => { controller.abort(); bitmap?.close(); };
  }, [doc]);
  const layout = useMemo(() => {
    try { return planImage(doc, 4); } catch { return null; }
  }, [doc]);
  const plan = useMemo(() => layout && refoldImage(layout, fold === "2" ? 2 : fold === "8" ? 8 : 4), [layout, fold]);
  useEffect(() => {
    const el = canvas.current;
    return () => { if (el) el.width = el.height = 0; };
  }, []);
  useEffect(() => {
    if (cover === undefined || !canvas.current || !plan) return;
    const frame = requestAnimationFrame(() => {
      if (!canvas.current) return;
      try {
        drawImagePage(canvas.current, doc, plan, cover, accent, page, snap, .5);
        setPages(plan.sheets);
        setFailed(false);
      } catch { setFailed(true); setPages(0); }
    });
    return () => cancelAnimationFrame(frame);
  }, [cover, doc, plan, accent, page, snap]);
  const save = () => {
    const el = canvas.current;
    if (!el || !pages || busy || !plan || cover === undefined) return;
    setBusy(true);
    const full = document.createElement("canvas");
    try {
      drawImagePage(full, doc, plan, cover, accent, page, snap);
      full.toBlob(blob => {
        if (canvas.current !== el) return;
        setBusy(false);
        if (!blob) { setFailed(true); return; }
        setFailed(false);
        const suffix = pages > 1 ? "-" + String(page+1).padStart(2, "0") : "";
        downloadBlobFile(safeFileStem(doc.defaultFileName).slice(0,100) + suffix + ".png", blob);
      }, "image/png");
    } catch { setFailed(true); setBusy(false); }
    finally {
      // toBlob snapshots pixels synchronously, before the encoder callback.
      full.width = full.height = 0;
    }
  };
  return <Modal open title={t("image.title")} onClose={onClose} width="ce-chart-image" footer={<>
    {pages > 1 && <>
      <Button disabled={busy || !page} onClick={() => setPage(page-1)}>‹</Button>
      <span>{page+1} / {pages}</span>
      <Button disabled={busy || page+1 >= pages} onClick={() => setPage(page+1)}>›</Button>
    </>}
    <Button onClick={onClose}>{t("common.close")}</Button>
    <Button variant="accent" disabled={busy || !pages} onClick={save}>{t("image.save")}</Button>
  </>}>
    <div className="flex items-center gap-3 text-xs text-slate-300" style={{ padding: "12px 16px", flexWrap: "wrap" }}>
      <span>{t("image.fold")}</span>
      <SegmentedControl value={fold} onChange={value => { setFold(value); setPage(0); }}
        options={[{value:"2",label:"2"},{value:"4",label:"4"},{value:"8",label:"8"}]} />
      <span>{t("image.snap")}</span>
      <Toggle checked={snap} onChange={setSnap} aria-label={t("image.snap")} />
      <span>{t("image.order")}</span>
    </div>
    {(failed || !layout) && <div role="alert">{t("image.error")}</div>}
    <canvas ref={canvas} aria-label={t("image.title")} style={{display: pages ? "block" : "none", width:"100%", height:"auto"}} />
  </Modal>;
}
