import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconArrowLeft, IconList } from '@tabler/icons-react';
import { Markdown, POLICIES_VERSIONS_URL } from '@common';
import { MarkdownRenderer } from '../../lib/markdown';
import './Policies.css';

interface MarkdownHeading {
  id: string;
  level: number;
  text: string;
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[`*_~[\]()]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function inlineText(inlines: { kind: string; value?: string; children?: unknown[] }[]): string {
  return inlines
    .map((inline) => {
      if (inline.kind === 'text' || inline.kind === 'code') return inline.value ?? '';
      return Array.isArray(inline.children) ? inlineText(inline.children as typeof inlines) : '';
    })
    .join('');
}

function extractMarkdownHeadings(markdown: Markdown, levels: number[] = [2, 3]): MarkdownHeading[] {
  const counts = new Map<string, number>();
  const headings: MarkdownHeading[] = [];

  for (const block of markdown.blocks()) {
    if (block.kind !== 'line') continue;
    const fullText = inlineText(block.inlines as { kind: string; value?: string; children?: unknown[] }[]);
    const match = /^(#{1,6})\s*(.*)$/.exec(fullText.trimStart());
    const level = match?.[1]?.length;
    if (!level || !levels.includes(level)) continue;
    const text = (match?.[2] ?? '').trim();
    if (!text) continue;
    const base = slugifyHeading(text) || 'section';
    const count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    headings.push({ id: count === 0 ? base : `${base}-${count}`, level, text });
  }

  return headings;
}

interface PolicyContent {
  content: string;
  updated_date_formatted: string;
}

interface PolicyPageProps {
  title: string;
  policyKey: 'tos' | 'privacy' | 'refund';
}

const POLICY_LINKS = [
  { key: 'tos', label: 'Terms of Service', to: '/policies/terms' },
  { key: 'privacy', label: 'Privacy Policy', to: '/policies/privacy' },
  { key: 'refund', label: 'Refund & Shipping', to: '/policies/refunds' },
] as const;

export const PolicyPage = ({ title, policyKey }: PolicyPageProps) => {
  const [policy, setPolicy] = useState<PolicyContent | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string>('');

  const markdown = useMemo(() => new Markdown(policy?.content ?? '', true), [policy]);
  const headings = useMemo(() => extractMarkdownHeadings(markdown, [2, 3]), [markdown]);
  const currentActiveId = headings.some((h) => h.id === activeId) ? activeId : (headings[0]?.id ?? '');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await fetch(POLICIES_VERSIONS_URL);
        const data = await res.json();
        setPolicy(data.policies[policyKey]);
      } catch (err) {
        console.error(`Failed to load ${policyKey} policy:`, err);
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [policyKey]);

  useEffect(() => {
    if (headings.length === 0) return;

    const elements = headings
      .map((heading) => document.getElementById(heading.id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible?.target.id) setActiveId(visible.target.id);
      },
      { rootMargin: '-96px 0px -70% 0px', threshold: [0, 1] },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [headings]);

  return (
    <div className="policies-page policy-viewer-page">
      <div className="policy-viewer">
        <header className="policy-viewer__header">
          <Link to="/policies" className="policy-viewer__back">
            <IconArrowLeft aria-hidden="true" size={16} strokeWidth={1.5} />
            <span>Policies</span>
          </Link>
          <h1 className="policy-viewer__title">{title}</h1>
          {policy?.updated_date_formatted && (
            <div className="policy-viewer__meta">
              <span className="policy-viewer__meta-item">Last updated {policy.updated_date_formatted}</span>
            </div>
          )}
          <nav className="policy-viewer__links" aria-label="Policies">
            {POLICY_LINKS.map((link) => (
              <Link
                key={link.key}
                to={link.to}
                className={`policy-viewer__link sq-border${link.key === policyKey ? ' policy-viewer__link--active' : ''}`}
                aria-current={link.key === policyKey ? 'page' : undefined}
              >
                {link.label}
              </Link>
            ))}
          </nav>
        </header>

        <div className="policy-viewer__layout">
          <aside className="policy-viewer__toc" aria-label="Table of contents">
            <div className="policy-viewer__toc-inner">
              <div className="policy-viewer__toc-title">
                <IconList aria-hidden="true" size={16} strokeWidth={1.5} />
                <span>On this page</span>
              </div>
              {headings.length > 0 ? (
                <ul className="policy-viewer__toc-list">
                  {headings.map((heading) => (
                    <li key={heading.id}>
                      <a
                        href={`#${heading.id}`}
                        className={`policy-viewer__toc-link policy-viewer__toc-link--l${heading.level}${currentActiveId === heading.id ? ' policy-viewer__toc-link--active' : ''}`}
                        onClick={(e) => {
                          e.preventDefault();
                          document.getElementById(heading.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          setActiveId(heading.id);
                        }}
                      >
                        {heading.text}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="policy-viewer__toc-empty">No sections</p>
              )}
            </div>
          </aside>

          <main className="policy-viewer__content">
            {loading ? (
              <div className="policy-viewer__loading" aria-live="polite">
                <div className="policy-viewer__skeleton policy-viewer__skeleton--title" />
                <div className="policy-viewer__skeleton" />
                <div className="policy-viewer__skeleton" />
                <div className="policy-viewer__skeleton policy-viewer__skeleton--short" />
              </div>
            ) : (
              <article className="policies-content policy-viewer__article">
                <MarkdownRenderer
                  markdown={markdown}
                  features={['bold', 'italic', 'strike', 'code', 'codeBlock', 'lists', 'headings']}
                />
              </article>
            )}
          </main>
        </div>

        <footer className="policies-footer">
          <Link to="/policies/terms">Terms</Link>
          <span aria-hidden="true">·</span>
          <Link to="/policies/privacy">Privacy</Link>
          <span aria-hidden="true">·</span>
          <span>&copy; {new Date().getFullYear()} Ayphr</span>
        </footer>
      </div>
    </div>
  );
};
