# ProjectMapper — техническое задание на MVP (для ИИ-исполнителя)

Версия ТЗ: 2.0 · Язык документа: русский · Идентификаторы в коде: английские

---

## 0. Как работать с этим документом

### 0.1. Роль исполнителя

Ты реализуешь расширение **ProjectMapper** для VS Code (desktop) по этому ТЗ. ТЗ — единственный источник требований. Человекочитаемый план (`ProjectMapper_MVP_plan.md`) поясняет мотивацию, но при расхождениях приоритет у ТЗ.

### 0.2. Ключевые слова

| Слово | Значение |
|---|---|
| **ДОЛЖНО** | Обязательное требование. Без него задача не принимается |
| **НЕЛЬЗЯ** | Запрет |
| **СЛЕДУЕТ** | Рекомендация; отступление допустимо только с объяснением в описании PR |
| **МОЖНО** | На усмотрение исполнителя |

### 0.3. Правила работы

1. Реализуй **по этапам** из §10, по порядку задач. Не начинай задачу, пока не выполнены её зависимости (`deps`).
2. **НЕЛЬЗЯ** добавлять функции, которых нет в §1.2 (Scope). Всё из §1.3 (Non-goals) — запрещено реализовывать, даже частично, если это не указано явно.
3. Контракты из §5 — **неизменяемы** без явного указания человека. Если контракт мешает, остановись и опиши проблему.
4. Если требование неоднозначно — используй допущение из §12.1. Если допущения нет — **остановись и задай вопрос**, не угадывай.
5. Каждая задача завершается: кодом + тестами (§11) + проверкой критериев приёмки соответствующего FR.
6. Все строки UI — через локализацию (FR-E7). Ни одной захардкоженной пользовательской строки.
7. `src/core/**` **НЕЛЬЗЯ** импортировать `vscode`. Нарушение = ошибка линтера.
8. Код: TypeScript `strict: true`, без `any` (кроме вендорных `.d.ts`), функции core — чистые, где возможно.
9. Зависимости фиксируются **точными версиями** (без `^`/`~`). Перед добавлением новой зависимости, которой нет в §3.2, — спроси.

### 0.4. Структура документа

| § | Содержание |
|---|---|
| 1 | Продукт, scope, non-goals |
| 2 | Глоссарий (термин → идентификатор в коде) |
| 3 | Ограничения и стек |
| 4 | Архитектура и структура репозитория |
| 5 | Контракты данных (TypeScript) |
| 6 | Функциональные требования (FR) с критериями приёмки |
| 7 | Спецификация UI |
| 8 | Манифест `package.json` (contributes) |
| 9 | Нефункциональные требования (NFR) |
| 10 | План реализации: этапы и задачи |
| 11 | Тестирование |
| 12 | Допущения и открытые вопросы |
| 13 | Трассировка: требования pm.md / истории ПР3 → FR → этапы |

---

## 1. Продукт

### 1.1. Назначение

ProjectMapper — расширение VS Code для round-trip engineering Python-проектов:

- **Code → Diagram**: по исходному коду строится промежуточная модель (IR) и интерактивная UML-диаграмма классов с уровнями «проект → модуль → класс». Диаграмма автоматически обновляется при сохранении файлов и показывает статус реализации каждого метода.
- **Diagram → Code**: пользователь изменяет диаграмму; изменения копятся в черновике; после подтверждения в код добавляются **только заголовки** (классы, методы, поля) с телом-заглушкой.

Пользователи: разработчики, изучающие чужой проект; команды разработки; студенты и преподаватели.

### 1.2. Scope MVP (реализовать всё)

| ID | Функция | FR (нумерация совпадает с pm.md) |
|---|---|---|
| SCOPE-01 | Анализ Python-проекта через tree-sitter, построение IR | FR-A1 |
| SCOPE-02 | Хранение: `.diagrams/` в репозитории + workspace storage | FR-A2 |
| SCOPE-03 | Tree view: секции «Модули» и «Диаграммы» | FR-B1.1 |
| SCOPE-04 | Panel (webview): диаграмма классов, уровни проект → модуль → класс | FR-B1.2 |
| SCOPE-05 | Навигация в Panel: клики, ползунок уровня/масштаба, семантический зум, хлебные крошки, история; поиск | FR-B1.3, FR-B1.4 |
| SCOPE-06 | Стабильная раскладка при обновлениях | FR-B1.5 |
| SCOPE-07 | Область описания элемента (инспектор) | FR-B2 |
| SCOPE-08 | Переход код ↔ диаграмма | FR-B3 |
| SCOPE-09 | Автообновление диаграммы при изменении кода | FR-B4 |
| SCOPE-10 | Статус реализации элементов | FR-B5 |
| SCOPE-11 | Git: статусы элементов, сравнение двух ревизий рядом | FR-B6 |
| SCOPE-12 | Редактирование диаграммы; черновик (один на проект); вид «Изменения» | FR-C1 |
| SCOPE-13 | Подтверждение черновика, генерация заголовков, откат | FR-C2 |
| SCOPE-14 | Расхождения кода и черновика | FR-C3 |
| SCOPE-15 | Общий контракт типа диаграммы (только архитектура + реализация `uml-class`) | FR-C4 |
| SCOPE-16 | Создание пользовательской диаграммы из интерфейса | FR-C6 |
| SCOPE-17 | Экспорт: Mermaid, SVG, PNG | FR-D1 |
| SCOPE-18 | Заметки к элементам | FR-D2 |
| SCOPE-19 | Интеграция с VS Code: команды, меню, клавиши, настройки, restricted mode, l10n-инфраструктура | FR-E |

### 1.3. Non-goals (НЕ реализовывать в MVP)

| ID | Что | Примечание |
|---|---|---|
| NG-01 | Языки, кроме Python; многоязычные проекты | Архитектура ДОЛЖНА позволять добавить адаптер (`LanguageAdapter`) |
| NG-02 | Типы диаграмм, кроме UML Class Diagram (use case, C4 и др.) | Архитектура ДОЛЖНА позволять добавить `DiagramType`. Переключатель типа в UI есть, другие пункты неактивны |
| NG-03 | Импорт из Mermaid/PlantUML, анализ расхождений с импортом | |
| NG-04 | Интеграция с LLM | |
| NG-05 | Автообновление файлов документации | Экспорт только вручную |
| NG-06 | VS Code для браузера (vscode.dev, github.dev) | Только desktop (включая Remote SSH/WSL/Containers) |
| NG-07 | Уровень «метод», сценарии вызовов | |
| NG-08 | Перенос элементов между модулями; изменение сигнатуры реализованных методов | |
| NG-09 | Редактирование docstring из UI | Вместо этого заметки (FR-D2) |
| NG-10 | CodeLens, подсветка элемента под курсором, hover-подсказки в редакторе | |
| NG-11 | Обновление IR «на лету» при наборе (без сохранения) | |
| NG-12 | Отслеживание переименований/перемещений элементов | Идентичность по FQN |
| NG-13 | Полная поддержка multi-root workspace | См. ASM-04 |
| NG-14 | Walkthrough (приветственный обзор) | |
| NG-15 | Подсветка связанных элементов при выборе (US-08) | |
| NG-16 | Сводка по тестированию в инспекторе | См. OQ-01 |
| NG-17 | Ссылки из элементов на внешнюю документацию | |
| NG-18 | Запуск, отладка, профилирование кода; генерация логики методов; управление задачами; метрики покрытия | Вне границ продукта (ПР1) |

---

## 2. Глоссарий

| Термин (pm.md) | Определение | Идентификатор в коде |
|---|---|---|
| Элемент | Единица кода в модели и на диаграмме: пакет, модуль, класс, интерфейс, функция, метод, поле | `IRElement` |
| IR | Промежуточное представление проекта, не зависящее от языка | `ProjectIR`, `ProjectIndex` |
| Парсер | Компонент, строящий IR из кода | `LanguageAdapter.parseFile`, `resolve` |
| Кодогенератор | Компонент, применяющий подтверждённые изменения к коду | `LanguageAdapter.generate` |
| Диаграмма | Представление части IR в виде графа элементов и связей | `DiagramModel` |
| Тип диаграммы | Способ построения диаграммы из IR (в MVP — только UML CD) | `DiagramType` (`'uml-class'`) |
| Scope диаграммы | Набор отображаемых элементов | `Scope`, `scopeKey` |
| Tree view | Боковая панель VS Code с иерархическим explorer элементов | `ModulesTreeProvider`, `DiagramsTreeProvider` |
| Panel | Основное окно расширения: webview с диаграммой, областью описания, навигацией и редактированием | `PanelController` (extension), `App` (webview) |
| Область диаграммы (холст, canvas) | Часть Panel, где рисуется диаграмма | `Canvas` |
| Область описания (инспектор) | Часть Panel со свойствами выделенного элемента | `Inspector` |
| Черновик | Неподтверждённые изменения диаграммы. Один на проект | `Draft`, `DraftManager` |
| Операция черновика | Одно изменение в черновике | `DraftOp` |
| Подтверждение | Действие, превращающее черновик в изменения кода | команда `projectMapper.draft.apply` |
| Расхождение | Операция черновика, предусловие которой нарушено изменениями кода | `DraftConflict` |
| `missing` | Привязанный элемент, которого больше нет в коде | `DiagramNode.kind = 'missing'` |
| `.diagrams` | Папка в репозитории: манифест, пользовательские диаграммы, заметки | `RepoStorage` |
| Workspace storage | Хранилище VS Code вне репозитория: черновик, кэш, позиции, состояние UI | `WorkspaceStorage` |
| Манифест | `.diagrams/manifest.json` | `Manifest` |
| Привязка | Связь элемента пользовательской диаграммы с элементом кода по FQN | `CustomDiagram.elements` |
| Заметка | Описание элемента, хранящееся в `.diagrams`, а не в коде | `Note` |
| FQN | Полное имя элемента: `requests.sessions.Session.request` | `FQN` (type alias `string`) |
| Заглушка | Метод/функция без реализации (правила в FR-A1.5) | `ImplStatus = 'stub'` |
| Source root | Папка, от которой считаются имена модулей | `ParseContext.sourceRoots` |

---

## 3. Ограничения и стек

### 3.1. Ограничения

| ID | Ограничение |
|---|---|
| C-01 | Платформа: VS Code desktop, `engines.vscode: "^1.90.0"`. `extensionKind: ["workspace"]`. В `package.json` НЕЛЬЗЯ объявлять `browser` entry |
| C-02 | ОС: Windows, macOS, Linux. Пути в IR и `.diagrams` — относительные, разделитель `/` |
| C-03 | Язык анализа: Python 3 (синтаксис до 3.12 включительно) |
| C-04 | Анализ кода — только статический. НЕЛЬЗЯ запускать Python-код пользователя или интерпретатор |
| C-05 | Restricted mode: `capabilities.untrustedWorkspaces.supported = false` |
| C-06 | Один workspace folder (ASM-04) |
| C-07 | Учитывать оба вида перевода строк (`LF`, `CRLF`) и оба вида отступов (пробелы, табы) |
| C-08 | Доступ к git — через API встроенного расширения `vscode.git` и CLI `git` (`child_process.execFile`, без shell) |

### 3.2. Стек (разрешённые зависимости)

| Назначение | Пакет | Где |
|---|---|---|
| Язык | `typescript` (strict) | всё |
| Сборка | `esbuild` — два бандла: `dist/extension.js` (node, cjs), `dist/webview.js` (browser, esm) | build |
| Парсинг | `web-tree-sitter` + грамматика Python (`tree-sitter-python.wasm`) | core |
| UI | `react`, `react-dom` (18.x), `@xyflow/react` (12.x) | webview |
| Раскладка | `elkjs` (алгоритм `layered`) | webview |
| Поиск | `minisearch` | core |
| Markdown | `markdown-it` + `dompurify` | webview |
| Валидация JSON | `ajv` | extension |
| Юнит-тесты | `vitest` | test |
| Интеграционные тесты | `@vscode/test-cli`, `@vscode/test-electron` | test |
| Упаковка | `@vscode/vsce` | build |
| Линтер | `eslint` + `typescript-eslint` | build |

Требования к `web-tree-sitter`:

- версии ядра и `.wasm` грамматики ДОЛЖНЫ быть совместимы. Первым тестом этапа 1 проверить загрузку грамматики и парсинг файла;
- если npm-пакет `tree-sitter-python` не содержит готового `.wasm`, собрать его (`npx tree-sitter build --wasm`) и положить в `assets/grammars/`;
- `tree-sitter.wasm` и `tree-sitter-python.wasm` ДОЛЖНЫ попадать в `.vsix`. Проверяет интеграционный тест на собранном пакете.

Типы API git: скопировать `git.d.ts` из репозитория VS Code (`extensions/git/src/api/git.d.ts`) в `src/extension/git/git.d.ts`.

---

## 4. Архитектура

### 4.1. Процессы и слои

| Слой | Процесс | Папка | Может импортировать | Ответственность |
|---|---|---|---|---|
| shared | — | `src/shared` | ничего | Только типы и константы. Без логики |
| core | extension host (Node) | `src/core` | `shared` | Парсинг, IR, связи, статусы, модели диаграмм, черновик, кодогенерация (как текстовый план), Mermaid, IR-diff, поиск. **Без `vscode`, без `fs`** (доступ к файлам через интерфейсы) |
| extension | extension host (Node) | `src/extension` | `core`, `shared`, `vscode` | Активация, команды, Tree views, PanelController, файлы, наблюдатели, хранилища, применение `WorkspaceEdit`, git |
| webview | webview (браузер) | `src/webview` | `shared` | React UI: холст, раскладка ELK, инспектор, поиск, редактирование, рендер SVG/PNG |

ARCH-01: правило импортов проверяется ESLint `no-restricted-imports` (+ `import/no-restricted-paths` или аналог).
ARCH-02: webview общается с extension **только** через `postMessage` по протоколу §5.5.
ARCH-03: core НЕ читает файлы сам; extension передаёт тексты (`parseFile(path, text)`).
ARCH-04: раскладка (координаты) вычисляется **только** в webview; состав диаграммы (узлы/рёбра) — **только** в core.

### 4.2. Компоненты

```mermaid
flowchart LR
    subgraph EH["Extension host"]
        subgraph EXT["src/extension"]
            ACT["activate / commands"]
            MT["ModulesTreeProvider"]
            DT2["DiagramsTreeProvider"]
            DR["DraftTreeProvider"]
            PC["PanelController"]
            CC["CompareController"]
            FW["FileWatcher"]
            RS["RepoStorage (.diagrams)"]
            WS["WorkspaceStorage"]
            AE["EditApplier (WorkspaceEdit)"]
            GA["GitAdapter"]
        end
        subgraph CORE["src/core"]
            PY["PythonAdapter"]
            PI[("ProjectIndex")]
            UML["UmlClassDiagramType"]
            DM["DraftManager"]
            MER["MermaidExporter"]
            IRD["irDiff"]
            SI["SearchIndex"]
        end
    end
    subgraph WV["src/webview"]
        APP["App"]
        CAN["Canvas (React Flow + ELK)"]
        INS["Inspector"]
        EXP["SvgRenderer / PngRenderer"]
    end
    FW --> PY --> PI
    PI --> MT & DT2 & SI & UML
    UML --> PC <-->|postMessage| APP
    APP --> CAN & INS & EXP
    PC --> DM --> PY --> AE
    DM --> DR
    GA --> PY
    GA --> IRD --> CC <-->|postMessage| APP
    RS & WS --> PC
```

### 4.3. Структура репозитория (ДОЛЖНА соблюдаться)

```text
project-mapper/
├─ package.json
├─ package.nls.json               # en
├─ package.nls.ru.json            # ru
├─ l10n/bundle.l10n.ru.json
├─ esbuild.mjs
├─ tsconfig.json                  # strict
├─ .vscodeignore
├─ media/icon.svg                 # Activity Bar: структура (stroke="currentColor")
├─ media/changes.svg              # Activity Bar: изменения (stroke="currentColor")
├─ assets/grammars/               # *.wasm (если не берутся из node_modules)
├─ schemas/{manifest,diagram,notes}.schema.json
├─ src/
│  ├─ shared/{ir,diagram-model,draft,protocol,storage}.ts
│  ├─ core/
│  │  ├─ ir/project-index.ts
│  │  ├─ languages/adapter.ts
│  │  ├─ languages/python/{parser,resolver,status,describe,types,hash,codegen,validate,keywords}.ts
│  │  ├─ diagrams/diagram-type.ts
│  │  ├─ diagrams/uml-class/{build-model,levels,mermaid}.ts
│  │  ├─ draft/{draft-manager,overlay,conflicts}.ts
│  │  ├─ git/ir-diff.ts
│  │  └─ search/search-index.ts
│  ├─ extension/
│  │  ├─ extension.ts
│  │  ├─ commands/*.ts
│  │  ├─ tree/{modules,diagrams,draft}-tree.ts
│  │  ├─ panel/{panel-controller,panel-serializer,html}.ts
│  │  ├─ compare/compare-controller.ts
│  │  ├─ storage/{repo-storage,workspace-storage}.ts
│  │  ├─ watcher.ts
│  │  ├─ apply/edit-applier.ts
│  │  ├─ git/{git-adapter,git.d.ts}.ts
│  │  ├─ settings.ts
│  │  └─ log.ts                   # OutputChannel "ProjectMapper"
│  └─ webview/
│     ├─ main.tsx
│     ├─ app/{App,Header,Breadcrumbs,SearchBox,DraftBar,LevelSlider,Legend}.tsx
│     ├─ canvas/{Canvas,nodes/*,edges/*,markers,layout.worker.ts,layout.ts}.tsx
│     ├─ inspector/Inspector.tsx
│     ├─ editing/{Toolbar,MethodForm,FieldForm,ClassForm}.tsx
│     ├─ export/{svg,png}.ts
│     ├─ vscode-api.ts           # acquireVsCodeApi обёртка
│     └─ styles/*.css
├─ test/
│  ├─ fixtures/python/**          # §11.2
│  ├─ fixtures/codegen/**         # before.py / ops.json / after.py
│  ├─ fixtures/mock/*.model.json  # DiagramModel для разработки webview
│  ├─ unit/**                     # vitest
│  └─ integration/**              # @vscode/test-cli
└─ .github/workflows/ci.yml
```

