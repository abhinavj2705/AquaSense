import { api } from '../../shared/api/index.ts';
import { Async, Card, EmptyState, PageHeader, Table } from '../../shared/components/ui.tsx';
import { useApi } from '../../shared/lib/useApi.ts';

export function Audit() {
  const audit = useApi(api.audit);
  return (
    <>
      <PageHeader title="Audit log" subtitle="Changes to accounts, roles and regions">
        <button onClick={audit.refresh}>Refresh</button>
      </PageHeader>
      <Async result={audit}>
        {({ data }) => (
          <Card>
            {data.length === 0 ? (
              <EmptyState title="Nothing recorded yet" hint="Approvals and rejections appear here." />
            ) : (
              <Table
                rows={data}
                columns={[
                  { header: 'When', cell: (e) => (e.createdAt ? new Date(e.createdAt).toLocaleString() : '—') },
                  { header: 'Who', cell: (e) => e.actorEmail },
                  { header: 'Action', cell: (e) => e.action },
                  { header: 'Account', cell: (e) => e.targetUid },
                  { header: 'New access', cell: (e) => (e.detail.to ? `${e.detail.to.status} ${e.detail.to.role ?? ''}` : '—') },
                ]}
              />
            )}
          </Card>
        )}
      </Async>
    </>
  );
}
