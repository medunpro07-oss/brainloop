import { resolve } from "node:path";

export const guideRoot = resolve(process.cwd(), "..");

export const guideAssets = new Map<string, string>([
  ...["overview-desktop", "monitoring-replay-desktop", "events-desktop", "adaptive-desktop", "chat-desktop", "logs-desktop"]
    .map((name): [string, string] => [name + ".png", "docs/screenshots/" + name + ".png"]),
  ["research-pipeline.svg", "docs/diagrams/research-pipeline.svg"],
  ["rl-sandbox.svg", "docs/diagrams/rl-sandbox.svg"],
  ...["SCIENTIFIC_METHODS", "MODEL_CARD", "DATASET_MANIFEST", "LIMITATIONS", "DEMO_GUIDE", "AUDIT_RESOLUTION", "README", "THIRD_PARTY_NOTICES", "CONTRIBUTING", "TEST_REPORT"]
    .map((name): [string, string] => [name + ".md", name + ".md"]),
  ["FIELD_GUIDE.md", "docs/FIELD_GUIDE.md"],
  ["demo_train.json", "artifacts/demo_train.json"],
  ["chbmit_expanded.json", "artifacts/chbmit_expanded.json"],
]);
