// FR-E7 (webview side): strings arrive in `init.strings` (the l10n bundle of the current locale,
// empty for English). Keys are the English source strings, so a missing key falls back to itself.
import { PLURAL_EN, type PluralName } from '../shared/protocol';

let strings: Readonly<Record<string, string>> = {};
let currentLocale = 'en';
let rules = new Intl.PluralRules('en');

export function setStrings(next: Record<string, string>, locale: string): void {
  strings = next;
  currentLocale = locale;
  try {
    rules = new Intl.PluralRules(locale);
  } catch {
    rules = new Intl.PluralRules('en');
  }
}

export function getLocale(): string {
  return currentLocale;
}

function format(message: string, args: ReadonlyArray<string | number>): string {
  return message.replace(/\{(\d+)\}/g, (m, i: string) => {
    const v = args[Number(i)];
    return v === undefined ? m : String(v);
  });
}

/** Localized string for an English key; `{0}`, `{1}`… are replaced with `args`. */
export function t(key: string, ...args: Array<string | number>): string {
  return format(strings[key] ?? key, args);
}

/** "N <noun>" with the correct plural form (`Intl.PluralRules(locale)`). */
export function plural(n: number, name: PluralName): string {
  const category = rules.select(n);
  const translated = strings[`plural.${name}.${category}`] ?? strings[`plural.${name}.other`];
  const en = PLURAL_EN[name];
  return format(translated ?? (n === 1 ? en.one : en.other), [n]);
}
