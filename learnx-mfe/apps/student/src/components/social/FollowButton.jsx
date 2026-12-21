import { useRef, useState } from 'react';
import { socialService } from '@shared/services/socialService.js';

export function FollowButton({
  studentId,
  isFollowing,
  isOwnProfile = false,
  disabled = false,
  onToggle,
}) {
  const [submitting, setSubmitting] = useState(false);
  const inFlightRef = useRef(false);

  if (isOwnProfile) {
    return null;
  }

  async function handleClick() {
    if (inFlightRef.current || disabled) return;
    inFlightRef.current = true;
    setSubmitting(true);
    const nextFollowing = !isFollowing;
    try {
      if (onToggle) {
        await onToggle({ studentId, nextFollowing });
      } else if (nextFollowing) {
        await socialService.followStudent(studentId);
      } else {
        await socialService.unfollowStudent(studentId);
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <button
      type="button"
      className={`button ${isFollowing ? 'secondary' : ''}`}
      aria-pressed={Boolean(isFollowing)}
      disabled={disabled || submitting}
      onClick={handleClick}
    >
      {submitting ? 'Updating...' : isFollowing ? 'Following' : 'Follow'}
    </button>
  );
}
