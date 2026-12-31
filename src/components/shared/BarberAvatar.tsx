import React, { useState } from 'react';

interface BarberAvatarProps {
  name: string;
  avatarUrl?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  activeRing?: boolean;
}

const sizeClasses = {
  sm: 'w-9 h-9 text-xs',
  md: 'w-12 h-12 text-sm',
  lg: 'w-16 h-16 text-base',
  xl: 'w-22 h-22 text-xl'
};

export const BarberAvatar: React.FC<BarberAvatarProps> = ({
  name,
  avatarUrl,
  size = 'md',
  activeRing = false
}) => {
  const [imgError, setImgError] = useState(false);

  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  return (
    <div
      className={`relative rounded-2xl overflow-hidden shrink-0 flex items-center justify-center font-display font-bold tracking-wider bg-gradient-to-br from-zinc-800 via-zinc-900 to-black text-white border ${
        activeRing
          ? 'border-crimson ring-2 ring-crimson/35'
          : 'border-black/10 dark:border-white/15'
      } ${size === 'xl' ? 'w-20 h-20 text-xl' : sizeClasses[size]}`}
    >
      {avatarUrl && !imgError ? (
        <img
          src={avatarUrl}
          alt={name}
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
          loading="lazy"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-crimson/30 via-zinc-900 to-cobalt/30 text-white">
          {initials || 'IB'}
        </div>
      )}
    </div>
  );
};
