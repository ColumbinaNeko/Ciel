// Ciel 编辑器工具层生成器。
// 扫描 editor 下的类名字面量，把 Ciel 自己的设计 token 编译成 editor/styles/utilities.css。
// 不依赖任何外部包；新增组件用到新的类名后重跑：node scripts/build-editor-css.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDITOR = path.join(ROOT, 'editor');
const OUT = path.join(EDITOR, 'styles', 'utilities.css');
const SCOPE = ':where(.ce-root)';

/* 1. 收集组件里出现的 class 名 */
const tokens = new Set();
const LITERALS = [
  /"((?:[^"\\\n]|\\.)*)"/g,
  /'((?:[^'\\\n]|\\.)*)'/g,
  /\u0060((?:[^\u0060\\]|\\.)*)\u0060/g,
];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(full); continue; }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    const text = fs.readFileSync(full, 'utf8');
    for (const pattern of LITERALS) {
      for (const m of text.matchAll(pattern)) {
        for (const raw of m[1].split(/\s+/)) {

          if (!raw || raw.includes('$') || raw.includes('{') || raw.includes('}')) continue;
          if (!/^!?-?[A-Za-z0-9_\[\]#().,%/+!-]+(:[A-Za-z0-9_\[\]#().,%/+!-]+)*$/.test(raw)) continue;
          if (raw.includes('://')) continue;
          if (raw.includes('.') && !(raw.includes('[') && raw.includes(']')) && !/\d\.\d/.test(raw)) continue;
          tokens.add(raw);
        }
      }
    }
  }
}
walk(EDITOR);

