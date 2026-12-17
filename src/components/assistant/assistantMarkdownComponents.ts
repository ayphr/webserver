import type { Components } from 'react-markdown';
import { Anchor, DateTimeBadge, Paragraph, Pre } from './assistantMarkdownRenderers';

// ReactMarkdown uses these values as React element types. Stable function
// identities keep the markdown tree mounted when the composer re-renders.
export const MARKDOWN_COMPONENTS: Components = {
  a: Anchor,
  p: Paragraph,
  pre: Pre,
  'ayphr-datetime': DateTimeBadge,
} as Components;
