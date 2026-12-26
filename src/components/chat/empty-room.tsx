import { AgentAvatar } from '@/components/ui/glyphs';
import { APP_TAGLINE } from '@/config/app';
import { MEMBERS } from '@/config/members';

const EXAMPLES: readonly { text: string; who: string }[] = [
  { text: 'Analisis bagaimana cara meningkatkan efisiensi proses painting dan mengurangi defect orange peel.', who: 'Claude dan Gemini' },
  { text: '@gemini Cari standar terbaru pengukuran ketebalan cat, lalu ringkas perbedaannya.', who: 'Hanya Gemini' },
  { text: '@deep Nilai rencana mengganti spray gun manual dengan robot: biaya, risiko, dan balik modal.', who: 'Dengan kritik dan revisi' },
];

/** The start of a conversation: who is in the room, and what to ask. */
export function EmptyRoom({ onExample }: { onExample: (text: string) => void }) {
  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-end gap-8 pb-4 pt-8 sm:justify-center">
      <h2 className="max-w-md text-3xl font-bold leading-[1.15] tracking-tight text-balance sm:text-4xl">{APP_TAGLINE}</h2>
      <ul className="space-y-3">
        {(['claude', 'gemini'] as const).map((agent) => (
          <li key={agent} className="flex items-center gap-3">
            <AgentAvatar agent={agent} size={36} />
            <p className="text-sm">
              <span className="font-semibold">{MEMBERS[agent].name}</span> <span className="text-muted">{MEMBERS[agent].role}</span>
              <span className="block text-muted">{MEMBERS[agent].does}</span>
            </p>
          </li>
        ))}
      </ul>
      <div>
        <h3 className="pb-1 text-sm text-muted">Coba salah satu, lalu ubah sesuai kebutuhan</h3>
        <ul className="divide-y divide-line border-y border-line">
          {EXAMPLES.map(({ text, who }) => (
            <li key={text}>
              <button type="button" onClick={() => onExample(text)} className="w-full py-3 text-left hover:bg-raised">
                <span className="block text-body">{text}</span>
                <span className="block text-xs text-faint">{who}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
