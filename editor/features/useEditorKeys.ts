import { controlOwnsKey } from "../../shared/keyboardScope";
import { useEffect } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { shortcutOverlayIsOpen } from "../hooks/useDialog";
import { isClipboardTextTarget } from "../lib/editorClipboard";
import { ownsEditorKeys } from "../lib/editorKeyScope";
import { isNoteToolsTarget } from "../lib/noteToolsPanel";
import { DEFAULT_EDITOR_KEYBINDS, matchesBind } from "../lib/editorKeybinds";
import {
  type PlacementTool,
  togglePlacementTool,
  toggleSelectTool,
} from "../lib/placementTool";
import { HITSOUND_CLAP, HITSOUND_FINISH, HITSOUND_WHISTLE } from "../types/index";
import type {
  Clip,
  DragState,
  InteractionMode,
  ManiaEditorProps,
  MoveDragState,
  SelectionDragState,
} from "./editorTypes";

type EditorKeyBindingsArgs = {
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  copySelection: () => Clip | null;
  cutSelection: () => void;
  deleteSelection: () => void;
  dragRef: MutableRefObject<DragState | null>;
  hitsoundModeRef: MutableRefObject<boolean>;
  interactionModeRef: MutableRefObject<InteractionMode>;
  keyboardShortcuts: boolean | undefined;
  markDirty: () => void;
  mirrorSelection: () => void;
  moveDragRef: MutableRefObject<MoveDragState | null>;
  nudgeSelection: (dir: "earlier" | "later" | "left" | "right") => void;
  openPatternImage: () => void;
  pasteFromKeyboard: () => void;
  /** 上一次实际用的放置工具（Note/Hold），Q 退出选择后回到它。 */
  placementToolRef: MutableRefObject<PlacementTool>;
  propsRef: MutableRefObject<ManiaEditorProps>;
  reverseSelection: () => void;
  scaleSelection: (factor: number) => void;
  selectedNoteIdsRef: MutableRefObject<Set<string>>;
  selectionAutoscrollTimeRef: MutableRefObject<number | null>;
  selectionDragRef: MutableRefObject<SelectionDragState | null>;
  setHitsoundMode: Dispatch<SetStateAction<boolean>>;
  setInteractionMode: Dispatch<SetStateAction<InteractionMode>>;
  setReceptorsOn: Dispatch<SetStateAction<boolean>>;
  setSelection: (ids: Set<string>) => void;
  setShiftActive: Dispatch<SetStateAction<boolean>>;
  setTailHover: Dispatch<SetStateAction<boolean>>;
  shiftActiveRef: MutableRefObject<boolean>;
  shuffleSelection: () => void;
  toggleAddition: (bit: number) => void;
};

/**
 * 音符区的键盘快捷键：
 * Esc 只取消正在进行的拖动；其余场景留给外壳（EditorShell）返回上一级（回曲库）；Q 切换选择工具，
 * E 在 Note/Hold 间切换；选区变换与微调；复制、剪切、粘贴、全选；击打音追加位；
 * 判定键开关；以及 Shift 的按住状态。输入控件里、对话框打开时、
 * 或 keyboardShortcuts 关闭时不接管按键。
 */
