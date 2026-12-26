import type { ReactNode } from 'react';
import type { StepResult } from '@/types/run';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 sm:grid-cols-[9rem_1fr]">
      <dt className="text-muted">{label}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}

const list = (label: string, items: readonly string[]) =>
  items.length > 0 && (
    <Row label={label}>
      <ul className="list-disc pl-4">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </Row>
  );

/** What the system understood before the agents started. */
export function TaskBrief({ result }: { result: StepResult }) {
  const { brief } = result;
  if (!brief) return null;
  return (
    <div className="space-y-2 rounded-xl border border-line px-4 py-3 text-sm">
      <dl className="space-y-2">
        <Row label="Tujuan">{brief.goal}</Row>
        {list('Konteks', brief.context)}
        {list('Batasan', brief.constraints)}
        <Row label="Hasil diharapkan">{brief.expectedOutput}</Row>
        <Row label="Kompleksitas">{brief.complexity}</Row>
        {list('Pembagian kerja', brief.workItems)}
        <Row label="Keahlian Claude">{brief.claudeSpecialist}</Row>
        <Row label="Keahlian Gemini">{brief.geminiSpecialist}</Row>
      </dl>
      {result.notices.map((notice) => (
        <p key={notice} className="text-warn">
          {notice}
        </p>
      ))}
    </div>
  );
}
