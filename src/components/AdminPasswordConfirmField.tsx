import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, ShieldAlert } from 'lucide-react';

interface AdminPasswordConfirmFieldProps {
  value: string;
  onChange: (val: string) => void;
  disabled?: boolean;
  label?: string;
  helperText?: string;
  inputId?: string;
  onSubmitEnter?: () => void;
}

export const AdminPasswordConfirmField: React.FC<AdminPasswordConfirmFieldProps> = ({
  value,
  onChange,
  disabled = false,
  label = 'Password ya Msimamizi Mkuu (Admin)',
  helperText = 'Kwa usalama wa kumbukumbu za ofisi, andika password ya Admin Mkuu kuthibitisha kufuta.',
  inputId = 'admin-delete-password',
  onSubmitEnter,
}) => {
  const [showPassword, setShowPassword] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="p-3.5 rounded-xl bg-red-50/75 border-2 border-red-200 space-y-2">
      <label
        htmlFor={inputId}
        className="flex items-center gap-1.5 text-xs font-bold text-red-900"
      >
        <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
        <span>{label}</span>
      </label>
      <div className="relative">
        <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={inputRef}
          id={inputId}
          name={`admin_confirm_${inputId}`}
          type={showPassword ? 'text' : 'password'}
          value={value}
          disabled={disabled}
          required
          autoComplete="new-password"
          data-lpignore="true"
          data-1p-ignore="true"
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && onSubmitEnter && value.trim() && !disabled) {
              e.preventDefault();
              onSubmitEnter();
            }
          }}
          placeholder="Andika password ya Admin Mkuu hapa..."
          className="w-full h-10 pl-9 pr-10 text-xs font-medium bg-white border border-red-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:border-red-600 disabled:opacity-60"
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setShowPassword((prev) => !prev)}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 rounded"
          aria-label={showPassword ? 'Ficha nenosiri' : 'Onyesha nenosiri'}
        >
          {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
      </div>
      <p className="text-[11px] text-red-800/90 leading-snug">{helperText}</p>
    </div>
  );
};
