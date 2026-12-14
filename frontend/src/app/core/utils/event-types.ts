export const EVENT_TYPES = [
  { value: 'concert', label: 'Концерт' },
  { value: 'lecture', label: 'Лекция' },
  { value: 'theatre', label: 'Театр' },
  { value: 'festival', label: 'Фестиваль' },
  { value: 'other', label: 'Другое' }
] as const;

export type EventType = typeof EVENT_TYPES[number]['value'];