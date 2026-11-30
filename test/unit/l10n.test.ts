import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createLocalizer, englishLocalizer, formatMessage } from '../../src/core/l10n';

const ruBundle = JSON.parse(readFileSync(join(__dirname, '../../l10n/bundle.l10n.ru.json'), 'utf8')) as Record<string, string>;

describe('formatMessage', () => {
  it('substitutes numbered placeholders', () => {
    expect(formatMessage('{0} / {1} files', [3, 10])).toBe('3 / 10 files');
  });
  it('keeps unknown placeholders', () => {
    expect(formatMessage('{0} and {2}', ['a'])).toBe('a and {2}');
  });
});

describe('createLocalizer', () => {
  it('falls back to the English key without a bundle', () => {
    expect(englishLocalizer.t('Show Log')).toBe('Show Log');
    expect(englishLocalizer.plural(1, 'classes')).toBe('1 class');
    expect(englishLocalizer.plural(4, 'classes')).toBe('4 classes');
  });

  it('uses Russian plural categories (one / few / many)', () => {
    const ru = createLocalizer(ruBundle, 'ru');
    expect(ru.plural(1, 'classes')).toBe('1 класс');
    expect(ru.plural(2, 'classes')).toBe('2 класса');
    expect(ru.plural(4, 'classes')).toBe('4 класса');
    expect(ru.plural(5, 'classes')).toBe('5 классов');
    expect(ru.plural(11, 'classes')).toBe('11 классов');
    expect(ru.plural(21, 'classes')).toBe('21 класс');
    expect(ru.plural(3, 'changes')).toBe('3 изменения');
  });

  it('translates through the bundle', () => {
    const ru = createLocalizer(ruBundle, 'ru');
    expect(ru.t('Show Log')).toBe('Показать лог');
  });

  it('survives an invalid locale', () => {
    const l = createLocalizer(undefined, 'not a locale!!');
    expect(l.plural(2, 'files')).toBe('2 files');
  });
});
