import React, { useEffect, useState } from 'react';
import { getStoreInitials } from '../lib/checkoutFlow';

interface StoreBrandAvatarProps {
  name: string;
  nameEn?: string;
  logoUrl?: string;
  logoDataUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  testId?: string;
}

/**
 * Displays merchant's uploaded (square-cropped) or linked logo cleanly.
 * If missing or if the image fails to load, falls back immediately to a styled
 * initial badge — never renders a broken image icon.
 */
export const StoreBrandAvatar: React.FC<StoreBrandAvatarProps> = ({
  name,
  nameEn,
  logoUrl,
  logoDataUrl,
  size = 'md',
  testId,
}) => {
  const uploadedSrc = (logoDataUrl && logoDataUrl.trim()) || '';
  const linkedSrc = (logoUrl && logoUrl.trim()) || '';
  const src = uploadedSrc || linkedSrc;
  const isSquareUpload = Boolean(uploadedSrc);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  useEffect(() => {
    setFailedSrc(null);
  }, [src]);

  const showImage = Boolean(src) && failedSrc !== src;
  const initials = getStoreInitials(name, nameEn);

  const dims =
    size === 'xs'
      ? 'w-5 h-5 rounded-md text-[10px]'
      : size === 'sm'
        ? 'w-9 h-9 rounded-xl text-xs'
        : size === 'lg'
          ? 'w-14 h-14 rounded-2xl text-lg'
          : 'w-12 h-12 rounded-2xl text-sm';

  if (showImage) {
    return (
      <div
        data-testid={testId}
        data-avatar-mode="image"
        className={`${dims} bg-white border border-slate-200/90 shadow-xs overflow-hidden flex items-center justify-center shrink-0 ${
          isSquareUpload ? '' : 'p-1'
        }`}
      >
        <img
          src={src}
          alt={name || nameEn || 'স্টোর লোগো'}
          referrerPolicy="no-referrer"
          decoding="async"
          className={isSquareUpload ? 'w-full h-full object-cover' : 'w-full h-full object-contain'}
          onError={() => setFailedSrc(src)}
        />
      </div>
    );
  }

  return (
    <div
      data-testid={testId}
      data-avatar-mode="initials"
      className={`${dims} bg-slate-900 text-white font-bold tracking-tight flex items-center justify-center shrink-0 shadow-xs select-none`}
      aria-label={name || nameEn || initials}
    >
      {initials}
    </div>
  );
};
