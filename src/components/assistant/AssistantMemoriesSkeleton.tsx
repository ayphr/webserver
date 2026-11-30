import './AssistantMemoriesPanel.css';

const SKELETON_ROWS = [0, 1, 2, 3, 4];

export function AssistantMemoriesSkeleton() {
  return (
    <div className="assistant-memories" aria-busy="true">
      <div className="assistant-memories__inner">
        <div className="assistant-memories__header">
          <div className="assistant-memories__title-row">
            <h2 className="assistant-memories__title">Memories</h2>
          </div>
        </div>

        <div className="assistant-memories__body assistant-memories__body--centered">
          <span role="status" className="sr-only">Loading memories…</span>
          <ul className="assistant-memories__skeleton-list" aria-hidden="true">
            {SKELETON_ROWS.map((row) => (
              <li key={row} className="assistant-memories__skeleton-item">
                <div className="assistant-memories__skeleton-line" />
                <div className="assistant-memories__skeleton-line assistant-memories__skeleton-line--short" />
                <div className="assistant-memories__footer">
                  <div className="assistant-memories__skeleton-meta" />
                  <div className="assistant-memories__skeleton-action" />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
