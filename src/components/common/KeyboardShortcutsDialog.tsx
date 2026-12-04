import { Fragment, useId, useMemo, useState } from 'react';
import type { AssistantSendShortcut } from '@common';
import { Modal } from './Modal';
import {
  filterKeyboardShortcuts,
  getKeyboardShortcuts,
  type KeyboardShortcut,
} from './keyboardShortcuts';
import './KeyboardShortcutsDialog.css';

type Props = {
  isOpen: boolean;
  onClose: () => void;
  sendShortcut: AssistantSendShortcut;
};

export const KeyboardShortcutsDialog = ({ isOpen, onClose, sendShortcut }: Props) => {
  if (!isOpen) return null;
  return <KeyboardShortcutsDialogContent onClose={onClose} sendShortcut={sendShortcut} />;
};

const KeyboardShortcutsDialogContent = ({
  onClose,
  sendShortcut,
}: Omit<Props, 'isOpen'>) => {
  const searchId = useId();
  const [query, setQuery] = useState('');
  const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform);
  const shortcuts = useMemo(() => getKeyboardShortcuts(isMac, sendShortcut), [isMac, sendShortcut]);
  const filteredShortcuts = useMemo(
    () => filterKeyboardShortcuts(shortcuts, query),
    [shortcuts, query],
  );
  const groups = useMemo(() => {
    const grouped = new Map<string, KeyboardShortcut[]>();
    for (const shortcut of filteredShortcuts) {
      const entries = grouped.get(shortcut.category) ?? [];
      entries.push(shortcut);
      grouped.set(shortcut.category, entries);
    }
    return [...grouped.entries()];
  }, [filteredShortcuts]);

  return (
    <Modal isOpen onClose={onClose} title="Keyboard shortcuts" size="md" showCancel={false}>
      <div className="keyboard-shortcuts">
        <label className="keyboard-shortcuts__label" htmlFor={searchId}>Search shortcuts</label>
        <input
          id={searchId}
          className="keyboard-shortcuts__search"
          type="search"
          autoComplete="off"
          placeholder="Search by action or key…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <p className="keyboard-shortcuts__hint">
          Press <kbd>?</kbd> outside text fields to open this guide.
        </p>
        {groups.length > 0 ? (
          <div className="keyboard-shortcuts__groups" aria-live="polite">
            {groups.map(([category, entries]) => (
              <section className="keyboard-shortcuts__group" key={category} aria-label={category}>
                <h3>{category}</h3>
                <ul>
                  {entries.map((shortcut) => (
                    <li className="keyboard-shortcuts__row" key={shortcut.id}>
                      <span className="keyboard-shortcuts__copy">
                        <span className="keyboard-shortcuts__name">{shortcut.label}</span>
                        <span className="keyboard-shortcuts__description">{shortcut.description}</span>
                      </span>
                      <span className="keyboard-shortcuts__keys" aria-label={shortcut.keys.join(shortcut.sequence ? ' then ' : ' plus ')}>
                        {shortcut.keys.map((key, index) => (
                          <Fragment key={`${shortcut.id}-${key}-${index}`}>
                            {index > 0 && (
                              <span className="keyboard-shortcuts__separator">
                                {shortcut.sequence ? 'then' : '+'}
                              </span>
                            )}
                            <kbd>{key}</kbd>
                          </Fragment>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <p className="keyboard-shortcuts__empty" role="status">
            No shortcuts match “{query}”.
          </p>
        )}
      </div>
    </Modal>
  );
};
