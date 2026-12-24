import LoadingSpinner from "./LoadingSpinner";

export default {
  title: "Components/LoadingSpinner",
  component: LoadingSpinner,
};

export const Default = { args: { size: 16, label: "Loading…" } };
export const Large = { args: { size: 24, label: "Loading data…" } };
export const InButton = {
  render: () => (
    <button className="btn btn-primary" disabled style={{ display: "inline-flex", gap: "0.5rem", alignItems: "center" }}>
      <LoadingSpinner size={14} label="Saving…" />
      Saving…
    </button>
  ),
};
