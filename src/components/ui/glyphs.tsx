import type { AgentId } from '@/types/agents';

/** Two beams becoming one: the mark of the app and of every final answer. */
export function RoomMark({ size = 24, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" strokeWidth="2.6" strokeLinecap="round" className={className} aria-hidden>
      <path d="M2.5 5.5h3.2c5 0 4.8 6.5 9.8 6.5" className="stroke-claude" />
      <path d="M2.5 18.5h3.2c5 0 4.8-6.5 9.8-6.5" className="stroke-gemini" />
      <path d="M15.5 12h6" className="stroke-final" />
    </svg>
  );
}

const LOOKS: Record<AgentId, { shape: string; drawing: React.ReactNode }> = {
  // An arch with its keystone, on a square: the architect.
  claude: {
    shape: 'rounded-[30%] bg-claude/15 text-claude',
    drawing: (
      <>
        <path d="M5.5 19v-6.5a6.5 6.5 0 0 1 13 0V19" />
        <path d="M12 6v4.2" />
      </>
    ),
  },
  // Two lenses, on a circle: the analyst with an independent view.
  gemini: {
    shape: 'rounded-full bg-gemini/15 text-gemini',
    drawing: (
      <>
        <circle cx="8.9" cy="12" r="4.9" />
        <circle cx="15.1" cy="12" r="4.9" />
      </>
    ),
  },
};

export function AgentAvatar({ agent, size = 32 }: { agent: AgentId; size?: number }) {
  const { shape, drawing } = LOOKS[agent];
  return (
    <span className={`inline-grid shrink-0 place-items-center ${shape}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" width={size * 0.68} height={size * 0.68} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
        {drawing}
      </svg>
    </span>
  );
}
