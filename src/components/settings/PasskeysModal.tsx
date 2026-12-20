import { useState } from 'react';
import { IconAlertCircle, IconFingerprint } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MAX_PASSKEYS_PER_USER, PASSKEY_NAME_MAX_LENGTH, type PasskeySummary } from '@common';
import { api } from '../../lib/api';
import { browserSupportsPasskeys, registerPasskey } from '../../lib/passkeys';
import { getRelativeTime } from '../../lib/date';
import { Button, ConfirmDialog, Input, Modal, SkeletonRows } from '../common';
import '../common/ModalForm.css';

export interface PasskeysModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export interface PasskeyRowProps {
  passkey: PasskeySummary;
  disabled: boolean;
  onRename: (passkey: PasskeySummary) => void;
  onRemove: (passkey: PasskeySummary) => void;
}

export function PasskeyRow({ passkey, disabled, onRename, onRemove }: PasskeyRowProps) {
  return (
    <li className="modal-list__item">
      <span className="modal-list__icon">
        <IconFingerprint size={20} strokeWidth={1.75} />
      </span>
      <div className="modal-list__details">
        <div className="modal-list__title-row">
          <span className="modal-list__title">{passkey.name}</span>
          {passkey.backedUp && <span className="modal-list__badge">Synced</span>}
        </div>
        <span className="modal-list__meta">Added {getRelativeTime(passkey.createdAt)}</span>
        {passkey.lastUsedAt && (
          <span className="modal-list__meta">Last used {getRelativeTime(passkey.lastUsedAt)}</span>
        )}
      </div>
      <div className="modal-list__actions">
        <Button variant="secondary" disabled={disabled} onClick={() => onRename(passkey)}>Rename</Button>
        <Button variant="secondary" disabled={disabled} onClick={() => onRemove(passkey)}>Remove</Button>
      </div>
    </li>
  );
}

