# Архитектура и проверка

## Компоненты

```mermaid
flowchart LR
    Shopper["Покупатель"] --> Web["Next.js · сайт, Mini App и админка"]
    Shopper --> Bot["Telegram-бот"]
    Web --> Payment["ЮMoney или ЮKassa"]
    Payment --> Web
    Bot <--> Worker["Обработчик Telegram и доставки"]
    Web <--> Data["SQLite и защищённые PDF"]
    Worker <--> Data
    Worker --> Mail["SMTP"]
```

Веб-приложение создаёт заказы, принимает подтверждения провайдеров и выдаёт PDF после проверки прав. Обработчик получает обновления Telegram и запускает отложенную отправку. SQLite хранит заказы, платежи, настройки, очередь и историю. Файлы располагаются в `DATA_DIR/books`, отдельно от `public`.

## Состояния заказа и доставка

1. При создании заказа фиксируются сумма, валюта и идентификатор версии PDF. Состояние заказа — `pending`.
2. Подписанное уведомление ЮMoney, сверка с API ЮKassa или подтверждение Telegram Stars переводят подходящий заказ в `paid`. Проверяются провайдер, сумма и валюта. При несовпадении платёж сохраняется для проверки.
3. Для оплаченного заказа создаются задания доставки по указанному email или привязанному Telegram. Повтор того же подтверждения не создаёт ещё одну запись платежа и задание на выдачу.
4. При скачивании сервер сверяет токен с заказом, проверяет статус и читает привязанную версию PDF. В базе хранятся хеши токенов. Ссылки имеют срок действия. После распознанного возврата статус меняется на `refunded`, скачивание закрывается.
5. Обработчик отмечает отправленные задания и повторяет временные ошибки. Окончательный отказ отображается в админке с причиной. Ссылку или файл можно вручную отправить снова на сохранённый контакт покупателя.

Mini App передаёт серверу подписанные данные `initData`. Сервер связывает их с Telegram ID и проверяет давность подписи, а при скачивании дополнительно проверяет, что заказ принадлежит этому пользователю. [Проверка данных Mini App](https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app)

## Основные адреса

| Адрес | Назначение |
| --- | --- |
| `/` | Витрина и форма заказа |
| `POST /api/checkout` | Создание веб-заказа |
| `GET /checkout` | Страница перехода к оплате через кошелёк ЮMoney |
| `GET /order` | Статус покупки и выдача доступа |
| `GET /api/download` | Защищённое скачивание PDF или тестового файла |
| `/recover`, `POST /api/recover` | Восстановление по email при подключённой почте |
| `POST /api/claim` | Одноразовая ссылка для привязки заказа к Telegram |
| `POST /api/order-email` | Добавление email к оплаченной покупке сайта |
| `POST /api/payments/yoomoney` | Подписанные HTTP-уведомления кошелька ЮMoney |
| `POST /api/payments/yookassa` | События ЮKassa и последующая сверка по API |
| `/mini`, `POST /api/mini` | Mini App и операции с подписанной Telegram-сессией |
| `/admin`, `/admin/terms` | Панель продавца и закрытый предпросмотр условий |
| `/terms` | Опубликованные условия покупки |

Браузерные формы используют проверку `Origin`. Уведомления от платёжных систем проходят собственную проверку. Страницы заказов, Mini App и админка закрыты от индексации.

## Где в коде

| Каталог и файл | Ответственность |
| --- | --- |
| [`app/`](../app/) | Страницы Next.js, маршруты API, форма заказа, Mini App |
| [`server/store.mjs`](../server/store.mjs) | Схема SQLite, транзакции, платежи, очередь и доступ |
| [`server/payments.mjs`](../server/payments.mjs), [`server/stars.mjs`](../server/stars.mjs) | Подтверждение и выставление платежей |
| [`server/admin.mjs`](../server/admin.mjs), [`public/admin-navigation.js`](../public/admin-navigation.js) | Панель продавца и навигация |
| [`server/bot.mjs`](../server/bot.mjs), [`server/telegram.mjs`](../server/telegram.mjs) | Команды, Bot API и работа с прокси |
| [`server/delivery.mjs`](../server/delivery.mjs), [`server/mail.mjs`](../server/mail.mjs) | Отправка по email и в Telegram |
| [`worker/commerce.mjs`](../worker/commerce.mjs) | Опрос Telegram и обработка очереди |
| [`test/`](../test/) | Unit-тесты и интеграционный стенд |

## Проверки

```bash
npm ci
npm run check
npm test
npm run build
```

`npm test` использует временные базы, тестовые PDF и локальные имитаторы. В [VPS checks](../.github/workflows/vps.yml) GitHub Actions дополнительно собирает контейнеры, тестирует HTTP-заказ, подписи ЮMoney, оплату через бота и Mini App, восстановление истории после пересоздания контейнеров и закрытие доступа при возврате.

Для полного прогона вручную возьмите отдельную временную копию репозитория без боевого `.env`. Понадобятся Docker Compose, Node.js 24+ и свободные локальные порты 4328 и 4329.

```bash
npm ci
cp test/container.env .env
printf 'FIXTURE_USER=%s:%s\n' "$(id -u)" "$(id -g)" >> .env
node test/telegram-gateway.mjs certificates .test-certs

qa_project="zakupka-qa-$(date +%s)"
qa_compose() { docker compose -p "$qa_project" -f compose.yaml -f test/container.compose.yaml "$@"; }
qa_compose build app
qa_compose up -d --no-build telegram-fixture app jobs
node test/vps-http-smoke.mjs
node test/vps-telegram-smoke.mjs buy
qa_compose up -d --no-build --force-recreate app jobs
node test/vps-telegram-smoke.mjs recover
qa_compose down --volumes
```

Для диагностики перед остановкой используйте `qa_compose logs app jobs telegram-fixture`. Полная последовательность проверок находится в [файле рабочего процесса](../.github/workflows/vps.yml).

## Частые проблемы

| Симптом | Что проверить |
| --- | --- |
| `403` при переходе к оплате | Схема и домен в браузере должны совпадать с `PUBLIC_ORIGIN`. Веб-прокси должен сохранять `Referrer-Policy: strict-origin` и корректно проксировать HTTPS |
| Chrome предлагает повторно отправить старую форму | Откройте свежую витрину или `/order` в том же браузере. Текущий поток возвращает на отдельную GET-страницу `/checkout` |
| Тест уведомления ЮMoney прошёл, заказ ещё ожидает | Тест проверяет доставку и подпись. Для оплаты нужен связанный с заказом платёж с правильной меткой, валютой и суммой |
| PDF недоступен или загрузка обрывается | Проверьте статус заказа, срок ссылки, наличие версии PDF и соответствие размера файла записи в базе. При сетевых обрывах проверьте прямой HTTPS-доступ и полную загрузку по нему. [DNS и проксирование Cloudflare](https://developers.cloudflare.com/dns/proxy-status/) |
| Поле email отсутствует | Проверьте включение SMTP в `/admin#email` и состояние отправителя. При выключенной почте доступна выдача со страницы заказа или через Telegram |
| Mini App пишет «Откройте приложение через Telegram» | Запустите Mini App из бота. Проверьте HTTPS-адрес, токен нужного бота и актуальность подписи |
| Оплата в Stars недоступна | Проверьте PDF, цену Stars, публикацию условий, токен бота и рабочий маршрут к Telegram |
| Доставка надолго стоит в очереди | Проверьте работу обработчика, соединение с SMTP или Telegram и последнюю ошибку в журнале доставки |
