export function Problem({ message, action, onAction }: { message: string; action: string; onAction: () => void }) {
  return (
    <section className="sheet narrow">
      <p className="error" role="alert">
        {message}
      </p>
      <button className="secondary" onClick={onAction}>
        {action}
      </button>
    </section>
  );
}
