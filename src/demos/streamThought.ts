import { useCodingStore } from "@/src/lib/workspaceStore";

/**
 * Streams an Antigravity Remote-style live AI thought commentary trace into an assistant message,
 * recording real elapsed duration and cleanly collapsing once complete.
 */
export async function streamThought(
  runId: number,
  msgId: string,
  commentary: string,
  label = "Thinking",
): Promise<void> {
  const orch = useCodingStore.getState().orchestrator;
  if (orch.isCancelled(runId)) return;

  const startedAt = performance.now();

  useCodingStore.getState().updateMessage(msgId, (m) => ({
    ...m,
    thought: {
      text: "",
      durationSec: 0,
      isStreaming: true,
      label,
    },
  }));

  await orch.streamText(
    runId,
    commentary,
    (acc) => {
      const elapsedSec = Math.max(0.2, (performance.now() - startedAt) / 1000);
      useCodingStore.getState().updateMessage(msgId, (m) => ({
        ...m,
        thought: {
          text: acc,
          durationSec: elapsedSec,
          isStreaming: true,
          label,
        },
      }));
    },
    { baseTokPerSec: 155, chunkMin: 8, chunkMax: 22 },
  );

  if (orch.isCancelled(runId)) return;

  const finalSec = Math.max(0.8, Number(((performance.now() - startedAt) / 1000).toFixed(1)));
  useCodingStore.getState().updateMessage(msgId, (m) => ({
    ...m,
    thought: {
      text: commentary,
      durationSec: finalSec,
      isStreaming: false,
      label,
    },
  }));
}
