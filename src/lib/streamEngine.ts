import type { StreamSpeed } from "./demoTypes";

export interface StreamTelemetry {
  tokensPerSec: number;
  totalTokens: number;
  ttftMs: number | null;
  activeStreams: number;
  state: "idle" | "streaming" | "paused" | "waiting_gate" | "completed";
}

export interface StreamCallbacks {
  onTelemetry: (telemetry: StreamTelemetry) => void;
  onFrameCapture?: (label: string, checkpointId?: string) => void;
}

/**
 * Variable token-rate Streaming Orchestrator Engine.
 *
 * Replaces mechanical setTimeout dumps with realistic burst/pause token cadence
 * (micro-pauses at punctuation, newlines, and syntactic boundaries), EWMA tok/s
 * telemetry, pause/resume, speed multipliers (1x / 2x / Instant), interactive
 * human-in-the-loop gate resolution, and clean abort semantics.
 */
export class StreamOrchestrator {
  private speed: StreamSpeed = 1;
  private paused = false;
  private aborted = false;
  private runId = 0;

  private activeStreams = 0;
  private totalTokens = 0;
  private ewmaTokPerSec = 0;
  private ttftMs: number | null = null;
  private runStartMs = 0;
  private state: StreamTelemetry["state"] = "idle";

  private pauseResolvers: Array<() => void> = [];
  private gateResolvers = new Map<string, (payload?: unknown) => void>();
  private callbacks: StreamCallbacks;
  private lastTelemetryEmit = 0;

  constructor(callbacks: StreamCallbacks) {
    this.callbacks = callbacks;
  }

  public startRun(): number {
    this.abort();
    this.runId += 1;
    this.aborted = false;
    this.paused = false;
    this.activeStreams = 0;
    this.totalTokens = 0;
    this.ewmaTokPerSec = 0;
    this.ttftMs = null;
    this.runStartMs = performance.now();
    this.state = "streaming";
    this.emitTelemetry(true);
    return this.runId;
  }

  public abort(): void {
    this.aborted = true;
    this.paused = false;
    for (const r of this.pauseResolvers) r();
    this.pauseResolvers = [];
    for (const [, resolve] of this.gateResolvers) resolve(undefined);
    this.gateResolvers.clear();
    this.activeStreams = 0;
    this.state = "idle";
    this.emitTelemetry(true);
  }

  public isCancelled(runId: number): boolean {
    return this.aborted || this.runId !== runId;
  }

  public setSpeed(speed: StreamSpeed): void {
    this.speed = speed;
  }

  public getSpeed(): StreamSpeed {
    return this.speed;
  }

  public pause(): void {
    if (this.paused) return;
    this.paused = true;
    if (this.state === "streaming") {
      this.state = "paused";
      this.emitTelemetry(true);
    }
  }

  public resume(): void {
    if (!this.paused) return;
    this.paused = false;
    if (this.state === "paused") {
      this.state = "streaming";
      this.emitTelemetry(true);
    }
    const pending = this.pauseResolvers;
    this.pauseResolvers = [];
    for (const r of pending) r();
  }

  public complete(runId: number): void {
    if (this.isCancelled(runId)) return;
    this.activeStreams = 0;
    this.state = "completed";
    this.emitTelemetry(true);
  }

  /**
   * Pauses execution until the user clicks a Generative UI gate button
   * (e.g., "Approve & Build", "Approve & Push PR", "Submit Config").
   */
  public async waitForGate<T = unknown>(runId: number, gateId: string): Promise<T | undefined> {
    if (this.isCancelled(runId)) return undefined;
    const prevState = this.state;
    this.state = "waiting_gate";
    this.emitTelemetry(true);

    const result = await new Promise<unknown>((resolve) => {
      this.gateResolvers.set(gateId, resolve);
    });

    this.gateResolvers.delete(gateId);
    if (!this.isCancelled(runId)) {
      this.state = prevState === "paused" ? "paused" : "streaming";
      this.emitTelemetry(true);
    }
    return result as T | undefined;
  }

  public resolveGate(gateId: string, payload?: unknown): void {
    const resolver = this.gateResolvers.get(gateId);
    if (resolver) {
      resolver(payload);
      this.gateResolvers.delete(gateId);
    }
  }

  private async waitIfPaused(runId: number): Promise<void> {
    while (this.paused && !this.isCancelled(runId)) {
      await new Promise<void>((resolve) => {
        this.pauseResolvers.push(resolve);
      });
    }
  }

  /**
   * Deterministic-jitter sleep respecting speed multiplier & pause state.
   */
  public async sleep(runId: number, baseMs: number, jitterRatio = 0.25): Promise<void> {
    if (this.isCancelled(runId)) return;
    await this.waitIfPaused(runId);
    if (this.isCancelled(runId)) return;
    if (this.speed === "instant") {
      await new Promise<void>((r) => setTimeout(r, 0));
      return;
    }

    const speedDivisor = this.speed === 2 ? 2.15 : 1;
    const jitter = 1 + (Math.random() * 2 - 1) * jitterRatio;
    const targetMs = Math.max(8, Math.round((baseMs * jitter) / speedDivisor));

    const started = performance.now();
    let remaining = targetMs;
    while (remaining > 0) {
      if (this.isCancelled(runId)) return;
      await this.waitIfPaused(runId);
      if (this.isCancelled(runId)) return;
      if (this.getSpeed() === "instant") return;

      const slice = Math.min(remaining, 36);
      await new Promise<void>((r) => setTimeout(r, slice));
      remaining = targetMs - (performance.now() - started);
    }
  }

