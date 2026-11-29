# Warrantly — чеки и гарантии

Структура:
- `logo/` — логотип: `mark.svg` (знак), `logo-full.svg` / `logo-full.png` (знак + надпись)
- `app/` — само приложение (один общий код для ПК и телефона). Открывается в любом браузере: `app/index.html`
- `desktop/` — настольная версия (Electron) для Windows / macOS / Linux
- `mobile/` — мобильная версия (Capacitor) для Android / iOS
- `site/` — сайт-визитка в виде презентации

## Запуск без сборки
Откройте `app/index.html` в Chrome / Edge. Если выложить папку `app` на любой хостинг с https
(GitHub Pages, Netlify), её можно установить как приложение: на телефоне «На экран Домой»,
на ПК — значок установки в адресной строке. Работает офлайн.

## ПК (Electron)
Нужен Node.js 18+.
    cd desktop
    npm install
    npm start              # запустить
    npm run build:win      # собрать установщик .exe (в папку desktop/dist)
    npm run build:mac      # .dmg (только на Mac)
    npm run build:linux    # .AppImage
Окно при закрытии сворачивается в трей, в меню трея можно включить автозапуск —
тогда напоминания приходят, даже если окно не открыто.

## Телефон (Capacitor)
Нужны Node.js 18+, Android Studio (для Android) или Xcode (для iPhone, только на Mac).
    cd mobile
    npm install
    npx cap add android    # один раз
    npm run android        # откроет проект в Android Studio → Run или Build APK
    npx cap add ios        # один раз
    npm run ios            # откроет проект в Xcode

Горячие клавиши на ПК: N — новый чек, / — поиск, Esc — назад, Ctrl+Enter — сохранить,
Ctrl+V — вставить фото чека из буфера обмена.
