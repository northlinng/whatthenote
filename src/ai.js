import { api } from './store.js';

export async function aiStream({ system, messages, signal, onText }) {
  const r = await api('/api/ai/chat', { method: 'POST', json: { system, messages }, raw: true, signal });
  const reader = r.body.getReader(); const dec = new TextDecoder(); let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += dec.decode(value, { stream: true });
    onText?.(text);
  }
  if (!text) throw new Error('ИИ вернул пустой ответ — проверь модель в настройках');
  return text;
}
export const aiErrorText = (e) => (navigator.onLine ? e.message : 'Без сети ИИ не работает, а всё остальное — работает.');