export function useEditorKeys({
  canvasRef,
  copySelection,
  cutSelection,
  deleteSelection,
  dragRef,
  hitsoundModeRef,
  interactionModeRef,
  keyboardShortcuts,
  markDirty,
  mirrorSelection,
  moveDragRef,
  nudgeSelection,
  openPatternImage,
  pasteFromKeyboard,
  placementToolRef,
  propsRef,
  reverseSelection,
  scaleSelection,
  selectedNoteIdsRef,
  selectionAutoscrollTimeRef,
  selectionDragRef,
  setHitsoundMode,
  setInteractionMode,
  setReceptorsOn,
  setSelection,
  setShiftActive,
  setTailHover,
  shiftActiveRef,
  shuffleSelection,
  toggleAddition,
}: EditorKeyBindingsArgs) {
  useEffect(() => {
    if (keyboardShortcuts === false) return;

    const updateShift = (held: boolean) => {
      shiftActiveRef.current = held;
      setShiftActive(held);
    };

    /* 这次按键是否该留给输入控件、面板或对话框：只有文字输入吞掉全部编辑键；
     * 原生滑条/复选框仅保留方向/翻页键，时间轴/技能条仅保留导航键，其它编辑快捷键照常生效。 */
    const belongsElsewhere = (target: EventTarget | null, event?: KeyboardEvent): boolean => {
      if (shortcutOverlayIsOpen()) return true;
      if (isNoteToolsTarget(target)) return true;
      if (ownsEditorKeys(target) && (!event || /^(Arrow|Page|Home|End|Escape)/.test(event.key))) return true;
      if (isClipboardTextTarget(target)) return true;
      const element = target as HTMLElement | null;
      if (element?.tagName === "INPUT" && (!event || /^(Arrow|Page|Home|End)/.test(event.key))) return true;
      return false;
    };

    const modifiersClean = (event: KeyboardEvent): boolean =>
      !event.ctrlKey && !event.metaKey && !event.altKey;

    const anyGestureActive = (): boolean =>
      !!(dragRef.current || moveDragRef.current || selectionDragRef.current);

    /* Esc 在音符区只负责取消拖动；没有拖动时不消费，让 EditorShell 的 window 兜底处理“返回上一级”。 */
    const tryEscape = (event: KeyboardEvent): boolean => {
      if (event.key !== "Escape" || event.shiftKey) return false;
      const ownedFocus =
        event.target === canvasRef.current || event.target === document.body;
      if (!ownedFocus || belongsElsewhere(event.target, event)) return false;

      if (anyGestureActive()) {
        event.preventDefault();
        dragRef.current = null;
        moveDragRef.current = null;
        selectionDragRef.current = null;
        selectionAutoscrollTimeRef.current = null;
        setTailHover(false);
        markDirty();
        return true;
      }
      // 没有拖动时不在这里消费 Esc：交给 EditorShell 的兜底直接“返回上一级”（回曲库）。
      // 清选区请用点击空白/选区工具 Q；Esc 不再负责切工具或清选区，免得回主界面要按两次。
      return false;
    };

    /* 击打音模式抢占它自己的三个键；E/R/W 在这里先变成加 Whistle/Finish/Clap。 */
    const handleHitsoundAdds = (
      event: KeyboardEvent,
      binds: NonNullable<ManiaEditorProps["editorKeybinds"]>,
    ): boolean => {
      if (!hitsoundModeRef.current) return false;
      if (matchesBind(event.code, binds.whistleAdd)) {
        event.preventDefault();
        toggleAddition(HITSOUND_WHISTLE);
        return true;
      }
      if (matchesBind(event.code, binds.finishAdd)) {
        event.preventDefault();
        toggleAddition(HITSOUND_FINISH);
        return true;
      }
      if (matchesBind(event.code, binds.clapAdd)) {
        event.preventDefault();
        toggleAddition(HITSOUND_CLAP);
        return true;
      }
      return false;
    };

    /* 选区存在时的无修饰键操作：反转、洗牌、缩放、方向微调。 */
    const handleSelectionTools = (
      event: KeyboardEvent,
      binds: NonNullable<ManiaEditorProps["editorKeybinds"]>,
    ): boolean => {
      if (!selectedNoteIdsRef.current.size) return false;
      if (matchesBind(event.code, binds.reverseSelection)) {
        event.preventDefault();
        reverseSelection();
        return true;
      }
      if (matchesBind(event.code, binds.shuffleSelection)) {
        event.preventDefault();
        shuffleSelection();
        return true;
      }
      const halve = matchesBind(event.code, binds.scaleHalf);
      if (halve || matchesBind(event.code, binds.scaleDouble)) {
        event.preventDefault();
        scaleSelection(halve ? 0.5 : 2);
        return true;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        nudgeSelection(event.key === "ArrowLeft" ? "left" : "right");
        return true;
      }
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        // 方向键跟屏幕走：下滚时向上就是往更晚；上滚时反过来。
        const pressedUp = event.key === "ArrowUp";
        const moveLater = pressedUp !== Boolean(propsRef.current.upscroll);
        nudgeSelection(moveLater ? "later" : "earlier");
        return true;
      }
      return false;
    };

    /* Ctrl/Cmd 组合键：复制图片/复制/全选/剪切/粘贴。 */
    const handleClipboard = (event: KeyboardEvent): boolean => {
      const chord = event.ctrlKey || event.metaKey;
      if (!chord || event.altKey || shortcutOverlayIsOpen() || isClipboardTextTarget(event.target)) {
        return false;
      }
      const letter = event.key.toLowerCase();
      if (letter === "c" && event.shiftKey && selectedNoteIdsRef.current.size) {
        event.preventDefault();
        openPatternImage();
        return true;
      }
      if (letter === "c") {
        if (copySelection()) event.preventDefault();
        return true;
      }
      if (letter === "a") {
        event.preventDefault();
        setSelection(new Set(propsRef.current.notes.map((note) => note.id)));
        return true;
      }
      // 只读参考画布只允许复制/复制图片/全选，剪切粘贴一律不处理。
      if (propsRef.current.readOnly) return false;
      if (letter === "x") {
        if (!selectedNoteIdsRef.current.size) return false;
        event.preventDefault();
        cutSelection();
        return true;
      }
      if (letter === "v") {
        // 不让给我们的处理器：原生 paste 事件负责把文本交过来，浏览器才不会弹权限询问。
        pasteFromKeyboard();
      }
      return false;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      // 本监听注册在 window 的捕获阶段，已经被别的捕获处理器消费的按键不再重复执行。
      if (event.defaultPrevented || controlOwnsKey(event) || shortcutOverlayIsOpen()) return;
      const target = event.target as HTMLElement | null;
      const surface = canvasRef.current;
      const otherSurface = target && typeof target.closest === "function" ? target.closest("canvas[data-editor-surface]") : null;
      // 主画布与参考只读画布各自只响应自己画布的按键，避免互相复制/误删。
      if (otherSurface && otherSurface !== surface) return;
      const readOnly = !!propsRef.current.readOnly;
      if (readOnly && target !== surface) return;
      const ownerRoot = surface?.closest("[data-editor-surface-root]");
      const targetRoot = target && typeof target.closest === "function" ? target.closest("[data-editor-surface-root]") : null;
      // 焦点在参考画布自己的工具按钮上时，编辑键不能泄漏到主画布（反之亦然）。
      if (targetRoot && targetRoot !== ownerRoot) return;
      markDirty();

      if (event.key === "Shift") updateShift(true);
      if (readOnly) {
        if (tryEscape(event)) return;
        if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); return; }
        handleClipboard(event);
        return;
      }
      const bindings = propsRef.current.editorKeybinds ?? DEFAULT_EDITOR_KEYBINDS;
      const plain = modifiersClean(event);
      const editingElsewhere = belongsElsewhere(event.target, event);

      if (plain && event.repeat && !event.key.startsWith("Arrow")) return;
      if (plain && tryEscape(event)) return;
      if (plain && !editingElsewhere && handleHitsoundAdds(event, bindings)) return;

      if (event.code === "KeyQ" && plain && !editingElsewhere) {
        event.preventDefault();
        setInteractionMode((current) =>
          toggleSelectTool(current, placementToolRef.current),
        );
        return;
      }
      if (
        event.code === "KeyE" &&
        plain &&
        !editingElsewhere &&
        !propsRef.current.readOnly
      ) {
        event.preventDefault();
        setInteractionMode((current) =>
          togglePlacementTool(current, placementToolRef.current),
        );
        return;
      }
      // Delete/Backspace 没有修饰键限制，只要不是在输入控件里、且有选区就删。
      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        !editingElsewhere &&
        selectedNoteIdsRef.current.size
      ) {
        event.preventDefault();
        deleteSelection();
        return;
      }
      if (!plain || editingElsewhere) {
        handleClipboard(event);
        return;
      }

      if (matchesBind(event.code, bindings.toggleReceptors)) {
        event.preventDefault();
        setReceptorsOn((visible) => !visible);
        return;
      }
      if (matchesBind(event.code, bindings.hitsoundMode)) {
        event.preventDefault();
        setHitsoundMode((active) => !active);
        return;
      }
      if (
        matchesBind(event.code, bindings.mirrorSelection) &&
        selectedNoteIdsRef.current.size
      ) {
        event.preventDefault();
        mirrorSelection();
        return;
      }
      if (matchesBind(event.code, bindings.waveformOverlay)) {
        event.preventDefault();
        propsRef.current.onToggleWaveformOverlay?.();
        return;
      }
      if (handleSelectionTools(event, bindings)) return;

      handleClipboard(event);
    };

    const onKeyUp = (event: KeyboardEvent) => {
      markDirty();
      if (event.key === "Shift") updateShift(false);
    };

    const onBlur = () => {
      markDirty();
      updateShift(false);
      selectionDragRef.current = null;
      selectionAutoscrollTimeRef.current = null;
    };

    // 捕获阶段监听 keydown：同一个键如果被音符区用掉，window 上的全局热键就看不到它。
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [
    canvasRef,
    dragRef,
    hitsoundModeRef,
    interactionModeRef,
    moveDragRef,
    placementToolRef,
    propsRef,
    selectedNoteIdsRef,
    selectionAutoscrollTimeRef,
    selectionDragRef,
    setHitsoundMode,
    setInteractionMode,
    setReceptorsOn,
    setShiftActive,
    setTailHover,
    shiftActiveRef,
    keyboardShortcuts,
    deleteSelection,
    markDirty,
    setSelection,
    copySelection,
    cutSelection,
    pasteFromKeyboard,
    toggleAddition,
    mirrorSelection,
    reverseSelection,
    scaleSelection,
    shuffleSelection,
    nudgeSelection,
    openPatternImage,
  ]);
}