---

## 5. Контракты данных

Файлы `src/shared/*.ts` ДОЛЖНЫ содержать ровно эти типы (допустимы дополнительные вспомогательные типы, но не изменения существующих полей).

### 5.1. `src/shared/ir.ts`

```ts
export type FQN = string; // "requests.sessions.Session.request"

export type ElementKind =
  | 'package' | 'module' | 'class' | 'interface' | 'function' | 'method' | 'field';

export type ImplStatus =
  | 'implemented' // реальная реализация
  | 'stub'        // заглушка (FR-B5.1)
  | 'abstract'    // @abstractmethod / метод Protocol
  | 'partial'     // только агрегаты: часть методов — заглушки
  | 'none';       // неприменимо (поле; класс без методов)

export interface Range { startLine: number; startCol: number; endLine: number; endCol: number } // 0-based

export interface SourceLocation {
  file: string;     // относительно корня workspace, разделитель "/"
  range: Range;     // весь элемент, включая декораторы
  nameRange: Range; // только идентификатор имени
}

export type ParamKind = 'positional' | 'positional-only' | 'keyword-only' | 'varargs' | 'kwargs';
export interface Param { name: string; type?: string; default?: string; kind: ParamKind }

export interface IRElement {
  id: FQN;
  kind: ElementKind;
  name: string;
  parent?: FQN;
  location: SourceLocation;
  description?: string;                       // FR-A1.6
  descriptionSource?: 'docstring' | 'comment';
  visibility: 'public' | 'protected' | 'private'; // x / _x / __x (dunder → public)
  modifiers: {
    static?: boolean; classMethod?: boolean; property?: boolean;
    abstract?: boolean; async?: boolean; dataclass?: boolean;
  };
  decorators: string[];                       // текст декоратора без "@"
  params?: Param[];                           // function | method
  returnType?: string;
  type?: string;                              // field
  typeInferred?: boolean;
  defaultValue?: string;                      // field
  fieldScope?: 'class' | 'instance';          // field: уровень класса или self.x
  externalBases?: string[];                   // class: базы вне проекта, текст как в коде
  status: ImplStatus;
  progress?: { implemented: number; total: number }; // class | module | package
  signatureHash?: string;                     // FR-A1.9
  bodyHash?: string;
  hasSyntaxError?: boolean;                   // module: показан по последней успешной версии
}

export type RelationKind = 'inheritance' | 'realization' | 'association' | 'dependency' | 'import';

export interface IRRelation {
  id: string;                  // `${kind}:${from}->${to}` (+ `#${via}` для association)
  kind: RelationKind;
  from: FQN;
  to: FQN;
  multiplicity?: '0..1' | '1' | '*';
  via?: string;                // имя поля (association)
  count?: number;              // import: число импортируемых имён
}

export interface Diagnostic { file: string; message: string; range?: Range; severity: 'error' | 'warning' }

export interface ProjectIR {
  version: number;             // монотонно растёт при каждом изменении
  language: 'python';
  sourceRoots: string[];
  elements: Map<FQN, IRElement>;
  children: Map<FQN, FQN[]>;   // индекс детей, упорядочен по позиции в файле
  relations: IRRelation[];
  diagnostics: Diagnostic[];
}

export interface IRChange { version: number; added: FQN[]; removed: FQN[]; changed: FQN[] }
```

### 5.2. `src/shared/diagram-model.ts`

```ts
import type { FQN, ImplStatus, RelationKind } from './ir';

export type Scope =
  | { kind: 'package'; fqn: FQN }          // уровень «проект» / вложенный пакет
  | { kind: 'module'; fqn: FQN }
  | { kind: 'class'; fqn: FQN }
  | { kind: 'custom'; diagramId: string }  // пользовательская диаграмма (FR-C6)
  | { kind: 'selection'; fqns: FQN[] };    // временная диаграмма из мультивыбора (FR-B1.1)

export type Level = 'package' | 'module' | 'class' | 'custom' | 'selection';

export type GitMark = 'added' | 'modified' | 'removed';
export type DraftMark = 'added' | 'deleted' | 'changed' | 'conflict';

export interface DiagramModel {
  diagramType: 'uml-class';
  scope: Scope;
  scopeKey: string;            // "package:requests" | "module:requests.sessions" | "class:…" | "custom:<id>" | "selection:<hash>"
  level: Level;
  title: string;
  breadcrumbs: { label: string; scope: Scope }[];
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  irVersion: number;
  editable: boolean;           // false для package-уровня и режима сравнения
}

export type NodeKind =
  | 'package' | 'module' | 'class' | 'interface' | 'module-functions' | 'external' | 'missing';

export interface ChipView { id: FQN; label: string; status: ImplStatus; git?: GitMark; draft?: DraftMark }

export interface MemberRow {
  id: FQN;
  section: 'field' | 'method';
  visibility: '+' | '#' | '-';
  text: string;                // "request(method, url, params=None) → Response" | "headers: CaseInsensitiveDict"
  status: ImplStatus;
  isStatic?: boolean;
  isAbstract?: boolean;
  typeInferred?: boolean;
  hasNote?: boolean;
  git?: GitMark;
  draft?: DraftMark;
}

export interface DiagramNode {
  id: string;                  // FQN или служебный id ("<module>#functions", "missing:<fqn>")
  fqn?: FQN;
  kind: NodeKind;
  label: string;
  subtitle?: string;           // локализованная строка ("4 класса", "«abstract»", "requests.adapters")
  stereotype?: 'interface' | 'abstract' | 'dataclass' | 'module';
  status: ImplStatus;
  progress?: { implemented: number; total: number };
  chips?: ChipView[];          // module/package-карточки
  members?: MemberRow[];       // class/interface/module-functions
  externalBases?: string[];
  parent?: string;             // вложенность
  hasNote?: boolean;
  hasSyntaxError?: boolean;
  tooltip?: string;            // первая строка описания + первая строка заметки
  git?: GitMark;
  draft?: DraftMark;
  navigable: boolean;          // можно ли войти внутрь
}

export interface DiagramEdge {
  id: string;
  source: string;
  target: string;
  kind: RelationKind;
  label?: string;
  multiplicity?: string;
  weight?: number;
  git?: GitMark;
  draft?: DraftMark;
}

export type Positions = Record<string, { x: number; y: number }>;
```

### 5.3. `src/shared/draft.ts`

```ts
import type { FQN, Param } from './ir';

export type DraftOp =
  | { op: 'addModule';  id: string; package: FQN; name: string }                       // новый .py-файл
  | { op: 'addClass';   id: string; module: FQN; name: string; bases: FQN[]; description?: string }
  | { op: 'addMethod';  id: string; owner: FQN; name: string; params: Param[]; returns?: string;
      kind: 'instance' | 'static' | 'class'; async?: boolean; description?: string }
  | { op: 'addField';   id: string; owner: FQN; name: string; type?: string }
  | { op: 'addBase';    id: string; cls: FQN; base: FQN }
  | { op: 'removeBase'; id: string; cls: FQN; base: FQN }
  | { op: 'delete';     id: string; target: FQN; expectBodyHash?: string; expectSignatureHash?: string }
  | { op: 'rename';     id: string; target: FQN; newName: string }
  | { op: 'changeSignature'; id: string; target: FQN; params: Param[]; returns?: string }
  | { op: 'changeFieldType'; id: string; target: FQN; type: string };

export interface Draft {
  version: 1;
  createdAt: string;           // ISO 8601
  ops: DraftOp[];              // порядок добавления
  redo: DraftOp[];
}

export type DraftConflictKind =
  | 'owner-missing'            // владелец/модуль/класс удалён в коде
  | 'already-exists'           // элемент с таким именем уже появился в коде
  | 'target-missing'           // удаляемый/изменяемый элемент пропал
  | 'target-changed'           // тело/сигнатура изменились после добавления операции
  | 'base-missing';

export interface DraftConflict { opId: string; kind: DraftConflictKind; message: string }

export interface DraftOpView {
  opId: string;
  file: string;                // целевой файл (для группировки в виде «Изменения»)
  label: string;               // локализованное: "+ метод Session.retry_later"
  kind: 'added' | 'deleted' | 'changed';
  targetFqn: FQN;              // для «показать на диаграмме»
  conflict?: DraftConflict;
}

export interface ValidationResult { errors: string[]; warnings: string[] } // локализованные
```

### 5.4. Интерфейсы core

```ts
// src/core/languages/adapter.ts
export interface ParseContext {
  sourceRoots: string[];       // относительные пути
  moduleFqnOf(path: string): FQN | undefined;
}
export interface FileIR {
  path: string;
  moduleFqn: FQN;
  elements: IRElement[];       // включая сам модуль
  imports: ImportBinding[];    // для resolver
  rawBases: Map<FQN, RawRef[]>;           // класс → неразрешённые имена баз
  rawTypeRefs: Map<FQN, RawTypeRef[]>;    // поле/метод → имена типов
  parseOk: boolean;            // false, если ошибка задела объявления (FR-A1.8)
  diagnostics: Diagnostic[];
}
export interface TextEdit { file: string; range: Range; newText: string; label: string; opId: string }
export interface FileCreate { file: string; contents: string; label: string; opId: string }
export interface TextEditPlan { edits: TextEdit[]; creates: FileCreate[] }
export interface FileTextProvider { getText(file: string): Promise<string>; eol(file: string): '\n' | '\r\n' }

export interface LanguageAdapter {
  readonly id: 'python';
  readonly fileGlobs: string[];                    // ['**/*.py']
  init(wasmDir: string): Promise<void>;
  parseFile(path: string, text: string, ctx: ParseContext): FileIR;
  resolve(files: ReadonlyMap<string, FileIR>, ctx: ParseContext): IRRelation[];
  validate(op: DraftOp, ir: ProjectIR, draft: Draft): ValidationResult;
  generate(ops: DraftOp[], ir: ProjectIR, files: FileTextProvider, opts: CodegenOptions): Promise<TextEditPlan>;
}
export interface CodegenOptions { stubBody: 'pass' | 'raise' | 'ellipsis' }
```

```ts
// src/core/ir/project-index.ts
export interface ProjectIndex {
  readonly ir: Readonly<ProjectIR>;
  setFiles(files: Map<string, FileIR>): void;      // полная загрузка
  updateFiles(changed: FileIR[], removed: string[]): IRChange; // инкрементально
  get(fqn: FQN): IRElement | undefined;
  childrenOf(fqn: FQN): IRElement[];
  elementAt(file: string, line: number, col: number): IRElement | undefined; // самый глубокий
  relationsOf(fqn: FQN): IRRelation[];
  onDidChange(listener: (c: IRChange) => void): () => void;
  serialize(): string;  deserialize(json: string): void;   // кэш
}
```

```ts
// src/core/diagrams/diagram-type.ts
export interface ViewOptions {
  showDunderMethods: boolean; showExternalBases: boolean; showDependencies: boolean;
  plural: (n: number, forms: 'classes' | 'modules' | 'functions') => string; // локализация
}
export interface DiagramType {
  readonly id: 'uml-class';
  buildModel(ir: ProjectIR, scope: Scope, opts: ViewOptions, ctx: BuildContext): DiagramModel;
  toMermaid(model: DiagramModel, opts: { colorByStatus: boolean }): string;
  readonly supportedOps: DraftOp['op'][];
}
export interface BuildContext {
  customDiagram?: CustomDiagram;               // для scope.kind === 'custom'
  overlay?: DraftOverlay;                      // наложение черновика (FR-C1)
  git?: Map<FQN, GitMark>;                     // FR-B6
  notes?: ReadonlySet<FQN>;                    // у кого есть заметка
}
```

```ts
// src/core/draft/overlay.ts
export interface DraftOverlay {
  version: number;                        // растёт при каждом изменении черновика
  added: IRElement[];                     // синтетические элементы черновика (status = 'stub' для методов/функций)
  deleted: Set<FQN>;
  changed: Map<FQN, Partial<IRElement>>;  // rename / changeSignature / changeFieldType
  addedRelations: IRRelation[];           // addBase
  removedRelations: Set<string>;          // id связей (removeBase, удаление классов)
  marks: Map<FQN, DraftMark>;
}
```

```ts
// src/core/draft/draft-manager.ts
export interface DraftManager {
  readonly draft: Readonly<Draft>;
  add(op: DraftOp, ir: ProjectIR): ValidationResult;   // при errors.length > 0 операция не добавляется
  remove(opId: string): void;
  undo(): void; redo(): void;
  discardAll(): void;
  overlay(ir: ProjectIR): DraftOverlay;                // как черновик меняет вид диаграммы
  conflicts(ir: ProjectIR): DraftConflict[];           // FR-C3
  reconcile(ir: ProjectIR): string[];                  // удалить применённые операции, вернуть их id
  views(ir: ProjectIR): DraftOpView[];
  onDidChange(listener: () => void): () => void;
}
```

### 5.5. `src/shared/protocol.ts` — сообщения webview ↔ extension

```ts
export const PROTOCOL_VERSION = 1;

/** Webview → Extension */
export type ToExtension =
  | { type: 'ready'; panel: 'main' | 'compare' }
  | { type: 'navigate'; scope: Scope; focus?: FQN }
  | { type: 'select'; fqn: FQN | null }
  | { type: 'openInEditor'; fqn: FQN }
  | { type: 'search'; requestId: string; query: string }
  | { type: 'positions/save'; scopeKey: string; positions: Positions }
  | { type: 'positions/reset'; scopeKey: string }
  | { type: 'draft/add'; requestId: string; op: DraftOp }
  | { type: 'draft/remove'; opId: string }
  | { type: 'draft/undo' } | { type: 'draft/redo' }
  | { type: 'draft/apply' } | { type: 'draft/discardAll' }
  | { type: 'note/save'; fqn: FQN; text: string }           // пустой text = удалить
  | { type: 'diagram/create'; title: string }
  | { type: 'diagram/addElements'; diagramId: string; fqns: FQN[] }
  | { type: 'diagram/removeElement'; diagramId: string; fqn: FQN }
  | { type: 'export/mermaid'; target: 'clipboard' | 'file' }
  | { type: 'export/file'; requestId: string; format: 'svg' | 'png'; dataBase64: string }
  | { type: 'compare/navigate'; scope: Scope }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string; stack?: string };

/** Extension → Webview */
export type ToWebview =
  | { type: 'init'; protocol: number; settings: ViewSettings; strings: Record<string, string>; locale: string }
  | { type: 'diagram/show'; model: DiagramModel; positions: Positions; focus?: FQN; resetViewport: boolean }
  | { type: 'diagram/update'; model: DiagramModel }                 // без сброса камеры
  | { type: 'details'; details: ElementDetails | null }
  | { type: 'search/results'; requestId: string; hits: SearchHit[] }
  | { type: 'draft/state'; count: number; conflicts: number; canApply: boolean }
  | { type: 'draft/validation'; requestId: string; result: ValidationResult }
  | { type: 'focus'; fqn: FQN }
  | { type: 'export/render'; requestId: string; format: 'svg' | 'png'; lightTheme: boolean }
  | { type: 'settings/changed'; settings: ViewSettings }
  | { type: 'compare/show'; left: DiagramModel; right: DiagramModel; positions: Positions;
      leftLabel: string; rightLabel: string; summary: CompareSummary };

export interface ViewSettings {
  semanticZoom: boolean; stubColor: 'orange' | 'red'; exportLightTheme: boolean; readOnly: boolean;
}
export interface SearchHit { fqn: FQN; kind: ElementKind; label: string; detail: string; status: ImplStatus; score: number }
export interface CompareSummary { added: number; removed: number; modified: number }

export interface ElementDetails {
  fqn: FQN; kind: ElementKind; name: string;
  location: { file: string; line: number };          // line 1-based для показа
  kindLabel: string;                                 // "класс", "метод" (локализовано)
  status: ImplStatus; progress?: { implemented: number; total: number };
  description?: string; descriptionSource?: 'docstring' | 'comment';
  note?: string;                                     // markdown
  signature?: string;                                // function/method
  params?: Param[]; returnType?: string;
  type?: string; typeInferred?: boolean; defaultValue?: string; fieldScope?: 'class' | 'instance';
  modifiers: string[];                               // локализованные бейджи: "static", "async", "property"…
  decorators: string[];
  visibility: 'public' | 'protected' | 'private';
  bases?: { label: string; fqn?: FQN }[];            // fqn undefined → внешняя
  subclasses?: FQN[];
  members?: { fqn: FQN; label: string; status: ImplStatus; section: 'field' | 'method' }[];
  imports?: FQN[]; importedBy?: FQN[];               // module
  git?: { mark: GitMark; what?: ('signature' | 'body')[]; removedChildren?: string[] };
  draft?: DraftMark;
}
```

Правила протокола:

- PROTO-01: extension НЕ отправляет данные до получения `ready`.
- PROTO-02: extension ДОЛЖЕН проверять каждое входящее сообщение (type guard по `type` и обязательным полям). Невалидные — игнорировать и писать в лог.
- PROTO-03: все пользовательские строки в сообщениях уже локализованы extension'ом, либо передаются ключом из `init.strings`.

### 5.6. Форматы хранения

#### 5.6.1. `.diagrams/` (в репозитории)

```text
.diagrams/
├─ manifest.json
├─ diagrams/<id>.json
└─ notes/<moduleFqn>.json
```

```jsonc
// manifest.json
{
  "$schema": "<url или относительный путь к schemas/manifest.schema.json>",
  "version": 1,
  "language": "python",
  "sourceRoots": ["src"],        // необязательно; переопределяет автоопределение
  "exclude": ["docs/**"],        // необязательно; добавляется к настройке
  "diagrams": [
    { "id": "auth-flow", "type": "uml-class", "title": "Авторизация", "file": "diagrams/auth-flow.json" }
  ]
}
```

```jsonc
// diagrams/auth-flow.json  (тип CustomDiagram)
{ "version": 1, "id": "auth-flow", "type": "uml-class", "title": "Авторизация",
  "elements": ["requests.auth.AuthBase", "requests.auth.HTTPBasicAuth"] }
