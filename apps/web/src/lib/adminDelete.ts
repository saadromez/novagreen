export type AdminDeleteEntityType = 'employee' | 'investor' | 'proposal' | 'plan' | 'project' | 'investor_document' | 'expense';

export async function executeAdminDelete(
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>,
  params: {
    entityType: AdminDeleteEntityType;
    id: string;
    label: string;
    warning?: string;
  }
): Promise<{ deleted: boolean; deletedLabel?: string; error?: string }> {
  const promptText = params.warning
    ? `Permanently delete ${params.label}?\n\n${params.warning}\n\nThis action cannot be undone.`
    : `Permanently delete ${params.label}? This action cannot be undone.`;

  if (typeof window !== 'undefined' && !window.confirm(promptText)) {
    return { deleted: false };
  }

  const res = await apiFetch('/api/admin/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entityType: params.entityType, id: params.id }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { deleted: false, error: data?.error || `Failed to delete ${params.entityType}` };
  }
  return { deleted: true, deletedLabel: data?.deletedLabel || params.label };
}
