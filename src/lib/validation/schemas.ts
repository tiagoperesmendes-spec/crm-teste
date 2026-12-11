const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

export function cleanString(value: unknown, maxLen: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) return undefined;
  return trimmed;
}

export function cleanOptionalString(value: unknown, maxLen: number): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.length > maxLen) return undefined;
  return trimmed;
}

export function isValidEnum<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

export function isValidIsoDate(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATE_RE.test(value.trim());
}

export function isValidTime(value: unknown): value is string {
  return typeof value === 'string' && TIME_RE.test(value.trim());
}

export const CONTACT_TYPES = ['chamada', 'email', 'whatsapp', 'reuniao'] as const;
export const CONTACT_STATUSES = ['respondeu', 'sem_resposta', 'enviado', 'agendado'] as const;
export const PROJECT_STATUSES = ['open', 'completed', 'archived'] as const;
export const TASK_PRIORITIES = ['urgente', 'alta', 'normal', 'baixa'] as const;
export const TASK_STATUSES = ['pending', 'in_progress', 'review', 'completed'] as const;
