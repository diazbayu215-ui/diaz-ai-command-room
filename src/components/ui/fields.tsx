'use client';

import { useId, useState, type ReactNode } from 'react';

const INPUT = 'w-full rounded-xl border border-edge bg-bg px-3 text-base text-text placeholder:text-faint';

function Labelled({ label, hint, children }: { label: string; hint?: ReactNode; children: (ids: { id: string; describedBy?: string }) => ReactNode }) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      {children({ id, ...(hint ? { describedBy: hintId } : {}) })}
      {hint && (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export function TextArea(props: { label: string; hint?: ReactNode; value: string; onChange: (value: string) => void; maxLength: number; placeholder?: string; rows?: number }) {
  return (
    <Labelled label={props.label} hint={props.hint}>
      {({ id, describedBy }) => (
        <textarea
          id={id}
          aria-describedby={describedBy}
          className={`${INPUT} py-2.5`}
          rows={props.rows ?? 3}
          maxLength={props.maxLength}
          placeholder={props.placeholder}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
        />
      )}
    </Labelled>
  );
}

export function Select<T extends string>(props: { label: string; hint?: ReactNode; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <Labelled label={props.label} hint={props.hint}>
      {({ id, describedBy }) => (
        <select
          id={id}
          aria-describedby={describedBy}
          className={`${INPUT} h-11`}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value as T)}
        >
          {props.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Labelled>
  );
}

/** A number that may be left empty. Only values inside the range are passed on. */
export function NumberField(props: {
  label: string;
  hint?: ReactNode;
  value: number | undefined;
  min: number;
  max: number;
  /** Shown when the field is empty. */
  fallback: string;
  whole?: boolean;
  onChange: (value: number | undefined) => void;
}) {
  const [text, setText] = useState(props.value === undefined ? '' : String(props.value));
  const number = Number(text.replace(',', '.'));
  const valid = text.trim() === '' || (Number.isFinite(number) && number >= props.min && number <= props.max && (!props.whole || Number.isInteger(number)));
  const range = `${props.min.toLocaleString('id-ID')} sampai ${props.max.toLocaleString('id-ID')}`;

  const change = (next: string) => {
    setText(next);
    if (next.trim() === '') return props.onChange(undefined);
    const parsed = Number(next.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed >= props.min && parsed <= props.max && (!props.whole || Number.isInteger(parsed))) props.onChange(parsed);
  };

  return (
    <Labelled label={props.label} hint={valid ? props.hint : <span className="text-bad">Isi angka {range}, atau kosongkan.</span>}>
      {({ id, describedBy }) => (
        <input
          id={id}
          aria-describedby={describedBy}
          aria-invalid={!valid}
          className={`${INPUT} h-11 tabular-nums aria-invalid:border-bad`}
          inputMode={props.whole ? 'numeric' : 'decimal'}
          placeholder={props.fallback}
          value={text}
          onChange={(event) => change(event.target.value)}
        />
      )}
    </Labelled>
  );
}

/** A few choices side by side; native radio buttons, so arrow keys work. */
export function Segmented<T extends string>(props: { label: string; hint?: ReactNode; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void }) {
  const name = useId();
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1.5 text-sm font-semibold">{props.label}</legend>
      <div className="flex rounded-xl border border-line bg-bg p-1">
        {props.options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-lg px-2 text-center text-sm text-muted has-checked:bg-raised has-checked:font-semibold has-checked:text-text has-focus-visible:outline-2 has-focus-visible:outline-text"
          >
            <input
              type="radio"
              className="sr-only"
              name={name}
              checked={props.value === option.value}
              onChange={() => props.onChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
      {props.hint && <p className="text-sm text-muted">{props.hint}</p>}
    </fieldset>
  );
}
