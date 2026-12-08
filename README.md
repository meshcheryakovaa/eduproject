# EduProject

Монорепозиторий независимых образовательных мини-приложений. Единая стартовая страница служит каталогом, каждое приложение имеет собственный URL и код.

## Структура

```text
eduproject/
├── index.html             # Каталог приложений
├── apps.js                # Реестр опубликованных приложений
├── apps/
│   ├── _template/         # Шаблон нового приложения
│   ├── edugraph/          # Редактор календарных учебных графиков
│   ├── eduplan/           # Редактор учебных планов
│   └── eduprint/          # Подготовка расписания к печати
├── assets/
│   └── portal.css         # Оформление каталога
├── shared/                # Необязательные общие модули
├── docs/                  # Документация проекта
├── AGENTS.md              # Правила для разработчиков и ИИ
└── .nojekyll              # Публикация статических файлов
```

## Добавление приложения

1. Скопируйте `apps/_template/` в `apps/<slug>/`, где slug — уникальное имя в нижнем регистре латиницей, например `schedule-viewer`.
2. Реализуйте приложение в его собственной папке. Входная точка — `index.html`.
3. Добавьте запись в `apps.js`: id, name, description.
4. Проверьте запуск из вложенного URL и работу браузерного хранилища.

Не добавляйте шаблон в реестр рабочих приложений.

## Запуск

В корне репозитория: `python -m http.server 8000`. Откройте http://localhost:8000/.

## GitHub Pages

В Settings → Pages → Build and deployment → Source выберите **GitHub Actions**. Запустите [Build mini-apps and deploy EduProject](https://github.com/meshcheryakovaa/eduproject/actions/workflows/edugraph.yml) кнопкой Run workflow на ветке main. При последующих изменениях main сборка запускается автоматически.

Workflow проверяет исходники и воспроизводимость автономных HTML EduGraph и EduPlan, проверяет EduPrint. Формирует `edugraph.html`, `eduplan.html` и `eduprint.html`, сохраняет их в артефактах `EduGraph-standalone` (с шаблоном JSON) `EduPlan-standalone` и `EduPrint-standalone`, публикует весь каталог после включения Pages. Пока Pages отключён, выполняется только сборка.

После успешной публикации:

- Каталог: https://meshcheryakovaa.github.io/eduproject/
- Приложение: https://meshcheryakovaa.github.io/eduproject/apps/<slug>/
- EduGraph: https://meshcheryakovaa.github.io/eduproject/apps/edugraph/
- Автономный EduGraph: https://meshcheryakovaa.github.io/eduproject/apps/edugraph/edugraph.html
- EduPlan: https://meshcheryakovaa.github.io/eduproject/apps/eduplan/
- Автономный EduPlan: https://meshcheryakovaa.github.io/eduproject/apps/eduplan/eduplan.html

- EduPrint: https://meshcheryakovaa.github.io/eduproject/apps/eduprint/
- Автономный EduPrint: https://meshcheryakovaa.github.io/eduproject/apps/eduprint/eduprint.html

Все приложения публикуются одним сайтом. Используйте относительные пути. Данные разных приложений разделяются именами IndexedDB и префиксами localStorage, а не адресными путями. GitHub Pages не предоставляет серверную часть и не обеспечивает изоляцию приложений по origin.

См. [архитектуру](docs/architecture.md) и [правила разработки](AGENTS.md).
