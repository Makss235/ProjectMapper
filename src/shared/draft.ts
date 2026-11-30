// §5.3 — Draft (uncommitted diagram changes). One draft per project (ASM-03).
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
