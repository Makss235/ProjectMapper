// §5.1 — Intermediate representation (IR) of a project. Language-independent.
// Contract: fields must not be changed without explicit approval (ТЗ §0.3 п.3).

export type FQN = string; // "requests.sessions.Session.request"
export type SourceLanguage = 'python' | 'c' | 'cpp';

/** FQN of the virtual project root (scope `package:` when there is no single root package). */
export const ROOT_FQN: FQN = '';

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
  nativeKind?: 'struct' | 'union' | 'enum';
  nativeQualifiers?: string;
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
  language: SourceLanguage | 'mixed';
  sourceRoots: string[];
  elements: Map<FQN, IRElement>;
  children: Map<FQN, FQN[]>;   // индекс детей, упорядочен по позиции в файле
  relations: IRRelation[];
  diagnostics: Diagnostic[];
}

export interface IRChange { version: number; added: FQN[]; removed: FQN[]; changed: FQN[] }
