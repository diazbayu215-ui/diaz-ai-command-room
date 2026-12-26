import type { ButtonHTMLAttributes, ReactNode } from 'react';

const VARIANTS = {
  primary: 'bg-final text-on-final hover:opacity-90',
  secondary: 'border border-line bg-raised text-text hover:border-edge',
  quiet: 'text-muted hover:bg-raised hover:text-text',
  danger: 'bg-bad text-bg hover:opacity-90',
} as const;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function Button({ variant = 'secondary', className = '', type = 'button', ...rest }: ButtonProps & { variant?: keyof typeof VARIANTS }) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-45 ${VARIANTS[variant]} ${className}`}
      {...rest}
    />
  );
}

/** A square button with only an icon; `label` names it for screen readers and as a tooltip. */
export function IconButton({ label, className = '', type = 'button', children, ...rest }: ButtonProps & { label: string; children: ReactNode }) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-grid size-11 shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-raised hover:text-text disabled:pointer-events-none disabled:opacity-45 ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
