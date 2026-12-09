export interface ReturnedDocFlag {
  docName: string;
  reason: string;
}

const START_TAG = '[RETURN_DOCS]';
const END_TAG = '[/RETURN_DOCS]';

export function buildReturnRemarksWithDocs(
  flaggedDocs: ReturnedDocFlag[],
  generalRemarks: string
): string {
  const cleanFlags = flaggedDocs
    .map((f) => ({ docName: f.docName.trim(), reason: f.reason.trim() || 'Please re-upload a clear / corrected copy' }))
    .filter((f) => Boolean(f.docName));
  const cleanGeneral = generalRemarks.trim();

  if (cleanFlags.length === 0) return cleanGeneral;

  const lines = cleanFlags.map((f) => `• ${f.docName} — ${f.reason}`);
  const block = `${START_TAG}\n${lines.join('\n')}\n${END_TAG}`;
  return cleanGeneral ? `${block}\n${cleanGeneral}` : block;
}

export function parseReturnRemarksWithDocs(rawRemarks?: string | null): {
  flaggedDocs: ReturnedDocFlag[];
  generalRemarks: string;
} {
  const raw = String(rawRemarks || '').trim();
  if (!raw) return { flaggedDocs: [], generalRemarks: '' };

  const startIdx = raw.indexOf(START_TAG);
  const endIdx = raw.indexOf(END_TAG);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return { flaggedDocs: [], generalRemarks: raw };
  }

  const inner = raw.slice(startIdx + START_TAG.length, endIdx).trim();
  const after = raw.slice(endIdx + END_TAG.length).trim();
  const before = raw.slice(0, startIdx).trim();

  const flaggedDocs: ReturnedDocFlag[] = inner
    .split(/\r?\n/)
    .map((line) => line.replace(/^[•\-*]\s*/, '').trim())
    .filter(Boolean)
    .map((line) => {
      const sepIdx = line.indexOf(' — ');
      if (sepIdx !== -1) {
        return {
          docName: line.slice(0, sepIdx).trim(),
          reason: line.slice(sepIdx + 3).trim(),
        };
      }
      const colonIdx = line.indexOf(':');
      if (colonIdx !== -1) {
        return {
          docName: line.slice(0, colonIdx).trim(),
          reason: line.slice(colonIdx + 1).trim(),
        };
      }
      return { docName: line, reason: 'Please re-upload corrected document' };
    });

  const generalRemarks = [before, after].filter(Boolean).join('\n').trim();
  return { flaggedDocs, generalRemarks };
}
