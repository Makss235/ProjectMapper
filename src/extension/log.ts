// FR-E9: OutputChannel "ProjectMapper" with info/warn/error levels. Unhandled errors go to the
// channel; the user gets a short message without a stack trace and a "Show Log" button.
import * as vscode from 'vscode';
import { t } from './l10n';

let channel: vscode.LogOutputChannel | undefined;

export function initLog(context: vscode.ExtensionContext): vscode.LogOutputChannel {
  if (!channel) {
    channel = vscode.window.createOutputChannel('ProjectMapper', { log: true });
    context.subscriptions.push(channel);
  }
  return channel;
}

function format(message: string, details: unknown[]): string {
  if (details.length === 0) return message;
  const rest = details.map((d) => {
    if (d instanceof Error) return d.stack ?? d.message;
    if (typeof d === 'string') return d;
    try {
      return JSON.stringify(d);
    } catch {
      return String(d);
    }
  });
  return `${message} ${rest.join(' ')}`;
}

export const log = {
  info(message: string, ...details: unknown[]): void {
    channel?.info(format(message, details));
  },
  warn(message: string, ...details: unknown[]): void {
    channel?.warn(format(message, details));
  },
  error(message: string, ...details: unknown[]): void {
    channel?.error(format(message, details));
  },
  show(): void {
    channel?.show(true);
  },
};

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return typeof err === 'string' ? err : String(err);
}

/** Logs the error with its stack and shows a short notification with a "Show Log" button. */
export async function reportError(err: unknown, userMessage?: string): Promise<void> {
  log.error(userMessage ?? 'Unhandled error', err);
  const showLog = t('Show Log');
  const text = userMessage ?? t('Project Mapper: {0}', errorMessage(err));
  const choice = await vscode.window.showErrorMessage(text, showLog);
  if (choice === showLog) log.show();
}

/** Wraps a command / event handler: any thrown error or rejected promise is reported (FR-E9). */
export function guard<A extends unknown[]>(name: string, fn: (...args: A) => unknown): (...args: A) => Promise<void> {
  return async (...args: A) => {
    try {
      await fn(...args);
    } catch (err) {
      log.error(`[${name}] failed`, err);
      await reportError(err);
    }
  };
}
