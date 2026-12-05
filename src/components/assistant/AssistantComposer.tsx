import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { Link } from 'react-router-dom';
import {
  IconArrowUp,
  IconCommand,
  IconCornerDownLeft,
  IconFile,
  IconFileSpreadsheet,
  IconFileText,
  IconFileTypeCsv,
  IconFileTypePdf,
  IconKey,
  IconMicrophone,
  IconPhoto,
  IconPlayerStop,
  IconPlus,
  IconPresentation,
  IconX,
} from '@tabler/icons-react';
import {
  ASSISTANT_ATTACHMENT_ALLOWED_MIME_TYPES,
  type AssistantContextUsage,
  type AssistantMessageAttachment,
  type AssistantSendShortcut,
  type AssistantVariant,
} from '@common';

import { AssistantDropdown } from '../common';
import { ContextGauge } from './ContextGauge';
import { applyComposerPaste } from './composerPaste';
import { shouldAcceptSuggestionOnTab } from './suggestionInput';
import './AssistantComposer.css';

type SpeechRecognitionResultLike = {
  0: { transcript: string };
  isFinal: boolean;
};

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: Record<number, SpeechRecognitionResultLike> & { length: number };
};

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult?: (event: SpeechRecognitionEventLike) => void;
  onend?: () => void;
  onerror?: (event?: { error?: string }) => void;
  start(): void;
  stop(): void;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

const speechErrorMessage = (code?: string) => {
  if (code === 'not-allowed' || code === 'service-not-allowed') {
    return 'Microphone permission was denied. Speech input is unavailable.';
  }
  if (code === 'audio-capture' || code === 'no-speech') {
    return 'No microphone was available. You can type your message instead.';
  }
  return 'Speech input stopped unexpectedly. You can type your message instead.';
};

type SpeechWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

export interface AssistantComposerProps {
  placeholder?: string;
  suggestion?: string | null;
  value: string;
  onValueChange: (value: string) => void;
  variant: AssistantVariant;
  onVariantChange: (variant: AssistantVariant) => void;
  availableVariants: AssistantVariant[];
  isChat: boolean;
  isGenerating: boolean;
  sendShortcut: AssistantSendShortcut;
  isMac: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  dataShared: boolean;
  onSend: () => void;
  onQueue: () => void;
  contextUsage?: AssistantContextUsage;
  onCompact?: () => void;
  showContextGauge?: boolean;
  isCompacting?: boolean;
  contextGaugeDisabled?: boolean;
  compactDisabledReason?: string | null;
  attachments?: AssistantMessageAttachment[];
  onAddFiles?: (files: File[]) => void;
  onRemoveAttachment?: (id: string) => void;
  attachmentError?: string | null;
  onClearAttachmentError?: () => void;
  onAcceptSuggestion?: () => void;
}

const ATTACHMENT_ACCEPT = ASSISTANT_ATTACHMENT_ALLOWED_MIME_TYPES.join(',');

const attachmentIcon = (mimeType: string) => {
  if (mimeType.startsWith('image/')) return IconPhoto;
  if (mimeType === 'application/pdf') return IconFileTypePdf;
  if (mimeType === 'text/csv') return IconFileTypeCsv;
  if (mimeType.includes('spreadsheet') || mimeType.includes('excel')) return IconFileSpreadsheet;
  if (mimeType.includes('presentation') || mimeType.includes('powerpoint')) return IconPresentation;
  if (mimeType.startsWith('text/') || mimeType === 'application/json' || mimeType.includes('word')) {
    return IconFileText;
  }
  return IconFile;
};

const attachmentTypeLabel = (mimeType: string, name: string) => {
  const ext = name.includes('.') ? name.split('.').pop()?.toUpperCase() : undefined;
  if (ext) return ext;
  const normalized = mimeType.toLowerCase();
  if (normalized === 'application/pdf') return 'PDF';
  if (normalized === 'text/plain') return 'TXT';
  if (normalized.startsWith('image/')) return normalized.split('/')[1]?.toUpperCase() ?? 'IMAGE';
  if (normalized.startsWith('text/')) return normalized.split('/')[1]?.toUpperCase() ?? 'TEXT';
  if (normalized === 'application/octet-stream') return 'FILE';
  return 'FILE';
};

