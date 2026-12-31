import { Pagination, SkeletonRows } from '../../common';

export interface AuditEntry {
  id: string;
  createdAt: string;
  actorUsername: string;
  action: string;
  policyId: string;
  policyName?: string | null;
  verificationMethod?: string | null;
}

export interface AuditPageData {
  entries: AuditEntry[];
  page: number;
  totalPages: number;
  total: number;
}

export function AuditLogTab({
  isLoading,
  data,
  auditPage,
  onPageChange,
}: {
  isLoading: boolean;
  data: AuditPageData | undefined;
  auditPage: number;
  onPageChange: (nextPage: number) => void;
}) {
  return (
    <div className="ff-stack">
      {isLoading ? (
        <SkeletonRows count={5} height={44} />
      ) : !data || data.entries.length === 0 ? (
        <div className="ff-empty">No audit entries yet.</div>
      ) : (
        <>
          <div className="ff-table-wrap">
            <table className="ff-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Policy</th>
                  <th>Verification</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="ff-tabular">{new Date(entry.createdAt).toLocaleString()}</td>
                    <td>{entry.actorUsername}</td>
                    <td><span className="ff-badge">{entry.action}</span></td>
                    <td>{entry.policyName ?? entry.policyId}</td>
                    <td>{entry.verificationMethod ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="ff-audit-footer">
            <span className="ff-meta-mono">{data.total} entries</span>
            <Pagination page={auditPage} totalPages={data.totalPages} onPageChange={onPageChange} />
          </div>
        </>
      )}
    </div>
  );
}
