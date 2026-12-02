# Большая закупка

Лендинг электронной кулинарной книги о домашних заготовках. На странице есть описание книги, раскрывающиеся списки блюд и оформление заказа за 1 000 ₽. Покупатель платит российской банковской картой на странице ЮKassa и скачивает PDF после подтверждения платежа.

## Локальный запуск

Нужны Node.js 22.13+ и npm. Для просмотра лендинга учётные записи Cloudflare и ЮKassa не требуются.

```bash
npm ci
npm run dev
```

Откройте `http://127.0.0.1:5173`. Кнопка оплаты недоступна, пока платёжное окружение не настроено. Образец локальной конфигурации находится в [`.dev.vars.example`](.dev.vars.example).

Команды для проверки кода и собранного Worker.

```bash
npm run check
npm run build
npm start
```

Готовая сборка будет доступна на `http://127.0.0.1:4173`. Для проверки упаковки Worker без публикации выполните `npm run deploy -- --dry-run` после сборки.

## Публикация на Cloudflare Workers

1. Войдите в Cloudflare командой `npx wrangler login` и включите R2 для своего аккаунта. Создайте закрытый бакет `bolshaya-zakupka-private`. Если выбрали другое имя, укажите его в [`wrangler.jsonc`](wrangler.jsonc), сохранив имя привязки `BUCKET`. [Команды Wrangler для R2](https://developers.cloudflare.com/r2/reference/wrangler-commands/).
2. Соберите и разверните Worker командами `npm run build` и `npm run deploy`. Скопируйте HTTPS-адрес Worker или подключённого домена.
3. Подключите магазин ЮKassa и задайте переменные в разделе **Settings → Variables and Secrets** у Worker. Сначала используйте тестовый магазин. [Регистрация в ЮKassa](https://yookassa.ru/docs/support/merchant/payments/implement/start), [переменные и секреты Workers](https://developers.cloudflare.com/workers/configuration/secrets/).
4. Загрузите оригинальный PDF в закрытый бакет с ключом `books/bolshaya-zakupka.pdf`. В команде ниже подставьте путь к файлу за пределами репозитория и имя вашего бакета.

   ```bash
   npx wrangler r2 object put bolshaya-zakupka-private/books/bolshaya-zakupka.pdf --file "/path/to/book.pdf" --content-type application/pdf --remote
   ```

5. Проверьте тестовую покупку, возврат на страницу заказа и скачивание тестового файла. Затем укажите данные активного магазина, настройте выдачу чеков для своего сценария и установите `CHECKOUT_MODE=live`. [Тестирование ЮKassa](https://yookassa.ru/developers/payment-acceptance/testing-and-going-live/testing).

### Настройки Worker

| Переменная | Значение |
| --- | --- |
| `CHECKOUT_MODE` | `test` для тестового магазина или `live` для продаж. |
| `CHECKOUT_ORIGIN` | HTTPS-адрес лендинга без пути и завершающего слеша. |
| `YOOKASSA_SHOP_ID` | Идентификатор магазина `shopId`. |
| `YOOKASSA_SECRET_KEY` | Секретный API-ключ того же магазина. Тип переменной в Cloudflare — **Secret**. |
| `RECEIPT_MODE` | `yookassa`, если приложение передаёт данные для чека в ЮKassa. `seller`, если чек оформляется вне приложения. В режиме `live` значение обязательно. |
| `RECEIPT_VAT_CODE`, `RECEIPT_SUBJECT` | Код ставки и признак предмета расчёта для настроенного сценария `yookassa`. [Справочник ЮKassa](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/parameters-values). |

## Как работает заказ

- `POST /api/checkout` создаёт платёж и отправляет покупателя в ЮKassa. Идентификатор заказа и идентификатор платежа хранятся в закрытом R2.
- `/order` проверяет статус платежа через API ЮKassa. Ссылка на заказ служит ключом к скачиванию. В том же браузере можно открыть последний заказ с лендинга.
- `GET /api/download` повторно проверяет платёж, сумму, валюту и возврат перед выдачей. В режиме `test` успешный заказ получает текстовый тестовый файл. В режиме `live` подтверждённый заказ получает PDF из R2.

## Где редактировать

| Файл | Содержимое |
| --- | --- |
| [`app/page.tsx`](app/page.tsx) | Тексты, подписи и цена на лендинге. |
| [`app/menu.ts`](app/menu.ts) | Список блюд и объёмы заготовок. |
| [`app/globals.css`](app/globals.css) | Цвета, типографика и адаптивная раскладка. |
| [`lib/checkout.ts`](lib/checkout.ts) | Сумма платежа, обращения к ЮKassa и проверки заказа. При изменении цены обновите также цену на лендинге. |
| [`public/media/`](public/media/) | Обложка и фотографии для лендинга. |

Шрифты Cormorant Garamond и Manrope поставляются с лицензиями SIL Open Font License в [`public/fonts/`](public/fonts/). Платный PDF хранится в R2, секреты — в переменных Worker.
