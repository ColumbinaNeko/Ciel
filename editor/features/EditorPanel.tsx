import type { ReactNode } from "react";
import { Modal } from "../components/ui/Modal";
/** 桌面浮层与手机底片的同一套操作容器（照旧只给手机套 Modal）。 */
export function EditorPanel({ mobile, open, title, onClose, children }: { mobile?: boolean; open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  if (!mobile) return <>{children}</>;
  return <Modal open={open} title={title} onClose={onClose}><div className="phone-editor-panel flex flex-col gap-4">{children}</div></Modal>;
}
