# Запуск и развёртывание

Магазину нужны два процесса и постоянное хранилище. Веб-приложение обслуживает страницы, админку и уведомления о платежах. Обработчик обслуживает Telegram и очередь доставки. Оба процесса работают с одним каталогом данных на локальном диске.

## Разработка на компьютере

1. Установите Node.js 24+ и npm. Скопируйте `.env.example` в `.env`.
2. Выполните `npm ci` и `npm run dev`. По умолчанию сайт доступен по `http://127.0.0.1:3000`.
3. Для входа в `/admin` задайте `ADMIN_PASSWORD` и `ADMIN_SESSION_SECRET`. Подойдёт отдельный случайный секрет, созданный локально.

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Второй процесс запустите командой `npm run worker`, когда хотите проверить обработчик. Для тестов Telegram на компьютере используйте отдельную конфигурацию из [инструкции по проверкам](architecture.md#проверки). Список переменных есть в [конфигурации](configuration.md).

## Docker Compose с Caddy

Подготовьте VPS с Docker и Compose. Направьте DNS домена на VPS и откройте входящие порты 80 и 443 для Caddy.

1. В рабочей копии создайте `.env` из шаблона.
2. Установите `PUBLIC_HOST=book.example.org`, `PUBLIC_ORIGIN=https://book.example.org`, пароль и отдельный секрет сессии. Используйте свой домен.
3. Запустите сервисы.

```bash
docker compose up -d --build
docker compose ps
docker compose logs --tail=80 app jobs caddy
```

`caddy` поднимает HTTPS и проксирует запросы к `app`. Сервисы `app` и `jobs` используют том `application_data`, установленный в `/data`. Caddy отдельно хранит сертификаты и конфигурацию. Исходный PDF загружается через админку.

## VPS с действующим Nginx

Если на сервере уже работает Nginx, выделите магазину отдельный виртуальный хост, пользователя, каталог данных и свободный адрес на loopback. Порты 80 и 443 остаются у действующего прокси. Внешний HTTPS-адрес пропишите одинаково в конфигурации магазина и в кабинете провайдера.

1. Соберите приложение под Node.js 24 в отдельном каталоге релиза командами `npm ci` и `npm run build`.
2. Настройте два сервиса systemd с одним `EnvironmentFile` и постоянным `DATA_DIR`. Укажите владельца каталога данных как пользователя обоих сервисов. Файл окружения с секретами доступен администратору сервера.
3. Запустите веб-приложение на свободном loopback-порту и обработчик отдельной командой. В unit-файлах укажите абсолютный путь к Node.js.

```bash
node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 38731
node worker/commerce.mjs
```

В HTTPS-блоке виртуального хоста задайте проксирование на выбранный порт.

```nginx
location / {
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_pass http://127.0.0.1:38731;
}
```

Для загрузки PDF размером до 20 МБ задайте в блоке магазина `client_max_body_size 22m;`. Сохраните политику `Referrer-Policy: strict-origin` для страниц магазина. Она позволяет браузеру отправить заголовок `Origin` при оформлении заказа и ограничивает раскрытие пути страницы. Проверьте конфигурацию Nginx перед её применением и убедитесь, что остальные виртуальные хосты доступны.

### Пример служб systemd

В примере `/opt/bolshaya-zakupka/current` — ссылка на собранный релиз. Файл `shop.env` задаёт `DATA_DIR=/var/lib/bolshaya-zakupka` и остальные переменные из [конфигурации](configuration.md). Каталог данных принадлежит пользователю магазина. Для файла окружения используйте права `0600` и владельца `root`. Подставьте абсолютный путь к установленному Node.js.

`bolshaya-zakupka-web.service`

```ini
[Unit]
Description=Bolshaya Zakupka web
After=network-online.target

[Service]
User=bolshaya-zakupka
Group=bolshaya-zakupka
WorkingDirectory=/opt/bolshaya-zakupka/current
EnvironmentFile=/etc/bolshaya-zakupka/shop.env
Environment=NODE_ENV=production
UMask=0077
ExecStart=/usr/local/bin/node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 38731
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Для `bolshaya-zakupka-worker.service` используйте те же параметры с отдельным описанием. Замените `ExecStart` и добавьте `TimeoutStopSec`.

```ini
ExecStart=/usr/local/bin/node worker/commerce.mjs
TimeoutStopSec=65
```

После установки unit-файлов перечитайте конфигурацию systemd и запустите обе службы. Для диагностики проверьте состояние и последние записи обоих процессов.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now bolshaya-zakupka-web bolshaya-zakupka-worker
sudo systemctl status bolshaya-zakupka-web bolshaya-zakupka-worker
sudo journalctl -u bolshaya-zakupka-web -u bolshaya-zakupka-worker -n 80
```

## Порядок ввода в работу

1. Войдите в `/admin`, загрузите PDF и проверьте цену, способы и режимы доставки.
2. Добавьте поддержку, опубликуйте условия покупки и подключите выбранные [платёжные каналы](payments.md).
3. При необходимости включите отправку писем в [настройках почты](admin.md#почта-и-шаблон-письма).
4. Проверьте главную, вход в админку, опубликованные условия и `/mini` по HTTPS. В кабинете ЮMoney отправьте тестовое HTTP-уведомление. В Telegram проверьте кнопку «Открыть книгу» и команду `/support`.
5. Проверьте на тестовой покупке или на согласованной контрольной оплате переход на страницу заказа и скачивание полного файла. Для Telegram проверьте появление заказа в истории покупок.

## Обновление и резервная копия

Снимайте резервную копию всего `DATA_DIR` согласованно, остановив веб-приложение и обработчик перед копированием. В ней должны быть SQLite и все версии PDF. Храните отдельно секреты окружения, в том числе исходный `ADMIN_SESSION_SECRET`. Он нужен для расшифровки платёжных профилей и пароля SMTP после восстановления.

Пример копирования тома Compose из корня проекта в оболочке Linux. Для каждой копии используйте отдельное имя.

```bash
umask 077
mkdir -p backup
docker compose stop app jobs
docker compose run --rm --no-deps --user 0:0 -v "$PWD/backup:/backup" app tar -C /data -czf "/backup/shop-$(date +%Y%m%d-%H%M%S).tar.gz" .
docker compose start app jobs
```

При восстановлении разверните архив в чистом каталоге или отдельном томе. Убедитесь, что оба процесса имеют права на запись. Проверьте открытие заказов, доступность связанных PDF, платёжные профили и настройки почты до переключения рабочего домена.

Для обновления Compose используйте `docker compose up -d --build` в выбранной версии исходников с действующим постоянным томом.

При установке с systemd соберите новую версию в отдельном каталоге. Сохраните путь к текущему релизу, остановите обработчик и переключите ссылку `current` на новый каталог. Перезапустите веб-службу, проверьте сайт и запустите обработчик. При сбое верните ссылку на предыдущий релиз и повторите запуск служб магазина. Рабочая база остаётся в постоянном каталоге. Порядок обновления данных сверяйте с миграциями конкретного релиза.

Для одного токена бота запускайте один обработчик `getUpdates`. Сайт и обработчик могут работать одновременно с одним SQLite на локальном диске.
