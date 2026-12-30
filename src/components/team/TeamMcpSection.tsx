import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { IconRefresh, IconTrash } from '@tabler/icons-react';
import type { OAuthGrantSummary } from '@common';
import { api } from '../../lib/api';
import { formatDisplayDate } from '../../lib/date';
import { Button, CopyableField, Modal } from '../common';

type TeamMcpSectionProps = {
  teamId: string;
  isManager: boolean;
};

export function TeamMcpSection({ teamId, isManager }: TeamMcpSectionProps) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    action: () => Promise<void>;
  } | null>(null);

  const queryKey = ['teams', teamId, 'mcp'];
  const mcpQuery = useQuery({
    queryKey,
    queryFn: () => api.mcp.getTeamSettings(),
  });

  const data = mcpQuery.data;
  const queryError = mcpQuery.error instanceof Error
    ? mcpQuery.error.message
    : mcpQuery.isError
      ? 'Failed to load MCP settings'
      : null;
  const displayedError = error ?? queryError;

  // Non-managers only see the MCP section when it is enabled for the team.
  if (!isManager && (!data || !data.supported || !data.enabled)) {
    return null;
  }

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey });
  };

  const handleUpdate = async (patch: { enabled?: boolean; allowWrites?: boolean; rotateUrl?: boolean }) => {
    setError(null);
    setIsUpdating(true);
    try {
      await api.mcp.updateTeamSettings(patch);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update MCP settings');
    } finally {
      setIsUpdating(false);
    }
  };

  const handleRevoke = async (grant: OAuthGrantSummary) => {
    setError(null);
    try {
      await api.mcp.revokeGrant(grant.id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke client');
    }
  };

  const handleRevokeAll = async () => {
    setError(null);
    try {
      await api.mcp.revokeAllGrants();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke all clients');
    }
  };

  return (
    <section className="team-panel__section">
      <div className="team-panel__subscription-head">
        <div className="team-panel__section-head">
          <h4 className="team-panel__section-title">MCP Server</h4>
          <p className="team-panel__section-desc">
            {mcpQuery.isPending
              ? 'Loading MCP settings…'
              : data && !data.supported
                ? 'Upgrade to Plus, Pro, or Business to enable the team MCP server.'
                : data?.enabled
                  ? 'External AI clients can connect with OAuth using a signed-in team account.'
                  : 'Enable the MCP server to let team members connect external AI clients.'}
          </p>
        </div>
        {isManager && data?.supported && (
          <div className="team-panel__header-actions">
            <Button
              variant={data.enabled ? 'secondary' : 'primary'}
              disabled={isUpdating}
              isLoading={isUpdating}
              onClick={() => void handleUpdate({ enabled: !data.enabled })}
            >
              {data.enabled ? 'Disable' : 'Enable MCP'}
            </Button>
          </div>
        )}
      </div>

      {displayedError && <p className="team-panel__error" role="alert">{displayedError}</p>}

      {data?.supported && data.enabled && (
        <>
          {data.url && (
            <CopyableField label="Endpoint URL" value={data.url} />
          )}

          {isManager && (
            <div className="team-panel__header-actions">
              <Button
                variant="secondary"
                disabled={isUpdating}
                onClick={() => void handleUpdate({ allowWrites: !data.allowWrites })}
              >
                {data.allowWrites ? 'Allow writes: On' : 'Allow writes: Off'}
              </Button>
              <Button
                variant="secondary"
                disabled={isUpdating}
                onClick={() => setConfirmAction({
                  title: 'Rotate MCP URL?',
                  message: 'Rotating the URL invalidates the old endpoint and revokes all active client connections.',
                  action: () => handleUpdate({ rotateUrl: true }),
                })}
              >
                <IconRefresh size={16} />
                Rotate URL
              </Button>
              {data.grants.length > 0 && (
                <Button
                  variant="danger"
                  disabled={isUpdating}
                  onClick={() => setConfirmAction({
                    title: 'Revoke all MCP clients?',
                    message: `Revoke all ${data.grants.length} active client connection${data.grants.length === 1 ? '' : 's'} for this team?`,
                    action: handleRevokeAll,
                  })}
                >
                  <IconTrash size={16} />
                  Revoke all
                </Button>
              )}
            </div>
          )}

          {data.grants.length > 0 ? (
            <ul className="team-panel__list team-panel__list--plain">
              {data.grants.map((grant) => (
                <li key={grant.id} className="team-panel__member-row">
                  <div className="team-panel__member-info">
                    <span className="team-panel__member-name">{grant.clientName}</span>
                    <span className="team-panel__invite-meta">
                      {grant.username} · Connected {formatDisplayDate(grant.createdAt)}
                      {grant.lastUsedAt ? ` · Last used ${formatDisplayDate(grant.lastUsedAt)}` : ''}
                    </span>
                    <div className="team-panel__audit-details">
                      {grant.scopes.map((scope) => (
                        <span key={scope} className="team-panel__audit-tag">{scope}</span>
                      ))}
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    onClick={() => setConfirmAction({
                      title: 'Revoke client access?',
                      message: `Disconnect ${grant.clientName} for ${grant.username}?`,
                      action: () => handleRevoke(grant),
                    })}
                  >
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="team-panel__section-desc">
              No active MCP client connections yet.
            </p>
          )}
        </>
      )}

      <Modal
        isOpen={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => {
          const run = confirmAction?.action;
          setConfirmAction(null);
          if (run) void run();
        }}
        title={confirmAction?.title}
        confirmText="Continue"
        cancelText="Cancel"
        isDangerous
      >
        <p>{confirmAction?.message}</p>
      </Modal>
    </section>
  );
}
