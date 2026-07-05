// `role="alert"` announces this immediately (unlike aria-live="polite"),
// appropriate for something the user needs to react to. `onRetry` is
// optional — not every error is retryable (e.g. a 400 validation error
// isn't fixed by clicking "retry"), so callers only pass it when it is.
export function ErrorBanner({ message, onRetry }) {
  return (
    <div className="state-panel state-panel--error" role="alert">
      <p>{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="button button--secondary">
          Retry
        </button>
      )}
    </div>
  );
}
