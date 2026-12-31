// Разметка с дизайном: цветные блоки, выноски, тогглы, колонки, цветные столбцы таблиц.
import { marked } from 'marked';

export const COLORS = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
const INK = { gray: '#8a8884', brown: '#a9785b', orange: '#d9822b', yellow: '#c99a12', green: '#3f9a6c', blue: '#4a8ad0', purple: '#9a6fc4', pink: '#cc5f98', red: '#d9554f' };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const color = (c) => (COLORS.includes(String(c).toLowerCase()) ? String(c).toLowerCase() : '');
const emoji = (s) => (s && s.length <= 8 && !/[<>"&\w]/.test(s) ? s : '💡');

/** Разбор «:::» блоков (вкладываются друг в друга). */
function containers(lines) {
  const root = { kind: 'root', parts: [[]] };
  const stack = [root];
  let fence = false;
  for (const line of lines) {
    const top = stack.at(-1);
    const here = top.parts.at(-1);
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const open = !fence && /^\s*:::\s*(columns|callout|toggle)\b\s*(.*)$/i.exec(line);
    if (open && stack.length < 5) { const node = { kind: open[1].toLowerCase(), args: open[2].trim(), parts: [[]] }; here.push(node); stack.push(node); } else if (!fence && /^\s*:::\s*$/.test(line) && stack.length > 1) stack.pop();
    else if (!fence && top.kind === 'columns' && /^\s*\+\+\+\s*$/.test(line)) top.parts.push([]);
    else here.push(line);
  }
  return root;
}

/** {bg:blue} и {c:red} в конце строки красят весь блок. */
function paintBlocks(html) {
  return html.replace(/<(h[1-3]|p|li|summary)([^>]*)>((?:(?!<\/?(?:h[1-3]|p|li|summary|ul|ol)\b)[\s\S])*?)\s*\{(bg|c):(\w+)\}(?=\s*<)/g, (all, tag, attrs, body, kind, value) => (color(value) ? `<${tag}${attrs} data-${kind === 'bg' ? 'bg' : 'tc'}="${color(value)}">${body}` : `<${tag}${attrs}>${body}`));
}
const inline = (html) => html.split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>)/).map((part, i) => (i % 2 ? part : part
  .replace(/==([^=<>\n]+)==/g, '<mark data-color="rgba(255,197,61,.3)" style="background-color: rgba(255,197,61,.3); color: inherit">$1</mark>')
  .replace(/\{(\w+)\|([^{}|<>]+)\}/g, (all, c, text) => (color(c) ? `<span style="color: ${INK[color(c)]}">${text}</span>` : all)))).join('');

function plain(md) {
  const tints = [];
  const src = md
    // «{cols: -, brown, green}» перед таблицей красит её столбцы
    .replace(/^\{cols:\s*([^}]*)\}\s*$/gm, (_, list) => { tints.push(list.split(',').map((c) => color(c.trim()))); return `\n<!--tint${tints.length - 1}-->\n`; })
    // ссылка на страницу на своей строке — отдельный блок, а не склейка в абзац
    .replace(/^([^\S\n]*(?:\p{Extended_Pictographic}️?[^\S\n]*)?\[\[[^[\]\n]+\]\])[^\S\n]*$/gmu, '\n$1\n')
    // «[ ] дело» без дефиса — тоже чекбокс
    .replace(/^(\s*)\[( |x|X)?\]\s+/gm, (_, s, x) => `${s}- [${x || ' '}] `);
  let html = marked.parse(src, { gfm: true })
    // > [!💡 blue] текст → выноска
    .replace(/<blockquote>\s*<p>\[!([^\]]{0,20})\]\s*([\s\S]*?)<\/blockquote>/g, (_, head, rest) => {
      const [icon, c] = head.trim().split(/\s+/);
      return `<div data-callout data-icon="${emoji(icon)}"${color(c) ? ` data-bg="${color(c)}"` : ''}><p>${rest}</div>`;
    })
    // GFM-чекбоксы → taskList
    .replace(/<ul>\s*(?=<li>(?:<p>)?<input[^>]*type="checkbox")/g, '<ul data-type="taskList">')
    .replace(/<li>(?:<p>)?<input([^>]*)type="checkbox"[^>]*>\s*([\s\S]*?)(?:<\/p>)?<\/li>/g, (_, a, text) => `<li data-type="taskItem" data-checked="${a.includes('checked')}"><p>${text}</p></li>`);
  html = html.replace(/<!--tint(\d+)-->\s*<table>([\s\S]*?)<\/table>/g, (_, n, body) => `<table>${body.replace(/<tr>([\s\S]*?)<\/tr>/g, (__, cells) => {
    let i = 0;
    return `<tr>${cells.replace(/<(th|td)([ >])/g, (m, tag, end) => { const c = tints[n][i++]; return c ? `<${tag} data-bg="${c}"${end}` : m; })}</tr>`;
  })}</table>`);
  return inline(paintBlocks(html));
}

