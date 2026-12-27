/** 三套字典共用的占位符插值：`{name}` 只有参数对象自身有的键才替换，缺省保留原样。 */
export function interpolate(template: string, params?: Record<string, unknown>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match));
}
