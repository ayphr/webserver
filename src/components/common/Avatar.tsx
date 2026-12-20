import { useState } from 'react';
import { IconPhotoOff } from '@tabler/icons-react';
import './Identity.css';
import { API_BASE_URL } from '../../lib/api';
import { API_VERSION } from '../../lib/api/generated/routes';

export interface AvatarProps {
  username: string;
  avatarUrl?: string;
  size?: number;
  className?: string;
}

/** Stored accounts can still hold avatar URLs from before the API was versioned. */
function withApiVersion(url: string): string {
  return url.replace(/^\/api\/(?!v\d+\/)/, `/api/${API_VERSION}/`);
}

function resolveAvatarUrl(avatarUrl: string): string {
  const normalized = withApiVersion(avatarUrl);
  return /^https?:\/\//i.test(normalized) ? normalized : `${API_BASE_URL}${normalized}`;
}

export const Avatar = ({ username, avatarUrl, size = 28, className = '' }: AvatarProps) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const style = { width: size, height: size };
  const resolvedUrl = avatarUrl ? resolveAvatarUrl(avatarUrl) : null;

  if (resolvedUrl && failedUrl !== resolvedUrl) {
    return (
      <img
        className={`avatar ${className}`}
        style={style}
        src={resolvedUrl}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(resolvedUrl)}
      />
    );
  }

  if (resolvedUrl && failedUrl === resolvedUrl) {
    const iconSize = Math.max(12, Math.round(size * 0.48));
    return (
      <span
        className={`avatar avatar--error ${className}`}
        style={style}
        role="img"
        aria-label={`${username || 'User'} avatar failed to load`}
        title="Avatar failed to load"
      >
        <IconPhotoOff size={iconSize} strokeWidth={1.5} aria-hidden="true" />
      </span>
    );
  }

  const initial = username.trim().charAt(0).toUpperCase() || '?';

  return (
    <span
      className={`avatar avatar--fallback ${className}`}
      style={{ ...style, fontSize: Math.round(size * 0.42) }}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
};
