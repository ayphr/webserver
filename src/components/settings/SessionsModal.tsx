import { useState } from 'react';
import {
  IconDeviceDesktop,
  IconDeviceLaptop,
  IconDeviceMobile,
  IconDeviceTablet,
  IconDeviceTv,
  IconMapPin,
  IconAlertCircle,
  IconLogout2,
} from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SessionInfo } from '@common';
import { api } from '../../lib/api';
import { getRelativeTime } from '../../lib/date';
import { formatLocation } from '../../lib/region';
import { Button, ConfirmDialog, Modal, SkeletonRows } from '../common';
import '../common/ModalForm.css';

export interface SessionsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function DeviceIcon({ deviceType }: { deviceType?: SessionInfo['deviceType'] }) {
  switch (deviceType) {
    case 'phone':
      return <IconDeviceMobile size={20} strokeWidth={1.75} />;
    case 'tablet':
      return <IconDeviceTablet size={20} strokeWidth={1.75} />;
    case 'laptop':
      return <IconDeviceLaptop size={20} strokeWidth={1.75} />;
    case 'tv':
      return <IconDeviceTv size={20} strokeWidth={1.75} />;
    case 'desktop':
      return <IconDeviceDesktop size={20} strokeWidth={1.75} />;
    default:
      return <IconDeviceDesktop size={20} strokeWidth={1.75} />;
  }
}

function describeClient(session: SessionInfo): string {
  const parts = [session.browser, session.os].filter(Boolean);
  if (parts.length > 0) return parts.join(' on ');
  return session.userAgent ? 'Unknown browser' : 'Unknown device';
}

export const SessionsModal = ({ isOpen, onClose }: SessionsModalProps) => {
  const queryClient = useQueryClient();
  const sessionsQuery = useQuery({
    queryKey: ['sessions'],
    queryFn: () => api.sessions.list(),
    enabled: isOpen,
  });
  const sessions = sessionsQuery.data ?? [];
  const isLoading = !sessionsQuery.data && sessionsQuery.isPending;
  const [actionError, setActionError] = useState<string | null>(null);
  const error = actionError ?? (sessionsQuery.error instanceof Error ? sessionsQuery.error.message : sessionsQuery.error ? 'Failed to load sessions' : null);
  const [sessionToRevoke, setSessionToRevoke] = useState<SessionInfo | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [isLogoutOthersOpen, setIsLogoutOthersOpen] = useState(false);
  const [isSigningOutOthers, setIsSigningOutOthers] = useState(false);
  const otherSessionCount = sessions.filter((session) => !session.current).length;

  const handleRevoke = async () => {
    const session = sessionToRevoke;
    if (!session) return;

    setSessionToRevoke(null);
    setRevokingId(session.id);
    setActionError(null);

    try {
      await api.sessions.remove(session.id);
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to sign out session');
    } finally {
      setRevokingId(null);
    }
  };

  const handleLogoutOthers = async () => {
    setIsLogoutOthersOpen(false);
    setIsSigningOutOthers(true);
    setActionError(null);

    try {
      await api.auth.logoutOthers();
      window.location.reload();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to sign out other sessions');
    } finally {
      setIsSigningOutOthers(false);
    }
  };

  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose} title="Active sessions" size="md" showCancel={false}>
        {isLoading && <div aria-busy="true" aria-label="Loading sessions"><SkeletonRows count={3} height={56} /></div>}

        {!isLoading && error && (
          <div className="modal-form__error" role="alert">
            <IconAlertCircle aria-hidden="true" size={18} strokeWidth={1.75} />
            <span>{error}</span>
          </div>
        )}

        {!isLoading && !error && sessions.length === 0 && (
          <p className="modal-list__status">No active sessions found.</p>
        )}

        {!isLoading && otherSessionCount > 0 && (
          <div className="modal-list__bulk">
            <Button
              variant="secondary"
              onClick={() => setIsLogoutOthersOpen(true)}
              disabled={isSigningOutOthers || revokingId !== null}
              isLoading={isSigningOutOthers}
            >
              <IconLogout2 size={16} strokeWidth={1.75} />
              Sign out all other sessions
            </Button>
          </div>
        )}

        {!isLoading && !error && sessions.length > 0 && (
          <ul className="modal-list__items">
            {sessions.map((session) => (
              <li className="modal-list__item" key={session.id}>
                <span className="modal-list__icon">
                  <DeviceIcon deviceType={session.deviceType} />
                </span>

                <div className="modal-list__details">
                  <div className="modal-list__title-row">
                    <span className="modal-list__title">{describeClient(session)}</span>
                    {session.current && <span className="modal-list__badge">This device</span>}
                  </div>

                  <span className="modal-list__meta">
                    <IconMapPin size={14} strokeWidth={1.75} />
                    {formatLocation(session.location)}
                  </span>

                  <span className="modal-list__meta">
                    Last active {getRelativeTime(session.lastActive)}
                  </span>
                </div>

                {!session.current && (
                  <div className="modal-list__actions">
                    <Button
                      variant="secondary"
                      disabled={revokingId !== null}
                      isLoading={revokingId === session.id}
                      onClick={() => setSessionToRevoke(session)}
                    >
                      Sign out
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={sessionToRevoke !== null}
        title="Sign out device"
        confirmText="Sign out"
        cancelText="Cancel"
        isDangerous
        onConfirm={handleRevoke}
        onCancel={() => setSessionToRevoke(null)}
      >
        {sessionToRevoke && (
          <p>
            Sign out <strong>{describeClient(sessionToRevoke)}</strong> ({formatLocation(sessionToRevoke.location)})? That
            device will need to log in again.
          </p>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        isOpen={isLogoutOthersOpen}
        title="Sign out all other sessions"
        confirmText="Sign out others"
        cancelText="Cancel"
        isDangerous
        confirmDisabled={isSigningOutOthers}
        onConfirm={() => void handleLogoutOthers()}
        onCancel={() => setIsLogoutOthersOpen(false)}
      >
        <p>
          This will sign out {otherSessionCount} other session{otherSessionCount === 1 ? '' : 's'}. This device will stay
          signed in.
        </p>
      </ConfirmDialog>
    </>
  );
};