export const AssistantComposer = ({
  placeholder = 'Ask Iris',
  suggestion = null,
  value,
  onValueChange,
  variant,
  onVariantChange,
  availableVariants,
  isChat,
  isGenerating,
  sendShortcut,
  isMac,
  textareaRef,
  dataShared,
  onSend,
  onQueue,
  contextUsage,
  onCompact,
  showContextGauge = false,
  isCompacting = false,
  contextGaugeDisabled = false,
  compactDisabledReason = null,
  attachments = [],
  onAddFiles,
  onRemoveAttachment,
  attachmentError,
  onClearAttachmentError,
  onAcceptSuggestion,
}: AssistantComposerProps) => {
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const previousHeight = el.offsetHeight;
    el.style.transition = 'none';
    el.style.height = 'auto';
    const styles = window.getComputedStyle(el);
    const lineHeight = Number.parseFloat(styles.lineHeight) || 24;
    const paddingTop = Number.parseFloat(styles.paddingTop) || 0;
    const paddingBottom = Number.parseFloat(styles.paddingBottom) || 0;
    const maxHeight = lineHeight * 5 + paddingTop + paddingBottom;
    const nextHeight = Math.min(el.scrollHeight, maxHeight);
    el.style.height = `${previousHeight}px`;
    void el.offsetHeight;
    el.style.transition = 'height 0.2s ease';
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [value, textareaRef]);

  const [listening, setListening] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const showSuggestion = Boolean(!value.trim() && suggestion && !listening);
  const listeningRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseValueRef = useRef(value);
  const transcriptRef = useRef('');
  const lastDictatedValueRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const speechWindow = typeof window === 'undefined' ? null : (window as SpeechWindow);
  const supported = Boolean(
    speechWindow?.SpeechRecognition || speechWindow?.webkitSpeechRecognition,
  );

  const setListeningState = (next: boolean) => {
    listeningRef.current = next;
    setListening(next);
  };

  /** Drop any dictated text from the draft so it cannot leak into the next send. */
  const resetSpeechDraft = () => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    baseValueRef.current = '';
    transcriptRef.current = '';
    lastDictatedValueRef.current = null;
    setListeningState(false);
  };

  const startListening = () => {
    if (!supported) return;
    const SR = speechWindow?.SpeechRecognition ?? speechWindow?.webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || 'en-US';
    baseValueRef.current = value;
    transcriptRef.current = '';
    lastDictatedValueRef.current = null;
    setSpeechError(null);
    onClearAttachmentError?.();
    rec.onresult = (event) => {
      let final = transcriptRef.current;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const t = event.results[i][0].transcript;
        if (event.results[i].isFinal) final += `${t} `;
        else interim += t;
      }
      transcriptRef.current = final;
      const dictated = `${final}${interim}`.trim();
      const base = baseValueRef.current.trimEnd();
      const next = dictated ? (base ? `${base} ${dictated}` : dictated) : base;
      lastDictatedValueRef.current = next;
      handleValueChange(next);
    };
    rec.onend = () => {
      setListeningState(false);
    };
    rec.onerror = (event) => {
      setSpeechError(speechErrorMessage(event?.error));
      baseValueRef.current = '';
      transcriptRef.current = '';
      setListeningState(false);
    };
    recognitionRef.current = rec;
    try {
      rec.start();
      setListeningState(true);
    } catch {
      setSpeechError(speechErrorMessage());
      setListeningState(false);
    }
  };

  const stopListening = () => resetSpeechDraft();

  useEffect(() => {
    if (lastDictatedValueRef.current === value) {
      // This change came from recognition itself; keep its running transcript.
      lastDictatedValueRef.current = null;
      return;
    }
    // Any other edit (including clearing the draft) becomes the new base text.
    baseValueRef.current = value;
    transcriptRef.current = '';
    if (!value && listeningRef.current) resetSpeechDraft();
    // resetSpeechDraft is intentionally excluded: reacting to its identity would
    // restart the draft on every render while speech is active.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      listeningRef.current = false;
    };
  }, []);

  const handleSendClick = () => {
    resetSpeechDraft();
    onSend();
  };

  const handleValueChange = (next: string) => {
    if (speechError) setSpeechError(null);
    if (attachmentError) onClearAttachmentError?.();
    onValueChange(next);
  };

  const dismissError = () => {
    setSpeechError(null);
    onClearAttachmentError?.();
  };

  const handleQueueClick = () => {
    resetSpeechDraft();
    onQueue();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      shouldAcceptSuggestionOnTab(e.key, showSuggestion, e.nativeEvent.isComposing)
    ) {
      e.preventDefault();
      onAcceptSuggestion?.();
      return;
    }
    if (e.key === 'Escape' && listeningRef.current) {
      e.preventDefault();
      stopListening();
      return;
    }
    if (e.key !== 'Enter') return;
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      handleQueueClick();
      return;
    }
    const shouldSend = sendShortcut === 'enter' ? !e.shiftKey : e.shiftKey;
    if (!shouldSend) return;
    e.preventDefault();
    handleSendClick();
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    applyComposerPaste(e.clipboardData, onAddFiles, () => e.preventDefault());
  };

  const handlePickFiles = () => fileInputRef.current?.click();

  const handleFilesSelected = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length > 0) onAddFiles?.(files);
    event.target.value = '';
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragActive(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length > 0) onAddFiles?.(files);
  };

  const hasAttachments = attachments.length > 0;
  const hasUploading = attachments.some((attachment) => attachment.status === 'uploading');
  const canSend = isGenerating || (value.trim().length > 0 && !hasUploading);

  return (
    <>
      <div
        className={`assistant-input__box assistant-input__box--multiline${dragActive ? ' assistant-input__box--drag-active' : ''}`}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          type="file"
          className="assistant-input__file-input"
          accept={ATTACHMENT_ACCEPT}
          multiple
          tabIndex={-1}
          aria-hidden="true"
          onChange={handleFilesSelected}
        />
        {dragActive && (
          <div className="assistant-input__drop-overlay" aria-hidden="true">
            <span>Drop files here</span>
          </div>
        )}
        {hasAttachments && (
          <div className="assistant-input__attachments" aria-label="Attachments">
            {attachments.map((attachment) => {
              const Icon = attachmentIcon(attachment.mimeType);
              const uploading = attachment.status === 'uploading';
              return (
                <div
                  key={attachment.id}
                  className={`assistant-input__attachment${uploading ? ' assistant-input__attachment--uploading' : ''}${attachment.status === 'error' ? ' assistant-input__attachment--error' : ''}`}
                  title={attachment.error ?? attachment.name}
                >
                  <span className="assistant-input__attachment-icon" aria-hidden="true">
                    {uploading ? <span className="assistant-input__attachment-spinner" /> : <Icon size={16} strokeWidth={1.75} />}
                  </span>
                  <span className="assistant-input__attachment-meta">
                    <span className="assistant-input__attachment-name">{attachment.name}</span>
                    <span className="assistant-input__attachment-type">
                      {attachmentTypeLabel(attachment.mimeType, attachment.name)}
                    </span>
                  </span>
                  {attachment.status !== 'uploading' && (
                    <button
                      type="button"
                      className="assistant-input__attachment-remove"
                      aria-label={`Remove ${attachment.name}`}
                      onClick={() => onRemoveAttachment?.(attachment.id)}
                    >
                      <IconX size={12} strokeWidth={2} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <div className="assistant-input__textarea-wrap">
          {showSuggestion && (
            <div className="assistant-input__suggestion">
              <span
                className="assistant-input__suggestion-text"
                aria-hidden="true"
                onClick={onAcceptSuggestion}
              >
                {suggestion}
              </span>
              <button
                type="button"
                className="assistant-input__suggestion-tab"
                aria-label="Accept suggestion"
                title="Accept suggestion (Tab)"
                onClick={(event) => {
                  event.stopPropagation();
                  onAcceptSuggestion?.();
                }}
              >
                tab
              </button>
            </div>
          )}
          <textarea
            ref={textareaRef}
            className="assistant-input__textarea"
            placeholder={showSuggestion ? '' : placeholder}
            aria-label="Message Iris"
            value={value}
            onChange={(e) => handleValueChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            rows={1}
          />
        </div>
        <div className="assistant-input__footer">
          <div className="assistant-input__footer-left">
            <button
              type="button"
              className="assistant-input__attach"
              aria-label="Add attachments"
              title="Add attachments"
              onClick={handlePickFiles}
            >
              <IconPlus aria-hidden="true" size={16} strokeWidth={2} />
            </button>
            <AssistantDropdown
              value={variant}
              onChange={onVariantChange}
              availableVariants={availableVariants}
            />
          </div>
          <div className="assistant-input__footer-right">
            {isChat && isGenerating && value.trim() && (
              <button
                type="button"
                className="assistant-input__queue-hint"
                title={isMac ? 'Queue with ⌘ + Enter' : 'Queue with Ctrl + Enter'}
                aria-label={isMac ? 'Queue message with Command Enter' : 'Queue message with Control Enter'}
                onClick={handleQueueClick}
              >
                <span className="sr-only">
                  {isMac ? 'Queue with Command Enter' : 'Queue with Control Enter'}
                </span>
                {isMac ? (
                  <IconCommand aria-hidden="true" size={13} strokeWidth={1.75} />
                ) : (
                  <IconKey aria-hidden="true" size={13} strokeWidth={1.75} />
                )}
                <IconCornerDownLeft aria-hidden="true" size={13} strokeWidth={1.75} />
              </button>
            )}
            {showContextGauge && onCompact && (
              <ContextGauge
                usage={contextUsage}
                onCompact={onCompact}
                disabled={isCompacting || isGenerating || contextGaugeDisabled}
                compactDisabledReason={compactDisabledReason}
              />
            )}
            {(() => {
              const canDictate = supported && !hasUploading;

              if (isGenerating) {
                return (
                  <button
                    type="button"
                    className="assistant-input__send assistant-input__send--stop"
                    aria-label="Stop generating"
                    onClick={handleSendClick}
                  >
                    <IconPlayerStop aria-hidden="true" size={16} strokeWidth={2} />
                  </button>
                );
              }

              return (
                <>
                  <button
                    type="button"
                    className={`assistant-input__mic${listening ? ' assistant-input__mic--listening' : ''}`}
                    aria-label={listening ? 'Stop dictation' : 'Start dictation'}
                    title={
                      listening
                        ? 'Stop dictation'
                        : !supported
                          ? 'Speech input is not supported in this browser'
                          : 'Start dictation'
                    }
                    disabled={!listening && !canDictate}
                    onClick={listening ? stopListening : startListening}
                  >
                    {listening ? (
                      <IconPlayerStop aria-hidden="true" size={16} strokeWidth={2} />
                    ) : (
                      <IconMicrophone aria-hidden="true" size={16} strokeWidth={2} />
                    )}
                  </button>
                  <button
                    type="button"
                    className="assistant-input__send"
                    aria-label="Send message"
                    aria-keyshortcuts={sendShortcut === 'enter' ? 'Enter' : 'Shift+Enter'}
                    title={!canSend ? 'Type a message to send' : undefined}
                    disabled={!canSend}
                    onClick={handleSendClick}
                  >
                    <IconArrowUp aria-hidden="true" size={18} strokeWidth={2} />
                  </button>
                </>
              );
            })()}
          </div>
        </div>
      </div>
      {(attachmentError || speechError) && (
        <div className="assistant-input__error">
          <p
            className={`assistant-input__speech-error${attachmentError ? ' assistant-input__attachment-error' : ''}`}
            role="status"
            aria-live="polite"
          >
            {attachmentError ?? speechError}
          </p>
          <button
            type="button"
            className="assistant-input__error-dismiss"
            aria-label="Dismiss error"
            title="Dismiss error"
            onClick={dismissError}
          >
            <IconX aria-hidden="true" size={12} strokeWidth={2} />
          </button>
        </div>
      )}
      <p className="assistant-input__disclaimer">
        Iris is AI. By using it, you agree to our{' '}
        <Link to="/policies/terms">Terms</Link> &amp;{' '}
        <Link to="/policies/privacy">Privacy Policy</Link>.{' '}
        {dataShared
          ? 'Chats may be reviewed and used to improve our AI models and enforce the Terms.'
          : 'Chats may be reviewed to enforce the Terms.'}
      </p>
    </>
  );
};