/* 2. 小工具 */
const esc = (s) => s.replace(/[!"#$%&'()*+,./:;<=>?@[\\\]^\u0060{|}~]/g, (c) => '\\' + c);
const rem = (n) => (n === 0 ? '0px' : (n * 0.25).toFixed(4).replace(/\.?0+$/, '') + 'rem');
const arb = (raw) => raw.slice(1, -1).replace(/_/g, ' ').replace(/\\(.)/g, '$1');
const frac = (raw) => { const m = raw.match(/^(\d+)\/(\d+)$/); return m ? ((Number(m[1]) / Number(m[2])) * 100).toFixed(4).replace(/\.?0+$/, '') + '%' : null; };
function space(raw, allowAuto = false) {
  if (raw.startsWith('[')) return arb(raw);
  if (raw === 'px') return '1px';
  if (raw === 'auto' && allowAuto) return 'auto';
  if (raw === 'full') return '100%';
  const f = frac(raw); if (f) return f;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return rem(Number(raw));
  return null;
}

/* 3. 设计 token（与 tokens.css 对应） */
const PALETTE = {
  white: '255 255 255', black: '0 0 0',
  ink: { 400: '74 78 94', 500: '58 61 76', 600: '46 49 62', 700: '36 38 49', 800: '28 30 39', 900: '20 21 29', 950: '15 16 22' },
  slate: { 50: '247 247 250', 100: '237 237 242', 200: '220 220 228', 300: '192 191 204', 400: '158 157 173', 500: '131 130 154', 600: '94 93 112', 700: '65 64 79', 800: '43 43 54', 900: '24 24 31', 950: '12 12 17' },
  accent: 'var(--ce-accent-rgb)', 'accent-soft': 'var(--ce-accent-soft-rgb)', 'accent-on': 'var(--ce-accent-on-rgb)',
  rose: { 200: '254 205 211', 300: '253 164 175', 400: '251 113 133' },
  sky: { 100: '224 242 254', 200: '186 230 253', 300: '125 211 252', 400: '56 189 248' },
  emerald: { 200: '167 243 208', 300: '110 231 183', 400: '52 211 153' },
  amber: { 200: '253 230 138', 300: '252 211 77' },
  yellow: { 100: '254 249 195', 200: '254 240 138', 300: '253 224 71', 400: '250 204 21', 500: '234 179 8' },
};
const VAR_GROUPS = new Set(['ink', 'slate']);
function channelsOf(name) {
  if (name === 'transparent') return 'transparent';
  let base = name, shade;
  if (name.includes('-') && !name.startsWith('accent-')) { base = name.slice(0, name.lastIndexOf('-')); shade = name.slice(name.lastIndexOf('-') + 1); }
  const entry = PALETTE[base];
  if (entry == null) return null;
  if (typeof entry === 'string') return shade === undefined ? entry : null;
  if (typeof entry !== 'object' || shade === undefined) return null;
  const v = entry[shade];
  if (v == null) return null;
  if (VAR_GROUPS.has(base)) return 'var(--ce-' + base + '-' + shade + ')';
  return v;
}
function hexChannels(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return parseInt(h.slice(0, 2), 16) + ' ' + parseInt(h.slice(2, 4), 16) + ' ' + parseInt(h.slice(4, 6), 16);
}
function colorCss(raw) {
  if (raw.startsWith('[rgb(') || raw.startsWith('[rgba(')) return arb(raw);
  let base = raw, alpha = null;
  const i = raw.indexOf('/');
  if (i > 0) { base = raw.slice(0, i); alpha = raw.slice(i + 1); }
  let ch = null;
  if (base.startsWith('[')) ch = hexChannels(base.slice(1, -1)); else ch = channelsOf(base);
  if (ch == null) return null;
  if (alpha == null) return 'rgb(' + ch + ')';
  const a = alpha.startsWith('[') ? alpha.slice(1, -1) : String(Number(alpha) / 100);
  return 'rgb(' + ch + ' / ' + a + ')';
}

/* 4. 原子声明 */
const TRANSFORM = 'translate(var(--ce-tx, 0), var(--ce-ty, 0)) rotate(var(--ce-rot, 0deg)) scale(var(--ce-scale, 1))';
const RING_SHADOW = (w) => 'var(--ce-ring-inset, ) 0 0 0 var(--ce-ring-offset, 0px) var(--ce-ring-offset-color, #fff), var(--ce-ring-inset, ) 0 0 0 calc(' + w + ' + var(--ce-ring-offset, 0px)) var(--ce-ring-color, rgb(59 130 246 / 0.5))';
const STATIC = {
  block: ['display: block'], 'inline-block': ['display: inline-block'], inline: ['display: inline'], flex: ['display: flex'], 'inline-flex': ['display: inline-flex'], grid: ['display: grid'], hidden: ['display: none'],
  static: ['position: static'], fixed: ['position: fixed'], absolute: ['position: absolute'], relative: ['position: relative'], isolate: ['isolation: isolate'],
  visible: ['visibility: visible'], collapse: ['visibility: collapse'],
  'flex-col': ['flex-direction: column'], 'flex-wrap': ['flex-wrap: wrap'], 'flex-1': ['flex: 1 1 0%'], shrink: ['flex-shrink: 1'], 'shrink-0': ['flex-shrink: 0'],
  'place-items-center': ['place-items: center'], 'items-start': ['align-items: start'], 'items-center': ['align-items: center'], 'items-baseline': ['align-items: baseline'], 'items-stretch': ['align-items: stretch'],
  'justify-end': ['justify-content: flex-end'], 'justify-center': ['justify-content: center'], 'justify-between': ['justify-content: space-between'],
  'overflow-hidden': ['overflow: hidden'], 'overflow-y-auto': ['overflow-y: auto'], 'overflow-x-hidden': ['overflow-x: hidden'],
  truncate: ['overflow: hidden', 'text-overflow: ellipsis', 'white-space: nowrap'], 'whitespace-nowrap': ['white-space: nowrap'],
  uppercase: ['text-transform: uppercase'], capitalize: ['text-transform: capitalize'], overline: ['text-decoration-line: overline'],
  'tabular-nums': ['font-variant-numeric: tabular-nums'],
  'select-none': ['-webkit-user-select: none', 'user-select: none'], 'touch-none': ['touch-action: none'],
  resize: ['resize: both'], 'appearance-none': ['appearance: none'], 'object-cover': ['object-fit: cover'],
  transform: ['transform: ' + TRANSFORM],
  filter: ['filter: var(--ce-filter, none)'], blur: ['--ce-filter: blur(8px)', 'filter: blur(8px)'],
  outline: ['outline-style: solid'], 'outline-none': ['outline: 2px solid transparent', 'outline-offset: 2px'],
  'pointer-events-none': ['pointer-events: none'], 'pointer-events-auto': ['pointer-events: auto'],
};
const FONT_WEIGHT = { normal: '400', medium: '500', semibold: '600', bold: '700' };
const TEXT_SIZE = { '2xs': ['0.6875rem', '1rem'], xs: ['var(--ce-text-xs)', 'var(--ce-leading-xs)'], sm: ['var(--ce-text-sm)', 'var(--ce-leading-sm)'], base: ['var(--ce-text-base)', 'var(--ce-leading-base)'], lg: ['var(--ce-text-lg)', 'var(--ce-leading-lg)'], xl: ['1.25rem', '1.75rem'], '2xl': ['1.5rem', '2rem'], '3xl': ['1.875rem', '2.25rem'] };
const LEADING = { none: '1', tight: '1.25', snug: '1.375', normal: '1.5', relaxed: '1.625', loose: '2', 3: '0.75rem', 4: '1rem', 5: '1.25rem', 6: '1.5rem', 7: '1.75rem', 8: '2rem', 9: '2.25rem', 10: '2.5rem' };
const TRACKING = { tighter: '-0.05em', tight: '-0.025em', normal: '0em', wide: '0.025em', wider: '0.05em', widest: '0.1em' };
const RADIUS = { none: '0px', sm: 'var(--ce-radius-sm)', DEFAULT: 'var(--ce-radius)', md: 'var(--ce-radius-md)', lg: 'var(--ce-radius-lg)', xl: 'var(--ce-radius-xl)', '2xl': 'var(--ce-radius-2xl)', '3xl': 'var(--ce-radius-3xl)', full: '9999px' };
const MAX_W = { xs: '20rem', sm: '24rem', md: '28rem', lg: '32rem', xl: '36rem', '2xl': '42rem', '3xl': '48rem', '4xl': '56rem', none: 'none', full: '100%', prose: '65ch' };
const SHADOW = { sm: '0 1px 2px 0 rgb(0 0 0 / 0.05)', DEFAULT: '0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)', md: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)', lg: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)', xl: '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)', '2xl': '0 25px 50px -12px rgb(0 0 0 / 0.25)', none: '0 0 #0000' };
const TRANSITION = { DEFAULT: 'color, background-color, border-color, text-decoration-color, fill, stroke, opacity, box-shadow, transform, filter, backdrop-filter', colors: 'color, background-color, border-color, text-decoration-color, fill, stroke', opacity: 'opacity', shadow: 'box-shadow', transform: 'transform', none: 'none' };
const CURSOR = ['auto', 'default', 'pointer', 'wait', 'text', 'move', 'help', 'not-allowed', 'none', 'context-menu', 'progress', 'cell', 'crosshair', 'vertical-text', 'alias', 'copy', 'no-drop', 'grab', 'grabbing', 'all-scroll', 'col-resize', 'row-resize', 'ns-resize', 'ew-resize', 'zoom-in', 'zoom-out'];

function parseCore(core, important) {
  const imp = important ? ' !important' : '';
  const D = (prop, value) => prop + ': ' + value + imp + ';';
  let m = core.match(/^\[([a-z-]+):([^\]]+)\]$/);
  if (m) return [D(m[1], m[2].replace(/_/g, ' '))];
  if (STATIC[core]) return STATIC[core].map((s) => s + imp + ';');

  if ((m = core.match(/^cursor-([a-z-]+)$/)) && CURSOR.includes(m[1])) return [D('cursor', m[1])];
  if ((m = core.match(/^grid-cols-(\d+)$/))) return [D('grid-template-columns', 'repeat(' + m[1] + ', minmax(0, 1fr))')];

  if ((m = core.match(/^gap(?:-([xy]))?-(.+)$/))) {
    const v = space(m[2]); if (!v) return null;
    if (m[1] === 'x') return [D('column-gap', v)]; if (m[1] === 'y') return [D('row-gap', v)];
    return [D('gap', v)];
  }
  if ((m = core.match(/^([pm])([trblxy])?-(.+)$/))) {
    const v = space(m[3], m[1] === 'm'); if (!v) return null;
    const prop = m[1] === 'p' ? 'padding' : 'margin';
    const SIDES = { t: ['top'], r: ['right'], b: ['bottom'], l: ['left'], x: ['left', 'right'], y: ['top', 'bottom'] };
    const sides = SIDES[m[2]] || [null];
    return sides.map((side) => D(side ? prop + '-' + side : prop, v));
  }
  if ((m = core.match(/^(inset|top|right|bottom|left)(?:-([xy]))?-(.+)$/))) {
    const v = space(m[3]); if (!v) return null;
    const SIDES = { x: ['left', 'right'], y: ['top', 'bottom'] };
    if (m[1] === 'inset' && m[2]) return SIDES[m[2]].map((s) => D(s, v));
    if (m[1] === 'inset') return [D('inset', v)];
    return [D(m[1], v)];
  }
  if ((m = core.match(/^z-(.+)$/))) { const v = m[1].startsWith('[') ? arb(m[1]) : (/^\d+$/.test(m[1]) ? m[1] : null); if (v) return [D('z-index', v)]; }

  if ((m = core.match(/^(min-w|max-w|min-h|max-h|w|h|size)-(.+)$/))) {
    const kind = m[1], raw = m[2];
    const prop = { w: 'width', h: 'height', 'min-w': 'min-width', 'min-h': 'min-height', 'max-w': 'max-width', 'max-h': 'max-height', size: 'size' }[kind];
    let v = null;
    if (raw.startsWith('[')) v = arb(raw);
    else if (raw === 'px') v = '1px';
    else if (raw === 'full') v = '100%';
    else if (raw === 'screen') v = kind.endsWith('w') ? '100vw' : '100vh';
    else if (raw === 'auto') v = 'auto';
    else if (raw === 'min') v = 'min-content';
    else if (raw === 'max') v = 'max-content';
    else if (raw === 'fit') v = 'fit-content';
    else if (kind === 'max-w' && MAX_W[raw]) v = MAX_W[raw];
    else v = space(raw);
    return v ? [D(prop, v)] : null;
  }
  if ((m = core.match(/^rounded(?:-([trbl]{1,2}))?(?:-(.+))?$/))) {
    const dir = m[1], key = m[2] || 'DEFAULT';
    const r = key.startsWith('[') ? arb(key) : RADIUS[key];
    if (!r) return null;
    if (!dir) return [D('border-radius', r)];
    const CORNERS = { t: ['top-left', 'top-right'], r: ['top-right', 'bottom-right'], b: ['bottom-right', 'bottom-left'], l: ['top-left', 'bottom-left'] };
    const corners = CORNERS[dir] || (dir.length === 2 ? [...(CORNERS[dir[0]] || []), ...(CORNERS[dir[1]] || [])] : []);
    return [...new Set(corners)].map((c) => D('border-' + c + '-radius', r));
  }
  if ((m = core.match(/^border(?:-([trbl]))?$/))) return [D(m[1] ? 'border-' + { t: 'top', r: 'right', b: 'bottom', l: 'left' }[m[1]] + '-width' : 'border-width', '1px')];
  if ((m = core.match(/^border-(.+)$/))) { const c = colorCss(m[1]); return c ? [D('border-color', c)] : null; }
  if ((m = core.match(/^outline-offset-(\d+)$/))) return [D('outline-offset', m[1] + 'px')];
  if ((m = core.match(/^outline-(\d+)$/))) return [D('outline-width', m[1] + 'px')];
  if ((m = core.match(/^outline-(.+)$/))) { const c = colorCss(m[1]); return c ? [D('outline-color', c)] : null; }
  if (core === 'ring') return [D('--ce-ring-shadow', RING_SHADOW('3px')), D('box-shadow', 'var(--ce-shadow, 0 0 #0000), var(--ce-ring-shadow)')];
  if ((m = core.match(/^ring-(\d+)$/))) return [D('--ce-ring-shadow', RING_SHADOW(m[1] + 'px')), D('box-shadow', 'var(--ce-shadow, 0 0 #0000), var(--ce-ring-shadow)')];
  if (core === 'ring-inset') return ['--ce-ring-inset: inset' + imp + ';'];
  if ((m = core.match(/^ring-offset-(\d+)$/))) return [D('--ce-ring-offset', m[1] + 'px')];
  if ((m = core.match(/^ring-offset-(.+)$/))) { const c = colorCss(m[1]); return c ? [D('--ce-ring-offset-color', c)] : null; }
  if ((m = core.match(/^ring-(.+)$/))) { const c = colorCss(m[1]); return c ? [D('--ce-ring-color', c)] : null; }
  if (core === 'shadow' || (m = core.match(/^shadow-(.+)$/))) {
    const key = m ? m[1] : 'DEFAULT';
    let v = null;
    if (key.startsWith('[')) { const inner = key.slice(1, -1); v = inner.startsWith('var(') ? inner : arb(key); }
    else if (SHADOW[key]) v = SHADOW[key];
    if (!v) return null;
    return [D('--ce-shadow', v), D('box-shadow', 'var(--ce-shadow), var(--ce-ring-shadow, 0 0 #0000)')];
  }
  if ((m = core.match(/^opacity-(\d+)$/))) return [D('opacity', String(Number(m[1]) / 100))];
  if ((m = core.match(/^leading-(.+)$/))) { const v = m[1].startsWith('[') ? arb(m[1]) : LEADING[m[1]]; return v ? [D('line-height', v)] : null; }
  if ((m = core.match(/^tracking-(.+)$/))) { const v = m[1].startsWith('[') ? arb(m[1]) : TRACKING[m[1]]; return v ? [D('letter-spacing', v)] : null; }
  if ((m = core.match(/^font-([a-z]+)$/))) {
    if (FONT_WEIGHT[m[1]]) return [D('font-weight', FONT_WEIGHT[m[1]])];
    if (m[1] === 'display') return [D('font-family', 'var(--ce-font-display)'), D('letter-spacing', '-0.005em')];
    if (m[1] === 'mono') return [D('font-family', 'ui-monospace, "SF Mono", Menlo, Consolas, monospace')];
    return null;
  }
  if ((m = core.match(/^text-(left|center|right|justify|start|end)$/))) return [D('text-align', m[1])];
  if ((m = core.match(/^text-(.+)$/))) {
    const key = m[1];
    if (TEXT_SIZE[key]) return [D('font-size', TEXT_SIZE[key][0]), D('line-height', TEXT_SIZE[key][1])];
    if (key.startsWith('[')) return [D('font-size', arb(key))];
    const c = colorCss(key); return c ? [D('color', c)] : null;
  }
  if ((m = core.match(/^bg-(.+)$/))) { const c = colorCss(m[1]); return c ? [D('background-color', c)] : null; }
  if (core === 'accent-accent') return [D('accent-color', colorCss('accent'))];

  if ((m = core.match(/^(-?)translate-([xy])-(.+)$/))) {
    const raw = m[3]; let v;
    if (raw.startsWith('[')) v = arb(raw); else if (raw === 'full') v = '100%'; else v = space(raw);
    if (!v) return null;
    if (m[1] === '-') v = 'calc(' + v + ' * -1)';
    return [D('--ce-t' + m[2], v), D('transform', TRANSFORM)];
  }
  if ((m = core.match(/^rotate-(\d+)$/))) return [D('--ce-rot', m[1] + 'deg'), D('transform', TRANSFORM)];
  if ((m = core.match(/^scale-\[(.+)\]$/))) return [D('--ce-scale', arb('[' + m[1] + ']')), D('transform', TRANSFORM)];
  if (core === 'transition' || (m = core.match(/^transition-(.+)$/))) {
    const key = m ? m[1] : 'DEFAULT';
    let props = null;
    if (key.startsWith('[')) props = arb(key).split(',').map((s) => s.trim()).join(', ');
    else if (TRANSITION[key]) props = TRANSITION[key];
    if (!props) return null;
    return [D('transition-property', props), D('transition-timing-function', 'var(--ce-ease-standard)'), D('transition-duration', 'var(--ce-motion-quick)')];
  }
  if ((m = core.match(/^duration-(.+)$/))) {
    const v = m[1].startsWith('[') ? arb(m[1]) : (/^\d+$/.test(m[1]) ? m[1] + 'ms' : null);
    return v ? [D('transition-duration', v)] : null;
  }
  if ((m = core.match(/^ease-(.+)$/))) {
    const named = { linear: 'linear', in: 'cubic-bezier(0.4, 0, 1, 1)', out: 'cubic-bezier(0, 0, 0.2, 1)', 'in-out': 'cubic-bezier(0.4, 0, 0.2, 1)' };
    const v = m[1].startsWith('[') ? arb(m[1]) : named[m[1]];
    return v ? [D('transition-timing-function', v)] : null;
  }
  return null;
}

