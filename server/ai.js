// Прокси к нейронкам: ключ живёт на сервере, в браузер не уезжает.
const PRESETS = {
  anthropic: 'https://api.anthropic.com/v1',
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  openrouter: 'https://openrouter.ai/api/v1',
  groq: 'https://api.groq.com/openai/v1',
};
const fail = (status, msg) => Object.assign(new Error(msg), { status });

function config(s) {
  const own = !!s.apiKey || (s.provider === 'custom' && s.baseUrl);
  const c = own ? s : {
    provider: process.env.AI_PROVIDER || 'anthropic', apiKey: process.env.AI_API_KEY,
    model: process.env.AI_MODEL, baseUrl: process.env.AI_BASE_URL,
  };
  const base = (c.provider === 'custom' || !own) && c.baseUrl ? c.baseUrl : PRESETS[c.provider];
  if (!base || (!c.apiKey && c.provider !== 'custom')) throw fail(400, 'ИИ не настроен: добавь API-ключ в Настройки → ИИ');
  const anthropic = c.provider === 'anthropic';
  const headers = { 'Content-Type': 'application/json', ...(anthropic ? { 'x-api-key': c.apiKey, 'anthropic-version': '2023-06-01' } : c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {}) };
  return { anthropic, base: base.replace(/\/$/, ''), headers, model: c.model || (anthropic ? 'claude-sonnet-5-6' : '') };
}

export async function aiModels(settings) {
  const c = config(settings);
  const r = await fetch(`${c.base}/models`, { headers: c.headers, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw fail(502, `Провайдер ответил ${r.status}`);
  return ((await r.json()).data || []).map((m) => m.id);
}

// вложения хранятся в нейтральном виде, у каждого провайдера свой формат
const part = (p, anthropic) => {
  if (p.type === 'image') return anthropic ? { type: 'image', source: { type: 'base64', media_type: p.mime, data: p.data } } : { type: 'image_url', image_url: { url: `data:${p.mime};base64,${p.data}` } };
  if (p.type === 'pdf') return anthropic ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: p.data } } : { type: 'file', file: { filename: p.name, file_data: `data:application/pdf;base64,${p.data}` } };
  return { type: 'text', text: String(p.text ?? '') };
};
const wire = (messages, anthropic) => messages.map((m) => (Array.isArray(m.content) ? { ...m, content: m.content.map((p) => part(p, anthropic)) } : m));

/** Гонит ответ модели в onText. Живёт, пока жив signal, а не соединение с браузером. */
export async function aiRun(settings, { system, messages }, signal, onText) {
  const c = config(settings);
  if (!c.model) throw fail(400, 'Выбери модель в Настройки → ИИ');
  const r = await fetch(`${c.base}/${c.anthropic ? 'messages' : 'chat/completions'}`, {
    method: 'POST', headers: c.headers, signal,
    body: JSON.stringify(c.anthropic
      ? { model: c.model, max_tokens: +process.env.AI_MAX_TOKENS || 32000, system, messages: wire(messages, true), stream: true }
      : { model: c.model, stream: true, messages: [{ role: 'system', content: system }, ...wire(messages, false)] }),
  }).catch(() => { throw fail(502, 'Не достучался до провайдера ИИ'); });
  if (!r.ok) throw fail(502, `ИИ ${r.status}: ${(await r.text()).slice(0, 300)}`);
  let buf = '';
  let cut = false;
  const dec = new TextDecoder();
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      try {
        const d = JSON.parse(line.slice(5));
        if (d.delta?.stop_reason === 'max_tokens' || d.choices?.[0]?.finish_reason === 'length') cut = true;
        const text = c.anthropic ? d.delta?.text : d.choices?.[0]?.delta?.content;
        if (text) onText(text);
      } catch { /* [DONE] и прочий шум */ }
    }
  }
  return { cut };
}

/** Для ИИ внутри редактора: стрим прямо в ответ. */
export async function aiChat(settings, body, res) {
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  const head = () => { if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }); };
  await aiRun(settings, body, abort.signal, (t) => { head(); res.write(t); });
  head(); res.end();
}
