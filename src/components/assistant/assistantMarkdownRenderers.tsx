import {
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { IconCheck, IconCopy } from '@tabler/icons-react';
import { DateTimeChip } from '../common/DateTimeChip';
import { MarkdownToolSlotsContext } from './assistantMarkdownContext';
import { resolveZonedDate } from './assistantDateTime';
import { TOOL_SLOT_PATTERN } from './utils';

const getCodeText = (node: ReactNode): string => {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(getCodeText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return getCodeText(node.props.children);
  return '';
};

export const CodeBlock = ({ children, ...props }: HTMLAttributes<HTMLPreElement>) => {
  const [copied, setCopied] = useState(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    },
    [],
  );

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(getCodeText(children).replace(/\n$/, ''));
      setCopied(true);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      resetTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard access can be unavailable; leave the button in its default state.
    }
  };

  return (
    <div className="assistant-code-block">
      <pre {...props}>{children}</pre>
      <button
        type="button"
        className={`assistant-code-block__copy ${copied ? 'assistant-code-block__copy--copied' : ''}`}
        onClick={() => { void copyCode(); }}
        aria-label="Code copied"
      >
        <span className="assistant-code-block__copy-icons">
          <IconCopy size={14} strokeWidth={1.75} className="assistant-code-block__copy-icon" />
          <IconCheck size={14} strokeWidth={2} className="assistant-code-block__copied-icon" />
        </span>
      </button>
    </div>
  );
};

export const Anchor = (props: AnchorHTMLAttributes<HTMLAnchorElement> & { node?: unknown }) => {
  const { node, ...anchorProps } = props;
  void node;
  return <a {...anchorProps} target="_blank" rel="noopener noreferrer" />;
};

export const Paragraph = ({
  children,
  node,
  ...props
}: HTMLAttributes<HTMLParagraphElement> & { node?: unknown }) => {
  void node;
  const toolSlots = useContext(MarkdownToolSlotsContext);
  const match = TOOL_SLOT_PATTERN.exec(getCodeText(children).trim());
  const slot = match ? toolSlots?.[match[1] as string] : undefined;
  if (slot) return <>{slot.node}</>;
  return <p {...props}>{children}</p>;
};

export const Pre = ({ children, node, ...props }: HTMLAttributes<HTMLPreElement> & { node?: unknown }) => {
  void node;
  return <CodeBlock {...props}>{children}</CodeBlock>;
};

type DateTimeProps = {
  'data-date'?: string;
  'data-time'?: string;
  'data-tz'?: string;
  node?: unknown;
};

export const DateTimeBadge = ({ node, ...props }: DateTimeProps) => {
  void node;
  const date = props['data-date'];
  const time = props['data-time'];
  const tz = props['data-tz'] ?? 'UTC';
  if (!date && !time) return null;

  const hasDate = Boolean(date);
  const hasTime = Boolean(time);
  const instant = resolveZonedDate({
    ...(date ? { date } : {}),
    ...(time ? { time } : {}),
    tz,
  });

  if (!instant) {
    return <span className="dt-chip dt-chip--inline assistant-datetime">{[date, time, tz].filter(Boolean).join(' ')}</span>;
  }

  return (
    <DateTimeChip
      date={instant}
      hasDate={hasDate}
      hasTime={hasTime}
      sourceTimeZone={tz}
      iso={hasDate && hasTime ? instant.toISOString() : date ?? time}
      variant="inline"
      className="assistant-datetime"
    />
  );
};
