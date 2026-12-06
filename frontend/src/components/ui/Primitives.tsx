import React from 'react';
import { X, AlertTriangle, CheckCircle2, Info } from 'lucide-react';

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
}> = ({ children, className = '', onClick }) => (
  <div
    onClick={onClick}
    className={`bg-[#111827] border border-slate-800/80 rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.4)] ${
      onClick ? 'cursor-pointer hover:border-slate-700 transition-colors' : ''
    } ${className}`}
  >
    {children}
  </div>
);

export type BadgeTone = 'success' | 'warning' | 'error' | 'info' | 'purple' | 'neutral';

const TONE_CLASSES: Record<BadgeTone, string> = {
  success: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  warning: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  error: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
  info: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  purple: 'bg-violet-500/10 text-violet-400 border-violet-500/20',
  neutral: 'bg-slate-500/10 text-slate-300 border-slate-500/20',
};

export const Badge: React.FC<{
  children: React.ReactNode;
  tone?: BadgeTone;
  dot?: boolean;
  className?: string;
}> = ({ children, tone = 'neutral', dot = false, className = '' }) => (
  <span
    className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium rounded-md border ${TONE_CLASSES[tone]} ${className}`}
  >
    {dot && (
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          tone === 'success'
            ? 'bg-emerald-400'
            : tone === 'warning'
            ? 'bg-amber-400'
            : tone === 'error'
            ? 'bg-rose-400'
            : tone === 'info'
            ? 'bg-blue-400'
            : tone === 'purple'
            ? 'bg-violet-400'
            : 'bg-slate-400'
        }`}
      />
    )}
    {children}
  </span>
);

export function statusTone(status: string): BadgeTone {
  const s = (status || '').toLowerCase();
  if (['active', 'completed', 'connected', 'approved', 'indexed', 'fresh', 'success', 'passed'].includes(s))
    return 'success';
  if (['pending', 'pending_approval', 'awaiting_approval', 'warning', 'degraded', 'flagged', 'processing'].includes(s))
    return 'warning';
  if (['failed', 'blocked', 'rejected', 'error', 'critical', 'high'].includes(s))
    return 'error';
  if (['running', 'mcp'].includes(s)) return 'info';
  return 'neutral';
}

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
    size?: 'sm' | 'md';
  }
> = ({ variant = 'primary', size = 'md', className = '', children, ...props }) => {
  const variants = {
    primary: 'bg-[#3B82F6] hover:bg-blue-500 text-white border border-blue-500/50 shadow-sm',
    secondary: 'bg-[#151E2D] hover:bg-[#1B2638] text-slate-200 border border-slate-700/80',
    ghost: 'bg-transparent hover:bg-[#151E2D] text-slate-300 border border-transparent',
    danger: 'bg-rose-600/90 hover:bg-rose-500 text-white border border-rose-500/50',
  };
  const sizes = {
    sm: 'px-2.5 py-1.5 text-xs',
    md: 'px-3.5 py-2 text-sm',
  };
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 font-medium rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
    >
      {children}
    </button>
  );
};

