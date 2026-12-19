"use client";

import React, { useEffect, useRef, useState } from "react";
import { BouncingDots } from "@/components/BouncingDots";

interface PdfViewerProps {
  url: string;
}

export function PdfViewer({ url }: PdfViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfDocRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const loadingTaskRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const renderTaskRef = useRef<any>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPageNumber(1);

    async function loadPdf() {
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // ignore
          }
          renderTaskRef.current = null;
        }
        if (loadingTaskRef.current) {
          try {
            await loadingTaskRef.current.destroy();
          } catch {
            // ignore
          }
          loadingTaskRef.current = null;
        }
        pdfDocRef.current = null;

        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";

        const response = await fetch(url, { credentials: "include" });
        if (!response.ok) {
          throw new Error(`Unable to load PDF (status ${response.status}).`);
        }
        const buffer = await response.arrayBuffer();
        const loadingTask = pdfjs.getDocument({ data: buffer });
        loadingTaskRef.current = loadingTask;
        const pdf = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }
        pdfDocRef.current = pdf;
        setNumPages(pdf.numPages);
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to render PDF.");
          setLoading(false);
        }
      }
    }

    loadPdf();
    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        renderTaskRef.current = null;
      }
      if (loadingTaskRef.current) {
        try {
          loadingTaskRef.current.destroy();
        } catch {
          // ignore
        }
        loadingTaskRef.current = null;
      }
      pdfDocRef.current = null;
    };
  }, [url]);

  useEffect(() => {
    let cancelled = false;
    async function renderPage() {
      const pdf = pdfDocRef.current;
      const canvas = canvasRef.current;
      if (!pdf || !canvas || pageNumber < 1 || pageNumber > numPages) return;

      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        renderTaskRef.current = null;
      }

      const page = await pdf.getPage(pageNumber);
      if (cancelled) return;

      const viewport = page.getViewport({ scale });
      const dpr = window.devicePixelRatio || 1;
      const context = canvas.getContext("2d");
      if (!context) return;

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      const task = page.render({ canvasContext: context, viewport });
      renderTaskRef.current = task;
      try {
        await task.promise;
      } catch (err) {
        if ((err as { name?: string })?.name !== "RenderingCancelledException" && !cancelled) {
          setError(err instanceof Error ? err.message : "Failed to render PDF page.");
        }
      } finally {
        if (renderTaskRef.current === task) {
          renderTaskRef.current = null;
        }
      }
    }

    renderPage();
    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [numPages, pageNumber, scale]);

  if (loading) {
    return (
      <div className="p-8 text-center bg-[#F4F6F8] rounded-[8px] border border-[#E3E8EF]">
        <BouncingDots label="Loading PDF pages..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 text-sm text-[#B42318] bg-[#FDF0EF] rounded-[6px] border border-[#F0C4C0]">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-[#F7F8FA] border border-[#D9DEE5] rounded-[6px]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={pageNumber <= 1}
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            className="px-3 py-1 rounded-[6px] border border-[#D9DEE5] bg-[#FFFFFF] text-sm font-medium disabled:opacity-50 cursor-pointer"
          >
            Previous Page
          </button>
          <span className="text-sm text-[#1B2430]">
            Page {pageNumber} of {numPages}
          </span>
          <button
            type="button"
            disabled={pageNumber >= numPages}
            onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
            className="px-3 py-1 rounded-[6px] border border-[#D9DEE5] bg-[#FFFFFF] text-sm font-medium disabled:opacity-50 cursor-pointer"
          >
            Next Page
          </button>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="pdf-zoom" className="text-sm font-medium text-[#1B2430]">
            Zoom
          </label>
          <select
            id="pdf-zoom"
            value={String(scale)}
            onChange={(e) => setScale(Number(e.target.value))}
            className="px-2 py-1 border border-[#D9DEE5] rounded-[6px] bg-[#FFFFFF] text-sm"
          >
            <option value="0.8">80%</option>
            <option value="1.1">110%</option>
            <option value="1.4">140%</option>
            <option value="1.8">180%</option>
          </select>
        </div>
      </div>

      <div className="overflow-auto bg-[#ECEFF4] border border-[#D9DEE5] rounded-[6px] p-4 flex justify-center max-h-[75vh]">
        <canvas ref={canvasRef} className="bg-[#FFFFFF] border border-[#D9DEE5]" />
      </div>
    </div>
  );
}