  /**
   * Streams text or code with silky, natural, human-paced token cadence:
   * smooth word-aware small chunks with organic micro-pauses at punctuation,
   * newlines, and code structure boundaries so streaming feels calm and readable.
   */
  public async streamText(
    runId: number,
    fullText: string,
    onChunk: (accumulated: string, delta: string, lineNumber: number) => void,
    options?: {
      baseTokPerSec?: number;
      chunkMin?: number;
      chunkMax?: number;
    },
  ): Promise<void> {
    if (this.isCancelled(runId)) return;

    const baseTokPerSec = options?.baseTokPerSec ?? 68;
    const chunkMin = options?.chunkMin ?? 2;
    const chunkMax = options?.chunkMax ?? 7;

    this.activeStreams += 1;
    let cursor = 0;
    let lineNumber = 1;

    try {
      if (this.speed === "instant") {
        const lines = fullText.split("\n").length;
        const estTokens = Math.max(1, Math.round(fullText.length / 4));
        this.recordTokens(estTokens, 16, baseTokPerSec * 4);
        onChunk(fullText, fullText, lines);
        return;
      }

      while (cursor < fullText.length) {
        if (this.isCancelled(runId)) return;
        await this.waitIfPaused(runId);
        if (this.isCancelled(runId)) return;

        if (this.getSpeed() === "instant") {
          const rest = fullText.slice(cursor);
          const lines = fullText.split("\n").length;
          this.recordTokens(Math.max(1, Math.round(rest.length / 4)), 14, baseTokPerSec * 4);
          onChunk(fullText, rest, lines);
          return;
        }

        const speedMult = this.speed === 2 ? 2.4 : 1;
        const rawSpan =
          chunkMin + Math.floor(Math.random() * Math.max(1, chunkMax - chunkMin + 1));
        let span = Math.round(rawSpan * (this.speed === 2 ? 1.85 : 1));

        // Snap gently to nearby space/newline within +2 chars for silky word flow
        let nextCursor = Math.min(fullText.length, cursor + span);
        if (nextCursor < fullText.length) {
          const ahead1 = fullText[nextCursor];
          const ahead2 = fullText[nextCursor + 1];
          if (ahead1 === " " || ahead1 === "\n") {
            nextCursor += 1;
          } else if (ahead2 === " ") {
            nextCursor += 2;
          }
        }

        const delta = fullText.slice(cursor, nextCursor);
        cursor = nextCursor;

        for (let i = 0; i < delta.length; i += 1) {
          if (delta[i] === "\n") lineNumber += 1;
        }

        const estTokens = Math.max(0.8, delta.length / 3.6);
        const lastChar = delta[delta.length - 1];
        const boundaryPause =
          lastChar === "\n"
            ? 1.75
            : lastChar === "." || lastChar === "!" || lastChar === "?"
              ? 1.9
              : lastChar === "," || lastChar === ";" || lastChar === "}" || lastChar === "—"
                ? 1.35
                : 0.94;
        const jitter = 0.78 + Math.random() * 0.48;
        const delayMs = Math.max(
          12,
          Math.round(((estTokens / (baseTokPerSec * speedMult)) * 1000) * boundaryPause * jitter),
        );

        this.recordTokens(estTokens, delayMs, baseTokPerSec * speedMult);
        onChunk(fullText.slice(0, cursor), delta, lineNumber);
        await new Promise<void>((r) => setTimeout(r, delayMs));
      }
    } finally {
      this.activeStreams = Math.max(0, this.activeStreams - 1);
      this.emitTelemetry(false);
    }
  }

  public recordTokens(tokens: number, elapsedMs: number, fallbackRate = 95): void {
    const now = performance.now();
    if (this.ttftMs === null) {
      this.ttftMs = Math.max(48, Math.round(now - this.runStartMs + 64));
    }
    this.totalTokens += tokens;
    const instantRate = elapsedMs > 0 ? (tokens / elapsedMs) * 1000 : fallbackRate;
    const clampedRate = Math.min(340, Math.max(24, instantRate));
    this.ewmaTokPerSec =
      this.ewmaTokPerSec === 0
        ? clampedRate
        : this.ewmaTokPerSec * 0.72 + clampedRate * 0.28;
    this.emitTelemetry(false);
  }

  public captureFrame(label: string, checkpointId?: string): void {
    this.callbacks.onFrameCapture?.(label, checkpointId);
  }

  private emitTelemetry(force: boolean): void {
    const now = performance.now();
    if (!force && now - this.lastTelemetryEmit < 90) return;
    this.lastTelemetryEmit = now;
    this.callbacks.onTelemetry({
      tokensPerSec: Math.round(this.ewmaTokPerSec),
      totalTokens: Math.round(this.totalTokens),
      ttftMs: this.ttftMs,
      activeStreams: this.activeStreams,
      state: this.state,
    });
  }
}
