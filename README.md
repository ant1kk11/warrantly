# Warrantly — чеки и гарантии

Хранит чеки и документы на покупки, считает дни до конца гарантии и напоминает о них заранее.

## Где открыть

| | |
|---|---|
| Сайт | https://ant1kk11.github.io/warrantly/ |
| Приложение в браузере (ПК, телефон, iPhone) | https://ant1kk11.github.io/warrantly/app/ |
| Windows | [Warrantly-Setup.exe](https://github.com/ant1kk11/warrantly/releases/latest/download/Warrantly-Setup.exe) |
| macOS | [Warrantly.dmg](https://github.com/ant1kk11/warrantly/releases/latest/download/Warrantly.dmg) |
| Linux | [Warrantly.AppImage](https://github.com/ant1kk11/warrantly/releases/latest/download/Warrantly.AppImage) |
| Android | [Warrantly.apk](https://github.com/ant1kk11/warrantly/releases/latest/download/Warrantly.apk) |

На iPhone откройте приложение в Safari → «Поделиться» → «На экран „Домой“».

## Как устроен проект

- `index.html` — сайт-презентация
- `app/` — приложение (один код для всех устройств), работает и без интернета
- `desktop/` — оболочка Electron для Windows, macOS и Linux (трей, автозапуск)
- `mobile/` — оболочка Capacitor для Android (уведомления о сроках)
- `logo/` — логотип
- `scripts/vendor.sh` — скачивает шрифты и библиотеку чтения QR-кодов для офлайн-режима
- `.github/workflows/` — автоматическая публикация сайта и сборка установщиков при каждом изменении

## Функции

- Чеки-талоны с отрывным корешком: сколько дней гарантии или возврата осталось
- Чтение QR-кода кассового чека: дата и сумма заполняются сами
- Отдельный срок возврата (7, 14, 30 дней)
- Журнал ремонтов: счётчик 45 дней и продление гарантии на время ремонта
- Претензия продавцу по Закону о защите прав потребителей
- Печать и PDF: сведения о покупке, претензия и фото чека одним файлом
- Лента сроков по месяцам и экспорт в календарь (.ics)
- Напоминания: системные уведомления на ПК и Android
- Код-пароль, тёмная тема, поиск, фильтры, резервная копия

## Сборка вручную

Нужен Node.js 20.

    bash scripts/vendor.sh
    cd desktop && npm install && npm start      # запустить ПК-версию
    cd desktop && npm run dist                  # собрать установщик