```

```jsonc
// notes/requests.sessions.json
{ "version": 1, "notes": { "requests.sessions.Session": "Markdown-текст заметки" } }
```

Типы (в `src/shared/storage.ts`):

```ts
export interface Manifest {
  version: 1; language: 'python'; sourceRoots?: string[]; exclude?: string[];
  diagrams: { id: string; type: 'uml-class'; title: string; file: string }[];
}
export interface CustomDiagram { version: 1; id: string; type: 'uml-class'; title: string; elements: FQN[] }
export interface NotesFile { version: 1; notes: Record<FQN, string> }
```

Правила:

- STOR-01: JSON с отступом 2 пробела, ключи объектов отсортированы по алфавиту (кроме массивов — порядок сохраняется), `\n` в конце файла, кодировка UTF-8, переводы строк `\n`.
- STOR-02: папка `.diagrams` создаётся **только** при первой записи пользовательских данных (заметка, диаграмма). Никогда — при простом открытии проекта.
- STOR-03: при чтении файл валидируется `ajv` по схеме. Невалидный файл: показать предупреждение с путём, не перезаписывать его, работать без него.
- STOR-04: `id` пользовательской диаграммы — slug названия (латиница, `-`), при совпадении — суффикс `-2`, `-3`.
- STOR-05: схемы подключаются через `contributes.jsonValidation` (§8).
- STOR-06: запись — атомарная (запись во временный файл + rename) через `workspace.fs`.

#### 5.6.2. Workspace storage (`context.storageUri`, вне репозитория)

| Файл / ключ | Содержимое |
|---|---|
| `ir-cache.json` | `{ version, extensionVersion, files: { [path]: { mtime, size, fileIR } } }`. Сбрасывается при смене версии расширения |
| `draft.json` | `Draft` |
| `apply-snapshot.json` | Снимок последнего применения: `{ appliedAt, files: { [path]: { before: string, afterHash: string } } }` |
| `positions.json` | `{ [scopeKey]: Positions }` |
| `git-ir/<sha>.json` | Сериализованный IR коммита (неизменяемый) |
| `workspaceState['ui']` | `{ lastScope, history, selectedRoot }` |

---

## 6. Функциональные требования

Формат каждого требования: **Цель** → **Правила** (что ДОЛЖНО быть) → **Крайние случаи** → **Приёмка** (сценарии в стиле Gherkin). Нумерация групп совпадает с `pm.md` (A — анализ и хранение, B — навигация и отображение, C — создание и изменение, D — документация). E — интеграция с VS Code (Epic E3 из ПР3).

### FR-A1. Анализ кода и построение IR

**Цель:** по Python-коду построить `ProjectIR` (§5.1) и поддерживать его актуальным.

#### FR-A1.1. Извлечение элементов

| Конструкция | Узел tree-sitter | Результат |
|---|---|---|
| Файл `.py` | `module` | `IRElement{kind:'module'}`; для `__init__.py` — `kind:'package'` с FQN пакета |
| Папка-пакет без `__init__.py`, содержащая `.py` (namespace package) | — | `kind:'package'` (синтетический, `location.file` = путь папки, `range` нулевой) |
| `class X(...)` | `class_definition` (`name`, `superclasses`, `body`) | `kind:'class'` или `'interface'` (см. ниже) |
| `@dec` над определением | `decorated_definition` → `decorator` | `decorators[]`; `range` включает декораторы |
| `def` / `async def` | `function_definition` (`name`, `parameters`, `return_type`, `body`) | `kind:'function'` (уровень модуля) или `'method'` (в теле класса) |
| Параметры | `identifier`, `typed_parameter`, `default_parameter`, `typed_default_parameter`, `list_splat_pattern`, `dictionary_splat_pattern`, `positional_separator` (`/`), `keyword_separator` (`*`) | `Param{name,type,default,kind}` |
| Поле уровня класса | `expression_statement` → `assignment` в теле класса (`x = v`, `x: T = v`, `x: T`) | `kind:'field'`, `fieldScope:'class'` |
| Поле экземпляра | `assignment` с левой частью `attribute(object=identifier "self", attribute=…)` в любом методе класса | `kind:'field'`, `fieldScope:'instance'`; уникально по имени; приоритет у присваивания в `__init__`, затем первое по порядку |
| `@property` (+ `@x.setter`, `@x.deleter`) | метод с декоратором `property` / `<name>.setter` | ОДИН `kind:'field'`, `modifiers.property = true`, тип = возвращаемый тип геттера; сеттер/делитер не создают элементов |
| Вложенный класс | `class_definition` в теле класса | `kind:'class'`, FQN `Outer.Inner` |
| Классы/функции/импорты внутри `if`/`try`/`with` на уровне модуля (в т. ч. `if TYPE_CHECKING:`) | `if_statement`, `try_statement`, `with_statement` | обходятся рекурсивно как уровень модуля |
| Функции внутри функций, лямбды, классы внутри функций | — | игнорируются |
| Импорты | `import_statement`, `import_from_statement`, `future_import_statement`, `aliased_import`, `wildcard_import`, `relative_import` | `FileIR.imports` |

Классификация класса:

- `interface`: класс, у которого среди баз есть `ABC`/`abc.ABC`/`Protocol`/`typing.Protocol` или `metaclass=ABCMeta`, **и** все его методы — `abstract` (для Protocol — все методы считаются `abstract`), и есть хотя бы один метод.
- иначе `class`; `modifiers.abstract = true`, если есть хотя бы один `abstract`-метод; `modifiers.dataclass = true`, если есть декоратор `dataclass`/`dataclasses.dataclass`/`attr.s`/`attrs.define`/`define`.

Видимость: имя `__x__` → `public`; `__x` → `private`; `_x` → `protected`; иначе `public`.

Методы: `modifiers.static` при `@staticmethod`, `modifiers.classMethod` при `@classmethod`, `modifiers.abstract` при `@abstractmethod`/`@abc.abstractmethod`, `modifiers.async` при `async def`. Методы с `@overload`/`@typing.overload` НЕ создают элементов (остаётся только реализация).

Дубли имён в одной области: побеждает **последнее** определение; в `diagnostics` — `warning`.

#### FR-A1.2. FQN

- Модуль: путь файла относительно ближайшего source root, без `.py`, `/` → `.`. `src/requests/sessions.py` → `requests.sessions`.
- `__init__.py` → FQN пакета (`src/requests/__init__.py` → `requests`). Элементы `__init__.py` получают родителем пакет.
- Класс: `<module>.<Class>`; вложенный: `<module>.<Outer>.<Inner>`. Член класса: `<classFqn>.<name>`. Функция модуля: `<module>.<name>`.
- Файл вне всех source roots, но не исключённый → FQN от корня workspace.

#### FR-A1.3. Корни исходников, исключения, тесты

Source roots (первое сработавшее):

1. настройка `projectMapper.sourceRoots` (непустая);
2. `.diagrams/manifest.json` → `sourceRoots`;
3. если существует `src/` и в нём есть хотя бы один пакет (папка с `.py`) → `["src"]`;
4. иначе `["."]`.

Исключения = `projectMapper.exclude` ∪ `manifest.exclude` ∪ `files.exclude` (VS Code) ∪ (тестовые шаблоны, если `projectMapper.includeTests = false`).

`projectMapper.exclude` по умолчанию: `**/.venv/**`, `**/venv/**`, `**/env/**`, `**/.env/**`, `**/site-packages/**`, `**/node_modules/**`, `**/__pycache__/**`, `**/build/**`, `**/dist/**`, `**/.tox/**`, `**/.nox/**`, `**/.git/**`, `**/.mypy_cache/**`, `**/.pytest_cache/**`, `**/*.pyi`.

Тестовые шаблоны (скрываются при `includeTests = false`, по умолчанию так и есть): `**/tests/**`, `**/test/**`, `**/test_*.py`, `**/*_test.py`, `**/conftest.py`.

#### FR-A1.4. Разрешение имён и связи (resolver)

Таблица имён модуля = локальные классы/функции/присваивания верхнего уровня + импорты:

- `import a.b` → `a → a`, а атрибутный доступ `a.b.X` разрешается по частям;
- `import a.b as c` → `c → a.b`;
- `from a.b import X as Y` → `Y → a.b.X`;
- относительный импорт: `from .x import Y` в модуле `p.q.m` → `p.q.x.Y`; `from .. import z` → `p.z`; для `__init__.py` базой считается сам пакет;
- `from a import *` → имена из `__all__` модуля `a` (если это литерал-список/кортеж строк), иначе все имена `a` без `_` в начале.

Разрешение `name` → FQN: таблица имён → если цель — модуль/пакет проекта и в нём есть имя → элемент; если цель — реэкспорт (имя в таблице целевого модуля указывает дальше) → следовать, максимум 5 шагов, с защитой от циклов. Не разрешилось → **внешнее** (связь не создаётся).

Извлекаемые связи:

| `kind` | Правило | Направление |
|---|---|---|
| `inheritance` | каждая разрешённая база класса из `superclasses` (у `subscript` вида `Generic[T]`/`Base[int]` берётся имя до `[`; аргументы `metaclass=`/ключевые — пропускаются) | `from` = наследник, `to` = база |
| `realization` | то же, но база — `interface` | наследник → интерфейс |
| `association` | тип поля ссылается на класс проекта. Тип поля: аннотация; иначе аннотация параметра `__init__`, если поле присвоено напрямую `self.x = x`. Обёртки: `Optional[X]`, `X \| None`, `Union[X, None]` → `0..1`; `list[X]`, `List[X]`, `set[X]`, `Set[X]`, `tuple[X, ...]`, `Sequence[X]`, `Iterable[X]`, `dict[K, X]`, `Dict[K, X]`, `Mapping[K, X]` → `*`; просто `X` → `1`. Строковые аннотации (`"X"`) разбираются так же | владелец поля → тип, `via` = имя поля |
| `dependency` | класс проекта в аннотации параметра или возвращаемого типа метода, если между этими классами нет `association`/`inheritance` | класс метода → тип |
| `import` | разрешённый импорт модуля/имени проекта; дубликаты между той же парой модулей сливаются, `count` = число имён | модуль → модуль |

Внешние базы (не разрешились) записываются текстом в `externalBases` (`Exception`, `dict`, `requests.compat.X` если вне проекта). Базы `object`, `ABC`, `Protocol`, `Generic[...]` в `externalBases` не попадают.

#### FR-A1.5. Статус реализации

См. FR-B5.1 (правила) — вычисляется в парсере, агрегаты — в `ProjectIndex` после `resolve`.

#### FR-A1.6. Описание элемента

1. **Docstring**: первая инструкция тела (`expression_statement` → `string`, включая конкатенацию строк) для модуля/класса/функции/метода. Текст без кавычек и префиксов (`r`, `u`), с удалением общего отступа (как `inspect.cleandoc`). `descriptionSource = 'docstring'`.
2. Если docstring нет — **комментарии над определением**: непрерывный блок строк `# …` непосредственно над первой строкой элемента (над декораторами), без пустых строк между блоком и элементом. Убирается префикс `#` и один пробел. Игнорируются строки: shebang (`#!`), `# -*- coding`, `# type:`, `# noqa`, `# pragma`, `# fmt:`, `# pylint:`. `descriptionSource = 'comment'`.
3. Для полей: комментарий в конце той же строки (`x: int = 0  # описание`) или блок комментариев над строкой.

#### FR-A1.7. Типы

Тип поля: аннотация (как написано) → тип параметра `__init__` (при `self.x = x`) → литерал (`int`, `float`, `str`, `bytes`, `bool`, `list`, `dict`, `set`, `tuple`, `None` → тип не ставится) → отсутствует. Для выведенных `typeInferred = true`. Неизвестный тип НЕ отображается (без `?`).

#### FR-A1.8. Синтаксические ошибки

- Если узлы `ERROR`/`MISSING` находятся только **внутри тел** функций — `parseOk = true`, элементы извлекаются.
- Если ошибка затрагивает объявления (заголовок класса/функции, тело класса на верхнем уровне) или верхний уровень модуля — `parseOk = false`: `ProjectIndex` сохраняет **предыдущий** `FileIR` этого файла (если был), ставит модулю `hasSyntaxError = true`, добавляет `diagnostics` `error`. Если предыдущего нет — используется частичный результат.

#### FR-A1.9. Хэши

- `signatureHash` = SHA-1 (16 hex) от строки `decorators.join('\n') + '\n' + name + '(' + params… + ')->' + returnType` с нормализованными пробелами. Для класса — от `decorators + name + bases`. Для поля — от `name + ':' + type + '=' + defaultValue`.
- `bodyHash` = SHA-1 (16 hex) от текста тела, где удалены узлы `comment`, docstring, а все последовательности пробельных символов заменены одним пробелом. Для класса не считается.
- Хэширование — синхронное, без внешних зависимостей (встроенная реализация SHA-1 или `crypto` через интерфейс, передаваемый в core).

#### FR-A1.10. Обновление и кэш

| Событие | Действие |
|---|---|
| Первая активация | загрузить `ir-cache.json` → показать; затем в фоне: найти файлы (`workspace.findFiles` с исключениями), для изменившихся по `mtime`/`size` — перечитать и `parseFile`; прогресс через `window.withProgress({location: Window})`. Если кэша нет — `location: Notification` с процентами |
| `workspace.onDidSaveTextDocument` для `.py` в scope | `parseFile` этого файла → `updateFiles` |
| `FileSystemWatcher('**/*.py')` create/change/delete | собрать события за 300 мс (debounce), затем обновить пачкой |
| Изменение настроек `projectMapper.sourceRoots`/`exclude`/`includeTests`, `files.exclude`, файла манифеста | полный пересчёт |
| Команда `projectMapper.reindex` | удалить кэш, полный пересчёт |

- Разбор — по файлам; `resolve` и агрегаты статусов пересчитываются **полностью** после каждого обновления.
- После каждого обновления `version++`, событие `IRChange`.
- Кэш записывается не чаще раза в 5 с (debounce) и при `deactivate`.
- Разбор файлов при полном сканировании — пачками по 50 с `await` между пачками (не блокировать extension host).

**Приёмка FR-A1:**

```gherkin
Сценарий: Базовая структура requests
  Дано открыт репозиторий psf/requests
  Когда анализ завершён
  Тогда в IR есть элемент "requests.sessions.Session" kind=class
  И есть связь inheritance "requests.sessions.Session" -> "requests.sessions.SessionRedirectMixin"
  И есть связь import "requests.sessions" -> "requests.adapters"
  И нет элементов из папки tests

Сценарий: Реэкспорт
  Дано модуль app/__init__.py содержит "from .core import Engine"
  И модуль app/cli.py содержит "from app import Engine" и "class Cli(Engine): ..."
  Тогда есть связь inheritance "app.cli.Cli" -> "app.core.Engine"

Сценарий: Описание из комментария
  Дано над "def f():" без docstring две строки "# Считает сумму" и "# по модулю"
  Тогда description функции = "Считает сумму\nпо модулю" и descriptionSource = "comment"

Сценарий: Ошибка в заголовке не ломает модель
  Дано класс A с методом m успешно разобран
  Когда в файле заголовок класса стал "class A(:" и файл сохранён
  Тогда в IR остаётся A.m, у модуля hasSyntaxError = true

Сценарий: Обновление по сохранению
  Когда в sessions.py добавлен метод "def ping(self): pass" и файл сохранён
  Тогда через ≤ 300 мс в IR есть "requests.sessions.Session.ping" со status=stub
```

---

### FR-A2. Хранение данных

**Цель:** версионируемые данные — в `.diagrams/` (§5.6.1), временные — в workspace storage (§5.6.2).

Правила: STOR-01…STOR-06 (§5.6). Дополнительно:

- A2-01: при отсутствии `context.storageUri` (не открыта папка) расширение показывает `viewsWelcome` «Откройте папку с Python-проектом» и ничего не анализирует.
- A2-02: multi-root — см. ASM-04: при >1 папке показывается QuickPick выбора, выбор хранится в `workspaceState['ui'].selectedRoot`; команда `projectMapper.selectRoot` меняет выбор.
- A2-03: внешние изменения файлов `.diagrams/**` (например, `git pull`) отслеживаются `FileSystemWatcher` и перечитываются.

**Приёмка:**

```gherkin
Сценарий: Папка .diagrams не создаётся без надобности
  Дано проект без папки .diagrams
  Когда пользователь открыл карту, походил по уровням и закрыл VS Code
  Тогда папка .diagrams не существует

Сценарий: Заметка создаёт файл с детерминированным форматом
  Когда пользователь сохранил заметку к "requests.sessions.Session"
  Тогда существует .diagrams/notes/requests.sessions.json с отсортированными ключами и "\n" в конце
```

---

### FR-B1. Навигация

#### FR-B1.1. Tree view

Контейнер Activity Bar `projectMapper` («Project Mapper», `media/icon.svg`) содержит **две** секции:

**«Модули» (`projectMapper.modules`)**

- Иерархия: пакет → (подпакет | модуль) → (класс | функция) → (поле | метод); вложенные классы — внутри класса.
- Порядок детей: пакеты, затем модули (по имени); внутри модуля/класса — по позиции в файле, поля перед методами.
- `label` — имя (модуль — с `.py`); `description` — для пакета/модуля/класса `implemented/total` (если total > 0); `tooltip` — FQN + первая строка описания.
- Иконка: `ThemeIcon` по виду (`symbol-package`, `symbol-file`, `symbol-class`, `symbol-interface`, `symbol-method`, `symbol-function`, `symbol-field`, `symbol-property`) с цветом статуса `ThemeColor` (FR-B5.3); `abstract`/`none` — без цвета.
- `contextValue`: `pm.package` | `pm.module` | `pm.class` | `pm.function` | `pm.method` | `pm.field` | `pm.orphanNote`.
- Ленивые дети (`getChildren` по запросу), `showCollapseAll: true`, `canSelectMany: true`.
- Клик (команда узла) → `projectMapper.openInPanel` с этим элементом (FR-B1.3: открыть уровень, где элемент виден, и выделить его).
- Обновление: при `IRChange` — `onDidChangeTreeData.fire(узел)` для ближайших существующих предков изменённых элементов (не всего дерева).
- Кнопки заголовка (`view/title`): поиск (`findElement`), открыть карту (`openMap`), показать/скрыть тесты (`toggleTests`, иконка `beaker`/`beaker-stop`), переанализировать (`reindex`), свернуть всё.
- Если есть осиротевшие заметки (FR-D2) — последний корневой узел «Заметки без элемента (N)» с детьми-заметками.
- Если тесты скрыты — `TreeView.message`: «Тестовые файлы скрыты» (локализовано).

**«Диаграммы» (`projectMapper.diagrams`)**

- Плоский список пользовательских диаграмм из манифеста (`contextValue: pm.diagram`), иконка `type-hierarchy`.
- Кнопка заголовка `+` → `projectMapper.newDiagram`.
- Клик → открыть диаграмму в Panel. Контекстное меню: «Переименовать», «Удалить» (с подтверждением; удаляет файл и запись манифеста).

**Мультивыбор:** при выделении ≥ 2 классов в «Модулях» доступна команда «Открыть выбранное на диаграмме» → scope `{kind:'selection', fqns}`: выбранные элементы + связи **только между ними**. На такой диаграмме есть действие «Сохранить как диаграмму…» (создаёт пользовательскую диаграмму FR-C6).

**Приёмка:**

```gherkin
Сценарий: Дерево не схлопывается при обновлении
  Дано раскрыты узлы requests > sessions.py > Session и requests > adapters.py
  Когда в sessions.py добавлен метод и файл сохранён
  Тогда новый метод виден под Session
  И узел adapters.py остаётся раскрытым

Сценарий: Тесты скрыты по умолчанию
  Дано в проекте есть tests/test_api.py
  Тогда в дереве нет узла test_api.py и показано сообщение "Тестовые файлы скрыты"
  Когда нажата кнопка "Показать тесты"
  Тогда узел test_api.py появляется
```

#### FR-B1.2. Panel: уровни и модель диаграммы

Panel — `WebviewPanel` с `viewType = 'projectMapper.panel'`, одна на окно (повторное открытие — `reveal`), `ViewColumn.Active` при первом открытии.

`UmlClassDiagramType.buildModel` по scope:

| Scope | Узлы | Рёбра | `editable` |
|---|---|---|---|
| `package` | дочерние пакеты (`kind:'package'`, `chips` = до 8 модулей) и модули (`kind:'module'`, `chips` = до 8 классов, `subtitle` = «N классов»); `navigable = true` | `import` между детьми; импорт из/в глубину подпакета агрегируется к ребёнку-подпакету; `weight` = сумма `count`; петли (ребёнок сам в себя) отбрасываются | `false` |
| `module` | классы/интерфейсы модуля (`members`), узел `module-functions` (если есть функции модуля; `id = <module>#functions`, `stereotype:'module'`), `external`-узлы для классов других модулей проекта, связанных рёбрами с классами модуля | `inheritance`, `realization`, `association`; `dependency` только при `showDependencies` | `true` |
| `class` | центральный класс (все `members`, без сворачивания) + `external`-узлы прямых соседей: базы, прямые наследники, цели ассоциаций | связи центрального класса с соседями | `true` |
| `custom` | элементы `CustomDiagram.elements` (классы — `members`); отсутствующие в IR → `kind:'missing'` | все связи между присутствующими | `true` |
| `selection` | то же, что `custom`, по `fqns` | только между выбранными | `true` |

Правила узлов:

- Если корневых пакетов ровно один и в корне нет модулей, уровень «проект» сразу открывается как `package:<этот пакет>`.
- `members`: поля (сначала `class`, затем `instance`), затем методы, в порядке файла. Dunder-методы скрыты, кроме `__init__`, если `showDunderMethods = false`. Свёрнуто, если > 12 строк (на уровне `module`/`custom`), с кнопкой «ещё N».
- Текст строки метода: `name(p1, p2: T, p3=…) → R` (без `self`/`cls`; значения по умолчанию заменяются на `…` если длиннее 12 символов). Поля: `name: T` (выведенный тип — с `typeInferred`).
- `externalBases` выводится на узле мелко «extends Exception»; отдельные узлы для внешних баз — только при `showExternalBases`.
- `subtitle` с числом использует `opts.plural` (`Intl.PluralRules`).
- Кэш моделей: ключ `scopeKey + irVersion + draftVersion + gitVersion + notesVersion + optionsHash`, LRU на 20 записей.

**Приёмка:**

```gherkin
Сценарий: Уровень модуля
  Когда открыт scope module:requests.sessions
  Тогда на диаграмме есть узлы Session и SessionRedirectMixin
  И ребро inheritance Session -> SessionRedirectMixin
  И узел "requests.sessions#functions" содержит merge_setting

Сценарий: Уровень проекта как на макете
  Когда открыт уровень проекта requests
  Тогда узел sessions.py имеет chips с классами и subtitle вида "2 класса"
```

#### FR-B1.3. Навигация в Panel

**Матрица взаимодействий:**

| Действие | Режим просмотра | Режим редактирования (FR-C1.1) |
|---|---|---|
| Клик по узлу `package`/`module` или чипу | перейти внутрь (scope ребёнка/класса чипа) | выделить |
| Клик по заголовку узла `class`/`interface`/`external` | перейти на уровень `class` этого класса (на уровне `class` клик по центральному классу — выделить его) | выделить |
| Двойной клик по узлу | — | перейти внутрь |
| Клик по строке члена | выделить член → инспектор | выделить |
| Двойной клик по строке члена | открыть код (FR-B3) | открыть форму редактирования |
| Клик по пустому месту | снять выделение (инспектор показывает элемент текущего уровня) | то же |
| Наведение на узел/строку (300 мс) | подсказка `tooltip` | то же |
| Правый клик | контекстное меню (§7.5) | контекстное меню + операции редактирования |
| Клик по `missing` | выделить; в инспекторе действия «Убрать с диаграммы», «Привязать к…» | то же |

**Ползунок уровня/масштаба (`LevelSlider`)** — внизу по центру холста (линия на макете):

- Горизонтальная шкала с отметками уровней: «Проект» · «Модуль» · «Класс». Позиция бегунка = текущий уровень + масштаб внутри уровня (от минимального до максимального zoom React Flow, линейно в отрезке между отметками).
- Перетаскивание внутри отрезка меняет масштаб (`setViewport`).
- Перетаскивание за отметку или клик по отметке → смена уровня: вниз — в **цель спуска**, вверх — в родителя текущего scope.
- Цель спуска = выделенный навигируемый узел, иначе навигируемый узел, ближайший к центру экрана. Если цели нет — отметка неактивна.
- Для `custom`/`selection` ползунок показывает только масштаб (без отметок уровней).
- Кнопки рядом: «−», «+», «вписать» (`fitView`).

**Семантический зум** (при `settings.semanticZoom = true`):

- Только при масштабировании колесом/щипком (в `onMove` событие-источник — `WheelEvent`/pinch).
- Вниз: zoom ≥ 2.0 и под курсором навигируемый узел → анимированно центрировать узел (300 мс) → `navigate` в него → `fitView` нового уровня.
- Вверх: zoom ≤ `fitZoom × 0.5`, где `fitZoom` — масштаб после последнего `fitView` → `navigate` к родителю, предыдущий узел выделен и в центре.
- После любого перехода — блокировка семантического зума на 600 мс.

**Хлебные крошки:** `DiagramModel.breadcrumbs`; каждый сегмент кликабелен; для `custom` — «Диаграммы → <название>».

**История:** стек записей `{scope, viewport, selected}` (макс. 50). «Назад» — кнопка в шапке, `Alt+←`, кнопка мыши 4; «Вперёд» — `Alt+→`, кнопка мыши 5. Переход по истории восстанавливает scope, камеру и выделение. Новая навигация обрезает «вперёд».

**Приёмка:**

```gherkin
Сценарий: Клик ведёт внутрь
  Дано открыт уровень проекта requests
  Когда пользователь кликает по карточке sessions.py
  Тогда открыт scope module:requests.sessions
  И крошки "requests → sessions.py"

Сценарий: Назад восстанавливает вид
  Дано пользователь сдвинул камеру на уровне модуля и перешёл в класс Session
  Когда нажато Alt+←
  Тогда открыт уровень модуля с той же камерой

Сценарий: Семантический зум вверх
  Дано открыт уровень класса Session
  Когда пользователь отдаляет колесом до масштаба ниже fitZoom×0.5
  Тогда открыт уровень модуля sessions.py и узел Session выделен
```

#### FR-B1.4. Поиск

- Индекс `MiniSearch` в core: поля `name`, `fqn`, `description`, `note`; `boost {name: 3, fqn: 2, description: 1, note: 1}`; `prefix: true`, `fuzzy: 0.2`; лимит 50 результатов. Индекс обновляется по `IRChange` и изменениям заметок.
- В Panel: поле «Поиск» в шапке (`Ctrl+F` / `Cmd+F` при фокусе в Panel). Выпадающий список: иконка вида, имя, серым FQN/модуль, точка статуса. Клавиши ↑/↓/Enter/Esc. Запросы с debounce 150 мс.
- Выбор результата: открыть scope, где элемент виден (класс/интерфейс → `class`; метод/поле → `class` владельца; функция → `module`; модуль/пакет → его же уровень), центрировать и подсветить элемент на 2 с (пульсирующая рамка), выделить.
- Команда `projectMapper.findElement` — то же через QuickPick VS Code (работает без открытой Panel; выбор открывает Panel).

```gherkin
Сценарий: Поиск по описанию
  Дано у метода HTTPAdapter.send docstring содержит "Sends PreparedRequest object"
  Когда в поиске введено "preparedrequest"
  Тогда среди результатов есть requests.adapters.HTTPAdapter.send
```

#### FR-B1.5. Раскладка и её стабильность

- Раскладка — ELK в Web Worker. Если Worker по URI не создаётся (ограничения webview), создавать Worker из Blob (текст скрипта загружается `fetch` по `asWebviewUri`).
- Параметры ELK: `elk.algorithm=layered`, `elk.direction=DOWN`, `elk.edgeRouting=ORTHOGONAL`, `elk.spacing.nodeNode=40`, `elk.layered.spacing.nodeNodeBetweenLayers=60`, `elk.hierarchyHandling=INCLUDE_CHILDREN`, `elk.layered.considerModelOrder.strategy=NODES_AND_EDGES`.
- Для `inheritance`/`realization` направление ребра **в раскладке** — от базы к наследнику (чтобы базы были сверху); отрисовывается стрелка от наследника к базе.
- Размеры узлов — измеренные React Flow (`node.measured`) после первого рендера (`useNodesInitialized`).
- Детерминированность: узлы и рёбра перед раскладкой сортируются по `id`.
- Рёбра рисуются по маршрутам ELK (`sections`: start/bend/end points) кастомным компонентом. Для рёбер узла, сдвинутого пользователем, — `getSmoothStepPath` до следующей полной раскладки.

Позиции:

- После раскладки и после `onNodeDragStop` webview отправляет `positions/save` (debounce 500 мс).
- `diagram/show` передаёт сохранённые позиции; узлы с позицией ставятся на неё, без раскладки.
- **Новые узлы** (без позиции): полная раскладка ELK считается, но берутся координаты только новых узлов: если у нового узла N есть сосед M с позицией, `pos(N) = savedPos(M) + (elk(N) − elk(M))`; иначе — справа от ограничивающего прямоугольника существующих узлов (+60 px), сверху вниз. Затем разрешение пересечений: сдвиг вправо шагами по 20 px до отсутствия пересечения.
- Удалённые узлы исчезают с анимацией прозрачности 200 мс.
- Узел, изменивший размер, остаётся на месте; узлы, с которыми он начал пересекаться, сдвигаются вниз до отсутствия пересечения.
- Камера при `diagram/update` не меняется.
- Кнопка «Перестроить раскладку» → `positions/reset` + полная раскладка + `fitView`.

```gherkin
Сценарий: Диаграмма не прыгает
  Дано открыт уровень модуля sessions.py и позиции сохранены
  Когда в класс Session добавлен метод и файл сохранён
  Тогда координаты всех узлов, кроме Session, не изменились
  И масштаб и сдвиг камеры не изменились
```

---

### FR-B2. Область описания элемента (инспектор)

**Цель:** подробные свойства выделенного на холсте элемента.

- Показывается выделенный элемент; если ничего не выделено — элемент текущего scope (модуль/класс/пакет); для `custom` — сведения о диаграмме (название, число элементов, число `missing`).
- Данные: сообщение `select` → extension отвечает `details` (§5.5 `ElementDetails`).

Состав (сверху вниз; пустые блоки не показываются):

| Блок | Содержимое |
|---|---|
| Заголовок | иконка вида, **имя**, строка `<файл> · <вид>` (как на макете: «sessions.py · класс»), бейдж git, бейдж черновика |
| Статус | точка + текст («Реализовано», «Заглушка», «Частично: 17 из 18», «Абстрактный»), полоска прогресса для агрегатов |
| Описание | `description` как **предформатированный текст** (переносы сохраняются); подпись источника: «docstring» / «комментарий» |
| Заметка | markdown (markdown-it + DOMPurify), кнопка «Редактировать» → textarea, сохранение `Ctrl+Enter`/потеря фокуса, «Отмена» `Esc`; пустая заметка = удаление (FR-D2) |
| Свойства | метод/функция: сигнатура, таблица параметров (имя, тип, по умолчанию, вид), возвращаемый тип, модификаторы, декораторы, видимость, владелец. Поле: тип (с пометкой «выведен»), значение по умолчанию, уровень (класс/экземпляр), property. Класс: стереотип, базы (ссылки на классы проекта; внешние текстом), наследники, декораторы. Модуль/пакет: путь, число классов/функций, импортирует / импортируется из |
| Члены | для класса/модуля: кликабельный список с точками статуса (клик → выделить на холсте / открыть уровень) |
| Git | «Добавлен», «Изменён: сигнатура, тело», «Удалено с последнего коммита: a, b» |
| Действия | «Открыть код», «Показать в дереве», «Добавить на диаграмму…» |

```gherkin
Сценарий: Инспектор метода
  Когда пользователь кликает по строке "request(...)" в классе Session
  Тогда инспектор показывает имя "request", "sessions.py · метод", сигнатуру и docstring
```

---

### FR-B3. Переход код ↔ диаграмма

- Диаграмма → код: `openInEditor` → `showTextDocument(uri, { selection: nameRange, viewColumn: ViewColumn.Beside, preserveFocus: false })`. Для пакета без `__init__.py` — `revealInExplorer` папки.
- Код → диаграмма: команда `projectMapper.revealInDiagram` (палитра, `editor/context` при `editorLangId == python`, клавиша §8). Алгоритм: `ProjectIndex.elementAt(file, line, col)` → открыть Panel (или `reveal`) на уровне: метод/поле/класс → `class` (класса или владельца); функция → `module`; иначе → `module` файла. Затем `focus` (центрировать, выделить, подсветить). Если файл не в IR (исключён) — сообщение «Файл не анализируется: <причина>».
- Если Panel открыта в той же колонке, что и редактор, код открывается в соседней колонке, а Panel не закрывается.

```gherkin
Сценарий: Из кода на диаграмму
  Дано курсор внутри метода Session.send в sessions.py
  Когда выполнена команда "Показать на диаграмме"
  Тогда Panel открыта на уровне класса Session и строка send выделена
```

---

### FR-B4. Автообновление диаграммы

- При `IRChange` PanelController проверяет, затронут ли текущий scope (элементы scope, их дети, концы рёбер). Если да — пересобирает модель и отправляет `diagram/update` (не `show`).
- Источник истины — код. Черновик продолжает накладываться поверх (FR-C1.5), блокировок нет.
- Если элемент текущего scope удалён (например, открыт класс, а его удалили) — Panel переходит к ближайшему существующему предку и показывает уведомление «Класс X удалён в коде».
- Выделенный элемент, если исчез, — выделение снимается.

---

### FR-B5. Статус реализации

#### FR-B5.1. Правила для функции/метода

Тело рассматривается **после** docstring и **без** узлов `comment`:

| Условие | Статус |
|---|---|
| `@abstractmethod`/`@abc.abstractmethod`, или метод класса-`Protocol` | `abstract` (тело не важно) |
| тело пусто (был только docstring) | `stub` |
| ровно одна инструкция `pass` | `stub` |
| ровно одна инструкция `...` | `stub` |
| ровно одна инструкция `raise NotImplementedError` / `raise NotImplementedError(…)` | `stub` |
| иначе | `implemented` |

Поля, модули, пакеты сами по себе — `none`, агрегаты считаются отдельно.

#### FR-B5.2. Агрегирование

- Класс: учитываются методы класса и **вложенных** классов со статусом `implemented`/`stub` (не `abstract`). `total = 0` → `none`; все `implemented` → `implemented`; все `stub` → `stub`; иначе `partial`. `progress = {implemented, total}`.
- Модуль: методы всех классов модуля + функции модуля. Пакет: сумма по модулям и подпакетам.
- Класс-`interface` всегда `abstract`.

#### FR-B5.3. Отображение

Три независимых канала:

| Канал | Что | Как |
|---|---|---|
| Реализация | `ImplStatus` | **цвет точки**: `implemented` — `--vscode-charts-green`; `partial` — `--vscode-charts-yellow`; `stub` — `--vscode-charts-orange` (или `--vscode-charts-red` при `projectMapper.stubColor = "red"`); `abstract` — кольцо без заливки `--vscode-descriptionForeground`; `none` — нет точки |
| Git | `GitMark` | **буква-бейдж** справа: `A` (`--vscode-gitDecoration-addedResourceForeground`), `M` (`…modifiedResourceForeground`), `D` (`…deletedResourceForeground`) |
| Черновик | `DraftMark` | **рамка**: `added` — пунктир `--vscode-focusBorder`; `deleted` — перечёркнутый текст + пониженная непрозрачность; `changed` — пунктир + значок `●`; `conflict` — значок ⚠ `--vscode-editorWarning-foreground` |

- В дереве — цвет иконки (`ThemeColor('charts.green')` и т. д.).
- Прогресс агрегатов: «17/18» в дереве, полоска на карточках/узлах.
- Легенда — сворачиваемый блок в правом нижнем углу холста над мини-картой.

```gherkin
Сценарий: Сгенерированная заглушка распознаётся
  Дано метод сгенерирован кодогенератором с телом по умолчанию
  Тогда его статус stub и точка оранжевая

Сценарий: Абстрактные методы не портят прогресс
  Дано класс с двумя @abstractmethod и одним реализованным методом
  Тогда progress класса = 1/1 и статус implemented
```

---

### FR-B6. Интеграция с git

#### FR-B6.1. Доступ

- Репозиторий: `vscode.git` API `getAPI(1)`, репозиторий, содержащий корень workspace. Подписка на `repository.state.onDidChange` (смена HEAD).
- Если `vscode.git` недоступен, `git` не найден или папка не в репозитории — контекстный ключ `projectMapper.gitAvailable = false`, git-функции скрыты, ошибок не показывать.
- Список коммитов: `repository.log({ maxEntries: 100 })`; ветки/теги: `repository.getRefs()`.

#### FR-B6.2. IR по ревизии (без checkout)

1. `git ls-tree -r --name-only <sha>` (cwd = корень репозитория) → `.py`-файлы с теми же исключениями и source roots.
2. `git cat-file --batch` (один процесс, все файлы) → тексты.
3. `parseFile` + `resolve` + агрегаты → `ProjectIR`.
4. Кэш в `git-ir/<sha>.json` бессрочно.

Пути внутри репозитория пересчитываются относительно корня workspace, если они различаются.

#### FR-B6.3. Сравнение IR (`irDiff(a, b)`)

По FQN: есть в `b`, нет в `a` → `added`; есть в `a`, нет в `b` → `removed`; есть в обоих и различается `signatureHash` или `bodyHash` → `modified` с `what: ('signature'|'body')[]`. Класс/модуль/пакет → `modified`, если изменён он сам или любой потомок (и в `details` — список изменённых детей). Переименование = `removed` + `added`.

#### FR-B6.4. Git-статусы в обычном режиме

- Сравнение `IR(HEAD)` ↔ текущий IR. Пересчёт: при `IRChange` (debounce 500 мс) и смене HEAD.
- Узлы/строки/чипы/элементы дерева получают `git` (`A`/`M`). Удалённые не рисуются; родитель в инспекторе показывает «Удалено с последнего коммита: …».
- Настройка `projectMapper.git.showStatus` (по умолчанию `true`).

#### FR-B6.5. Сравнение двух ревизий рядом

- Команда `projectMapper.git.compareRevisions`: QuickPick «Ревизия A» (по умолчанию `HEAD~1`), затем «Ревизия B» (первый пункт — «Рабочая копия», затем HEAD, коммиты, ветки, теги). Пункты коммитов: `<short sha> <subject> · <author> · <date>`.
- Открывается отдельная Panel `viewType = 'projectMapper.compare'` с заголовком «<A> ↔ <B>». Тот же бандл webview в режиме `compare`.
- Две области диаграммы рядом (50/50), общие шапка, хлебные крошки, поиск, ползунок; навигация синхронна (один scope для обеих сторон).
- Раскладка: строится **объединение** узлов и рёбер обеих моделей, раскладывается один раз; слева показываются узлы A, справа узлы B **на одних и тех же координатах**. Камеры синхронизированы.
- Подсветка: слева `removed` и `modified`, справа `added` и `modified` (фон узла/строки с прозрачностью 15% цветом git-декораций).
- Сводка в шапке: «+3 · −1 · ~5».
- Инспектор: по выделенному элементу — изменения сигнатуры «было/стало»; кнопка «Открыть дифф файла» → `vscode.diff` с `api.toGitUri(uri, refA)` и `toGitUri(uri, refB)` (или файлом рабочей копии).
- Редактирование в режиме сравнения недоступно.

```gherkin
Сценарий: Сравнение тегов
  Дано репозиторий requests с тегами v2.31.0 и v2.32.0
  Когда выполнено сравнение v2.31.0 ↔ v2.32.0
  Тогда открыта вкладка сравнения с двумя диаграммами
  И элементы, отмеченные added/modified, соответствуют изменениям .py-файлов в git diff v2.31.0 v2.32.0
```

---

### FR-C1. Редактирование диаграммы и черновик

#### FR-C1.1. Режим редактирования

- Доступен, если `DiagramModel.editable = true` (уровни `module`, `class`, `custom`, `selection`).
- Включается: кнопкой «Редактировать» (иконка карандаша) в плавающей панели инструментов у левого края холста, выбором любого инструмента или горячей клавишей инструмента. Выключается `Esc` (если нет открытой формы) или повторным нажатием кнопки.
- В режиме редактирования: клик выделяет (FR-B1.3), на узлах классов видны «ручки» для соединения (наследование), в секциях — кнопки `+`.

**Плавающая панель инструментов** (вертикальная, у левого края холста): «Редактировать», «Класс» (`C`), «Метод» (`M`), «Поле» (`F`), «Наследование» (`I`), «Удалить» (`Delete`), «Отменить» (`Ctrl+Z`), «Повторить» (`Ctrl+Y` / `Ctrl+Shift+Z`). Горячие клавиши работают только при фокусе в Panel и вне полей ввода.

#### FR-C1.2. Операции

| Операция | Как вызывается | `DraftOp` | Разрешена для | Запрещена / ограничения |
|---|---|---|---|---|
| Добавить класс | `C` / инструмент → клик по холсту → инлайн-поле имени | `addClass` | уровни `module` (в этот модуль), `custom`/`selection` (выбор модуля через QuickPick с поиском; пункт «Новый модуль…» → `addModule` + `addClass`) | — |
| Добавить метод | `M` при выделенном классе / `+` в секции методов → форма: имя, параметры (строка вида `a: int, b=0`), возвращаемый тип, вид (`instance`/`static`/`class`), `async`, описание | `addMethod` | класс проекта или добавленный в черновике | — |
| Добавить поле | `F` / `+` в секции полей → форма: имя, тип | `addField` | то же | — |
| Добавить наследование | инструмент «Наследование» или перетаскивание от ручки наследника к родителю | `addBase` | оба класса — проекта или черновика | — |
| Удалить наследование | выделить ребро → `Delete` | `removeBase` | ребро `inheritance`/`realization` | — |
| Удалить элемент | `Delete` при выделенном классе/методе/поле/функции | `delete` (с `expectBodyHash`/`expectSignatureHash` из текущего IR) | класс, метод, функция, поле уровня класса | поле экземпляра (`fieldScope:'instance'`) — **запрещено** (ошибка «Поле экземпляра задаётся в коде методов — удалите вручную»); модуль/пакет — запрещено |
| Переименовать | `F2` / двойной клик по имени в режиме редактирования | `rename` | элемент черновика (меняет его add-операцию); существующий элемент — **только если** `vscode.prepareRename` по `nameRange` успешен (есть провайдер переименования, например Pylance) | модуль/пакет — запрещено |
| Изменить сигнатуру | форма метода | `changeSignature` | метод/функция со статусом `stub` или из черновика | `implemented`/`abstract` — запрещено |
| Изменить тип поля | форма поля | `changeFieldType` | поле уровня класса | поле экземпляра — запрещено |
| Перенос между модулями | — | — | — | NG-08 |

Правила черновика для элементов, **добавленных в этом же черновике**:

- `rename`/`changeSignature`/`changeFieldType` такого элемента изменяют его add-операцию на месте (новая операция не создаётся).
- `delete` такого элемента удаляет его add-операцию и все зависящие от неё операции (методы/поля/базы этого класса).

#### FR-C1.3. Проверки (`validate`)

Ошибки (операция не добавляется):

| Ключ | Условие |
|---|---|
| `invalidIdentifier` | имя не соответствует `^[A-Za-z_][A-Za-z0-9_]*$` |
| `keyword` | имя — ключевое слово Python (`False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield`) |
| `duplicateName` | имя уже занято в области (класс в модуле; член в классе — поля и методы в одном пространстве имён), с учётом операций черновика |
| `inheritanceCycle` | `addBase` создаёт цикл или класс наследует сам себя |
| `baseNotFound` | база не существует ни в IR, ни в черновике |
| `forbiddenTarget` | операция запрещена для цели (таблица FR-C1.2) |
| `invalidParams` | строка параметров не разбирается (разбор — tree-sitter на фрагменте `def _(<params>): pass`) или нарушен порядок (параметр без значения после параметра со значением) |
| `excludedFile` | целевой модуль исключён из анализа |

Предупреждения (операция добавляется, предупреждение показывается):

| Ключ | Условие |
|---|---|
| `notCapWords` | имя класса не `CapWords` |
| `notSnakeCase` | имя метода/поля/функции не `snake_case` (кроме dunder) |
| `deletesImplemented` | `delete` реализованного кода: «Будет удалено N строк реализации» |
| `hasDependents` | `delete` класса, на который ссылаются наследники/ассоциации: список |

#### FR-C1.4. Черновик

- Один черновик на проект (workspace). Хранится в `draft.json` (§5.6.2), сохраняется после каждого изменения, переживает перезапуск VS Code.
- `undo`/`redo` — по операциям; новая операция очищает `redo`.
- Аналогия с git: черновик = незакоммиченные изменения; «Применить» = commit в код; «Отменить» = discard.

#### FR-C1.5. Наложение черновика на диаграмму

`DraftManager.overlay(ir)` возвращает изменения вида: добавленные элементы (как синтетические `IRElement` со статусом `stub`), помеченные на удаление, изменённые, добавленные/удалённые рёбра, а также `DraftMark` для каждого затронутого FQN. `buildModel` учитывает overlay: добавленное рисуется с `draft:'added'`, удаляемое — с `draft:'deleted'`, конфликтное — `draft:'conflict'`.

#### FR-C1.6. Вид «Изменения» (левая боковая панель)

- **Отдельный контейнер Activity Bar** `projectMapperChanges` («Изменения диаграмм», `media/changes.svg`) с секцией `projectMapper.draft` («Черновик»). Пользователь переключается между структурой (контейнер `projectMapper`) и изменениями (этот контейнер) кнопками Activity Bar — как между «Проводником» и «Системой управления версиями» в VS Code. VS Code позволяет пользователю перенести эту секцию вниз (в панель) — специально ничего делать не нужно.
- `TreeView.badge = { value: число операций, tooltip }`; при 0 — бейдж скрыт.
- Содержимое: группы по целевому файлу (`label` = имя файла, `description` = относительная папка), внутри — операции (`DraftOpView.label`), иконки: `diff-added` / `diff-removed` / `diff-modified`, при конфликте — `warning` цвета `editorWarning.foreground` и `tooltip` с причиной.
- Действия заголовка: «Применить» (`check`, `projectMapper.draft.apply`), «Отменить все» (`discard`, `projectMapper.draft.discardAll`), «Откатить последнее применение» (`history`, `projectMapper.draft.revertLastApply`, видна при наличии снимка).
- Действие строки (inline): «Отменить это изменение» (`discard`, `projectMapper.draft.discardItem`).
- Клик по строке → `projectMapper.openInPanel` с элементом (показать на диаграмме).
- Пустой черновик → `viewsWelcome`: «Изменений нет. Включите режим редактирования на диаграмме, чтобы проектировать классы».

#### FR-C1.7. Полоса черновика в Panel

Если `draft.count > 0` — в шапке Panel компактная полоса: «Черновик: N изменений» (+ «, K расхождений» цветом предупреждения), кнопки «Применить» и «Отменить все». Клик по тексту открывает вид «Изменения».

**Приёмка FR-C1:**

```gherkin
Сценарий: Добавление метода в черновик
  Дано открыт уровень класса Session
  Когда пользователь нажимает M, вводит имя "retry_later" и параметры "delay: float", тип "None"
  Тогда в классе появляется строка "retry_later(delay: float) → None" с пунктирной рамкой
  И бейдж контейнера «Изменения» показывает 1
  И файл sessions.py не изменён

Сценарий: Неверное имя
  Когда пользователь добавляет метод с именем "class"
  Тогда операция не добавлена и у поля показана ошибка "ключевое слово Python"

Сценарий: Удаление поля экземпляра запрещено
  Дано поле Session.headers задано в __init__ как self.headers
  Когда пользователь нажимает Delete на этом поле
  Тогда показано сообщение об ограничении и операция не добавлена
```

---

### FR-C2. Подтверждение черновика и генерация кода

**Принцип:** только точечные вставки/замены/удаления текста по позициям из актуального разбора. НЕЛЬЗЯ перегенерировать файл целиком или печатать AST в текст.

#### FR-C2.1. Позиции

| Операция | Позиция и форма |
|---|---|
| `addModule` | новый файл `<папка пакета>/<name>.py`; содержимое — сгенерированные классы этого черновика для модуля (или пустая строка) |
| `addClass` | перед последним верхнеуровневым `if __name__ == "__main__":`, иначе в конец файла. Ровно 2 пустые строки перед классом; если вставка перед `if __name__` — 2 пустые строки после |
| `addMethod` | после последней инструкции тела класса, 1 пустая строка перед методом. Если тело класса — только `pass`/`...` (+ docstring) — эта инструкция заменяется методом |
| `addField` | после docstring класса и после последнего поля уровня класса, расположенного до первого метода; иначе сразу после docstring/в начало тела. Если тело — только `pass`/`...` — заменяется |
| `addBase` | заголовок: `class X:` → `class X(Base):`; `class X():` → `class X(Base):`; `class X(A, metaclass=M):` → `class X(A, Base, metaclass=M):` (вставка после последнего позиционного аргумента) |
| `removeBase` | удалить аргумент и запятую; если аргументов не осталось — удалить скобки |
| `delete` | удалить строки от начала `decorated_definition`/определения до конца, плюс следующие пустые строки; затем схлопнуть пустые строки до нормы (2 на верхнем уровне, 1 в классе). Если тело класса опустело — вставить `pass` |
| `rename` | правки из `vscode.executeDocumentRenameProvider(uri, nameRange.start, newName)` (выполняется в extension, не в core) |
| `changeSignature` | заменить узел `parameters` и `return_type` (или вставить ` -> T` перед `:`) |
| `changeFieldType` | заменить узел типа аннотации; для `x = v` без аннотации — вставить `: T` после имени |

#### FR-C2.2. Отступы и переводы строк

- Отступ тела класса — как у первой инструкции тела (пробелы N или таб). Новый класс верхнего уровня — отступ членов как в первом классе файла, иначе 4 пробела.
- Перевод строки — `FileTextProvider.eol(file)` (из `TextDocument.eol`). Если файл не оканчивается переводом строки — добавить перед вставкой в конец.

#### FR-C2.3. Шаблоны

Настройка `projectMapper.codegen.stubBody`: `"pass"` (по умолчанию) | `"raise"` | `"ellipsis"`. Строка `# TODO: Not implemented` добавляется **всегда**.

`stubBody = "pass"` (по умолчанию):

```python
    def retry_later(self, delay: float) -> None:
        """Описание из черновика — только если задано."""
        # TODO: Not implemented
        pass
```

`stubBody = "raise"` — последняя строка тела `raise NotImplementedError`; `stubBody = "ellipsis"` — последняя строка `...`. Остальное идентично.

```python


class RetryPolicy(BasePolicy):
    """Описание — только если задано."""

    max_retries: int

    def should_retry(self, response: "Response") -> bool:
        # TODO: Not implemented
        pass
```

- `static` → строка `@staticmethod` перед `def`, без `self`; `class` → `@classmethod`, первый параметр `cls`; `instance` → первый параметр `self` (добавляется автоматически, если пользователь его не указал).
- `async` → `async def`.
- Класс без членов → тело `pass` (или docstring, если задано описание).
- Поле с типом → `name: T`; без типа → `name = None`.
- Имена типов из других модулей проекта в аннотациях записываются **в кавычках** (`"Response"`) без импорта.

#### FR-C2.4. Импорты (только для `addBase`)

- Если база из другого модуля проекта и её имя не связано в таблице имён модуля → вставить `from <module> import <Name>` после последнего импорта верхнего уровня (иначе после docstring модуля и `from __future__`, иначе в начало файла).
- Если имя `<Name>` уже связано с **другим** FQN → вставить `import <module>` (если нет) и записать базу как `<module>.<Name>`.

#### FR-C2.5. Процесс применения (`projectMapper.draft.apply`)

1. Если `conflicts(ir).length > 0` → сообщение «Есть расхождения: N. Разрешите их в виде „Изменения“» и стоп.
2. Тексты целевых файлов берутся из `TextDocument` (`openTextDocument`, т. е. с несохранёнными правками); позиции вычисляются по свежему разбору этих текстов.
3. `generate` → `TextEditPlan`; для `rename` — правки провайдера переименования (копируются в общий `WorkspaceEdit` с метаданными).
4. Сохранить снимок: текущий текст каждого затрагиваемого файла (для новых — `null`).
5. `WorkspaceEdit`: `replace`/`insert`/`delete`/`createFile(uri, { contents })`, у **каждой** записи `WorkspaceEditEntryMetadata { needsConfirmation: true, label: <метка операции> }` → `workspace.applyEdit(edit, { isRefactoring: true })`. VS Code показывает Refactor Preview.
6. Результат `false` → ничего не менять.
7. Результат `true` → при `codegen.saveAfterApply` (по умолчанию `true`) сохранить изменённые документы; записать `apply-snapshot.json` (`before` + `afterHash`); переразобрать затронутые файлы **сразу** (не дожидаясь watcher); `reconcile(ir)` удаляет из черновика операции, результат которых есть в IR (пользователь мог снять часть галочек в Preview — непримененные операции остаются).

#### FR-C2.6. Откат последнего применения (`projectMapper.draft.revertLastApply`)

- Доступен при наличии `apply-snapshot.json`.
- Для каждого файла: хэш текущего содержимого == `afterHash` → восстановить `before` (созданные файлы — удалить); иначе файл в списке «изменён после применения».
- Если есть изменённые — диалог: «Откатить только неизменённые файлы» / «Отмена».
- Откат выполняется одним `WorkspaceEdit` (тоже с `needsConfirmation`), после успеха снимок удаляется. Операции в черновик **не** возвращаются.

**Приёмка FR-C2:**

```gherkin
Сценарий: Полный цикл
  Дано в черновике операция addMethod Session.retry_later(delay: float) -> None
  Когда пользователь нажимает «Применить» и подтверждает в Refactor Preview
  Тогда в sessions.py в конце класса Session есть метод retry_later с "# TODO: Not implemented" и "pass"
  И файл проходит python -m py_compile
  И остальные строки файла не изменились
  И черновик пуст
  И на диаграмме метод retry_later имеет статус stub

Сценарий: Перевод строк сохраняется
  Дано файл с переводами строк CRLF
  Когда применено добавление метода
  Тогда все строки файла оканчиваются на CRLF
```

---

### FR-C3. Расхождения кода и черновика

После каждого `IRChange` `DraftManager.conflicts(ir)` проверяет предусловия всех операций:

| Операция | Предусловие | Нарушение → `DraftConflictKind` |
|---|---|---|
| `addClass` | модуль существует (или добавлен в черновике); имени нет | `owner-missing` / `already-exists` |
| `addMethod`, `addField` | владелец существует; имени нет | `owner-missing` / `already-exists` |
| `addBase` | оба класса существуют; базы ещё нет | `owner-missing` / `base-missing` / `already-exists` |
| `removeBase` | база всё ещё есть | `target-missing` |
| `delete` | цель существует; хэши совпадают с `expect*` | `target-missing` / `target-changed` |
| `rename`, `changeSignature`, `changeFieldType` | цель существует; хэш сигнатуры не изменился | `target-missing` / `target-changed` |

- `already-exists` для add-операции, если элемент в коде совпадает по виду — подсказка «Уже есть в коде — убрать из черновика?».
- `target-missing` для `delete`/`removeBase` — операция **автоматически** удаляется из черновика (цель уже достигнута), пользователю — информационное сообщение.
- UI: значок ⚠ на элементе диаграммы и строке вида «Изменения», текст причины в подсказке; полоса черновика в Panel показывает число расхождений; «Применить» неактивна, пока есть расхождения.
- Действия над конфликтной операцией: «Убрать из черновика»; для `owner-missing` у `addMethod`/`addField` — «Перенести в другой класс…» (QuickPick).

```gherkin
Сценарий: Класс удалён руками при открытом черновике
  Дано в черновике addMethod для класса Foo
  Когда класс Foo удалён в коде и файл сохранён
  Тогда операция помечена конфликтом owner-missing
  И кнопка «Применить» неактивна
```

---

### FR-C4. Контракт типа диаграммы

- Интерфейс `DiagramType` (§5.4) и реестр типов `diagramTypes: Map<string, DiagramType>`; в MVP зарегистрирован только `uml-class`.
- В шапке Panel — выпадающий список «Тип диаграммы»: «Диаграмма классов» (активен), «Use case», «C4» (неактивны, подпись «скоро»).
- Код Panel, хранилища и черновика НЕ должен зависеть от конкретного типа, кроме вызова через интерфейс.

---

### FR-C6. Пользовательская диаграмма (создание из интерфейса)

- Создание: `+` в секции «Диаграммы», команда `projectMapper.newDiagram` или «Сохранить как диаграмму…» на `selection` → ввод названия (`InputBox`, непустое) → файл `.diagrams/diagrams/<id>.json` + запись в манифест → открыть в Panel.
- Пустая диаграмма показывает подсказку по центру: «Добавьте классы: поиск → „Добавить на диаграмму“, или создайте новые инструментом „Класс“».
- Добавление существующих: из результата поиска в Panel (кнопка `+` у результата), из контекстного меню дерева «Добавить на диаграмму…» (QuickPick диаграмм), из мультивыбора.
- Удаление с диаграммы (не из кода): контекстное меню «Убрать с диаграммы» → `diagram/removeElement`.
- Новые классы на такой диаграмме — операции черновика (FR-C1.2) + после применения их FQN добавляются в `elements`. FQN добавленного в черновике класса добавляется в `elements` сразу.
- `missing`: FQN из `elements`, которого нет в IR и нет в черновике.
- Переименование диаграммы меняет `title` (не `id`); удаление — с подтверждением.

---

### FR-D1. Экспорт

Экспортируется **вся текущая диаграмма** (все узлы текущей модели с текущими фильтрами), не только видимая часть.

#### FR-D1.1. Mermaid (в core, без библиотек)

- Уровни `module`/`class`/`custom`/`selection` → `classDiagram`; уровень `package` → `flowchart LR` (узлы-модули, `subgraph` для подпакетов, рёбра импортов `-.->`).
- Класс: `class Name { … }`; поле `+name: T` (`T` опускается, если нет); метод `+name(p1, p2) R`; абстрактный — `*` в конце, статический — `$`; стереотип `<<interface>>`/`<<abstract>>`/`<<dataclass>>`.
- Видимость: `+`/`#`/`-`.
- Рёбра: `Base <|-- Derived`, `Iface <|.. Impl`, `A --> "0..1" B : field`, `A ..> B`.
- Внешние узлы — включаются, если присутствуют на диаграмме.
- Экранирование: generic `X[T]` → `X~T~`; имена с символами вне `[A-Za-z0-9_]` — в обратных кавычках (`` `name` ``); в подписях кавычки и `:` экранируются HTML-сущностями.
- Опция `colorByStatus` (по умолчанию `false`): `classDef implemented fill:#…`, `class A:::implemented`.
- Действия: «Копировать в буфер обмена» (`env.clipboard.writeText`) и «Сохранить как…» (`.mmd` — чистый текст; `.md` — блок кода с языком `mermaid`). Команда `projectMapper.exportMermaid` спрашивает действие QuickPick'ом.

#### FR-D1.2. SVG (собственный генератор в webview)

- Вход: узлы с координатами и размерами, рёбра с маршрутами ELK, тексты (те же, что на холсте), цвета.
- Выход: самостоятельный SVG (`<svg xmlns viewBox>`), только `rect`, `text`, `path`, `line`, `circle`, `defs/marker`, `style`; без `foreignObject`, без внешних ресурсов; `font-family: "Segoe UI", -apple-system, "Helvetica Neue", Arial, sans-serif`.
- `viewBox` = границы диаграммы + 20 px.
- При `export.lightTheme = true` (по умолчанию) — фиксированная светлая палитра: фон `#ffffff`, текст `#1f2328`, рамки `#d0d7de`, статусы `#1a7f37`/`#9a6700`/`#bc4c00` (или `#cf222e` при `stubColor = red`).
- Длинный текст обрезается многоточием по измеренной ширине (как на холсте).

#### FR-D1.3. PNG

SVG из FR-D1.2 → `Image` → `canvas` (масштаб ×2) → `toBlob('image/png')` → base64 → `export/file`.

#### FR-D1.4. Сохранение

Webview → `export/file` → extension `window.showSaveDialog({ defaultUri: <workspace>/<scope-title>.<ext>, filters })` → `workspace.fs.writeFile` → уведомление с кнопкой «Открыть». Команды `projectMapper.exportSvg`/`exportPng` из палитры отправляют webview `export/render`.

```gherkin
Сценарий: Mermaid рисуется на GitHub
  Дано открыт уровень модуля sessions.py
  Когда выполнен экспорт в Mermaid (.md)
  Тогда файл содержит блок mermaid с classDiagram, классами Session и SessionRedirectMixin и строкой "SessionRedirectMixin <|-- Session"
  И mermaid-cli (mmdc) рендерит его без ошибок

Сценарий: SVG без foreignObject
  Когда выполнен экспорт в SVG
  Тогда файл не содержит "foreignObject" и открывается в браузере
```

---

### FR-D2. Заметки

- Хранение: `.diagrams/notes/<moduleFqn>.json` (§5.6.1), ключ — FQN элемента (для пакета — `.diagrams/notes/<packageFqn>.json`).
- Создание/редактирование: инспектор (FR-B2), контекстное меню дерева и диаграммы «Заметка…» (`projectMapper.note.edit` открывает Panel с элементом и фокусом в редакторе заметки).
- Пустой текст = удаление ключа; пустой файл заметок удаляется.
- Отображение: инспектор (markdown, санитизация DOMPurify; ссылки открываются через `env.openExternal` после подтверждения VS Code), подсказка при наведении (первая строка), значок 📝 (`hasNote`) на узле/строке.
- Поиск индексирует текст заметок.
- **Осиротевшие заметки**: FQN нет в IR → узел «Заметки без элемента (N)» в «Модулях»; действия «Привязать к элементу…» (QuickPick всех элементов, сортировка по схожести имени) и «Удалить».

```gherkin
Сценарий: Заметка переживает удаление элемента
  Дано у класса Foo есть заметка
  Когда класс Foo удалён в коде
  Тогда заметка видна в "Заметки без элемента"
  Когда пользователь выбирает "Привязать к элементу…" и выбирает Bar
  Тогда заметка хранится под ключом FQN Bar
```

---

### FR-E. Интеграция с VS Code

| ID | Требование |
|---|---|
| FR-E1 | Активация — неявная (по объявленным views/commands), без `workspaceContains` и `*` |
| FR-E2 | Два контейнера Activity Bar (FR-B1.1, FR-C1.6), секции по §8 |
| FR-E3 | Команды, меню, клавиши, настройки — ровно по §8 |
| FR-E4 | Restricted mode: `untrustedWorkspaces.supported = false` (C-05) |
| FR-E5 | Восстановление Panel после перезапуска: `registerWebviewPanelSerializer('projectMapper.panel')`; состояние webview — `vscode.setState({ scopeKey, viewport, selected })`; `retainContextWhenHidden: false` |
| FR-E6 | Webview: CSP `default-src 'none'; script-src 'nonce-<nonce>'; style-src ${webview.cspSource} 'unsafe-inline'; img-src ${webview.cspSource} data:; font-src ${webview.cspSource}; worker-src ${webview.cspSource} blob:; connect-src ${webview.cspSource}`; `localResourceRoots` = `[dist/webview, assets]` |
| FR-E7 | Локализация: `vscode.l10n.t()` в extension; `package.nls.json` (en) + `package.nls.ru.json` (ru); строки webview — ключи в `init.strings`; плюрализация — `Intl.PluralRules(locale)`. Обе локали полные к выпуску |
| FR-E8 | Тема: только CSS-переменные VS Code (`--vscode-*`) в webview; проверка в Dark+, Light+, High Contrast (dark/light) |
| FR-E9 | Логи: `OutputChannel` «ProjectMapper» (уровни info/warn/error); необработанные ошибки (extension и webview через `log`) — в канал; пользователю — краткое сообщение без стектрейса с кнопкой «Показать лог» |
| FR-E10 | Контекстные ключи (`setContext`): `projectMapper.ready`, `projectMapper.noFiles`, `projectMapper.gitAvailable`, `projectMapper.draftCount`, `projectMapper.hasApplySnapshot`, `projectMapper.testsVisible`, `projectMapper.panelFocused` |

---

## 7. Спецификация UI

### 7.1. Три части интерфейса

| Часть | Термин pm.md | Где | Реализация |
|---|---|---|---|
| 1. Структура объектов проекта | Tree view | левая боковая панель VS Code | контейнер `projectMapper`: «Модули», «Диаграммы»; контейнер `projectMapperChanges`: «Черновик» (переключение кнопками Activity Bar) |
| 2. Область диаграммы (холст) | Panel → диаграмма | вкладка редактора «Project Mapper» | React Flow |
| 3. Область описания (инспектор) | Panel → область описания элемента | правая колонка той же вкладки | `Inspector` |

### 7.2. Разметка Panel

```text
┌─────────────────────────────────────────────────────────────────────────────────────┐
│ [■] Project Mapper   requests → sessions.py → Session   [Тип ▾] [Поиск…]  ← → ⟳ ⇩   │ Header (48px)
│ ⚠ Черновик: 3 изменения, 1 расхождение            [Применить] [Отменить все]         │ DraftBar (если есть)
├───┬──────────────────────────────────────────────────────────────┬──────────────────┤
│ ✎ │                                                              │ Inspector        │
│ C │                     Canvas (React Flow)                      │ (320px,          │
│ M │                                                              │  ресайз 240–560, │
│ F │                                                              │  сворачивается)  │
│ I │                                             ┌ Легенда ▾ ┐    │                  │
│ ⌫ │                                             ├───────────┤    │                  │
│ ↶ │                                             │  MiniMap  │    │                  │
│ ↷ │        [−] ──●────────|──────────|── [+] [⤢]└───────────┘    │                  │
│   │          Проект     Модуль     Класс                         │                  │
└───┴──────────────────────────────────────────────────────────────┴──────────────────┘
  ↑ плавающая панель инструментов (Toolbar)        ↑ LevelSlider
```

- Шапка: логотип + «Project Mapper» (клик → уровень проекта), `Breadcrumbs`, выбор типа диаграммы (FR-C4), `SearchBox`, «Назад», «Вперёд», «Перестроить раскладку», меню «Экспорт» (Mermaid → буфер / файл, SVG, PNG).
- Узкая ширина (< 700 px): инспектор автоматически сворачивается в кнопку; поиск сворачивается в иконку.

### 7.3. Узлы

| Компонент | Вид |
|---|---|
| `PackageNode` / `ModuleNode` | карточка (скругление 8 px, рамка `--vscode-panel-border`, фон `--vscode-editorWidget-background`). Заголовок — имя (`sessions.py`), под ним `subtitle` мелко. Сетка чипов в 2 колонки; чип = точка статуса + имя с `text-overflow: ellipsis`; чип, не помещающийся в половину ширины, занимает строку. Максимум 8 чипов + «ещё N». Тонкая полоса прогресса внизу. Значок ⚠ при `hasSyntaxError` |
| `ClassNode` | UML-блок: секция заголовка (стереотип `«…»` мелко, имя; курсив для abstract; точка статуса и `implemented/total` справа; «extends X» мелко), секция полей, секция методов. Строка: точка статуса, символ видимости, текст. Подчёркивание для static. Секции разделены линией. Свёрнутость > 12 строк. Ручки соединения (верх/низ) видны в режиме редактирования |
| `ModuleFunctionsNode` | как `ClassNode` со стереотипом «module» и одной секцией функций |
| `ExternalNode` | компактный блок: имя + модуль мелко, пунктирная рамка, приглушённый цвет. Клик → уровень класса |
| `MissingNode` | пунктирная рамка `--vscode-errorForeground` 50%, имя перечёркнуто, подпись «нет в коде» |

### 7.4. Рёбра (SVG-маркеры)

| `kind` | Линия | Маркер на конце (у цели) |
|---|---|---|
| `inheritance` | сплошная | полый треугольник |
| `realization` | пунктир `6 4` | полый треугольник |
| `association` | сплошная | открытая стрелка; подпись `via` и кратность у цели |
| `dependency` | пунктир `6 4` | открытая стрелка |
| `import` | пунктир `4 4`, толщина `1 + log2(weight)` (макс. 4) | открытая стрелка |

Цвет рёбер — `--vscode-editorWidget-foreground` с прозрачностью 70%; выделенный узел подсвечивает свои рёбра `--vscode-focusBorder`.

### 7.5. Контекстные меню на холсте

| Цель | Пункты (просмотр) | + в режиме редактирования |
|---|---|---|
| Узел пакета/модуля | Открыть, Перейти к коду, Показать в дереве, Заметка… | — |
| Узел класса | Открыть уровень класса, Перейти к коду, Показать в дереве, Заметка…, Добавить на диаграмму… | Добавить метод, Добавить поле, Переименовать, Удалить |
| Строка члена | Перейти к коду, Заметка… | Изменить…, Переименовать, Удалить |
| Ребро наследования | — | Удалить связь |
| `missing` | Убрать с диаграммы, Привязать к… | — |
| Пустое место | Перестроить раскладку, Вписать | Добавить класс |

Контекстное меню реализуется **внутри webview** (собственный компонент, стили по `--vscode-menu-*`).

### 7.6. Состояния

| Состояние | Отображение |
|---|---|
| Анализ идёт, IR пуст | по центру холста спиннер + «Анализ проекта… N / M файлов» |
| Python-файлы не найдены | «Python-файлы не найдены. Проверьте настройки projectMapper.sourceRoots и projectMapper.exclude» + кнопка «Открыть настройки» |
| Ошибка раскладки | показать узлы сеткой без связей + сообщение «Не удалось построить раскладку» + «Повторить» |
| Пустая пользовательская диаграмма | подсказка (FR-C6) |

### 7.7. Горячие клавиши внутри Panel

`Ctrl/Cmd+F` — поиск; `Alt+←`/`Alt+→` — история; `Esc` — снять выделение / выйти из режима редактирования / закрыть форму; `C`, `M`, `F`, `I`, `Delete`, `F2` — редактирование; `Ctrl/Cmd+Z`, `Ctrl/Cmd+Y`, `Ctrl/Cmd+Shift+Z` — undo/redo черновика; `Enter` на выделенном узле — войти внутрь; `Backspace` — уровень выше; `0` — вписать; `+`/`-` — масштаб.

---

## 8. Манифест `package.json` (раздел `contributes` и связанные поля)

```jsonc
{
  "name": "project-mapper",
  "displayName": "%displayName%",
  "publisher": "<TBD>",
  "engines": { "vscode": "^1.90.0" },
  "main": "./dist/extension.js",
  "extensionKind": ["workspace"],
  "l10n": "./l10n",
  "capabilities": { "untrustedWorkspaces": { "supported": false }, "virtualWorkspaces": false },
  "contributes": {
    "viewsContainers": {
      "activitybar": [
        { "id": "projectMapper", "title": "%container.structure%", "icon": "media/icon.svg" },
        { "id": "projectMapperChanges", "title": "%container.changes%", "icon": "media/changes.svg" }
      ]
    },
    "views": {
      "projectMapper": [
        { "id": "projectMapper.modules", "name": "%view.modules%" },
        { "id": "projectMapper.diagrams", "name": "%view.diagrams%" }
      ],
      "projectMapperChanges": [
        { "id": "projectMapper.draft", "name": "%view.draft%" }
      ]
    },
    "viewsWelcome": [
      { "view": "projectMapper.modules", "contents": "%welcome.noFolder%", "when": "workbenchState == empty" },
      { "view": "projectMapper.modules", "contents": "%welcome.noPython%", "when": "projectMapper.ready && projectMapper.noFiles" },
      { "view": "projectMapper.diagrams", "contents": "%welcome.noDiagrams%" },
      { "view": "projectMapper.draft", "contents": "%welcome.emptyDraft%" }
    ],
    "commands": [
      { "command": "projectMapper.openMap",               "title": "%cmd.openMap%",             "icon": "$(type-hierarchy)" },
      { "command": "projectMapper.openInPanel",           "title": "%cmd.openInPanel%" },
      { "command": "projectMapper.openSelection",         "title": "%cmd.openSelection%" },
      { "command": "projectMapper.revealInDiagram",       "title": "%cmd.revealInDiagram%" },
      { "command": "projectMapper.goToCode",              "title": "%cmd.goToCode%",            "icon": "$(go-to-file)" },
      { "command": "projectMapper.findElement",           "title": "%cmd.findElement%",         "icon": "$(search)" },
      { "command": "projectMapper.reindex",               "title": "%cmd.reindex%",             "icon": "$(refresh)" },
      { "command": "projectMapper.toggleTests",           "title": "%cmd.toggleTests%",         "icon": "$(beaker)" },
      { "command": "projectMapper.selectRoot",            "title": "%cmd.selectRoot%" },
      { "command": "projectMapper.showIR",                "title": "%cmd.showIR%" },
      { "command": "projectMapper.exportMermaid",         "title": "%cmd.exportMermaid%" },
      { "command": "projectMapper.exportSvg",             "title": "%cmd.exportSvg%" },
      { "command": "projectMapper.exportPng",             "title": "%cmd.exportPng%" },
      { "command": "projectMapper.newDiagram",            "title": "%cmd.newDiagram%",          "icon": "$(add)" },
      { "command": "projectMapper.renameDiagram",         "title": "%cmd.renameDiagram%" },
      { "command": "projectMapper.deleteDiagram",         "title": "%cmd.deleteDiagram%" },
      { "command": "projectMapper.addToDiagram",          "title": "%cmd.addToDiagram%" },
      { "command": "projectMapper.draft.apply",           "title": "%cmd.draftApply%",          "icon": "$(check)" },
      { "command": "projectMapper.draft.discardAll",      "title": "%cmd.draftDiscardAll%",     "icon": "$(discard)" },
      { "command": "projectMapper.draft.discardItem",     "title": "%cmd.draftDiscardItem%",    "icon": "$(discard)" },
      { "command": "projectMapper.draft.revertLastApply", "title": "%cmd.draftRevert%",         "icon": "$(history)" },
      { "command": "projectMapper.note.edit",             "title": "%cmd.noteEdit%" },
      { "command": "projectMapper.note.rebind",           "title": "%cmd.noteRebind%" },
      { "command": "projectMapper.note.delete",           "title": "%cmd.noteDelete%" },
      { "command": "projectMapper.git.compareRevisions",  "title": "%cmd.compareRevisions%" }
    ],
    "menus": {
      "view/title": [
        { "command": "projectMapper.findElement", "when": "view == projectMapper.modules", "group": "navigation@1" },
        { "command": "projectMapper.openMap",     "when": "view == projectMapper.modules", "group": "navigation@2" },
        { "command": "projectMapper.toggleTests", "when": "view == projectMapper.modules", "group": "navigation@3" },
        { "command": "projectMapper.reindex",     "when": "view == projectMapper.modules", "group": "navigation@4" },
        { "command": "projectMapper.newDiagram",  "when": "view == projectMapper.diagrams", "group": "navigation" },
        { "command": "projectMapper.draft.apply",           "when": "view == projectMapper.draft && projectMapper.draftCount > 0", "group": "navigation@1" },
        { "command": "projectMapper.draft.discardAll",      "when": "view == projectMapper.draft && projectMapper.draftCount > 0", "group": "navigation@2" },
        { "command": "projectMapper.draft.revertLastApply", "when": "view == projectMapper.draft && projectMapper.hasApplySnapshot", "group": "navigation@3" }
      ],
      "view/item/context": [
        { "command": "projectMapper.goToCode",     "when": "view == projectMapper.modules && viewItem =~ /^pm\\.(module|class|function|method|field)$/", "group": "inline" },
        { "command": "projectMapper.openInPanel",  "when": "view == projectMapper.modules", "group": "1_open@1" },
        { "command": "projectMapper.goToCode",     "when": "view == projectMapper.modules && viewItem != pm.package && viewItem != pm.orphanNote", "group": "1_open@2" },
        { "command": "projectMapper.openSelection","when": "view == projectMapper.modules && listMultiSelection", "group": "1_open@3" },
        { "command": "projectMapper.addToDiagram", "when": "view == projectMapper.modules && viewItem == pm.class", "group": "2_diagram" },
        { "command": "projectMapper.note.edit",    "when": "view == projectMapper.modules && viewItem != pm.orphanNote", "group": "3_note" },
        { "command": "projectMapper.note.rebind",  "when": "viewItem == pm.orphanNote", "group": "3_note@1" },
        { "command": "projectMapper.note.delete",  "when": "viewItem == pm.orphanNote", "group": "3_note@2" },
        { "command": "projectMapper.renameDiagram","when": "viewItem == pm.diagram", "group": "1_edit@1" },
        { "command": "projectMapper.deleteDiagram","when": "viewItem == pm.diagram", "group": "1_edit@2" },
        { "command": "projectMapper.draft.discardItem", "when": "view == projectMapper.draft && viewItem =~ /^pm\\.draftOp/", "group": "inline" }
      ],
      "editor/context": [
        { "command": "projectMapper.revealInDiagram", "when": "editorLangId == python", "group": "navigation@90" }
      ],
      "editor/title": [
        { "command": "projectMapper.openMap", "when": "editorLangId == python", "group": "navigation@90" }
      ],
      "commandPalette": [
        { "command": "projectMapper.openInPanel",  "when": "false" },
        { "command": "projectMapper.goToCode",     "when": "false" },
        { "command": "projectMapper.openSelection","when": "false" },
        { "command": "projectMapper.addToDiagram", "when": "false" },
        { "command": "projectMapper.renameDiagram","when": "false" },
        { "command": "projectMapper.deleteDiagram","when": "false" },
        { "command": "projectMapper.draft.discardItem", "when": "false" },
        { "command": "projectMapper.note.rebind",  "when": "false" },
        { "command": "projectMapper.note.delete",  "when": "false" },
        { "command": "projectMapper.revealInDiagram", "when": "editorLangId == python" },
        { "command": "projectMapper.git.compareRevisions", "when": "projectMapper.gitAvailable" },
        { "command": "projectMapper.draft.revertLastApply", "when": "projectMapper.hasApplySnapshot" }
      ]
    },
    "keybindings": [
      { "command": "projectMapper.revealInDiagram", "key": "ctrl+alt+m", "mac": "cmd+alt+m", "when": "editorTextFocus && editorLangId == python" },
      { "command": "projectMapper.findElement",     "key": "ctrl+alt+p", "mac": "cmd+alt+p" }
    ],
    "configuration": {
      "title": "Project Mapper",
      "properties": {
        "projectMapper.sourceRoots":       { "type": "array",  "items": { "type": "string" }, "default": [], "description": "%cfg.sourceRoots%" },
        "projectMapper.exclude":           { "type": "array",  "items": { "type": "string" }, "default": ["**/.venv/**","**/venv/**","**/env/**","**/.env/**","**/site-packages/**","**/node_modules/**","**/__pycache__/**","**/build/**","**/dist/**","**/.tox/**","**/.nox/**","**/.git/**","**/.mypy_cache/**","**/.pytest_cache/**","**/*.pyi"], "description": "%cfg.exclude%" },
        "projectMapper.includeTests":      { "type": "boolean", "default": false, "description": "%cfg.includeTests%" },
        "projectMapper.showDunderMethods": { "type": "boolean", "default": false, "description": "%cfg.showDunder%" },
        "projectMapper.showExternalBases": { "type": "boolean", "default": false, "description": "%cfg.showExternalBases%" },
        "projectMapper.showDependencies":  { "type": "boolean", "default": false, "description": "%cfg.showDependencies%" },
        "projectMapper.semanticZoom":      { "type": "boolean", "default": true,  "description": "%cfg.semanticZoom%" },
        "projectMapper.stubColor":         { "type": "string",  "enum": ["orange", "red"], "default": "orange", "description": "%cfg.stubColor%" },
        "projectMapper.codegen.stubBody":  { "type": "string",  "enum": ["pass", "raise", "ellipsis"], "default": "pass", "description": "%cfg.stubBody%" },
        "projectMapper.codegen.saveAfterApply": { "type": "boolean", "default": true, "description": "%cfg.saveAfterApply%" },
        "projectMapper.export.lightTheme": { "type": "boolean", "default": true, "description": "%cfg.exportLight%" },
        "projectMapper.git.showStatus":    { "type": "boolean", "default": true, "description": "%cfg.gitStatus%" }
      }
    },
    "jsonValidation": [
      { "fileMatch": "**/.diagrams/manifest.json",    "url": "./schemas/manifest.schema.json" },
      { "fileMatch": "**/.diagrams/diagrams/*.json",  "url": "./schemas/diagram.schema.json" },
      { "fileMatch": "**/.diagrams/notes/*.json",     "url": "./schemas/notes.schema.json" }
    ]
  }
}
```

Горячие клавиши `ctrl+alt+m` / `ctrl+alt+p` — по умолчанию; перед выпуском проверить конфликты со встроенными сочетаниями VS Code (ASM-07).

---

## 9. Нефункциональные требования

| ID | Требование | Проверка |
|---|---|---|
| NFR-01 | Первый анализ 1000 `.py`-файлов ≤ 10 с; extension host не блокируется > 100 мс подряд | замер на проекте среднего размера |
| NFR-02 | Старт из кэша: дерево видно ≤ 1 с после активации | замер |
| NFR-03 | Сохранение файла → `diagram/update` в webview ≤ 300 мс (проект ≤ 1000 файлов) | замер, лог с таймингами |
| NFR-04 | Открытие уровня модуля с 50 классами (включая раскладку) ≤ 500 мс | замер в webview (`performance.now`) |
| NFR-05 | Память extension host ≤ 200 МБ на 1000 файлов | Process Explorer VS Code |
| NFR-06 | Если на уровне > 150 узлов — показать 150 и плашку «Показаны 150 из N» с кнопкой «Показать все» | ручная |
| NFR-07 | Безопасность: CSP (FR-E6); санитизация markdown (DOMPurify); валидация сообщений (PROTO-02); `execFile` без shell, аргументы массивом; запись только внутрь workspace | ревью + тест на XSS в заметке |
| NFR-08 | Кодогенерация не изменяет строки вне вставок (round-trip тест §11.3) | автотест |
| NFR-09 | Надёжность: ошибка в одном файле не прерывает анализ остальных | автотест |
| NFR-10 | Доступность: все кнопки webview имеют `aria-label` и `title`; навигация Tab по шапке и инспектору; фокус виден (`--vscode-focusBorder`) | ручная |
| NFR-11 | Все пользовательские строки локализованы (en, ru) | скрипт проверки ключей в CI |

---

## 10. План реализации

Каждая задача: **ID**, что сделать, зависимости, результат. Этап закрыт, когда выполнены все задачи и его **критерий готовности (DoD)**.

```mermaid
flowchart LR
    P0["Этап 0<br/>Каркас"] --> P1["Этап 1<br/>Анализ (IR)"]
    P0 --> P3["Этап 3<br/>Panel"]
    P1 --> P2["Этап 2<br/>Tree view"]
    P1 --> P3
    P2 --> P4["Этап 4<br/>Живая диаграмма"]
    P3 --> P4
    P3 --> P5["Этап 5<br/>Экспорт"]
    P4 --> P6["Этап 6<br/>Редактирование"]
    P3 --> P7["Этап 7<br/>Заметки"]
    P4 --> P8["Этап 8<br/>Git"]
    P5 & P6 & P7 & P8 --> P9["Этап 9<br/>Выпуск"]
```

### Этап 0. Каркас

| ID | Задача | deps | Результат |
|---|---|---|---|
| T-0.1 | Шаблон расширения (TypeScript, esbuild), структура §4.3, `tsconfig` strict | — | репозиторий |
| T-0.2 | ESLint + правило импортов ARCH-01 | T-0.1 | `npm run lint` |
| T-0.3 | Два бандла esbuild (extension cjs/node, webview esm/browser), `npm run watch` | T-0.1 | `dist/` |
| T-0.4 | Типы `src/shared/*` ровно по §5.1–5.6 | T-0.1 | компилируется |
| T-0.5 | Panel «Hello»: `openMap` → webview → `ready` → `init` → отображение; CSP FR-E6; nonce | T-0.3, T-0.4 | цепочка сообщений работает |
| T-0.6 | Два контейнера Activity Bar, три пустые секции, `viewsWelcome`, иконки `currentColor` | T-0.1 | видно в VS Code |
| T-0.7 | Локализация: `package.nls*.json`, `l10n/`, обёртка `t()`; скрипт проверки ключей | T-0.1 | NFR-11 в CI |
| T-0.8 | `capabilities` (C-05), `extensionKind` (C-01) | T-0.1 | — |
| T-0.9 | Vitest + один тест; `@vscode/test-cli` + один тест | T-0.1 | `npm test` |
| T-0.10 | CI: lint → unit → integration (xvfb) → `vsce package`, артефакт `.vsix` | T-0.2, T-0.9 | зелёный CI |
| T-0.11 | Мок `test/fixtures/mock/requests-sessions.model.json` (валидный `DiagramModel` уровня `module`) и `requests.package.model.json` (уровень `package`) | T-0.4 | для этапа 3 |
| T-0.12 | `OutputChannel` и обработчик ошибок FR-E9 | T-0.1 | — |

**DoD:** F5 открывает Extension Development Host с иконками и Panel «Hello»; CI зелёный; `.vsix` ставится на чистый VS Code.

### Этап 1. Анализ кода (FR-A1, FR-A2 частично, FR-B5.1–5.2)

| ID | Задача | deps | Результат |
|---|---|---|---|
| T-1.1 | Загрузка `web-tree-sitter` + Python grammar; тест загрузки на собранном `.vsix` | T-0.10 | парсинг работает в пакете |
| T-1.2 | `parser.ts`: FR-A1.1 (элементы, параметры, поля, property, вложенность, обход `if/try/with`) | T-1.1 | `FileIR` |
| T-1.3 | FQN и source roots, исключения, тесты (FR-A1.2, FR-A1.3) | T-1.2 | — |
| T-1.4 | `describe.ts`: docstring → комментарии (FR-A1.6) | T-1.2 | — |
| T-1.5 | `types.ts`: выведение типов (FR-A1.7) | T-1.2 | — |
| T-1.6 | `status.ts`: FR-B5.1; агрегаты FR-B5.2 | T-1.2 | — |
| T-1.7 | `hash.ts`: FR-A1.9 | T-1.2 | — |
| T-1.8 | `resolver.ts`: FR-A1.4 (таблицы имён, относительные, реэкспорт, `*`, связи) | T-1.3 | `IRRelation[]` |
| T-1.9 | `ProjectIndex` (§5.4), `elementAt`, события, сериализация | T-1.8 | — |
| T-1.10 | Ошибки синтаксиса FR-A1.8 | T-1.9 | — |
| T-1.11 | Extension: сканирование, `withProgress`, пачки, save/watcher/debounce, настройки (FR-A1.10) | T-1.9 | IR обновляется |
| T-1.12 | Кэш `ir-cache.json` | T-1.11 | быстрый старт |
| T-1.13 | `WorkspaceStorage`, `RepoStorage` (чтение манифеста, схемы, STOR-01…06) | T-0.4 | — |
| T-1.14 | Команда `showIR` (JSON IR в новой вкладке) | T-1.11 | отладка |
| T-1.15 | Фикстуры §11.2 + снапшот-тесты | T-1.2…T-1.10 | тесты |

**DoD:** приёмка FR-A1 и FR-A2; все фикстуры зелёные; IR `requests` ≤ 2 с.

### Этап 2. Tree view (FR-B1.1, FR-B1.4 QuickPick, FR-B3 «к коду»)

| ID | Задача | deps |
|---|---|---|
| T-2.1 | `ModulesTreeProvider`: иерархия, порядок, иконки, прогресс, `contextValue`, ленивость | T-1.9 |
| T-2.2 | Точечное обновление по `IRChange` | T-2.1 |
| T-2.3 | `toggleTests`, `TreeView.message` | T-2.1 |
| T-2.4 | `SearchIndex` (MiniSearch) + `findElement` (QuickPick) | T-1.9 |
| T-2.5 | `goToCode` | T-1.9 |
| T-2.6 | `DiagramsTreeProvider` (список из манифеста, пока без создания) | T-1.13 |
| T-2.7 | Интеграционные тесты дерева и перехода | T-2.1, T-2.5 |

**DoD:** приёмка FR-B1.1 (кроме мультивыбора), шаги 1–3 демо (§13.3).

### Этап 3. Panel (FR-B1.2, FR-B1.3 без семантического зума, FR-B1.4, FR-B2, FR-B5.3, FR-C4)

| ID | Задача | deps |
|---|---|---|
| T-3.1 | Каркас App: Header, Breadcrumbs, SearchBox, Canvas, Inspector, ресайз, сворачивание (§7.2), темы | T-0.5 |
| T-3.2 | Узлы §7.3 (на мок-данных T-0.11) | T-3.1 |
| T-3.3 | Рёбра и маркеры §7.4; рендер по маршрутам ELK | T-3.2 |
| T-3.4 | ELK в Worker (+ Blob-фолбэк), параметры FR-B1.5, детерминированность | T-3.2 |
| T-3.5 | MiniMap, LevelSlider (масштаб + отметки уровней), Legend | T-3.4 |
| T-3.6 | Core: `UmlClassDiagramType.buildModel` для `package`/`module`/`class`, кэш LRU | T-1.9 |
| T-3.7 | `PanelController`: `navigate`, `select`, `openInEditor`, `search`, `details` | T-3.6, T-2.4 |
| T-3.8 | Матрица взаимодействий FR-B1.3 (режим просмотра), контекстное меню §7.5 | T-3.7 |
| T-3.9 | История (назад/вперёд), восстановление камеры | T-3.7 |
| T-3.10 | Inspector FR-B2 (без заметок и git) | T-3.7 |
| T-3.11 | Отображение статусов FR-B5.3 (холст + дерево) | T-3.2 |
| T-3.12 | Реестр `DiagramType`, выбор типа в шапке (FR-C4) | T-3.6 |
| T-3.13 | Состояния §7.6 | T-3.1 |

**DoD:** приёмка FR-B1.2, FR-B1.3 (кроме семантического зума), FR-B1.4, FR-B2; шаги 4–7 демо; проверка в 4 темах.

### Этап 4. Живая диаграмма (FR-B1.5, FR-B4, FR-B3, семантический зум, FR-E5)

| ID | Задача | deps |
|---|---|---|
| T-4.1 | `diagram/update` по `IRChange` с проверкой затронутости scope | T-3.7 |
| T-4.2 | Сохранение/загрузка позиций, `onNodeDragStop` | T-3.4 |
| T-4.3 | Размещение новых узлов, пересечения, анимация удаления, «Перестроить раскладку» | T-4.2 |
| T-4.4 | Семантический зум (пороги, только wheel/pinch, блокировка 600 мс, настройка) | T-3.5 |
| T-4.5 | `revealInDiagram` + клавиша + `editor/context` | T-3.7 |
| T-4.6 | Удаление текущего scope → переход к предку (FR-B4) | T-4.1 |
| T-4.7 | `WebviewPanelSerializer`, `setState` | T-3.9 |
| T-4.8 | Мультивыбор в дереве → scope `selection` | T-3.6 |

**DoD:** приёмка FR-B1.5, FR-B3, FR-B4; 10 правок подряд без смещения узлов.

### Этап 5. Экспорт (FR-D1)

| ID | Задача | deps |
|---|---|---|
| T-5.1 | `MermaidExporter` (classDiagram + flowchart), экранирование, тесты | T-3.6 |
| T-5.2 | Команда `exportMermaid` (буфер/файл) | T-5.1 |
| T-5.3 | SVG-генератор в webview (светлая палитра, обрезка текста, маркеры) | T-3.3 |
| T-5.4 | PNG через canvas ×2 | T-5.3 |
| T-5.5 | `export/render` ↔ `export/file`, `showSaveDialog` | T-5.3 |
| T-5.6 | Тест: Mermaid-вывод рендерится `mmdc` в CI | T-5.1 |

**DoD:** приёмка FR-D1.

### Этап 6. Редактирование и кодогенерация (FR-C1, FR-C2, FR-C3, FR-C6)

| ID | Задача | deps |
|---|---|---|
| T-6.1 | `DraftManager`: add/remove/undo/redo/discard, сохранение, правила для элементов черновика | T-1.9 |
| T-6.2 | `validate.ts` (FR-C1.3) + тесты | T-1.9 |
| T-6.3 | `overlay` + учёт в `buildModel` | T-6.1, T-3.6 |
| T-6.4 | `codegen.ts`: FR-C2.1–C2.4 + golden-тесты + round-trip тесты | T-1.2 |
| T-6.5 | `EditApplier`: FR-C2.5 (Refactor Preview, сохранение, reconcile) | T-6.4 |
| T-6.6 | Откат FR-C2.6 | T-6.5 |
| T-6.7 | Переименование через `prepareRename`/`executeDocumentRenameProvider` | T-6.5 |
| T-6.8 | Конфликты FR-C3 | T-6.1 |
| T-6.9 | UI: Toolbar, формы, инлайн-ввод имени, соединение для наследования, Delete, F2, undo/redo, стили черновика | T-6.3 |
| T-6.10 | Вид «Изменения» FR-C1.6 (группы, badge, действия) | T-6.1 |
| T-6.11 | DraftBar FR-C1.7 | T-6.1 |
| T-6.12 | Пользовательские диаграммы FR-C6 (создание, добавление, `missing`, переименование, удаление) | T-1.13, T-3.6 |

**DoD:** приёмка FR-C1, FR-C2, FR-C3, FR-C6; шаг 9 демо; все golden/round-trip тесты зелёные.

### Этап 7. Заметки (FR-D2)

| ID | Задача | deps |
|---|---|---|
| T-7.1 | Хранилище заметок, схема, watcher | T-1.13 |
| T-7.2 | Редактор в инспекторе, markdown + DOMPurify, тест XSS | T-3.10 |
| T-7.3 | `hasNote`, подсказки, поиск по заметкам | T-7.1, T-2.4 |
| T-7.4 | Осиротевшие заметки: узел в дереве, rebind, delete | T-7.1, T-2.1 |

**DoD:** приёмка FR-D2.

### Этап 8. Git (FR-B6)

| ID | Задача | deps |
|---|---|---|
| T-8.1 | `GitAdapter`: API `vscode.git`, `gitAvailable`, log, refs | T-0.1 |
| T-8.2 | IR по ревизии (`ls-tree`, `cat-file --batch`), кэш по SHA | T-8.1, T-1.9 |
| T-8.3 | `irDiff` + тесты | T-1.9 |
| T-8.4 | Статусы относительно HEAD на холсте, в дереве, в инспекторе | T-8.2, T-8.3 |
| T-8.5 | Команда сравнения, `CompareController`, режим `compare` в webview (два холста, общая раскладка, синхронные камеры, сводка) | T-8.3, T-4.3 |
| T-8.6 | Открытие `vscode.diff` для файла | T-8.5 |

**DoD:** приёмка FR-B6.

### Этап 9. Выпуск

| ID | Задача |
|---|---|
| T-9.1 | Полный демо-сценарий (§13.3) на Windows и Linux/macOS |
| T-9.2 | Замеры NFR-01…NFR-05 на трёх проектах; исправления |
| T-9.3 | Полные переводы en/ru, проверка NFR-11 |
| T-9.4 | README (возможности, скриншоты/GIF, настройки, ограничения), CHANGELOG, версия `0.1.0` |
| T-9.5 | Проверка доступности NFR-10 |
| T-9.6 | `.vsix` из CI; проверка установки на чистом VS Code |

---

## 11. Тестирование

### 11.1. Обязательные наборы

| Набор | Инструмент | Покрывает |
|---|---|---|
| `unit/python-parser` | Vitest, снапшоты `*.ir.json` | FR-A1 |
| `unit/resolver` | Vitest | FR-A1.4 |
| `unit/status` | Vitest | FR-B5.1–5.2 |
| `unit/build-model` | Vitest, снапшоты `*.model.json` | FR-B1.2 |
| `unit/search` | Vitest | FR-B1.4 |
| `unit/draft` | Vitest | FR-C1.2–C1.5, FR-C3 |
| `unit/validate` | Vitest | FR-C1.3 |
| `unit/codegen` | Vitest, golden-файлы | FR-C2.1–C2.4 |
| `unit/roundtrip` | Vitest | NFR-08 |
| `unit/mermaid` | Vitest + `mmdc` в CI | FR-D1.1 |
| `unit/ir-diff` | Vitest | FR-B6.3 |
| `unit/storage` | Vitest (на временной папке через интерфейс fs) | STOR-01…06 |
| `integration/*` | `@vscode/test-cli` на `test/fixtures/sample-project` | активация, дерево, `goToCode`, `revealInDiagram`, применение черновика меняет файл, `.diagrams` не создаётся без надобности |

### 11.2. Фикстуры парсера (`test/fixtures/python/<case>/`)

Каждая — один или несколько `.py` + эталон `expected.ir.json`:

`simple-class`, `inheritance-chain`, `multiple-inheritance`, `abc-abstract`, `protocol`, `metaclass-abcmeta`, `dataclass`, `property-setter`, `static-class-methods`, `async-methods`, `overload`, `stubs-all-kinds` (пустое тело с docstring, `pass`, `...`, `raise NotImplementedError`, `raise NotImplementedError("x")`), `not-stubs` (`return NotImplemented`, `pass` внутри `if`), `fields-class-level`, `fields-instance`, `field-type-from-init-param`, `field-type-literals`, `association-multiplicity` (`Optional`, `| None`, `list`, `dict`), `nested-classes`, `imports-absolute`, `imports-relative`, `imports-alias`, `import-star-all`, `import-star-no-all`, `type-checking-imports`, `try-except-import`, `reexport-init` (как в requests), `src-layout`, `flat-layout`, `namespace-package`, `syntax-error-in-body`, `syntax-error-in-header`, `empty-file`, `comments-only`, `tabs-indent`, `two-space-indent`, `crlf`, `unicode-docstrings`, `duplicate-names`, `description-from-comments`, `tests-excluded`.

### 11.3. Кодогенерация

- **Golden:** `test/fixtures/codegen/<case>/{before.py, ops.json, after.py}`. Случаи: каждая операция × (обычный класс, класс только с `pass`, класс только с docstring, `if __name__ == "__main__":` в конце, файл без перевода строки в конце, табы, 2 пробела, `CRLF`, декораторы, `metaclass=` в заголовке, конфликт имени импорта).
- **Round-trip:** для каждого golden-случая: `parseFile(after)` содержит добавленные элементы со статусом `stub` (для add-операций) **и** у всех прочих элементов `signatureHash`/`bodyHash` равны значениям из `parseFile(before)`.
- **Синтаксис:** в CI каждый `after.py` проверяется `python3 -m py_compile`.

### 11.4. Ручная проверка (перед закрытием этапов 3, 4, 6, 8, 9)

Чек-лист: демо-сценарий §13.3; темы Dark+/Light+/HC; узкое окно (< 700 px); проект без git; проект с синтаксической ошибкой; проект > 1000 файлов.

---

## 12. Допущения и открытые вопросы

### 12.1. Принятые допущения (реализовывать так)

| ID | Допущение |
|---|---|
| ASM-01 | Источник истины по объёму — `pm.md`; git, заметки, PNG/SVG входят в MVP |
| ASM-02 | «Модуль» = `.py`-файл; «пакет» = папка; уровень «проект» = корневой пакет (или корень source root) |
| ASM-03 | Один черновик на проект |
| ASM-04 | Один workspace folder; при нескольких — выбор QuickPick (A2-02) |
| ASM-05 | Тесты скрыты по умолчанию (FR-A1.3), переключатель в дереве |
| ASM-06 | Тело заглушки по умолчанию: `# TODO: Not implemented` + `pass` (в Python тело не может состоять только из комментария) |
| ASM-07 | Клавиши по умолчанию `ctrl+alt+m` (код → диаграмма), `ctrl+alt+p` (поиск элемента) |
| ASM-08 | Цвет заглушки — оранжевый, настройка `stubColor` позволяет красный |
| ASM-09 | Линия внизу холста на макете — `LevelSlider` (уровень + масштаб) |
| ASM-10 | Левая часть интерфейса — нативные Tree views VS Code (два контейнера Activity Bar), а не колонка внутри webview |
| ASM-11 | Макет — ориентир по внешнему виду; при расхождении с текстом требований приоритет у текста |
| ASM-12 | Клик по члену класса выделяет его (инспектор), код открывается двойным кликом |
| ASM-13 | Desktop-only (NG-06) — допускается `child_process` для git |

### 12.2. Открытые вопросы (НЕ реализовывать до решения)

| ID | Вопрос |
|---|---|
| OQ-01 | Сводка по тестированию в инспекторе: что именно показывать (тесты, ссылающиеся на элемент; результаты запуска; покрытие)? В ПР1 метрики покрытия вне границ продукта |
| OQ-02 | Публикация: `publisher`, Marketplace / Open VSX |
| OQ-03 | Финальная иконка для контейнера «Изменения диаграмм» |

---

## 13. Трассировка

### 13.1. Требования `pm.md` → FR

| pm.md | FR | Этап |
|---|---|---|
| A1 Построение и обновление IR | FR-A1 | 1 |
| A2 Хранение данных | FR-A2, §5.6 | 1, 6, 7 |
| A3 Несколько языков | NG-01 (задел: `LanguageAdapter`) | — |
| B1 Навигация | FR-B1.1–B1.5 | 2, 3, 4 |
| B2 Просмотр описания | FR-B2 | 3 |
| B3 Переход диаграмма ↔ код | FR-B3 | 2, 4 |
| B4 Автообновление | FR-B4 | 4 |
| B5 Статус реализации | FR-B5 | 1, 3 |
| B6 Git | FR-B6 | 8 |
| C1 Редактирование | FR-C1 | 6 |
| C2 Подтверждение и генерация | FR-C2 | 6 |
| C3 Расхождение | FR-C3 | 6 |
| C4 Типы диаграмм | FR-C4 (только контракт) | 3 |
| C5 Импорт Mermaid | NG-03 | — |
| D1 Экспорт | FR-D1 | 5 |
| D2 Заметки | FR-D2 | 7 |

### 13.2. Истории ПР3 → FR

| US | FR | | US | FR |
|---|---|---|---|---|
| US-01 | FR-B1.1 | | US-09 | FR-A1.10, FR-B4 |
| US-02 | FR-B1.2, FR-B1.3 | | US-10 | FR-B5 |
| US-03 | FR-B1.3 | | US-11 | FR-B5.2 |
| US-04 | FR-B1.2 (`class`), FR-B2 | | US-12 | FR-B5, FR-C2, FR-C6 |
| US-05 | FR-B1.4 | | US-13 | FR-D1.1 |
| US-06 | FR-A1.4, FR-B1.2 (`package`) | | US-14 | FR-D1.2–D1.3 |
| US-07 | FR-A1.4, FR-B1.2 (`module`) | | US-15 | NG-03 |
| US-08 | NG-15 | | | |

### 13.3. Демо-сценарий приёмки MVP (на `psf/requests`)

1. Установить `.vsix`; в Activity Bar две иконки ProjectMapper.
2. Открыть папку `requests`; виден прогресс анализа.
3. «Модули»: `requests → sessions.py → Session → методы` со статусами; тесты скрыты.
4. «Открыть карту»: уровень проекта, карточки модулей с чипами классов и стрелками импортов.
5. Клик по `sessions.py` → уровень модуля: `Session` → `SessionRedirectMixin` (наследование); крошки `requests → sessions.py`.
6. Клик по `Session` → уровень класса; инспектор: «Session · sessions.py · класс», docstring.
7. Поиск `HTTPAdapter` → переход; «Назад» → возврат с той же камерой.
8. Двойной клик по методу → код; в коде «Показать на диаграмме» (`Ctrl+Alt+M`) → диаграмма на этом методе.
9. Режим редактирования: добавить `Session.retry_later(delay: float) -> None` → пунктир, бейдж «1» на иконке «Изменения» → «Применить» → Refactor Preview → в коде заглушка `# TODO: Not implemented` + `pass`; статус метода — заглушка (оранжевый).
10. Изменить код руками и сохранить → диаграмма обновилась, блоки не сдвинулись.
11. Экспорт Mermaid → вставить в README → рисуется на GitHub; экспорт SVG и PNG.
12. Заметка к `Session` → файл в `.diagrams/notes/`.
13. Git: бейдж `M` на `Session`; «Сравнить ревизии» двух тегов → две диаграммы рядом с подсветкой.
