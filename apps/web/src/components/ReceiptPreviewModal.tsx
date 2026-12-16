'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Loader2,
  Printer,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useApp } from '@/components/AppProvider';
import {
  getCachedSignedDocUrl,
  resolveSignedDocUrl,
} from '@/lib/docPreviewCache';

export interface ReceiptPreviewTarget {
  title: string;
  subtitle?: string;
  url?: string;
  fallbackUrl?: string;
  fileName?: string;
  isPdf?: boolean;
  loading?: boolean;
  error?: string | null;
}

export function useReceiptPreview() {
  const { apiFetch } = useApp();
  const [previewTarget, setPreviewTarget] = useState<ReceiptPreviewTarget | null>(null);
  const requestSeqRef = useRef(0);

  const closePreview = useCallback(() => {
    requestSeqRef.current += 1;
    setPreviewTarget(null);
  }, []);

  const openPreview = useCallback(
    async (
      b2FileName: string,
      title = 'Document Preview',
      subtitle?: string,
      isPdfHint?: boolean
    ) => {
      if (!b2FileName) return;
      const seq = ++requestSeqRef.current;
      const isPdf = isPdfHint ?? /\.pdf(\?|$)/i.test(b2FileName);
      const cached = getCachedSignedDocUrl(b2FileName);

      if (cached) {
        setPreviewTarget({
          title,
          subtitle,
          fileName: b2FileName,
          url: cached.url,
          fallbackUrl: cached.fallbackUrl,
          isPdf,
          loading: false,
          error: null,
        });
        return;
      }

      // Open modal immediately so UI responds instantaneously on click
      setPreviewTarget({
        title,
        subtitle,
        fileName: b2FileName,
        isPdf,
        loading: true,
        error: null,
      });

      const res = await resolveSignedDocUrl(apiFetch, b2FileName);
      if (requestSeqRef.current !== seq) return;

      if (res.ok) {
        setPreviewTarget({
          title,
          subtitle,
          fileName: b2FileName,
          url: res.entry.url,
          fallbackUrl: res.entry.fallbackUrl,
          isPdf,
          loading: false,
          error: null,
        });
      } else {
        setPreviewTarget({
          title,
          subtitle,
          fileName: b2FileName,
          isPdf,
          loading: false,
          error: res.error,
        });
      }
    },
    [apiFetch]
  );

  return {
    previewTarget,
    setPreviewTarget,
    openPreview,
    closePreview,
  };
}

