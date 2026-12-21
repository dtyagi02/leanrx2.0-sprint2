export function FeedPagination({
  hasNextPage = false,
  loadingMore = false,
  error = null,
  onLoadMore,
  label = 'Load more',
}) {
  if (!hasNextPage && !error) {
    return null;
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      {error && (
        <p className="error-text" role="alert" style={{ margin: 0 }}>
          {error.message || String(error)}
        </p>
      )}
      {hasNextPage && (
        <div>
          <button
            type="button"
            className="button secondary"
            disabled={loadingMore}
            onClick={onLoadMore}
          >
            {loadingMore ? 'Loading...' : label}
          </button>
        </div>
      )}
    </div>
  );
}

