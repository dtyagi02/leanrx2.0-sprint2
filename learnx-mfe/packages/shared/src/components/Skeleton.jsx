// A loading placeholder. Renders `count` skeleton rows/cards of `height`.
export function Skeleton({ count = 3, height = 60 }) {
  return (
    <div className="list" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="skeleton" style={{ height }} />
      ))}
    </div>
  );
}
