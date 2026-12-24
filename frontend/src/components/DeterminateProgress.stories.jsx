import DeterminateProgress from "./DeterminateProgress";

export default {
  title: "Components/DeterminateProgress",
  component: DeterminateProgress,
};

export const HalfComplete = { args: { value: 50, max: 100, label: "Uploading…" } };
export const NearComplete = { args: { value: 90, max: 100, label: "Processing…", showPercent: true } };
export const Done = { args: { value: 100, max: 100, label: "Complete", showPercent: true } };
