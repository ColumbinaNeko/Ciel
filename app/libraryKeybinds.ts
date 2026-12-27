import { canonicalLibraryKey } from "../shared/keyAliases";
/** 曲库主界面键位匹配：使用 KeyboardEvent.code，与设置页捕获到的是同一套键名。 */
import { LIBRARY_ACTIONS, type LibraryAction, type LibraryKeybinds } from "../shared/settingsSchema";

/** 主键区与小键盘的等价键共用同一个绑定。 */
export function matchesLibraryBind(code: string, bound: string): boolean {
  if (!bound) return false;
  if (code === bound) return true;
  return canonicalLibraryKey(code) === canonicalLibraryKey(bound);
}

/** 返回该按键码对应的曲库动作；多个动作绑到同一键时按 LIBRARY_ACTIONS 顺序取第一个。 */
export function libraryActionForCode(code: string, binds: LibraryKeybinds): LibraryAction | null {
  for (const action of LIBRARY_ACTIONS) {
    if (matchesLibraryBind(code, binds[action])) return action;
  }
  return null;
}
