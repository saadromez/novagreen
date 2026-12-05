'use client';

import React from 'react';
import { Download, Printer, X } from 'lucide-react';

export interface ReceiptPreviewTarget {
  title: string;
  subtitle?: string;
  url: string;
  isPdf?: boolean;
}

export function ReceiptPreviewModal({
  target,
  onClose,
}: {
  target: ReceiptPreviewTarget | null;
  onClose: () => void;
}) {
  if (!target) return null;

  const isPdf = target.isPdf ?? /\.pdf(\?|$)/i.test(target.url);

  const handlePrintImage = () => {
    const win = window.open('', '_blank', 'width=900,height=720');
    if (!win) {
      window.print();
      return;
    }
    win.document.write(
      `<!doctype html><html><head><title>${target.title}</title><style>body{margin:24px;font-family:sans-serif;text-align:center}h2{color:#0D4A1F;margin-bottom:4px}p{color:#475569;font-size:12px;margin-bottom:16px}img{max-width:100%;max-height:85vh;border:1px solid #cbd5e1;border-radius:8px}</style></head><body><h2>${target.title}</h2>${target.subtitle ? `<p>${target.subtitle}</p>` : ''}<img src="${target.url}" onload="window.print()" /></body></html>`
    );
    win.document.close();
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-[#E2E8F0]">
        <div className="px-5 py-3.5 bg-[#0D4A1F] text-white flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold truncate">{target.title}</h3>
            {target.subtitle && <p className="text-[11px] text-[#C4E344] truncate">{target.subtitle}</p>}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!isPdf && (
              <button
                type="button"
                onClick={handlePrintImage}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#C4E344] text-[#0D4A1F] text-xs font-extrabold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Reprint
              </button>
            )}
            <a
              href={target.url}
              target="_blank"
              rel="noopener noreferrer"
              download
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" /> Open / Save
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-emerald-200 hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-[#F8FAFC] p-4 overflow-auto flex items-center justify-center min-h-[380px]">
          {isPdf ? (
            <iframe
              src={target.url}
              title={target.title}
              className="w-full h-[72vh] rounded-xl border border-[#E2E8F0] bg-white"
            />
          ) : (
            <img
              src={target.url}
              alt={target.title}
              className="max-w-full max-h-[72vh] rounded-xl border border-[#E2E8F0] shadow-md object-contain bg-white"
            />
          )}
        </div>
      </div>
    </div>
  );
}
