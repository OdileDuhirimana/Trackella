// Shared loading indicator. `role="status"` + `aria-live="polite"` means
// screen readers announce the loading state without stealing focus — the
// same accessibility bar applied to every state component here (see
// ErrorBanner, EmptyState).
export function LoadingSpinner({ label = 'Loading…' }) {
  return (
    <div className="state-panel" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
