import { useEffect, useState } from "react";
import { useAppLanguage } from "../../app/i18n";
import { clearEvents, diagnostics, markEvent } from "../../app/devDiagnostics";
import { ActionButton, SettingRow, SettingsSection } from "./controls";
import "./debug.css";

export default function DebugSection() {
  const en = useAppLanguage() === "en";
  const [snapshot, refresh] = useState(diagnostics);
  const [status, setStatus] = useState("");
  useEffect(() => {
    const id = window.setInterval(() => refresh(diagnostics()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const report = () => JSON.stringify({ capturedAt: new Date().toISOString(), ...diagnostics() }, null, 2);
  async function copy() {
    try {
      await navigator.clipboard.writeText(report());
      setStatus(en ? "Copied" : "已复制");
    } catch {
      setStatus(en ? "Clipboard unavailable. Export JSON instead." : "无法访问剪贴板，请导出 JSON。");
    }
  }
  function download() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([report()], { type: "application/json" }));
    link.download = "ciel-diagnostics-" + Date.now() + ".json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 3000);
    setStatus("");
  }
  const { playback: p, events } = snapshot;
  const r = snapshot.resources;
  const mib = (bytes: number) => (bytes / 1048576).toFixed(1) + " MiB";
  const environment = [snapshot.runtime, "v" + snapshot.version, snapshot.viewport.join(" × "),
    "DPR " + snapshot.pixelRatio, snapshot.storageBlocked ? (en ? "Writes blocked" : "存储写入已暂停") : ""].filter(Boolean);
  return (
    <SettingsSection title={en ? "Session diagnostics" : "会话诊断"} badge="DEV">
      <SettingRow label={en ? "Runtime" : "运行环境"} hint={environment.join(" · ")}
        keywords={["debug", "调试", "诊断", "report", "报告"]} stacked>
        <div className="cs-btn-row">
          <ActionButton onClick={copy}>{en ? "Copy report" : "复制报告"}</ActionButton>
          <ActionButton onClick={download} ghost>{en ? "Export JSON" : "导出 JSON"}</ActionButton>
          <span role="status">{status}</span>
        </div>
      </SettingRow>
      <SettingRow label={en ? "Playback" : "播放状态"} keywords={["media", "音频", "调试", "debug"]}
        hint={[p.owner ?? "—", p.error ? "Error" : p.playing ? (en ? "Playing" : "播放中") : (en ? "Paused" : "暂停"),
          p.positionMs + " / " + p.durationMs + " ms", p.rate + "×"].join(" · ")} />
      <SettingRow label={en ? "Resource estimates" : "资源占用估算"} stacked
        keywords={["debug", "调试", "memory", "内存", "缓存", "解码"]}
        hint={en ? "Cached PCM and RGBA only. Excludes GPU and process overhead." : "仅估算波形和图片缓存，不含 GPU、解码临时内存及其他进程开销。"}>
        <div className="cs-debug">
          <div>{en ? "Waveform" : "波形"} · {mib(r.waveformBytes)}　{en ? "Storyboard" : "故事板"} · {mib(r.storyboardBytes)} ({r.storyboardImages})</div>
          <div>{en ? "Pending images" : "加载中图片"} {r.storyboardPending}　{en ? "Audio decoders" : "音频解码"} {r.waveformDecodes + r.marathonDecodes}　{en ? "Star ratings / active" : "星数缓存 / 计算中"} {r.cachedRatings} / {r.ratingJobs}</div>
        </div>
      </SettingRow>
      <SettingRow label={(en ? "Recent events" : "最近事件") + " · " + events.length}
        hint={en ? "Newest first. Only shared when you copy or export." : "最新事件在前。报告仅保存在本机，不自动上传。"}
        keywords={["debug", "调试", "日志", "error", "log", "错误", "seek"]} stacked>
        <div className="cs-debug">
          <div className="cs-btn-row">
            <ActionButton onClick={() => { markEvent(); refresh(diagnostics()); }}>{en ? "Mark now" : "插入标记"}</ActionButton>
            <ActionButton ghost disabled={!events.length} onClick={() => {
              clearEvents(); refresh(diagnostics()); setStatus("");
            }}>{en ? "Clear" : "清空记录"}</ActionButton>
          </div>
          <div className="cs-debug-log" tabIndex={0} aria-label={en ? "Event log" : "事件日志"}>
            {events.length === 0 && (en ? "No events" : "暂无事件")}
            {events.slice().reverse().map(({ at, event, detail }, index) => (
              <div key={at + (events.length - index)}>
                <time dateTime={at}>{at.slice(11, 23)}Z</time>
                <strong data-kind={event}>{event}</strong>
                <span>{detail}</span>
              </div>
            ))}
          </div>
        </div>
      </SettingRow>
    </SettingsSection>
  );
}