export const Sparkline: React.FC<{ data: number[]; color?: string }> = ({
  data,
  color = '#3B82F6',
}) => {
  const vals = data.length >= 2 ? data : [4, 6, 5, 8, 7, 10];
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const width = 80;
  const height = 26;
  const points = vals
    .map((v, i) => {
      const x = (i / (vals.length - 1)) * width;
      const y = height - ((v - min) / span) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={width} height={height} className="overflow-visible shrink-0">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
};

export const StatCard: React.FC<{
  label: string;
  value: string | number;
  delta?: string;
  deltaPositive?: boolean;
  comparison?: string;
  sparkline?: number[];
  sparkColor?: string;
  icon?: React.ReactNode;
}> = ({
  label,
  value,
  delta,
  deltaPositive = true,
  comparison = 'vs prev 30d',
  sparkline = [10, 14, 12, 18, 16, 22, 24],
  sparkColor = '#3B82F6',
  icon,
}) => (
  <Card className="p-4 flex flex-col justify-between gap-3">
    <div className="flex items-center justify-between">
      <span className="text-xs font-medium text-slate-400 tracking-wide">{label}</span>
      {icon && <div className="text-slate-400">{icon}</div>}
    </div>
    <div className="flex items-end justify-between gap-2">
      <div>
        <div className="text-2xl font-semibold text-slate-50 tabular-nums tracking-tight">{value}</div>
        {delta && (
          <div className="flex items-center gap-1.5 mt-1 text-xs">
            <span className={deltaPositive ? 'text-emerald-400 font-medium' : 'text-rose-400 font-medium'}>
              {delta}
            </span>
            <span className="text-slate-500">{comparison}</span>
          </div>
        )}
      </div>
      <Sparkline data={sparkline} color={sparkColor} />
    </div>
  </Card>
);

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidth = 'max-w-2xl', children }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div
        className={`w-full ${maxWidth} bg-[#111827] border border-slate-800 rounded-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col`}
      >
        <div className="flex items-start justify-between px-5 py-4 border-b border-slate-800/80">
          <div>
            <h3 className="text-base font-semibold text-slate-100">{title}</h3>
            {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

export const Drawer: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, children }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-[#0B1019] border-l border-slate-800 h-full flex flex-col shadow-2xl">
        <div className="flex items-start justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-100">{title}</h3>
            {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
};

export const Tabs: React.FC<{
  tabs: { id: string; label: string; count?: number }[];
  active: string;
  onChange: (id: string) => void;
}> = ({ tabs, active, onChange }) => (
  <div className="flex items-center gap-1 border-b border-slate-800/90 overflow-x-auto">
    {tabs.map((t) => {
      const isActive = t.id === active;
      return (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={`px-3.5 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 transition-colors flex items-center gap-2 ${
            isActive
              ? 'border-[#3B82F6] text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <span>{t.label}</span>
          {t.count !== undefined && (
            <span className="px-1.5 py-0.5 text-[10px] rounded bg-[#151E2D] text-slate-400 tabular-nums">
              {t.count}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

export const Skeleton: React.FC<{ className?: string }> = ({ className = 'h-6 w-full' }) => (
  <div className={`animate-pulse bg-slate-800/70 rounded-lg ${className}`} />
);

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center text-center py-12 px-4 border border-dashed border-slate-800 rounded-xl bg-[#0B1019]/50">
    <div className="w-11 h-11 rounded-xl bg-[#151E2D] border border-slate-800 flex items-center justify-center text-slate-400 mb-3">
      {icon}
    </div>
    <h4 className="text-sm font-semibold text-slate-200">{title}</h4>
    <p className="text-xs text-slate-400 mt-1 max-w-md">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const ToastContainer: React.FC<{
  toasts: { id: string; title: string; description?: string; variant: string }[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => (
  <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 w-80 pointer-events-none">
    {toasts.map((t) => (
      <div
        key={t.id}
        className="pointer-events-auto flex items-start gap-2.5 p-3.5 rounded-xl bg-[#151E2D] border border-slate-700/80 shadow-xl"
      >
        {t.variant === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />}
        {t.variant === 'error' && <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />}
        {t.variant === 'warning' && <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />}
        {t.variant === 'info' && <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />}
        <div className="flex-1 min-w-0">
          <div className="text-xs font-medium text-slate-100">{t.title}</div>
          {t.description && <div className="text-[11px] text-slate-400 mt-0.5">{t.description}</div>}
        </div>
        <button onClick={() => onDismiss(t.id)} className="text-slate-500 hover:text-slate-300">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    ))}
  </div>
);

export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ open, title, message, confirmLabel = 'Confirm', onConfirm, onCancel }) => (
  <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
    <div className="space-y-4">
      <p className="text-xs text-slate-300 leading-relaxed">{message}</p>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="danger" size="sm" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </div>
  </Modal>
);
