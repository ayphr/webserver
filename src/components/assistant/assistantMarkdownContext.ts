import { createContext, type ReactNode } from 'react';

export type MarkdownToolSlot = { node: ReactNode; offset: number };

export const MarkdownToolSlotsContext = createContext<Record<string, MarkdownToolSlot> | undefined>(
  undefined,
);
