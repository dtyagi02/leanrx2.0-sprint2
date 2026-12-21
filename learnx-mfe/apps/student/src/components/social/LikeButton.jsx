import { Heart } from 'lucide-react';

export function LikeButton({
  liked = false,
  count = 0,
  pending = false,
  disabled = false,
  onToggle,
}) {
  const normalizedCount = Math.max(0, Number(count ?? 0));
  const isDisabled = Boolean(disabled || pending || typeof onToggle !== 'function');

  return (
    <button
      type="button"
      className={liked ? 'button' : 'button secondary'}
      aria-pressed={Boolean(liked)}
      disabled={isDisabled}
      title={disabled ? 'Archived subject is read-only' : undefined}
      onClick={onToggle}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 10px',
        fontSize: '0.85rem',
        minHeight: 'unset',
      }}
    >
      <Heart
        size={15}
        aria-hidden="true"
        fill={liked ? 'currentColor' : 'none'}
      />
      <span>{liked ? 'Liked' : 'Like'}</span>
      <span>{normalizedCount}</span>
    </button>
  );
}
