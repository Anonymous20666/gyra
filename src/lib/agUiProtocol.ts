import { EventType, PROTOCOL_VERSION, type BaseEvent } from "@ag-ui/core";

export interface GyraAgUiEvent extends BaseEvent {
  id: string;
  agent?: "main" | "option-a" | "option-b" | "browser-use";
  summary?: string;
  payload?: Record<string, unknown>;
}

type Listener = (event: GyraAgUiEvent) => void;

/**
 * Standardized AG-UI (@ag-ui/core) event bus powering Vinsin's unified single-chat
 * workspace, Dual Option A/B parallel streams, and browser-use CDP telemetry.
 */
class GyraAgUiBus {
  public readonly protocolVersion = PROTOCOL_VERSION;
  private events: GyraAgUiEvent[] = [];
  private listeners = new Set<Listener>();
  private readonly maxEvents = 250;

  public emit(
    type: EventType,
    opts?: {
      agent?: GyraAgUiEvent["agent"];
      summary?: string;
      payload?: Record<string, unknown>;
    },
  ): GyraAgUiEvent {
    const ev: GyraAgUiEvent = {
      id: `agui-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type,
      timestamp: Date.now(),
      agent: opts?.agent ?? "main",
      summary: opts?.summary,
      payload: opts?.payload,
    };
    this.events.push(ev);
    if (this.events.length > this.maxEvents) {
      this.events = this.events.slice(-this.maxEvents);
    }
    for (const listener of this.listeners) {
      listener(ev);
    }
    return ev;
  }

  public getRecent(limit = 40): GyraAgUiEvent[] {
    return this.events.slice(-limit);
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public clear(): void {
    this.events = [];
  }
}

export const gyraAgUi = new GyraAgUiBus();
export { EventType, PROTOCOL_VERSION };
