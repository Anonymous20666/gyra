import type { DemoMeta } from "@/src/lib/demoTypes";
import { DEMO_1_META, runDemo1 } from "./demo1";
import { DEMO_2_META, runDemo2 } from "./demo2";
import { DEMO_3_META, runDemo3 } from "./demo3";
import { DEMO_4_META, runDemo4 } from "./demo4";
import { DEMO_5_META, runDemo5 } from "./demo5";
import { DEMO_6_META, runDemo6 } from "./demo6";
import { DEMO_7_META, runDemo7 } from "./demo7";
import { DEMO_8_META, runDemo8 } from "./demo8";
import { DEMO_9_META, runDemo9 } from "./demo9";
import { DEMO_10_META, runDemo10 } from "./demo10";

export const DEMOS: DemoMeta[] = [
  DEMO_1_META,
  DEMO_2_META,
  DEMO_3_META,
  DEMO_4_META,
  DEMO_5_META,
  DEMO_6_META,
  DEMO_7_META,
  DEMO_8_META,
  DEMO_9_META,
  DEMO_10_META,
];

const RUNNERS: Record<string, (runId: number) => Promise<void>> = {
  demo1: runDemo1,
  demo2: runDemo2,
  demo3: runDemo3,
  demo4: runDemo4,
  demo5: runDemo5,
  demo6: runDemo6,
  demo7: runDemo7,
  demo8: runDemo8,
  demo9: runDemo9,
  demo10: runDemo10,
};

export function getDemoRunner(demoId: string): (runId: number) => Promise<void> {
  return RUNNERS[demoId] ?? runDemo1;
}
