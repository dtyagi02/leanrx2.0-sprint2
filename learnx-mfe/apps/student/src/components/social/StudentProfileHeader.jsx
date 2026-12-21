import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@shared/components/Badge.jsx';
import { Card } from '@shared/components/Card.jsx';
import { Modal } from '@shared/components/Modal.jsx';
import { socialService } from '@shared/services/socialService.js';
import { FollowButton } from './FollowButton.jsx';

function getInitials(name, username) {
  const source = (name || username || 'S').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function StudentProfileHeader({
  profile,
  onProfileUpdated,
  onFollowToggle,
  followError,
}) {
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState(profile?.name ?? '');
  const [bioDraft, setBioDraft] = useState(profile?.bio ?? '');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (editing && profile) {
      setNameDraft(profile.name ?? '');
      setBioDraft(profile.bio ?? '');
      setFormError('');
    }
  }, [editing, profile]);

  async function handleSave(event) {
    event.preventDefault();
    const trimmedName = nameDraft.trim();
    const trimmedBio = bioDraft.trim();

    if (!trimmedName) {
      setFormError('Name is required');
      return;
    }
    if (trimmedName.length > 100) {
      setFormError('Name must be at most 100 characters');
      return;
    }
    if (trimmedBio.length > 300) {
      setFormError('Bio must be at most 300 characters');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      const updated = await socialService.updateMyProfile({
        name: trimmedName,
        bio: trimmedBio,
      });
      onProfileUpdated?.(updated);
      setEditing(false);
    } catch (err) {
      setFormError(err.message || 'Unable to update profile');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="stack">
      <div className="row" style={{ alignItems: 'flex-start', borderBottom: 0, padding: 0 }}>
        <div className="student-identity">
          <div className="student-avatar" aria-hidden="true">
            {getInitials(profile.name, profile.username)}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0 }}>{profile.name || profile.username}</h2>
              <Badge tone="muted">{profile.isOwnProfile ? 'You' : 'Student'}</Badge>
            </div>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              @{profile.username}
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {profile.isOwnProfile ? (
            <button
              type="button"
              className="button secondary"
              onClick={() => setEditing(true)}
            >
              Edit Profile
            </button>
          ) : (
            <FollowButton
              studentId={profile.id}
              isFollowing={profile.isFollowing}
              isOwnProfile={false}
              onToggle={onFollowToggle}
            />
          )}
        </div>
      </div>

      <p style={{ margin: 0 }}>
        {profile.bio ? profile.bio : <span className="muted">No bio added yet.</span>}
      </p>

      {followError && (
        <p className="error-text" role="alert" style={{ margin: 0 }}>
          {followError}
        </p>
      )}

      <div className="chip-row" style={{ gap: 16 }}>
        <Link
          to={`/student/profile/${profile.id}/followers`}
          style={{ textDecoration: 'none', color: 'inherit' }}
        >
          <strong>{profile.followersCount ?? 0}</strong>{' '}
          <span className="muted">Followers</span>
        </Link>
        <Link
          to={`/student/profile/${profile.id}/following`}
          style={{ textDecoration: 'none', color: 'inherit' }}
        >
          <strong>{profile.followingCount ?? 0}</strong>{' '}
          <span className="muted">Following</span>
        </Link>
        <span>
          <strong>{profile.postsCount ?? 0}</strong>{' '}
          <span className="muted">Posts</span>
        </span>
      </div>

      {editing && (
        <Modal
          titleId="edit-profile-modal-title"
          title="Edit Profile"
          onClose={() => {
            if (!saving) setEditing(false);
          }}
        >
          <form className="stack" onSubmit={handleSave} noValidate>
            <div className="field">
              <label htmlFor="profile-username-readonly">Username</label>
              <input
                id="profile-username-readonly"
                type="text"
                value={`@${profile.username}`}
                disabled
                readOnly
              />
              <small className="muted">Username cannot be changed.</small>
            </div>

            <div className="field">
              <label htmlFor="profile-name-input">Name</label>
              <input
                id="profile-name-input"
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                maxLength={100}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="profile-bio-input">Bio</label>
              <textarea
                id="profile-bio-input"
                value={bioDraft}
                onChange={(e) => setBioDraft(e.target.value)}
                maxLength={300}
                placeholder="Tell classmates what you are learning..."
              />
              <small className="muted">{bioDraft.trim().length} / 300</small>
            </div>

            {formError && (
              <p className="error-text" role="alert" style={{ margin: 0 }}>
                {formError}
              </p>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                className="button secondary"
                disabled={saving}
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
              <button type="submit" className="button" disabled={saving}>
                {saving ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </Card>
  );
}
