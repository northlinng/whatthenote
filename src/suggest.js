// Выпадашка под курсором: «/», «@», «[[».
import { Extension } from '@tiptap/core';
import Suggestion from '@tiptap/suggestion';
import { PluginKey } from '@tiptap/pm/state';
import { h } from './ui.js';
import { glyph } from './icons.js';

export const suggest = (name, char, items, run, extra = {}) => Extension.create({
  name,
  addProseMirrorPlugins() {
    return [Suggestion({
      editor: this.editor, char, pluginKey: new PluginKey(name), ...extra,
      command: ({ editor, range, props }) => { editor.chain().focus().deleteRange(range).run(); run(editor, props); },
      items: ({ query }) => items(query),
      render: () => {
        let el; let index = 0; let props;
        const paint = () => {
          el.replaceChildren(...props.items.map((it, i) => h(`button.menu-item${i === index ? '.on' : ''}`, { onmousedown: (e) => { e.preventDefault(); props.command(it); } }, h('span.mi', {}, glyph(it[0])), h('span.ell', {}, it[1]))));
          el.classList.toggle('hidden', !props.items.length);
          el.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
          const r = props.clientRect?.();
          if (!r) return;
          const vh = window.visualViewport?.height || innerHeight;
          el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`;
          el.style.top = `${r.bottom + el.offsetHeight > vh - 8 ? Math.max(8, r.top - el.offsetHeight - 6) : r.bottom + 6}px`;
        };
        return {
          onStart: (p) => { props = p; index = 0; el = h('div.popover.slash'); document.body.append(el); paint(); },
          onUpdate: (p) => { props = p; index = 0; paint(); },
          onKeyDown: ({ event }) => {
            if (event.key === 'Escape') { el.remove(); return true; }
            const n = props.items.length;
            if (!n) return false;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { index = (index + (event.key === 'ArrowDown' ? 1 : n - 1)) % n; paint(); return true; }
            if (event.key === 'Enter' || event.key === 'Tab') { props.command(props.items[index]); return true; }
            return false;
          },
          onExit: () => el?.remove(),
        };
      },
    })];
  },
});
