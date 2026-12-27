/** 在给定时间窗内捕获一次 paste 文本事件，超时返回 null（只读预览下用于调试粘贴）。 */
export function catchPastedText(timeoutMs = 150): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value: string | null) => {
      if (done) return; done = true;
      window.removeEventListener("paste", onPaste, true);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    const onPaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData("text/plain") ?? "";
      e.preventDefault(); window.clearTimeout(timer); finish(text);
    };
    window.addEventListener("paste", onPaste, true);
  });
}
