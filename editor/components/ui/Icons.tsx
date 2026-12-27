import type { SVGProps } from "react";
type P = SVGProps<SVGSVGElement>;
const base = (p: P): P => ({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, ...p });
export const CloseIcon = (p: P) => <svg {...base(p)}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const CheckIcon = (p: P) => <svg {...base(p)}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
export const ChevronDownIcon = (p: P) => <svg {...base(p)}><path d="M6 9l6 6 6-6" /></svg>;
export const PlayIcon = (p: P) => <svg {...base({ fill: "currentColor", stroke: "none", ...p })}><path d="M8 5.5v13l11-6.5z" /></svg>;
export const PauseIcon = (p: P) => <svg {...base({ fill: "currentColor", stroke: "none", ...p })}><rect x="6.5" y="5" width="4" height="14" rx="1" /><rect x="13.5" y="5" width="4" height="14" rx="1" /></svg>;
export const BookmarkIcon = (p: P) => <svg {...base(p)}><path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z" /></svg>;
