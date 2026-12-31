import React, { useEffect, useState } from 'react';
import {
  Ticket,
  X,
  MessageCircle,
  ExternalLink,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Unlock,
} from 'lucide-react';
import { useMovieContext } from '../context/MovieContext';
import { VOUCHER_PLANS } from '../types';
import { WHATSAPP_BUY_VOUCHER_URL, WHATSAPP_LOCAL_NUMBER } from '../lib/whatsapp';

interface VoucherUnlockPanelProps {
  onUnlocked?: () => void;
  onClose?: () => void;
  compact?: boolean;
  title?: string;
}

const WHATSAPP_URL = WHATSAPP_BUY_VOUCHER_URL;

export const VoucherUnlockPanel: React.FC<VoucherUnlockPanelProps> = ({
  onUnlocked,
  onClose,
  compact = false,
  title = 'Subscribe to Watch',
}) => {
  const { redeemVoucherCode } = useMovieContext();
  const [codeInput, setCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [unlockedUntilText, setUnlockedUntilText] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setUnlockedUntilText('');
    setSubmitting(true);

    try {
      const res = await redeemVoucherCode(codeInput);
      if (res.success && res.expiresFormatted) {
        setUnlockedUntilText(`Unlocked until ${res.expiresFormatted}`);
        setCodeInput('');
        if (onUnlocked) {
          setTimeout(() => {
            onUnlocked();
          }, 900);
        }
      } else {
        setErrorMsg(
          res.error || `Code already used or invalid. Buy new code on WhatsApp ${WHATSAPP_LOCAL_NUMBER}`
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 text-left">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-[#E50914]/15 border border-[#E50914]/40 flex items-center justify-center text-[#E50914] shrink-0">
          <Ticket className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-white font-['Outfit'] tracking-tight">
            {title}
          </h2>
          <p className="text-xs text-gray-400">
            Buy a voucher code via WhatsApp &amp; enter it below to unlock instantly.
          </p>
        </div>
      </div>

      {/* 3 Prices */}
      <div className={`grid grid-cols-3 gap-2 ${compact ? 'text-[11px]' : 'text-xs'}`}>
        {VOUCHER_PLANS.map((plan) => (
          <div
            key={plan.id}
            className="rounded-xl bg-[#181822] border border-white/10 p-2.5 text-center space-y-0.5"
          >
            <p className="font-extrabold text-white">{plan.label}</p>
            <p className="text-[#25D366] font-extrabold tabular-nums">
              {plan.priceUgx.toLocaleString()} UGX
            </p>
          </div>
        ))}
      </div>

      {unlockedUntilText ? (
        <div className="p-4 rounded-2xl bg-emerald-950/60 border border-[#25D366]/50 text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 text-[#25D366] mx-auto" />
          <p className="text-sm sm:text-base font-extrabold text-white">{unlockedUntilText}</p>
          <p className="text-xs text-emerald-200">
            Subscription active. Enjoy unlimited Movies, TV Shows &amp; Live TV!
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-gray-300 mb-1.5">
              Enter Voucher Code
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={codeInput}
                onChange={(e) => {
                  setErrorMsg('');
                  setCodeInput(e.target.value.toUpperCase());
                }}
                placeholder="KART-3D-XXXX"
                autoComplete="off"
                className="flex-1 bg-black/60 text-white px-3.5 py-2.5 rounded-xl border border-white/15 focus:outline-none focus:border-[#E50914] font-mono text-sm font-bold tracking-wider uppercase placeholder:text-gray-500"
              />
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 rounded-xl bg-[#E50914] hover:bg-red-700 disabled:opacity-50 text-white font-extrabold text-xs sm:text-sm shadow-lg shadow-red-600/30 flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer shrink-0"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Unlock className="w-4 h-4" />
                )}
                <span>Unlock</span>
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-xs text-red-200 font-semibold">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </form>
      )}

      <div className="flex flex-col gap-2 pt-1">
        <a
          href={WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full py-2.5 px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-black font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#25D366]/20 transition-all active:scale-95"
        >
          <MessageCircle className="w-4 h-4" />
          <span>Buy Code on WhatsApp: {WHATSAPP_LOCAL_NUMBER}</span>
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
        </a>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white font-bold text-xs transition-colors cursor-pointer"
          >
            {unlockedUntilText ? 'Continue Watching' : 'Close'}
          </button>
        )}
      </div>
    </div>
  );
};

interface SubscriptionLockedModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SubscriptionLockedModal: React.FC<SubscriptionLockedModalProps> = ({
  isOpen,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Enter Voucher Code to Subscribe"
      onClick={onClose}
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 font-['Plus_Jakarta_Sans']"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md rounded-3xl bg-[#111116] border border-white/10 shadow-2xl p-5 sm:p-7"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close popup"
          className="absolute top-4 right-4 p-1.5 rounded-full bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <VoucherUnlockPanel onUnlocked={onClose} onClose={onClose} />
      </div>
    </div>
  );
};
