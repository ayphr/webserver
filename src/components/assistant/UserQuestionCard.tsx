import { useEffect, useRef, useState } from 'react';
import { IconArrowRight, IconCheck } from '@tabler/icons-react';
import type { AssistantUserQuestion } from '@common';
import './UserQuestionCard.css';

export interface UserQuestionCardProps {
  question: AssistantUserQuestion;
  onSubmit: (answers: Record<string, string>, customAnswer?: string) => void;
  disabled?: boolean;
}

export const UserQuestionCard = ({ question, onSubmit, disabled = false }: UserQuestionCardProps) => {
  const [stepIndex, setStepIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      question.steps.map((step) => [step.id, step.recommendedAnswer ?? step.suggestedAnswers[0] ?? '']),
    ),
  );
  const [customs, setCustoms] = useState<Record<string, string>>({});
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const card = cardRef.current;
      const target =
        card?.querySelector<HTMLElement>('.user-question-card__answer:not(:disabled)') ??
        card?.querySelector<HTMLElement>('.user-question-card__next:not(:disabled)');
      target?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const step = question.steps[stepIndex];
  if (!step) return null;
  const isLast = stepIndex === question.steps.length - 1;
  const custom = customs[step.id] ?? '';

  const submit = () => {
    const finalAnswers = { ...answers };
    for (const [id, value] of Object.entries(customs)) {
      if (value.trim()) finalAnswers[id] = value.trim();
    }
    onSubmit(finalAnswers, custom.trim() || undefined);
  };

  return (
    <div className="user-question-card" ref={cardRef}>
      <p className="sr-only" role="status" aria-live="polite">
        Iris needs your answer.
      </p>
      <div className="user-question-card__header">
        <div className="user-question-card__eyebrow">Iris question</div>
        <p className="user-question-card__prompt">{question.prompt}</p>
      </div>

      {question.steps.length > 1 && (
        <div className="user-question-card__progress" aria-label={`Step ${stepIndex + 1} of ${question.steps.length}`}>
          <span className="user-question-card__progress-text">
            Step {stepIndex + 1} of {question.steps.length}
          </span>
          <div className="user-question-card__progress-dots" aria-hidden="true">
            {question.steps.map((s, i) => (
              <span
                key={s.id}
                className={`user-question-card__progress-dot ${i === stepIndex ? 'user-question-card__progress-dot--active' : ''} ${i < stepIndex ? 'user-question-card__progress-dot--done' : ''}`}
              />
            ))}
          </div>
        </div>
      )}

      <div className="user-question-card__body">
        <p className="user-question-card__step">{step.prompt}</p>
        <div className="user-question-card__answers" role="group" aria-label={`Iris needs your answer: ${step.prompt}`}>
          {step.suggestedAnswers.map((answer) => {
            const selected = !custom && answers[step.id] === answer;
            const recommended = step.recommendedAnswer === answer;
            return (
              <button
                key={answer}
                type="button"
                className={`user-question-card__answer ${selected ? 'user-question-card__answer--selected' : ''}`}
                aria-pressed={selected}
                disabled={disabled}
                onClick={() => {
                  setAnswers((previous) => ({ ...previous, [step.id]: answer }));
                  setCustoms((previous) => ({ ...previous, [step.id]: '' }));
                }}
              >
                <span className="user-question-card__answer-text">{answer}</span>
                {recommended && <span className="user-question-card__recommended">Recommended</span>}
              </button>
            );
          })}
        </div>

        {question.customAnswerAllowed && (
          <label className="user-question-card__custom">
            <span className="user-question-card__custom-label">Custom answer</span>
            <input
              type="text"
              value={custom}
              maxLength={300}
              disabled={disabled}
              placeholder="Type your own answer"
              onChange={(event) =>
                setCustoms((previous) => ({ ...previous, [step.id]: event.target.value }))
              }
            />
          </label>
        )}
      </div>

      <div className="user-question-card__actions">
        {stepIndex > 0 ? (
          <button
            type="button"
            className="user-question-card__back"
            disabled={disabled}
            onClick={() => setStepIndex((index) => index - 1)}
          >
            Back
          </button>
        ) : <span />}
        <button
          type="button"
          className="user-question-card__next"
          disabled={disabled || (!custom && !answers[step.id])}
          onClick={() => {
            if (isLast) submit();
            else setStepIndex((index) => index + 1);
          }}
        >
          {isLast ? (
            <>
              <IconCheck size={14} strokeWidth={2} /> Send answer
            </>
          ) : (
            <>
              Next <IconArrowRight size={14} strokeWidth={2} />
            </>
          )}
        </button>
      </div>
    </div>
  );
};
