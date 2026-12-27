/** 供桌面壳查询编辑器是否有未保存修改（原生关窗拦截用）。 */
let dirty = false;
export function setEditorDirty(value: boolean): void { dirty = value; }
export function isEditorDirty(): boolean { return dirty; }