/* 5. 变体 → 选择器 */
function selectorFor(token, variants, rel = '') {
  let pre = '', pseudo = '', media = null, datum = null;
  for (const v of variants) {
    if (v === 'group-hover') pre += '.group:hover ';
    else if (v === 'group-focus-within') pre += '.group:focus-within ';
    else if (v === 'uimd') datum = 'data-uimd';
    else if (v === 'uixl') datum = 'data-uixl';
    else if (v === 'motion-reduce') media = '(prefers-reduced-motion: reduce)';
    else if (v === 'hover' || v === 'focus' || v === 'focus-visible' || v === 'active' || v === 'disabled' || v === 'first' || v === 'last') pseudo += ':' + v + (v === 'first' || v === 'last' ? '-child' : '');
    else if (v === 'placeholder') pseudo += '::placeholder';
    else return null;
  }
  let sel;
  if (datum) sel = ':where(html[' + datum + ']) ' + SCOPE + ' .' + esc(token) + pseudo + rel;
  else sel = SCOPE + ' ' + pre + '.' + esc(token) + pseudo + rel;
  return { sel, media };
}

/* 6. 产出 CSS */
function splitToken(token) {
  let important = false;
  const parts = []; let cur = ''; let depth = 0;
  for (const ch of token) {
    if (ch === '[' || ch === '(') depth++;
    if (ch === ']' || ch === ')') depth--;
    if (ch === ':' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  let core = parts.pop();
  if (core.startsWith('!')) { important = true; core = core.slice(1); }
  return { variants: parts, core, important };
}

const normal = [], mediaRules = [];
const skipped = [];
for (const token of [...tokens].sort()) {
  const { variants, core, important } = splitToken(token);
  if (variants.length === 0 && (core === 'divide-y' || core.startsWith('divide-'))) {
    const rel = ' > :not([hidden]) ~ :not([hidden])';
    let decls;
    if (core === 'divide-y') decls = ['border-top-width: 1px;'];
    else { const c = colorCss(core.slice('divide-'.length)); decls = c ? ['border-color: ' + c + ';'] : null; }
    if (!decls) { skipped.push(token); continue; }
    const { sel } = selectorFor(token, variants, rel);
    normal.push(sel + ' { ' + decls.join(' ') + ' }');
    continue;
  }
  const decls = parseCore(core, important);
  if (!decls || !decls.length) { skipped.push(token); continue; }
  const built = selectorFor(token, variants);
  if (!built) { skipped.push(token); continue; }
  const rule = built.sel + ' { ' + decls.join(' ') + ' }';
  if (built.media) {
    let bucket = mediaRules.find((x) => x.media === built.media);
    if (!bucket) { bucket = { media: built.media, rules: [] }; mediaRules.push(bucket); }
    bucket.rules.push(rule);
  } else normal.push(rule);
}

const header = '/* 由 scripts/build-editor-css.mjs 从 editor 源码里的类名生成；不要手改，改 token 后重跑脚本。 */\n';
let css = header + '/* 工具层：只服务 .ce-root 内部，不影响主界面。 */\n' + normal.join('\n') + '\n';
for (const b of mediaRules) css += '@media ' + b.media + ' {\n' + b.rules.map((r) => '  ' + r).join('\n') + '\n}\n';
fs.writeFileSync(OUT, css);
console.log('utilities:', normal.length + mediaRules.reduce((n, b) => n + b.rules.length, 0), 'rules;', (css.length / 1024).toFixed(1) + ' KB');
console.log('skipped literals (非工具类或未识别):', skipped.length);
if (process.argv.includes('--verbose')) console.log(skipped.join('  '));
