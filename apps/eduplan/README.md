# EduPlan

Автономный редактор учебных планов в текстовом формате TXT (30 недель).

- Импорт TXT и перетаскивание файла; экспорт с сохранением исходного формата.
- Редактирование дисциплин, преподавателей, аудиторий, особенностей и недельной нагрузки.
- Очистка чисел, отмена действий, суммирование по строкам и столбцам.
- Переключение групп, общий режим с фильтрами, настраиваемая подсветка по «Особ-ти».
- Светлая и тёмная темы, автосохранение в IndexedDB.

## Запуск и сборка

Входная точка: `index.html`. Исходники: `src/index.html`, `src/style.css`, `src/app.js`.

```sh
python3 apps/eduplan/build.py
python3 apps/eduplan/build.py --check
node --check apps/eduplan/src/app.js
python3 apps/eduplan/build.py --output dist/eduplan.html
```

Сборка не требует npm и внешних зависимостей. Откройте готовый HTML в браузере или запустите в корне репозитория `python3 -m http.server 8000` и перейдите на `http://localhost:8000/apps/eduplan/`.

- Онлайн: https://meshcheryakovaa.github.io/eduproject/apps/eduplan/
- Автономный файл: https://meshcheryakovaa.github.io/eduproject/apps/eduplan/eduplan.html
- Артефакт сборки: EduPlan-standalone в GitHub Actions.

Данные хранятся в IndexedDB `eduproject:eduplan`, настройки localStorage используют префикс `eduproject:eduplan:`. Данные не отправляются на сервер. Локальный файл и Pages могут иметь разные хранилища; переносите планы через экспорт/импорт TXT. При недоступности IndexedDB используйте ручной экспорт. Исходная строка баланса не заменяется расчётной суммой подгрупп.

Реальные учебные планы не входят в публичный репозиторий.