function render(node) {
  const body = (lines) => {
    let out = ''; let text = [];
    const flush = () => { if (text.join('').trim()) out += plain(text.join('\n')); text = []; };
    for (const x of lines) { if (typeof x === 'string') text.push(x); else { flush(); out += render(x); } }
    flush();
    return out;
  };
  if (node.kind === 'root') return body(node.parts[0]);
  if (node.kind === 'columns') {
    if (node.parts.length < 2) return body(node.parts[0]);
    const cols = node.parts.length > 4 ? [...node.parts.slice(0, 3), node.parts.slice(3).flat()] : node.parts;
    return `<div data-columns>${cols.map((c) => `<div data-column>${body(c) || '<p></p>'}</div>`).join('')}</div>`;
  }
  const tone = /\{(\w+)\}\s*$/.exec(node.args)?.[1] || '';
  const args = node.args.replace(/\{\w+\}\s*$/, '').trim();
  if (node.kind === 'callout') {
    const words = args.split(/\s+/).filter(Boolean);
    const c = color(tone) || color(words.at(-1));
    return `<div data-callout data-icon="${emoji(words[0])}"${c ? ` data-bg="${c}"` : ''}>${body(node.parts[0]) || '<p></p>'}</div>`;
  }
  return `<div data-type="details"${color(tone) ? ` data-bg="${color(tone)}"` : ''}><summary>${inline(esc(args || 'Подробнее'))}</summary><div data-type="detailsContent">${body(node.parts[0]) || '<p></p>'}</div></div>`;
}

export const mdToHtml = (md) => render(containers(String(md).replace(/\r/g, '').split('\n')));

const bare = (s) => String(s).replace(/<[^>]+>/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** Заголовок страницы уже есть сверху — повторять его первым блоком не надо. */
export function dropTitle(md, title) {
  const m = /^\s*#{1,3}\s+(.*?)\s*(?:\{(?:bg|c):\w+\})?\s*(?:\n|$)/.exec(String(md));
  return m && title && bare(m[1]) === bare(title) ? String(md).slice(m[0].length).replace(/^\s+/, '') : String(md);
}

export const MARKUP = `РАЗМЕТКА (это не голый markdown, тут есть оформление):
- Заголовки ##, ###. Цвет фона блока — в конце строки: «## Учёба {bg:green}», цвет текста блока: «{c:red}».
- Внутри строки: **жирный**, *курсив*, {red|цветной текст}, ==маркер==.
- Выноска: «:::callout 🎯 blue» … строки любого содержимого (списки, заголовки) … «:::». Короткая — «> [!💡 yellow] текст».
- Колонки: «:::columns», первая колонка, «+++», вторая (всего 2–4), «:::». Внутри колонок можно выноски и списки.
- Свёрнутый блок: «:::toggle Название» … «:::».
- Таблицы markdown; перед таблицей можно покрасить столбцы: «{cols: -, brown, brown}» (- значит без цвета).
- Чек-листы «- [ ] », списки, цитаты, код, ссылки, разделитель «---».
- Ссылка на страницу: [[Точное название]]; на отдельной строке (можно с эмодзи внутри названия не писать) она станет красивым блоком-ссылкой.
Цвета: ${COLORS.join(', ')}.`;

export const DESIGN = `ДИЗАЙН. Ты делаешь страницы, в которых приятно жить, а не документ с заголовками. Каждый раз проверяй четыре вещи:
1. Визуал: у страницы есть иконка; разделы различимы с первого взгляда (цветные заголовки-плашки, выноски, колонки, разделители). Цвет несёт смысл и повторяется по всей странице: 2–4 цвета, не радуга.
2. Понятность: сверху одна короткая выноска — о чём страница или что сейчас главное. Дальше от важного к второстепенному.
3. Удобство: навигация ссылками-блоками, в колонках по 2–3; длинное и справочное — в тогглы. С телефона колонки встают друг под друга, поэтому самое нужное — в первой.
4. Информативность: конкретные факты, цифры, даты, примеры. Без воды, вступлений «в этой странице мы рассмотрим», пустых разделов и заглушек.
Форма под содержимое: биография — ключевые факты (таблица или выноска), хронология, главы по периодам, цитаты только настоящие, дискография или достижения таблицей; расписание — таблицы с цветными столбцами; дашборд — колонки с выносками, ссылками и живыми видами баз; конспект — определения выносками, сравнения таблицами, вопросы для самопроверки тогглами.
НИКОГДА не повторяй название страницы первым заголовком — оно уже написано сверху. Не уверен в факте — не выдумывай.

БЕЗ МАСЛА МАСЛЯНОГО. Каждая мысль и каждое название на странице — один раз:
- Раздел и единственная ссылка в нём не называются одинаково. Плохо: плашка «Вайбкодинг», под ней ссылка «Вайбкодинг». Хорошо: ссылка стоит без своего заголовка, либо раздел назван шире («Проекты») и внутри 2+ разных пункта.
- Раздел ради одной ссылки не заводи — объединяй с соседним.
- Ссылка на одну и ту же страницу — один раз на странице.
- Выноска сверху не пересказывает заголовок и не объясняет очевидное. Плохо: «Главное место для навигации, открывай нужный раздел». Хорошо: что сейчас важно или срочно. Нечего сказать — выноски не будет.
- Под заголовком не повторяй его другими словами, в конце не подводи итог уже сказанному.
- Не пиши инструкций, как пользоваться страницей, если о них не просили.
- Эмодзи у соседних разделов и ссылок разные.

ПЕРЕД ОТВЕТОМ перечитай страницу по четырём пунктам: убери повторы и воду (информативность), проверь, что всё ясно с первого взгляда (понятность), что до нужного один тап (удобство) и что цвета и блоки не спорят друг с другом (дизайн).

ПРИМЕР главной страницы (поле markdown):
:::callout 👋 gray
**Всё важное в одном месте.** Сначала глянь «Задачи на сегодня».
:::
:::columns
## 📚 Учёба {bg:green}
[[Конспекты]]
[[Расписание]]
+++
## ⚡ Повседневное {bg:blue}
[[Задачи]]
[[Личные записи]]
:::
---
### 🔥 Горящее
{{база:Задачи | вид=список; фильтр=Статус:В работе; сорт=Срок}}`;
