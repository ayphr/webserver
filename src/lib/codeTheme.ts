import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

/**
 * Shared CodeMirror theme consuming CSS custom properties from
 * `src/styles/codeTheme.css`, matching Assistant code blocks.
 */
const ayphrEditorTheme = EditorView.theme(
  {
    '&': {
      color: 'var(--code-fg)',
      backgroundColor: 'var(--code-bg)',
      fontFamily: 'var(--code-font-family)',
      lineHeight: 'var(--code-line-height)',
    },
    '.cm-scroller': {
      fontFamily: 'var(--code-font-family)',
      lineHeight: 'var(--code-line-height)',
    },
    '.cm-content': {
      caretColor: 'var(--code-cursor)',
      fontFamily: 'var(--code-font-family)',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--code-cursor)',
    },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'var(--code-selection)',
    },
    '.cm-panels': {
      backgroundColor: 'var(--code-bg)',
      color: 'var(--code-fg)',
    },
    '.cm-panels.cm-panels-top': {
      borderBottom: '1px solid var(--code-border)',
    },
    '.cm-panels.cm-panels-bottom': {
      borderTop: '1px solid var(--code-border)',
    },
    '.cm-searchMatch': {
      backgroundColor: 'var(--surface-overlay-strong)',
      outline: '1px solid var(--border-emphasis)',
    },
    '.cm-searchMatch.cm-searchMatch-selected': {
      backgroundColor: 'var(--surface-overlay-heavy)',
    },
    '.cm-activeLine': {
      backgroundColor: 'var(--code-active-line)',
    },
    '.cm-selectionMatch': {
      backgroundColor: 'var(--surface-overlay-soft)',
    },
    '&.cm-focused .cm-matchingBracket, &.cm-focused .cm-nonmatchingBracket': {
      backgroundColor: 'var(--surface-overlay-muted)',
    },
    '.cm-gutters': {
      backgroundColor: 'var(--code-gutter-bg)',
      color: 'var(--code-gutter-fg)',
      borderRight: '1px solid var(--code-gutter-border)',
      fontFamily: 'var(--code-font-family)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'transparent',
      color: 'var(--text-secondary)',
    },
    '.cm-foldPlaceholder': {
      backgroundColor: 'transparent',
      border: 'none',
      color: 'var(--text-muted)',
    },
    '.cm-tooltip': {
      border: '1px solid var(--code-border)',
      backgroundColor: 'var(--code-tooltip-bg)',
      color: 'var(--code-fg)',
      fontFamily: 'var(--code-font-family)',
    },
    '.cm-tooltip .cm-tooltip-arrow:before': {
      borderTopColor: 'transparent',
      borderBottomColor: 'transparent',
    },
    '.cm-tooltip .cm-tooltip-arrow:after': {
      borderTopColor: 'var(--code-tooltip-bg)',
      borderBottomColor: 'var(--code-tooltip-bg)',
    },
    '.cm-tooltip-autocomplete': {
      '& > ul > li[aria-selected]': {
        backgroundColor: 'var(--surface-overlay-muted)',
        color: 'var(--code-fg)',
      },
    },
  },
  { dark: true },
);

const ayphrHighlightStyle = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--code-keyword)' },
  {
    tag: [t.name, t.deleted, t.character, t.propertyName, t.macroName],
    color: 'var(--code-property)',
  },
  {
    tag: [t.function(t.variableName), t.labelName],
    color: 'var(--code-function)',
  },
  {
    tag: [t.color, t.constant(t.name), t.standard(t.name)],
    color: 'var(--code-number)',
  },
  {
    tag: [t.definition(t.name), t.separator],
    color: 'var(--code-fg)',
  },
  {
    tag: [t.typeName, t.className, t.number, t.changed, t.annotation, t.modifier, t.self, t.namespace],
    color: 'var(--code-type)',
  },
  {
    tag: [t.operator, t.operatorKeyword, t.url, t.escape, t.regexp, t.link, t.special(t.string)],
    color: 'var(--code-operator)',
  },
  {
    tag: [t.meta, t.comment],
    color: 'var(--code-comment)',
    fontStyle: 'italic',
  },
  { tag: t.strong, fontWeight: 'var(--font-weight-md)' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.link, color: 'var(--code-function)', textDecoration: 'underline' },
  { tag: t.heading, fontWeight: 'var(--font-weight-md)', color: 'var(--code-property)' },
  {
    tag: [t.atom, t.bool, t.special(t.variableName)],
    color: 'var(--code-literal)',
  },
  {
    tag: [t.processingInstruction, t.string, t.inserted],
    color: 'var(--code-string)',
  },
  { tag: t.invalid, color: 'var(--code-invalid)' },
]);

export const ayphrCodeTheme: Extension = [
  ayphrEditorTheme,
  syntaxHighlighting(ayphrHighlightStyle),
];
