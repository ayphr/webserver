import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AssistantContextUsage } from '@common';
import { ContextGaugeDetails } from './ContextGauge';

const usage: AssistantContextUsage = {
  chatId: 'c1',
  variant: 'standard',
  modelId: 'gemini-4-hydrogen',
  modelLabel: 'Gemini',
  usedTokens: 11,
  budgetTokens: 983_040,
  contextWindowTokens: 1_048_576,
  maxOutputTokens: 65_536,
  ratio: 11 / 983_040,
  thresholdRatio: 0.8,
  messageCount: 2,
  includedMessageCount: 2,
  compactedMessageCount: 0,
  summaryTokens: 0,
  compacted: false,
};

describe('ContextGaugeDetails', () => {
  test('shows why compact is unavailable', () => {
    const html = renderToStaticMarkup(
      <ContextGaugeDetails usage={usage} onCompact={() => {}} compactDisabledReason="Nothing to compact yet" />,
    );

    expect(html).toContain('Nothing to compact yet');
  });

  test('disables compact when a reason is present', () => {
    const html = renderToStaticMarkup(
      <ContextGaugeDetails usage={usage} onCompact={() => {}} compactDisabledReason="Nothing to compact yet" />,
    );

    expect(html).toMatch(/<button[^>]*disabled[^>]*>Compact now<\/button>/);
  });
});
