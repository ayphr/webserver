import { memo } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { remarkAssistantDateTime } from './assistantDateTime';
import { MARKDOWN_COMPONENTS } from './assistantMarkdownComponents';
import { MarkdownToolSlotsContext, type MarkdownToolSlot } from './assistantMarkdownContext';
import { buildToolSlotMarkdown } from './utils';

export type AssistantToolSlot = MarkdownToolSlot;

export interface AssistantMarkdownProps {
  content: string;
  /** Tool cards are rendered as whole markdown blocks, never inside a fence. */
  toolSlots?: Record<string, AssistantToolSlot>;
}

const REMARK_PLUGINS = [remarkGfm, remarkAssistantDateTime];
const REHYPE_PLUGINS = [rehypeHighlight];

export const AssistantMarkdown = memo(({ content, toolSlots }: AssistantMarkdownProps) => {
  const slots = Object.entries(toolSlots ?? {}).map(([id, slot]) => ({ id, offset: slot.offset }));
  const markdown = buildToolSlotMarkdown(content, slots);

  return (
    <MarkdownToolSlotsContext.Provider value={toolSlots}>
      <div className="assistant-markdown">
        <ReactMarkdown
          skipHtml
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={REHYPE_PLUGINS}
          components={MARKDOWN_COMPONENTS}
        >
          {markdown}
        </ReactMarkdown>
      </div>
    </MarkdownToolSlotsContext.Provider>
  );
});