export function PasskeysModal({ isOpen, onClose }: PasskeysModalProps) {
  const queryClient = useQueryClient();
  const passkeysQuery = useQuery({
    queryKey: ['passkeys'],
    queryFn: () => api.auth.passkeys.list(),
    enabled: isOpen,
  });
  const passkeys = passkeysQuery.data ?? [];
  const isLoading = !passkeysQuery.data && passkeysQuery.isPending;
  const [actionError, setActionError] = useState<string | null>(null);
  const error = actionError ?? (passkeysQuery.error instanceof Error ? passkeysQuery.error.message : passkeysQuery.error ? 'Failed to load passkeys' : null);
  const [isAdding, setIsAdding] = useState(false);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addPassword, setAddPassword] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [passkeyToRename, setPasskeyToRename] = useState<PasskeySummary | null>(null);
  const [renameName, setRenameName] = useState('');
  const [isRenaming, setIsRenaming] = useState(false);
  const [passkeyToRemove, setPasskeyToRemove] = useState<PasskeySummary | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);
  const supported = (() => {
    try {
      return browserSupportsPasskeys();
    } catch {
      return false;
    }
  })();

  const atCap = passkeys.length >= MAX_PASSKEYS_PER_USER;
  const actionsDisabled = isAdding || isRenaming || isRemoving;

  const closeAddModal = () => {
    setIsAddOpen(false);
    setAddPassword('');
    setAddError(null);
  };

  const handleAdd = async () => {
    setIsAdding(true);
    setAddError(null);

    try {
      await registerPasskey(addPassword);
      setAddPassword('');
      setIsAddOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['passkeys'] });
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to add passkey');
      return false;
    } finally {
      setIsAdding(false);
    }
  };

  const handleRename = async () => {
    if (!passkeyToRename) return;

    setIsRenaming(true);
    setActionError(null);
    try {
      await api.auth.passkeys.rename(passkeyToRename.id, renameName.trim());
      await queryClient.invalidateQueries({ queryKey: ['passkeys'] });
      setPasskeyToRename(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to rename passkey');
      throw err;
    } finally {
      setIsRenaming(false);
    }
  };

  const handleRemove = async () => {
    const passkey = passkeyToRemove;
    if (!passkey) return;

    setPasskeyToRemove(null);
    setIsRemoving(true);
    setActionError(null);
    try {
      await api.auth.passkeys.remove(passkey.id);
      await queryClient.invalidateQueries({ queryKey: ['passkeys'] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to remove passkey');
    } finally {
      setIsRemoving(false);
    }
  };

  const openRenameModal = (passkey: PasskeySummary) => {
    setActionError(null);
    setPasskeyToRename(passkey);
    setRenameName(passkey.name);
  };

  const openRemoveDialog = (passkey: PasskeySummary) => {
    setActionError(null);
    setPasskeyToRemove(passkey);
  };

  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose} title="Passkeys" size="md" showCancel={false}>
        {isLoading && <div aria-busy="true" aria-label="Loading passkeys"><SkeletonRows count={3} height={56} /></div>}

        {!supported && (
          <p className="modal-form__notice" role="status">
            This browser cannot use passkeys. You can still manage passkeys created elsewhere.
          </p>
        )}

        {!isLoading && error && (
          <div className="modal-form__error" role="alert">
            <IconAlertCircle aria-hidden="true" size={18} strokeWidth={1.75} />
            <span>{error}</span>
          </div>
        )}

        <div className="modal-list__bulk modal-list__bulk--split">
          {passkeysQuery.data && (
            <span className="modal-list__count">{passkeys.length} of {MAX_PASSKEYS_PER_USER} passkeys</span>
          )}
          <Button
            variant="primary"
            disabled={actionsDisabled || isLoading || atCap || !supported || Boolean(error)}
            isLoading={isAdding}
            onClick={() => {
              setActionError(null);
              setAddError(null);
              setIsAddOpen(true);
            }}
          >
            Add passkey
          </Button>
        </div>

        {!isLoading && !error && passkeys.length === 0 && (
          <p className="modal-list__status">No passkeys yet. Add one to sign in without a password.</p>
        )}

        {!isLoading && passkeys.length > 0 && (
          <ul className="modal-list__items">
            {passkeys.map((passkey) => (
              <PasskeyRow
                key={passkey.id}
                passkey={passkey}
                disabled={actionsDisabled}
                onRename={openRenameModal}
                onRemove={openRemoveDialog}
              />
            ))}
          </ul>
        )}
      </Modal>

      <Modal
        isOpen={isAddOpen}
        onClose={closeAddModal}
        onConfirm={handleAdd}
        title="Confirm your password"
        confirmText="Continue"
        confirmDisabled={!addPassword || isAdding}
        size="sm"
      >
        <div className="modal-form__body">
          <Input
            label="Current password"
            type="password"
            revealable
            autoComplete="current-password"
            value={addPassword}
            onChange={(event) => {
              setAddPassword(event.target.value);
              setAddError(null);
            }}
          />
          <p className="modal-form__note">Your password is only used to authorize the new passkey.</p>
          {addError && <p className="modal-form__error" role="alert">{addError}</p>}
        </div>
      </Modal>

      <Modal
        isOpen={passkeyToRename !== null}
        onClose={() => setPasskeyToRename(null)}
        onConfirm={handleRename}
        title="Rename passkey"
        confirmText="Save"
        confirmDisabled={!renameName.trim() || isRenaming}
        size="sm"
      >
        <Input
          aria-label="Passkey name"
          value={renameName}
          maxLength={PASSKEY_NAME_MAX_LENGTH}
          onChange={(event) => setRenameName(event.target.value)}
        />
      </Modal>

      <ConfirmDialog
        isOpen={passkeyToRemove !== null}
        title="Remove passkey"
        confirmText="Remove"
        cancelText="Cancel"
        isDangerous
        confirmDisabled={isRemoving}
        onConfirm={() => void handleRemove()}
        onCancel={() => setPasskeyToRemove(null)}
      >
        <p>Remove this passkey? You will need another passkey or your password to sign in next time.</p>
      </ConfirmDialog>
    </>
  );
}
