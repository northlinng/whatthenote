# what the note?!

Self-hosted заметки в духе Notion: PWA, работает офлайн, данные — на твоём сервере.

## Что умеет
- **Редактор**: `/`-меню, заголовки, списки, чек-листы, тогглы, цитаты, выноски, код с подсветкой, таблицы, колонки, картинки, файлы/видео/аудио, подстраницы и ссылки на страницы, цвета, перетаскивание блоков.
- **Базы данных**: таблица, доска, список, галерея, календарь; свойства (текст, число, выбор, статус, дата, чекбокс, ссылка, email, телефон, люди, связь, создано/изменено), фильтры, сортировки.
- **Календарь** по всем датам из всех баз: 3/5 дней, неделя, месяц.
- **Офлайн**: весь воркспейс лежит на устройстве, правки сливаются (CRDT, Yjs), когда появляется сеть.
- **Аккаунты и воркспейсы**: инвайты, роли владелец / редактор / читатель.
- Шаблоны, избранное, корзина, комментарии, полнотекстовый поиск, тёмная тема.
- **Импорт**: Markdown, HTML, TXT, CSV, ZIP из Notion, бэкап JSON. **Экспорт**: Markdown, HTML, CSV, ZIP, JSON, PDF через печать.
- **ИИ**: Claude, OpenAI, Gemini, OpenRouter, Groq или любой OpenAI-совместимый (Ollama). Ключ хранится на сервере.

## Чего нет (по сравнению с Notion)
Формулы и rollup, живые курсоры соавторов, публичные страницы по ссылке, история версий, веб-клиппер, уведомления, сторонние интеграции.

## Установка на VPS
Нужны Docker и домен с A-записью на сервер. **Без HTTPS PWA и офлайн на iPhone не работают.**

```sh
git clone https://github.com/northlinng/whatthenote && cd whatthenote
cp .env.example .env    # вписать DOMAIN
```

**Порты 80/443 свободны** — Caddy сам выпустит сертификат:
```sh
docker compose --profile caddy up -d --build
```

**Уже стоит nginx** — поднимаем только приложение (слушает `127.0.0.1:3000`, порт меняется через `APP_PORT`):
```sh
docker compose up -d --build
```
```nginx
server {
  server_name note.example.com;
  client_max_body_size 60m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;   # живой синк и стрим ИИ
    proxy_read_timeout 1h;
  }
}
```
Затем `sudo certbot --nginx -d note.example.com`.

Сразу зайди и зарегистрируйся: **первый аккаунт становится админом**.

## iPhone
Safari → открыть сайт → «Поделиться» → «На экран „Домой“». Открой и залогинься уже в установленном приложении, дай ему один раз синхронизироваться.

## Обновление и бэкап
```sh
git pull && docker compose up -d --build          # добавь --profile caddy, если используешь Caddy
docker compose stop app && docker compose cp app:/data ./backup && docker compose start app
```

## Разработка
Node 24+ (нужен встроенный `node:sqlite`).
```sh
npm ci && npm run build && npm start   # http://localhost:3000
npm test                               # e2e в Chromium (npx playwright install chromium)
```
