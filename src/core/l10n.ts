// Localization seam for core (FR-E7). Core cannot import `vscode`, so user-visible strings produced
// in core (validation messages, draft labels, conflict messages, subtitles) go through a Localizer
// injected by the extension. Message keys are English source strings, as with `vscode.l10n.t`.
import { PLURAL_EN, type PluralName } from '../shared/protocol';

export interface Localizer {
  /** Localize `message` and substitute `{0}`, `{1}`, … with `args`. */
  t(message: string, ...args: Array<string | number>): string;
  /** Localized "N <noun>" with the correct plural form. */
  plural(n: number, name: PluralName): string;
}

/** Substitutes `{0}`, `{1}`, … placeholders. Unknown placeholders are left untouched. */
export function formatMessage(message: string, args: ReadonlyArray<string | number>): string {
  return message.replace(/\{(\d+)\}/g, (m, i: string) => {
    const v = args[Number(i)];
    return v === undefined ? m : String(v);
  });
}

/**
 * Builds a Localizer over an l10n bundle (key → translation). Plural keys: `plural.<name>.<category>`
 * where category comes from `Intl.PluralRules(locale)`.
 */
export function createLocalizer(bundle: Readonly<Record<string, string>> | undefined, locale: string): Localizer {
  let rules: Intl.PluralRules;
  try {
    rules = new Intl.PluralRules(locale);
  } catch {
    rules = new Intl.PluralRules('en');
  }
  return {
    t: (message, ...args) => formatMessage(bundle?.[message] ?? message, args),
    plural: (n, name) => {
      const category = rules.select(n);
      const translated = bundle?.[`plural.${name}.${category}`] ?? bundle?.[`plural.${name}.other`];
      const en = PLURAL_EN[name];
      const fallback = n === 1 ? en.one : en.other;
      return formatMessage(translated ?? fallback, [n]);
    },
  };
}

/** English localizer (no bundle): used by tests and as a default. */
export const englishLocalizer: Localizer = createLocalizer(undefined, 'en');
