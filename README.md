# Дом на Хвойной

## Requirements
- Node.js 20+
- PostgreSQL

## Local
1. `npm ci`
2. `npm start`

## Environment variables
Create a local `.env` file from `.env.example` and set:
- `DATABASE_URL`
- `OWNER_PHONE`
- `OWNER_PASSWORD`
- `PORT`
- `NODE_ENV`
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_OWNER_CHAT_ID`
- `TELEGRAM_OWNER_USER_ID` — Telegram user ID allowed to use booking buttons; required for group chats
- `TELEGRAM_WEBHOOK_SECRET`
- `MAIL_USER` — Mail.ru sender address
- `MAIL_APP_PASSWORD` — Mail.ru external application password
- `MAIL_TO` — booking notification recipient address

No real secrets should be committed to the repository.

## Database
- `schema.sql` creates the database structure.
- `seed.sql` contains only demo data for local/demo development.
- `seed.sql` must not be run against production.

## Amvera
For deployment, set the required environment variables in the Amvera UI and keep secrets as protected values:
- `OWNER_PASSWORD` — set as SECRET
- `TELEGRAM_BOT_TOKEN` — set as SECRET
- `TELEGRAM_WEBHOOK_SECRET` — set as SECRET
- `DATABASE_URL` — preferably set as SECRET
- `OWNER_PHONE` — can be a normal variable or a secret
- `TELEGRAM_OWNER_CHAT_ID` — the owner's private chat ID or the notification group ID
- `TELEGRAM_OWNER_USER_ID` — the owner's Telegram user ID; required when notifications go to a group
- `MAIL_USER` — Mail.ru sender address
- `MAIL_APP_PASSWORD` — Mail.ru external application password; set as SECRET
- `MAIL_TO` — booking notification recipient address

Then run:
- `npm ci`
- `npm start`
- `PORT` as the exposed port value

The owner-only `/api/telegram` action `webhookInfo` checks the configured webhook URL and registered commands without exposing the bot token. The owner's Telegram settings include a reconnect action that registers the webhook using `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET`, then displays the sanitized `getWebhookInfo` result. In the owner's private chat, `/start` removes the legacy reply keyboard without affecting inline booking buttons. Failed outbox messages retry automatically with increasing delays for up to eight delivery attempts and remain available for manual retry.

Booking email notifications use `smtp.mail.ru` over SSL/TLS on port 465. All three `MAIL_*` variables must be set in Amvera to enable them; they are not stored in PostgreSQL. Booking email is dispatched after the booking transaction commits and does not delay the guest response. The owner can send a test message from the «Уведомления на почту» section in the owner cabinet.

## Notes
- `schema.sql` creates the production database structure.
- `seed.sql` is only for local/demo use and must not be run in production.
- The frontend is preserved as a static build and should not be redesigned in this pass.


## Avito iCal synchronization
- Source: https://www.avito.ru/calendars-export/80/92/8095324792.ics (owner explicitly approved publishing). Optional override: AVITO_ICAL_URL.
- Imports occupied **nights** only, not guest details, prices or bookings. DTEND is exclusive: check-out day remains open.
- Polls at startup and every 15 minutes. Stores ranges in PostgreSQL in avito_calendar_blocks, separate from calendar_blocks, bookings and rewards.
- Failed updates preserve last good dates. An unexpectedly empty feed requires two consecutive successful empty imports to clear a nonempty calendar.
- Owners see sync status in the availability editor, and can manually request POST /api/admin/avito-sync.
- If Avito blocks fetching, prior data remain and an error appears in the owner panel. Check live imports after deployment.
- Sync is one-way: website reservations are not exported to Avito. Manually blocked nights must be reopened manually.

## Бесплатная индексация Яндекса и Google (2026-11-07)
- Главная страница содержит WebSite и LodgingBusiness JSON-LD, SEO-title/description и ссылку на настоящее объявление Авито. Видимый дизайн не меняется.
- В sitemap.xml указан адрес главной и 16 изображений дома. [Аудит индексации и поисковых запросов от 8 декабря 2026](docs/search-audit-2026-12-08.md).
- Яндекс: бесплатный IndexNow. Проверочный файл лежит в public/, уведомление об изменении сайта отправляется после запуска и проверяется раз в 6 часов, пока Yandex не подтвердит ключ. Ошибки не мешают работе бронирований.
- Google: для обычной страницы используйте Google Search Console. IndexNow не отправляет данные Google. Добавьте https://собери-своих.рф/sitemap.xml и запросите переобход главной через «Проверка URL», если это нужно.
- Яндекс Вебмастер: проверьте регион Екатеринбург, привяжите действующую Яндекс.Метрику 114076900, убедитесь, что sitemap.xml в разделе «Файлы Sitemap» принят.
- Обновления в GitHub не гарантируют размещение на Amvera. Проверяйте опубликованный сайт и ответы роботов в кабинетах.
- Не размещайте фиктивные отзывы, ключевые слова, скрытый SEO-текст или дверные страницы.


## Расчётный доход по занятым ночам (админка)
В конце кабинета владельца показывается аналитика по календарю Авито, подтверждённым бронированиям сайта и ручным отметкам. Доступна только после авторизации владельца через существующий защищённый API занятости.

- Формула для **каждой** занятой ночи: (установленный тариф за ночь − 3 000 ₽) / 2. Результаты суммируются, приоритет источников: брони сайта → Авито → ручные брони → ручные блокировки, без двойного подсчёта.
- Периоды: 7 дней, месяц, 3 месяца, полгода, год; выбор конечного месяца. В коротких периодах — дневная диаграмма, в длинных — месячная, плюс сравнение месяцев.
- По умолчанию учитываются вручную закрытые ночи, но их можно отключить. Будущие закрытые даты по умолчанию исключены; есть переключатель для просмотра ожидаемого результата.
- Бесплатные бонусные ночи исключаются из дохода. Источники и совпадения отображаются отдельно.
- Это **оценка**, а не подтверждённый полученный доход: нет подтверждения платежей, реальных скидок/доплат, истории смены цен и архивного iCal. Прошлые периоды могут быть неполными, если старые даты исчезли из экспорта Авито или ранее были освобождены в системе.
- Исторические цены считаются по действующему сейчас тарифу соответствующей даты. Для фактической выручки в будущем необходим отдельный реестр оплат/архив цены при подтверждении брони.
- Дизайн публичного сайта, гостевой календарь и действия с бронированиями не изменяются.
