import { useId, useLayoutEffect, useRef, useState } from "react";
import "./exitDialog.css";

type ExitProps = {
  title: string;
  body?: string;
  cancel: string;
  confirm: string;
  discard?: { label: string; run: () => void };
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
  performanceMode: boolean;
};

export function ExitDialog(props: ExitProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function choose(action: ExitProps["onConfirm"], dismiss = true) {
    const node = dialog.current;
    if (!node || locked.current) return;
    locked.current = true;
    try {
      if (dismiss) {
        node.classList.add("leaving");
        await Promise.allSettled(node.getAnimations().map(a => a.finished));
        if (!node.isConnected) return;
      } else setBusy(true);
      await action();
    } finally {
      locked.current = false;
      if (node.isConnected) setBusy(false);
    }
  }
  const cancel = () => void choose(props.onCancel);
  return (
    <dialog ref={dialog} role="dialog" aria-modal="true" aria-labelledby={title}
      aria-describedby={props.body ? title + "-body" : undefined} aria-busy={busy}
      className="ciel-exit" data-performance={props.performanceMode ? "on" : "off"}
      onCancel={e => { e.preventDefault(); cancel(); }}
      onKeyDown={e => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) cancel();
      }}
      onClick={e => {
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) cancel();
      }}>
      <h2 id={title}>{props.title}</h2>
      {props.body && <p id={title + "-body"}>{props.body}</p>}
      <div className="ciel-exit-actions">
        <button type="button" disabled={busy} onClick={cancel}>{props.cancel}</button>
        {props.discard && <button type="button" disabled={busy} className="discard" onClick={() => void choose(props.discard!.run)}>{props.discard.label}</button>}
        <button type="button" disabled={busy} className="confirm" onClick={() => void choose(props.onConfirm, !props.discard)}>{props.confirm}</button>
      </div>
    </dialog>
  );
}
