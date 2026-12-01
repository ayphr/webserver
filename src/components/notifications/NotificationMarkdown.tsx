import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import './NotificationMarkdown.css';

type NotificationMarkdownProps = {
  content: string;
  className?: string;
};

const remarkPlugins = [remarkGfm];

export function NotificationMarkdown({ content, className }: NotificationMarkdownProps) {
  return (
    <div className={`notification-markdown${className ? ` ${className}` : ''}`}>
      <ReactMarkdown skipHtml remarkPlugins={remarkPlugins}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
