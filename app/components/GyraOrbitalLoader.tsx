/*
 * From Uiverse.io by JkHuger - https://uiverse.io/JkHuger/fuzzy-mouse-64
 * MIT License, Copyright (c) JkHuger (JkHuger)
 */

const INLINE_ORBITAL_CSS = `
.gyra-orbital-loader{position:relative;margin:auto;box-sizing:border-box;background-clip:padding-box;width:200px;height:200px;border-radius:100px;border:4px solid rgba(255,255,255,0.12);-webkit-mask:linear-gradient(rgba(0,0,0,0.15),#000000 85%);mask:linear-gradient(rgba(0,0,0,0.15),#000000 85%);transform-origin:50% 60%;transform:perspective(200px) rotateX(66deg);animation:gyra-orbital-wiggle 1.2s infinite}
.gyra-orbital-loader::before,.gyra-orbital-loader::after{content:"";position:absolute;top:0;left:0;margin:-4px;box-sizing:inherit;width:inherit;height:inherit;border-radius:inherit;opacity:.15;border:inherit;border-color:transparent;animation:gyra-orbital-spin 1.2s cubic-bezier(.6,.2,0,.8) infinite,gyra-orbital-fade 1.2s linear infinite}
.gyra-orbital-loader::before{border-top-color:#66e6ff;animation-delay:-0.45s}
.gyra-orbital-loader::after{border-top-color:#f0db75;animation-delay:-0.15s}
@keyframes gyra-orbital-spin{100%{transform:rotate(360deg)}}
@keyframes gyra-orbital-fade{20%{opacity:.2}45%{opacity:1}70%{opacity:.2}}
@keyframes gyra-orbital-wiggle{0%,100%{transform:perspective(200px) rotateX(66deg)}}
`;

interface GyraOrbitalLoaderProps {
  /** Scale factor applied around the native 200x200 3D orbital geometry (default 1) */
  scale?: number;
  className?: string;
  label?: string;
}

export function GyraOrbitalLoader({
  scale = 1,
  className = "",
  label = "Loading",
}: GyraOrbitalLoaderProps) {
  const clampedScale = Math.max(0.25, Math.min(1.5, scale));
  const boxWidth = Math.round(200 * clampedScale);
  const boxHeight = Math.round(132 * clampedScale);

  return (
    <div
      role="status"
      aria-label={label}
      data-gyra-orbital-loader="true"
      className={`relative flex items-center justify-center overflow-visible select-none ${className}`}
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "visible",
        width: `${boxWidth}px`,
        height: `${boxHeight}px`,
      }}
    >
      <style dangerouslySetInnerHTML={{ __html: INLINE_ORBITAL_CSS }} />
      <div
        className="flex items-center justify-center"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: "200px",
          height: "200px",
          transform: clampedScale === 1 ? undefined : `scale(${clampedScale})`,
          transformOrigin: "center center",
        }}
      >
        <div className="gyra-orbital-loader" />
      </div>
      <span className="sr-only" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0,0,0,0)" }}>
        {label}
      </span>
    </div>
  );
}

interface GyraPreBootScreenProps {
  label?: string;
  sublabel?: string;
  scale?: number;
  fullScreen?: boolean;
  dark?: boolean;
}

export function GyraPreBootScreen({
  label = "Loading Vinsin…",
  sublabel,
  scale = 0.85,
  fullScreen = true,
  dark = true,
}: GyraPreBootScreenProps) {
  return (
    <div
      data-gyra-preboot="true"
      className={`flex w-full max-w-[100vw] flex-col items-center justify-center gap-4 overflow-hidden px-6 text-center ${
        fullScreen ? "fixed inset-0 z-[200] h-dvh min-h-screen" : "min-h-[280px] flex-1 py-10"
      } ${dark ? "bg-[#0A0B0E] text-white" : "bg-[#F6F5F1] text-[#0C0E12]"}`}
      style={
        fullScreen
          ? {
              position: "fixed",
              inset: 0,
              zIndex: 200,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: "16px",
              padding: "0 24px",
              textAlign: "center",
              backgroundColor: dark ? "#0A0B0E" : "#F6F5F1",
              color: dark ? "#F4F4F6" : "#0C0E12",
              fontFamily: "system-ui, -apple-system, sans-serif",
            }
          : undefined
      }
    >
      <GyraOrbitalLoader scale={scale} label={label} />
      <div className="space-y-1">
        <p
          className={`text-[13.5px] font-medium tracking-[-0.01em] ${
            dark ? "text-zinc-200" : "text-zinc-800"
          }`}
          style={{ margin: 0, fontSize: "13.5px", fontWeight: 500 }}
        >
          {label}
        </p>
        {sublabel && (
          <p
            className={`max-w-xs text-[12px] ${dark ? "text-zinc-500" : "text-zinc-500"}`}
            style={{ margin: "4px 0 0", fontSize: "12px", color: "#71717A", maxWidth: "320px" }}
          >
            {sublabel}
          </p>
        )}
      </div>
    </div>
  );
}