export function ReceiptPreviewModal({
  target,
  onClose,
}: {
  target: ReceiptPreviewTarget | null;
  onClose: () => void;
}) {
  const [activeUrl, setActiveUrl] = useState<string>('');
  const [usedFallback, setUsedFallback] = useState(false);
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setActiveUrl(target?.url || '');
    setUsedFallback(false);
    setImgError(false);
    setMediaLoaded(false);
    setZoom(1);
    setRotation(0);
  }, [target?.url, target?.fileName]);

  useEffect(() => {
    if (!activeUrl) return;
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setMediaLoaded(true);
    }
  }, [activeUrl]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose]);

  if (!target) return null;

  const isPdf = target.isPdf ?? /\.pdf(\?|$)/i.test(activeUrl || target.fileName || '');
  const isResolving = Boolean(target.loading) && !activeUrl;

  const handleImageError = () => {
    if (!usedFallback && target.fallbackUrl && target.fallbackUrl !== activeUrl) {
      setUsedFallback(true);
      setMediaLoaded(false);
      setActiveUrl(target.fallbackUrl);
      return;
    }
    setMediaLoaded(true);
    setImgError(true);
  };

  const handlePrintImage = () => {
    if (!activeUrl) return;
    const win = window.open('', '_blank', 'width=900,height=720');
    if (!win) {
      window.print();
      return;
    }
    win.document.write(
      `<!doctype html><html><head><title>${target.title}</title><style>body{margin:24px;font-family:sans-serif;text-align:center}h2{color:#0D4A1F;margin-bottom:4px}p{color:#475569;font-size:12px;margin-bottom:16px}img{max-width:100%;max-height:85vh;border:1px solid #cbd5e1;border-radius:8px}</style></head><body><h2>${target.title}</h2>${target.subtitle ? `<p>${target.subtitle}</p>` : ''}<img src="${activeUrl}" onload="window.print()" /></body></html>`
    );
    win.document.close();
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
    >
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-[#E2E8F0]">
        <div className="px-5 py-3 bg-[#0D4A1F] text-white flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold truncate">{target.title}</h3>
            {target.subtitle && <p className="text-[11px] text-[#C4E344] truncate">{target.subtitle}</p>}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {!isPdf && activeUrl && !imgError && (
              <>
                <div className="hidden sm:inline-flex items-center rounded-lg bg-white/10 px-1 py-0.5 gap-0.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                    title="Zoom Out"
                    className="p-1 text-emerald-100 hover:text-white cursor-pointer"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    title="Reset Zoom"
                    className="px-1.5 text-[11px] font-bold text-white cursor-pointer"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                    title="Zoom In"
                    className="p-1 text-emerald-100 hover:text-white cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRotation((r) => (r + 90) % 360)}
                    title="Rotate 90°"
                    className="p-1 text-emerald-100 hover:text-white cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handlePrintImage}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#C4E344] text-[#0D4A1F] text-xs font-extrabold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Reprint
                </button>
              </>
            )}
            {activeUrl && (
              <a
                href={activeUrl.startsWith('data:') ? activeUrl : activeUrl}
                target={activeUrl.startsWith('data:') ? undefined : '_blank'}
                rel={activeUrl.startsWith('data:') ? undefined : 'noopener noreferrer'}
                download={target.fileName?.split('/').pop() || true}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold"
              >
                <Download className="w-3.5 h-3.5" /> Open / Save
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-emerald-200 hover:text-white cursor-pointer"
              aria-label="Close Preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="relative flex-1 bg-[#F8FAFC] p-4 overflow-auto flex items-center justify-center min-h-[420px]">
          {target.error ? (
            <div className="text-center max-w-md space-y-3 p-6 rounded-2xl bg-white border border-rose-200">
              <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
              <div className="text-sm font-bold text-slate-900">Unable to load document</div>
              <p className="text-xs text-slate-500">{target.error}</p>
            </div>
          ) : isResolving ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16">
              <Loader2 className="w-8 h-8 text-[#0D4A1F] animate-spin" />
              <div className="text-xs font-semibold text-slate-500">Opening document...</div>
            </div>
          ) : isPdf && activeUrl ? (
            <div className="relative w-full h-[72vh]">
              {!mediaLoaded && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/90 rounded-xl border border-[#E2E8F0]">
                  <Loader2 className="w-7 h-7 text-[#0D4A1F] animate-spin" />
                  <span className="text-xs font-semibold text-slate-500">Rendering PDF...</span>
                </div>
              )}
              <iframe
                src={activeUrl}
                title={target.title}
                onLoad={() => setMediaLoaded(true)}
                className={`w-full h-full rounded-xl border border-[#E2E8F0] bg-white transition-opacity duration-200 ${
                  mediaLoaded ? 'opacity-100' : 'opacity-0'
                }`}
              />
            </div>
          ) : imgError ? (
            <div className="text-center max-w-md space-y-3 p-6 rounded-2xl bg-white border border-rose-200">
              <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
              <div className="text-sm font-bold text-slate-900">Document preview could not be rendered</div>
              <p className="text-xs text-slate-500">
                This file may be corrupt or stored in an unsupported format. Try opening it directly or use Re-do to upload a clean copy.
              </p>
              {activeUrl && (
                <a
                  href={target.fallbackUrl || activeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" /> Open Direct Link
                </a>
              )}
            </div>
          ) : activeUrl ? (
            <div className="relative flex items-center justify-center w-full min-h-[360px]">
              {!mediaLoaded && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-slate-100/70 rounded-xl animate-pulse">
                  <Loader2 className="w-7 h-7 text-[#0D4A1F] animate-spin" />
                  <span className="text-xs font-semibold text-slate-500">Loading image...</span>
                </div>
              )}
              <img
                ref={imgRef}
                src={activeUrl}
                alt={target.title}
                decoding="async"
                onLoad={() => setMediaLoaded(true)}
                onError={handleImageError}
                onDoubleClick={() => setZoom((z) => (z === 1 ? 1.75 : 1))}
                style={{
                  transform: `scale(${zoom}) rotate(${rotation}deg)`,
                  transformOrigin: 'center center',
                }}
                className={`${
                  activeUrl.startsWith('data:image/svg+xml') || /\.svg(\?|$)/i.test(target.fileName || '')
                    ? 'w-[540px] max-w-full min-h-[240px] p-4'
                    : 'max-w-full'
                } max-h-[72vh] rounded-xl border border-[#E2E8F0] shadow-md object-contain bg-white transition-all duration-200 cursor-zoom-in ${
                  mediaLoaded ? 'opacity-100' : 'opacity-0'
                }`}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
