"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Circle,
  Crop,
  Loader2,
  Pause,
  Pencil,
  Play,
  Redo2,
  RotateCcw,
  Scissors,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";

export type MediaAnnotatorTool = "arrow" | "rect" | "circle" | "pen" | "text" | "crop";

interface AnnotationShape {
  id: string;
  tool: "arrow" | "rect" | "circle" | "pen" | "text";
  color: string;
  strokeWidth: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  points?: Array<{ x: number; y: number }>;
  text?: string;
}

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MediaAnnotatorTarget {
  kind: "image" | "video";
  id: string;
  name: string;
  srcUrl: string;
  mimeType: string;
  blob?: Blob;
  uploadedWorkspacePath?: string;
  durationSec?: number | null;
}

export interface MediaAnnotatorSaveResult {
  kind: "image" | "video";
  blob?: Blob;
  name: string;
  mimeType: string;
  sizeBytes: number;
  previewUrl: string;
  annotationCount: number;
  cropped?: boolean;
  /** Video-only fields after real FFmpeg cut/overlay */
  uploadedWorkspacePath?: string;
  durationSec?: number | null;
  posterDataUrl?: string | null;
  trimmedRange?: { startSec: number; endSec: number };
  /** Optional annotated keyframe snapshot exported alongside a video */
  annotatedFrameImage?: {
    blob: Blob;
    name: string;
    mimeType: string;
    sizeBytes: number;
    previewUrl: string;
  };
}

const PALETTE = [
  { id: "red", hex: "#EF4444", label: "Red" },
  { id: "amber", hex: "#F59E0B", label: "Amber" },
  { id: "sky", hex: "#38BDF8", label: "Blue" },
  { id: "emerald", hex: "#10B981", label: "Green" },
  { id: "white", hex: "#FFFFFF", label: "White" },
  { id: "ink", hex: "#111215", label: "Dark" },
];

const STROKE_OPTIONS = [
  { id: "s", label: "Thin", px: 2.5 },
  { id: "m", label: "Med", px: 4.5 },
  { id: "l", label: "Bold", px: 7.5 },
];

function formatMediaTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${mins}:${rem < 10 ? "0" : ""}${rem.toFixed(1)}`;
}

function drawShapeOnContext(
  ctx: CanvasRenderingContext2D,
  shape: AnnotationShape,
  w: number,
  h: number,
) {
  // Normalized coordinates (0..1) so annotations stay razor-sharp at any canvas/video resolution!
  const x1 = shape.x1 * w;
  const y1 = shape.y1 * h;
  const x2 = shape.x2 * w;
  const y2 = shape.y2 * h;
  const scale = Math.max(0.75, Math.min(2.6, Math.hypot(w, h) / 960));
  const lineW = shape.strokeWidth * scale;

  ctx.save();
  ctx.strokeStyle = shape.color;
  ctx.fillStyle = shape.color;
  ctx.lineWidth = lineW;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (shape.tool === "arrow") {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 3) {
      ctx.restore();
      return;
    }
    const angle = Math.atan2(dy, dx);
    const headLen = Math.max(14 * scale, Math.min(34 * scale, len * 0.28));
    // Shaft stops slightly before tip so arrowhead is crisp
    const shaftEndX = x2 - Math.cos(angle) * (headLen * 0.65);
    const shaftEndY = y2 - Math.sin(angle) * (headLen * 0.65);

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(shaftEndX, shaftEndY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - headLen * Math.cos(angle - Math.PI / 6.5),
      y2 - headLen * Math.sin(angle - Math.PI / 6.5),
    );
    ctx.lineTo(
      x2 - headLen * Math.cos(angle + Math.PI / 6.5),
      y2 - headLen * Math.sin(angle + Math.PI / 6.5),
    );
    ctx.closePath();
    ctx.fill();
  } else if (shape.tool === "rect") {
    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.abs(x2 - x1);
    const rh = Math.abs(y2 - y1);
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, 6 * scale);
    ctx.stroke();
  } else if (shape.tool === "circle") {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const rx = Math.max(1, Math.abs(x2 - x1) / 2);
    const ry = Math.max(1, Math.abs(y2 - y1) / 2);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (shape.tool === "pen" && shape.points && shape.points.length > 1) {
    ctx.beginPath();
    ctx.moveTo(shape.points[0].x * w, shape.points[0].y * h);
    for (let i = 1; i < shape.points.length - 1; i += 1) {
      const xc = ((shape.points[i].x + shape.points[i + 1].x) / 2) * w;
      const yc = ((shape.points[i].y + shape.points[i + 1].y) / 2) * h;
      ctx.quadraticCurveTo(shape.points[i].x * w, shape.points[i].y * h, xc, yc);
    }
    const last = shape.points[shape.points.length - 1];
    ctx.lineTo(last.x * w, last.y * h);
    ctx.stroke();
  } else if (shape.tool === "text" && shape.text) {
    const fontSize = Math.round(16 * scale + shape.strokeWidth * scale);
    ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    const metrics = ctx.measureText(shape.text);
    const padX = 9 * scale;
    const padY = 5 * scale;
    const boxW = metrics.width + padX * 2;
    const boxH = fontSize + padY * 2;
    ctx.fillStyle = shape.color === "#111215" ? "rgba(255,255,255,0.92)" : "rgba(12,13,17,0.86)";
    ctx.beginPath();
    ctx.roundRect(x1 - padX, y1 - fontSize - padY * 0.4, boxW, boxH, 6 * scale);
    ctx.fill();
    ctx.strokeStyle = shape.color;
    ctx.lineWidth = Math.max(1.25, 1.5 * scale);
    ctx.stroke();
    ctx.fillStyle = shape.color;
    ctx.fillText(shape.text, x1, y1);
  }

  ctx.restore();
}

export function MediaAnnotatorModal({
  target,
  projectSlug,
  dark,
  onClose,
  onSave,
}: {
  target: MediaAnnotatorTarget;
  projectSlug: string;
  dark: boolean;
  onClose: () => void;
  onSave: (result: MediaAnnotatorSaveResult) => void;
}) {
  const [tool, setTool] = useState<MediaAnnotatorTool>("arrow");
  const [color, setColor] = useState<string>("#EF4444");
  const [strokeWidth, setStrokeWidth] = useState<number>(4.5);
  const [shapes, setShapes] = useState<AnnotationShape[]>([]);
  const [redoStack, setRedoStack] = useState<AnnotationShape[]>([]);
  const [draftShape, setDraftShape] = useState<AnnotationShape | null>(null);

  // Text callout popover state (normalized 0..1 coordinates)
  const [pendingTextPt, setPendingTextPt] = useState<{ x: number; y: number } | null>(null);
  const [pendingTextValue, setPendingTextValue] = useState("");

  // Image state (supports repeated crops + Reset Original)
  const [workingImageSrc, setWorkingImageSrc] = useState<string>(target.srcUrl);
  const [imageDims, setImageDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [wasCropped, setWasCropped] = useState(false);
  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const [cropAspect, setCropAspect] = useState<"free" | "16:9" | "4:3" | "1:1">("free");
  const loadedImgRef = useRef<HTMLImageElement | null>(null);

  // Video state (real trim handles + playhead + FFmpeg save)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoDuration, setVideoDuration] = useState<number>(target.durationSec ?? 0);
  const [videoDims, setVideoDims] = useState<{ w: number; h: number }>({ w: 1280, h: 720 });
  const [videoTime, setVideoTime] = useState<number>(0);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [trimStart, setTrimStart] = useState<number>(0);
  const [trimEnd, setTrimEnd] = useState<number>(target.durationSec ?? 0);
  const [burnOverlay, setBurnOverlay] = useState(true);
  const [attachAnnotatedFrame, setAttachAnnotatedFrame] = useState(true);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragOriginRef = useRef<{ x: number; y: number } | null>(null);
  const createdBlobUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    const urls = createdBlobUrlsRef.current;
    return () => {
      for (const u of urls) URL.revokeObjectURL(u);
    };
  }, []);

  // Load image bitmap whenever workingImageSrc changes
  useEffect(() => {
    if (target.kind !== "image") return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      loadedImgRef.current = img;
      setImageDims({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.src = workingImageSrc;
  }, [target.kind, workingImageSrc]);

  // Redraw canvas whenever image, video dims, shapes, draftShape, or cropRect changes
  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (target.kind === "image") {
      const img = loadedImgRef.current;
      if (!img || !img.naturalWidth) return;
      if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    } else {
      const vw = Math.max(320, videoDims.w || 1280);
      const vh = Math.max(180, videoDims.h || 720);
      if (canvas.width !== vw || canvas.height !== vh) {
        canvas.width = vw;
        canvas.height = vh;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }

    for (const s of shapes) {
      drawShapeOnContext(ctx, s, canvas.width, canvas.height);
    }
    if (draftShape) {
      drawShapeOnContext(ctx, draftShape, canvas.width, canvas.height);
    }

    // Draw interactive crop overlay when Crop tool is active on image
    if (target.kind === "image" && tool === "crop" && cropRect && cropRect.w > 0.01 && cropRect.h > 0.01) {
      const cx = cropRect.x * canvas.width;
      const cy = cropRect.y * canvas.height;
      const cw = cropRect.w * canvas.width;
      const ch = cropRect.h * canvas.height;

      ctx.save();
      ctx.fillStyle = "rgba(0, 0, 0, 0.56)";
      ctx.fillRect(0, 0, canvas.width, cy);
      ctx.fillRect(0, cy + ch, canvas.width, canvas.height - (cy + ch));
      ctx.fillRect(0, cy, cx, ch);
      ctx.fillRect(cx + cw, cy, canvas.width - (cx + cw), ch);

      // Clean rule-of-thirds grid & crisp white frame
      ctx.strokeStyle = "rgba(255,255,255,0.92)";
      ctx.lineWidth = Math.max(2, canvas.width / 380);
      ctx.strokeRect(cx, cy, cw, ch);

      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = Math.max(1, canvas.width / 760);
      ctx.beginPath();
      ctx.moveTo(cx + cw / 3, cy);
      ctx.lineTo(cx + cw / 3, cy + ch);
      ctx.moveTo(cx + (2 * cw) / 3, cy);
      ctx.lineTo(cx + (2 * cw) / 3, cy + ch);
      ctx.moveTo(cx, cy + ch / 3);
      ctx.lineTo(cx + cw, cy + ch / 3);
      ctx.moveTo(cx, cy + (2 * ch) / 3);
      ctx.lineTo(cx + cw, cy + (2 * ch) / 3);
      ctx.stroke();
      ctx.restore();
    }
  }, [cropRect, draftShape, shapes, target.kind, tool, videoDims.h, videoDims.w]);

  useEffect(() => {
    redrawCanvas();
  }, [redrawCanvas, imageDims]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
    const pt = getNormalizedPoint(e);

    if (tool === "text") {
      setPendingTextPt(pt);
      setPendingTextValue("");
      return;
    }

    if (tool === "crop" && target.kind === "image") {
      dragOriginRef.current = pt;
      setCropRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
      return;
    }

    // Pause video automatically when user starts drawing over a frame
    if (target.kind === "video" && videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
      setVideoPlaying(false);
    }

    dragOriginRef.current = pt;
    const newShape: AnnotationShape = {
      id: `sh-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      tool: tool === "crop" ? "rect" : tool,
      color,
      strokeWidth,
      x1: pt.x,
      y1: pt.y,
      x2: pt.x,
      y2: pt.y,
      points: tool === "pen" ? [pt] : undefined,
    };
    setDraftShape(newShape);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const origin = dragOriginRef.current;
    if (!origin) return;
    const pt = getNormalizedPoint(e);

    if (tool === "crop" && target.kind === "image") {
      let x = Math.min(origin.x, pt.x);
      let y = Math.min(origin.y, pt.y);
      let w = Math.abs(pt.x - origin.x);
      let h = Math.abs(pt.y - origin.y);
      if (cropAspect !== "free" && imageDims.w > 0 && imageDims.h > 0) {
        const targetRatio = cropAspect === "16:9" ? 16 / 9 : cropAspect === "4:3" ? 4 / 3 : 1;
        const imgRatio = imageDims.w / imageDims.h;
        h = Math.min(1 - y, (w * imgRatio) / targetRatio);
        w = Math.min(1 - x, (h * targetRatio) / imgRatio);
      }
      setCropRect({ x, y, w, h });
      return;
    }

    setDraftShape((prev) => {
      if (!prev) return null;
      if (prev.tool === "pen") {
        return { ...prev, points: [...(prev.points ?? []), pt], x2: pt.x, y2: pt.y };
      }
      return { ...prev, x2: pt.x, y2: pt.y };
    });
  };

  const handlePointerUp = () => {
    dragOriginRef.current = null;
    if (draftShape) {
      const moved =
        draftShape.tool === "pen"
          ? (draftShape.points?.length ?? 0) > 1
          : Math.hypot(draftShape.x2 - draftShape.x1, draftShape.y2 - draftShape.y1) > 0.008;
      if (moved) {
        setShapes((prev) => [...prev, draftShape]);
        setRedoStack([]);
      }
      setDraftShape(null);
    }
  };

  const commitPendingText = () => {
    const clean = pendingTextValue.trim();
    if (pendingTextPt && clean) {
      setShapes((prev) => [
        ...prev,
        {
          id: `txt-${Date.now()}`,
          tool: "text",
          color,
          strokeWidth,
          x1: pendingTextPt.x,
          y1: pendingTextPt.y,
          x2: pendingTextPt.x,
          y2: pendingTextPt.y,
          text: clean,
        },
      ]);
      setRedoStack([]);
    }
    setPendingTextPt(null);
    setPendingTextValue("");
  };

  const handleApplyCrop = () => {
    const img = loadedImgRef.current;
    if (!img || !cropRect || cropRect.w < 0.03 || cropRect.h < 0.03) return;
    const sx = Math.round(cropRect.x * img.naturalWidth);
    const sy = Math.round(cropRect.y * img.naturalHeight);
    const sw = Math.max(16, Math.round(cropRect.w * img.naturalWidth));
    const sh = Math.max(16, Math.round(cropRect.h * img.naturalHeight));

    const off = document.createElement("canvas");
    off.width = sw;
    off.height = sh;
    const octx = off.getContext("2d");
    if (!octx) return;
    octx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

    off.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      createdBlobUrlsRef.current.push(url);
      setWorkingImageSrc(url);
      setWasCropped(true);
      setCropRect(null);
      setShapes([]);
      setRedoStack([]);
      setTool("arrow");
    }, "image/png");
  };

  const handleUndo = () => {
    setShapes((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, last]);
      return prev.slice(0, -1);
    });
  };

  const handleRedo = () => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setShapes((s) => [...s, last]);
      return prev.slice(0, -1);
    });
  };

  const handleResetAll = () => {
    setShapes([]);
    setRedoStack([]);
    setDraftShape(null);
    setCropRect(null);
    setPendingTextPt(null);
    if (target.kind === "image") {
      setWorkingImageSrc(target.srcUrl);
      setWasCropped(false);
    } else {
      setTrimStart(0);
      setTrimEnd(videoDuration);
    }
  };

  const toggleVideoPlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime < trimStart || (trimEnd > trimStart && v.currentTime >= trimEnd - 0.05)) {
        v.currentTime = trimStart;
      }
      void v.play();
      setVideoPlaying(true);
    } else {
      v.pause();
      setVideoPlaying(false);
    }
  };

  const captureAnnotatedVideoFrame = async (): Promise<
    MediaAnnotatorSaveResult["annotatedFrameImage"] | undefined
  > => {
    const v = videoRef.current;
    if (!v || !v.videoWidth || !v.videoHeight) return undefined;
    const off = document.createElement("canvas");
    off.width = v.videoWidth;
    off.height = v.videoHeight;
    const ctx = off.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(v, 0, 0, off.width, off.height);
    for (const s of shapes) {
      drawShapeOnContext(ctx, s, off.width, off.height);
    }
    const blob = await new Promise<Blob | null>((resolve) =>
      off.toBlob((b) => resolve(b), "image/png"),
    );
    if (!blob) return undefined;
    const baseName = target.name.replace(/\.[^.]+$/, "");
    const frameName = `${baseName}-frame-${videoTime.toFixed(1)}s.png`;
    const previewUrl = URL.createObjectURL(blob);
    return {
      blob,
      name: frameName,
      mimeType: "image/png",
      sizeBytes: blob.size,
      previewUrl,
    };
  };

  const handleSaveResult = async () => {
    setErrorMsg(null);
    setSaving(true);
    try {
      if (target.kind === "image") {
        const img = loadedImgRef.current;
        if (!img || !img.naturalWidth) {
          throw new Error("Image is still loading.");
        }
        const out = document.createElement("canvas");
        out.width = img.naturalWidth;
        out.height = img.naturalHeight;
        const ctx = out.getContext("2d");
        if (!ctx) throw new Error("Canvas context unavailable.");
        ctx.drawImage(img, 0, 0, out.width, out.height);
        for (const s of shapes) {
          drawShapeOnContext(ctx, s, out.width, out.height);
        }
        const blob = await new Promise<Blob | null>((resolve) =>
          out.toBlob((b) => resolve(b), "image/png"),
        );
        if (!blob) throw new Error("Failed to export edited image.");
        const previewUrl = URL.createObjectURL(blob);
        const cleanBase = target.name.replace(/\.[^.]+$/, "");
        onSave({
          kind: "image",
          blob,
          name: `${cleanBase}-edited.png`,
          mimeType: "image/png",
          sizeBytes: blob.size,
          previewUrl,
          annotationCount: shapes.length,
          cropped: wasCropped,
        });
        return;
      }

      // Video Mode: real server-side FFmpeg trim + optional annotation overlay burn-in
      const hasTrim =
        videoDuration > 0 && (trimStart > 0.05 || (trimEnd > 0 && trimEnd < videoDuration - 0.05));
      const hasDrawings = shapes.length > 0;

      const annotatedFrameImage =
        hasDrawings && attachAnnotatedFrame ? await captureAnnotatedVideoFrame() : undefined;

      // If user only drew annotations and unchecked burnOverlay with no trim, still save cleanly!
      if (!hasTrim && (!hasDrawings || !burnOverlay)) {
        onSave({
          kind: "video",
          blob: target.blob,
          name: target.name,
          mimeType: target.mimeType,
          sizeBytes: target.blob?.size ?? 0,
          previewUrl: target.srcUrl,
          annotationCount: shapes.length,
          uploadedWorkspacePath: target.uploadedWorkspacePath,
          durationSec: videoDuration || target.durationSec,
          annotatedFrameImage,
        });
        return;
      }

      const form = new FormData();
      form.append("project", projectSlug);
      if (target.uploadedWorkspacePath) {
        form.append("sourcePath", target.uploadedWorkspacePath);
      } else if (target.blob) {
        form.append("file", target.blob, target.name);
      } else {
        throw new Error("Video source is unavailable.");
      }
      form.append("startSec", String(Math.max(0, trimStart)));
      if (trimEnd > trimStart) {
        form.append("endSec", String(trimEnd));
      }
      form.append("burnOverlay", hasDrawings && burnOverlay ? "1" : "0");

      if (hasDrawings && burnOverlay) {
        const ovCanvas = document.createElement("canvas");
        ovCanvas.width = Math.max(320, videoDims.w || 1280);
        ovCanvas.height = Math.max(180, videoDims.h || 720);
        const octx = ovCanvas.getContext("2d");
        if (octx) {
          for (const s of shapes) {
            drawShapeOnContext(octx, s, ovCanvas.width, ovCanvas.height);
          }
          const ovBlob = await new Promise<Blob | null>((resolve) =>
            ovCanvas.toBlob((b) => resolve(b), "image/png"),
          );
          if (ovBlob) {
            form.append("overlay", ovBlob, "overlay.png");
          }
        }
      }

      const headers = workspaceClientHeaders();
      delete headers["Content-Type"];

      const res = await fetch("/api/coding/live/media-edit", {
        method: "POST",
        headers,
        body: form,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        path?: string;
        name?: string;
        url?: string;
        byteSize?: number;
        durationSec?: number | null;
      };
      if (!res.ok || !data.ok || !data.url || !data.path) {
        throw new Error(data.error || `Video processing failed (HTTP ${res.status})`);
      }

      // Generate fresh poster from the current frame
      const posterDataUrl = annotatedFrameImage
        ? annotatedFrameImage.previewUrl
        : undefined;

      onSave({
        kind: "video",
        name: data.name || target.name,
        mimeType: "video/mp4",
        sizeBytes: data.byteSize ?? target.blob?.size ?? 0,
        previewUrl: data.url,
        annotationCount: shapes.length,
        uploadedWorkspacePath: data.path,
        durationSec: data.durationSec ?? Math.max(0.2, trimEnd - trimStart),
        posterDataUrl: posterDataUrl ?? null,
        trimmedRange: { startSec: trimStart, endSec: trimEnd },
        annotatedFrameImage,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not save media edits.");
    } finally {
      setSaving(false);
    }
  };

  const panelBg = dark
    ? "bg-[#111216] border-white/[0.1] text-[#ECEEF2]"
    : "bg-[#F7F6F2] border-[#D6D2C9] text-[#14161A]";
  const subBarBg = dark ? "border-white/[0.07] bg-[#0D0E12]" : "border-[#E1DDD5] bg-[#EFECE6]";
  const muted = dark ? "text-[#8C92A0]" : "text-[#585E6B]";

  const tools: Array<{
    id: MediaAnnotatorTool;
    label: string;
    icon: typeof ArrowUpRight;
    imageOnly?: boolean;
  }> = [
    { id: "arrow", label: "Arrow", icon: ArrowUpRight },
    { id: "rect", label: "Box", icon: Square },
    { id: "circle", label: "Circle", icon: Circle },
    { id: "pen", label: "Draw", icon: Pencil },
    { id: "text", label: "Label", icon: Type },
    { id: "crop", label: "Crop", icon: Crop, imageOnly: true },
  ];

  const visibleTools = tools.filter((t) => !(t.imageOnly && target.kind !== "image"));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit ${target.kind}: ${target.name}`}
      data-testid="media-annotator-modal"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-2 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        className={`flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border shadow-2xl ${panelBg}`}
      >
        {/* Top Studio Header */}
        <div className={`flex items-center justify-between gap-2 border-b px-3.5 py-2.5 ${subBarBg}`}>
          <div className="flex min-w-0 items-center gap-2">
            {target.kind === "video" ? (
              <Scissors className="h-4 w-4 shrink-0 text-[#7EA6D8]" />
            ) : (
              <Crop className="h-4 w-4 shrink-0 text-[#7EA6D8]" />
            )}
            <span className="truncate text-[13px] font-semibold">
              {target.kind === "video" ? "Cut & Annotate Video" : "Edit & Annotate Image"}
            </span>
            <span className={`hidden sm:inline truncate font-mono text-[11px] ${muted}`}>
              {target.name}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={shapes.length === 0 || saving}
              title="Undo"
              aria-label="Undo annotation"
              className={`flex h-7 w-7 items-center justify-center rounded-lg border cursor-pointer disabled:opacity-35 ${
                dark ? "border-white/[0.08] hover:bg-white/[0.07]" : "border-black/[0.08] hover:bg-black/[0.05]"
              }`}
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0 || saving}
              title="Redo"
              aria-label="Redo annotation"
              className={`flex h-7 w-7 items-center justify-center rounded-lg border cursor-pointer disabled:opacity-35 ${
                dark ? "border-white/[0.08] hover:bg-white/[0.07]" : "border-black/[0.08] hover:bg-black/[0.05]"
              }`}
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetAll}
              disabled={saving}
              title="Reset to original"
              aria-label="Reset media edits"
              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium cursor-pointer ${
                dark ? "border-white/[0.08] hover:bg-white/[0.07]" : "border-black/[0.08] hover:bg-black/[0.05]"
              }`}
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden sm:inline">Reset</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              aria-label="Close media editor"
              className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${muted} hover:text-current`}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tool + Color + Stroke Bar */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 ${subBarBg}`}
        >
          {/* Drawing / Crop Tool Selector */}
          <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none]">
            {visibleTools.map((t) => {
              const Icon = t.icon;
              const active = tool === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`media-tool-${t.id}`}
                  onClick={() => {
                    setTool(t.id);
                    setPendingTextPt(null);
                    if (t.id === "crop" && !cropRect) {
                      setCropRect({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
                    }
                  }}
                  className={`inline-flex shrink-0 items-center gap-1 sm:gap-1.5 rounded-lg border px-2 sm:px-2.5 py-1 text-[11px] sm:text-[11.5px] font-medium cursor-pointer transition-colors touch-manipulation ${
                    active
                      ? dark
                        ? "border-[#7EA6D8]/50 bg-[#4A84CC]/20 text-[#C8DFF7]"
                        : "border-[#1E4F85]/40 bg-[#1E4F85]/10 text-[#14375E]"
                      : dark
                        ? "border-white/[0.07] bg-white/[0.02] text-[#A2A8B6] hover:bg-white/[0.06] hover:text-white"
                        : "border-black/[0.08] bg-white text-[#4A505E] hover:bg-black/[0.04]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Right Controls: Crop Presets OR Color + Stroke */}
          {tool === "crop" && target.kind === "image" ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {(["free", "16:9", "4:3", "1:1"] as const).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => {
                    setCropAspect(ratio);
                    if (ratio !== "free" && imageDims.w > 0 && imageDims.h > 0) {
                      const r = ratio === "16:9" ? 16 / 9 : ratio === "4:3" ? 4 / 3 : 1;
                      const imgR = imageDims.w / imageDims.h;
                      let w = 0.8;
                      let h = (w * imgR) / r;
                      if (h > 0.8) {
                        h = 0.8;
                        w = (h * r) / imgR;
                      }
                      setCropRect({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
                    }
                  }}
                  className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] uppercase cursor-pointer ${
                    cropAspect === ratio
                      ? dark
                        ? "border-sky-400/50 bg-sky-500/20 text-sky-200"
                        : "border-blue-600/40 bg-blue-50 text-blue-800"
                      : dark
                        ? "border-white/[0.08] text-zinc-400"
                        : "border-black/[0.08] text-zinc-600"
                  }`}
                >
                  {ratio}
                </button>
              ))}
              <button
                type="button"
                data-testid="media-apply-crop-btn"
                onClick={handleApplyCrop}
                disabled={!cropRect || cropRect.w < 0.03 || cropRect.h < 0.03}
                className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Apply Crop</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <div className="flex items-center gap-1">
                {PALETTE.map((swatch) => (
                  <button
                    key={swatch.id}
                    type="button"
                    onClick={() => setColor(swatch.hex)}
                    title={swatch.label}
                    aria-label={`Color ${swatch.label}`}
                    style={{ backgroundColor: swatch.hex }}
                    className={`h-5 w-5 rounded-full border cursor-pointer transition-transform ${
                      color === swatch.hex
                        ? "scale-110 ring-2 ring-sky-400 ring-offset-1 ring-offset-[#111216]"
                        : "border-white/25 opacity-85 hover:opacity-100"
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-1">
                {STROKE_OPTIONS.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setStrokeWidth(st.px)}
                    className={`rounded-md border px-1.5 py-0.5 text-[10.5px] cursor-pointer ${
                      strokeWidth === st.px
                        ? dark
                          ? "border-white/25 bg-white/[0.12] text-white"
                          : "border-black/25 bg-black/[0.08] text-black"
                        : dark
                          ? "border-white/[0.07] text-zinc-400"
                          : "border-black/[0.08] text-zinc-600"
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
              {shapes.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShapes([]);
                    setRedoStack([]);
                  }}
                  title="Clear all drawings"
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] cursor-pointer ${muted} hover:text-current`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Center Interactive Stage */}
        <div
          className={`relative flex flex-1 min-h-[260px] items-center justify-center overflow-hidden p-3 sm:p-5 ${
            dark ? "bg-[#090A0D]" : "bg-[#E8E5DD]"
          }`}
        >
          <div className="relative flex max-h-[54dvh] max-w-full items-center justify-center">
            {target.kind === "video" && (
              <video
                ref={videoRef}
                src={target.srcUrl}
                playsInline
                preload="metadata"
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (Number.isFinite(v.duration) && v.duration > 0) {
                    setVideoDuration(v.duration);
                    setTrimEnd((prev) => (prev > 0 && prev <= v.duration ? prev : v.duration));
                  }
                  if (v.videoWidth > 0 && v.videoHeight > 0) {
                    setVideoDims({ w: v.videoWidth, h: v.videoHeight });
                  }
                }}
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime;
                  setVideoTime(t);
                  if (trimEnd > trimStart && t >= trimEnd) {
                    e.currentTarget.pause();
                    setVideoPlaying(false);
                  }
                }}
                onPause={() => setVideoPlaying(false)}
                onPlay={() => setVideoPlaying(true)}
                className="max-h-[52dvh] max-w-full rounded-lg bg-black shadow-lg"
              />
            )}

            <canvas
              ref={canvasRef}
              data-testid="media-annotator-canvas"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={
                target.kind === "video"
                  ? "absolute inset-0 h-full w-full cursor-crosshair touch-none rounded-lg"
                  : "max-h-[52dvh] max-w-full cursor-crosshair touch-none rounded-lg shadow-lg"
              }
            />

            {/* Floating inline text input when placing a text callout */}
            {pendingTextPt && (
              <div
                style={{
                  left: `${Math.min(72, Math.max(4, pendingTextPt.x * 100))}%`,
                  top: `${Math.min(82, Math.max(4, pendingTextPt.y * 100))}%`,
                }}
                className="absolute z-20 flex items-center gap-1 rounded-lg border border-white/20 bg-[#12141A] p-1 shadow-xl"
              >
                <input
                  type="text"
                  autoFocus
                  value={pendingTextValue}
                  onChange={(e) => setPendingTextValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitPendingText();
                    } else if (e.key === "Escape") {
                      setPendingTextPt(null);
                    }
                  }}
                  placeholder="Callout note for AI…"
                  className="w-40 rounded bg-black/50 px-2 py-1 text-[12px] text-white outline-none"
                />
                <button
                  type="button"
                  onClick={commitPendingText}
                  className="rounded bg-[#2563EB] px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
                >
                  Add
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Video Trim / Cut Timeline Controls */}
        {target.kind === "video" && (
          <div className={`space-y-2 border-t px-3.5 py-2.5 ${subBarBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleVideoPlay}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-medium cursor-pointer ${
                    dark
                      ? "border-white/[0.1] bg-white/[0.05] text-white hover:bg-white/[0.1]"
                      : "border-black/[0.1] bg-white text-black hover:bg-black/[0.04]"
                  }`}
                >
                  {videoPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{videoPlaying ? "Pause" : "Play Cut"}</span>
                </button>
                <span className={`font-mono tabular-nums ${muted}`}>
                  {formatMediaTime(videoTime)} / {formatMediaTime(videoDuration)}
                </span>
              </div>

              <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                <button
                  type="button"
                  onClick={() => setTrimStart(Math.min(videoTime, Math.max(0, trimEnd - 0.3)))}
                  className={`rounded border px-2 py-0.5 cursor-pointer ${
                    dark ? "border-white/[0.1] hover:bg-white/[0.07]" : "border-black/[0.1] hover:bg-black/[0.05]"
                  }`}
                >
                  Set Start ({formatMediaTime(trimStart)})
                </button>
                <button
                  type="button"
                  onClick={() => setTrimEnd(Math.max(videoTime, Math.min(videoDuration, trimStart + 0.3)))}
                  className={`rounded border px-2 py-0.5 cursor-pointer ${
                    dark ? "border-white/[0.1] hover:bg-white/[0.07]" : "border-black/[0.1] hover:bg-black/[0.05]"
                  }`}
                >
                  Set End ({formatMediaTime(trimEnd)})
                </button>
                <span className="text-emerald-400 font-semibold">
                  Cut: {formatMediaTime(Math.max(0, trimEnd - trimStart))}
                </span>
              </div>
            </div>

            {videoDuration > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex items-center gap-2 text-[11px]">
                  <span className={`w-10 shrink-0 font-mono ${muted}`}>Start</span>
                  <input
                    type="range"
                    data-testid="video-trim-start-slider"
                    min={0}
                    max={Math.max(0.2, trimEnd - 0.2)}
                    step={0.1}
                    value={trimStart}
                    onChange={(e) => {
                      const next = Number.parseFloat(e.target.value);
                      setTrimStart(next);
                      if (videoRef.current) videoRef.current.currentTime = next;
                    }}
                    className="flex-1 accent-[#5D89B8]"
                  />
                </label>
                <label className="flex items-center gap-2 text-[11px]">
                  <span className={`w-10 shrink-0 font-mono ${muted}`}>End</span>
                  <input
                    type="range"
                    data-testid="video-trim-end-slider"
                    min={Math.min(videoDuration, trimStart + 0.2)}
                    max={videoDuration}
                    step={0.1}
                    value={trimEnd}
                    onChange={(e) => {
                      const next = Number.parseFloat(e.target.value);
                      setTrimEnd(next);
                      if (videoRef.current) videoRef.current.currentTime = Math.max(trimStart, next - 0.2);
                    }}
                    className="flex-1 accent-[#5D89B8]"
                  />
                </label>
              </div>
            )}

            {shapes.length > 0 && (
              <div className="flex flex-wrap items-center gap-4 pt-0.5 text-[11.5px]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={burnOverlay}
                    onChange={(e) => setBurnOverlay(e.target.checked)}
                    className="accent-[#5D89B8]"
                  />
                  <span>Burn annotations onto video</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={attachAnnotatedFrame}
                    onChange={(e) => setAttachAnnotatedFrame(e.target.checked)}
                    className="accent-[#5D89B8]"
                  />
                  <span>Also attach annotated frame for AI</span>
                </label>
              </div>
            )}
          </div>
        )}

        {/* Footer Action Bar */}
        <div className={`flex flex-wrap items-center justify-between gap-2 border-t px-3.5 py-2.5 ${subBarBg}`}>
          <div className={`text-[11.5px] ${errorMsg ? "text-rose-400" : muted}`}>
            {errorMsg
              ? errorMsg
              : target.kind === "image"
                ? `${imageDims.w > 0 ? `${imageDims.w}×${imageDims.h}px · ` : ""}${shapes.length} annotation${shapes.length === 1 ? "" : "s"}${wasCropped ? " · cropped" : ""}`
                : `Pause any frame to draw arrows/circles/boxes for the AI · ${shapes.length} mark${shapes.length === 1 ? "" : "s"}`}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className={`rounded-lg border px-3 py-1.5 text-[12px] font-medium cursor-pointer ${
                dark ? "border-white/[0.1] hover:bg-white/[0.06]" : "border-black/[0.1] hover:bg-black/[0.04]"
              }`}
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="media-annotator-save-btn"
              onClick={() => void handleSaveResult()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              <span>
                {saving
                  ? target.kind === "video"
                    ? "Cutting video…"
                    : "Saving…"
                  : target.kind === "video"
                    ? "Save Cut Video"
                    : "Save to Prompt"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
