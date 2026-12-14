import React, { useId, useRef, useState } from 'react';
import { AlertCircle, ImagePlus, Trash2 } from 'lucide-react';
import { compressLogoFileToDataUrl } from '../lib/checkoutFlow';
import { StoreBrandAvatar } from './PaymentMethodMarks';

interface StoreLogoUploaderProps {
  name: string;
  nameEn?: string;
  logoDataUrl: string;
  logoUrl?: string;
  disabled?: boolean;
  onChangeLogoDataUrl: (nextDataUrl: string) => void;
  onRemoveLogo?: () => void;
  testIdPrefix?: string;
}

export const StoreLogoUploader: React.FC<StoreLogoUploaderProps> = ({
  name,
  nameEn,
  logoDataUrl,
  logoUrl = '',
  disabled = false,
  onChangeLogoDataUrl,
  onRemoveLogo,
  testIdPrefix = 'store-logo',
}) => {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const hasAnyLogo = Boolean(logoDataUrl.trim() || logoUrl.trim());

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    try {
      const croppedSquareDataUrl = await compressLogoFileToDataUrl(file);
      onChangeLogoDataUrl(croppedSquareDataUrl);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'লোগো আপলোড করা যায়নি।');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemove = () => {
    setUploadError(null);
    if (onRemoveLogo) {
      onRemoveLogo();
    } else {
      onChangeLogoDataUrl('');
    }
  };

  return (
    <div className="space-y-2.5" data-testid={`${testIdPrefix}-uploader`}>
      <div className="flex items-center gap-3.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
        <StoreBrandAvatar
          name={name || 'আমার শপ'}
          nameEn={nameEn}
          logoUrl={logoUrl}
          logoDataUrl={logoDataUrl}
          size="lg"
          testId={`${testIdPrefix}-preview`}
        />

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              id={inputId}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              disabled={disabled || uploading}
              data-testid={`${testIdPrefix}-file-input`}
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <label
              htmlFor={inputId}
              data-testid={`${testIdPrefix}-pick-btn`}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer transition-colors ${
                disabled || uploading ? 'opacity-50 pointer-events-none' : ''
              }`}
            >
              <ImagePlus className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
              <span>
                {uploading
                  ? 'ক্রপ হচ্ছে…'
                  : logoDataUrl.trim()
                    ? 'লোগো পরিবর্তন'
                    : 'লোগো আপলোড'}
              </span>
            </label>

            {hasAnyLogo && !disabled && (
              <button
                type="button"
                data-testid={`${testIdPrefix}-remove-btn`}
                onClick={handleRemove}
                className="inline-flex items-center gap-1 min-h-[38px] px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>লোগো সরান</span>
              </button>
            )}
          </div>

          <p className="text-[11px] text-slate-600 leading-snug">
            স্বয়ংক্রিয় ১:১ বর্গাকার ক্রপ ও প্রিভিউ · PNG, JPG বা WebP (সর্বোচ্চ ৫ মেগাবাইট)
          </p>
        </div>
      </div>

      {uploadError && (
        <div
          data-testid={`${testIdPrefix}-error`}
          className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{uploadError}</span>
        </div>
      )}
    </div>
  );
};
