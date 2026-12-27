/** Short, readable caption for a KeyboardEvent.code value. */
export function keyLabel(code: string): string {
  if (code.length === 0) return "Unset";
  if (code === "Space") return "Space";
  if (code === "Semicolon") return ";";
  if (code === "Quote") return "'";
  if (code === "Backquote") return "`";
  if (code.length > 5 && code.lastIndexOf("Numpad", 0) === 0) return "Num " + code.slice(6);
  if (code.length > 5 && code.lastIndexOf("Digit", 0) === 0) return code.slice(5);
  if (code.startsWith("Key") && code.length === 4) return code[3];
  const words: string[] = [];
  let chunk = "";
  for (const ch of code) {
    if (ch >= "A" && ch <= "Z" && chunk.length > 0) { words.push(chunk); chunk = ch; }
    else chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.join(" ");
}
