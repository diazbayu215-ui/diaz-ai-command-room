import type { AgentId, RunMode } from '@/types/agents';
import type { StepId } from '@/types/run';

/** How the members and modes introduce themselves in the app. */
export const MEMBERS: Record<AgentId, { name: string; role: string; does: string }> = {
  claude: { name: 'Claude', role: 'Chief Architect', does: 'Menyusun strategi, solusi teknis, dan jawaban akhir.' },
  gemini: { name: 'Gemini', role: 'Independent Analyst', does: 'Menganalisis sendiri, memeriksa fakta, dan mengkritik.' },
};

export const MODES: Record<RunMode, { label: string; summary: string }> = {
  quick: { label: 'QUICK', summary: 'Satu AI, model hemat. Untuk tugas sederhana.' },
  team: { label: 'TEAM', summary: 'Claude dan Gemini menganalisis bersamaan, lalu Claude menyatukan.' },
  deep: { label: 'DEEP REVIEW', summary: 'Seperti TEAM, ditambah satu putaran kritik dan revisi. Paling mahal.' },
  single: { label: 'SINGLE', summary: 'Satu AI pilihan Anda, dengan model utamanya.' },
};

export const MODE_ORDER: readonly RunMode[] = ['quick', 'team', 'deep', 'single'];

export function stepTitle(step: StepId, mode: RunMode): string {
  switch (step) {
    case 'context':
      return 'Ringkasan percakapan';
    case 'brief':
      return 'Pemahaman tugas';
    case 'claude.answer':
    case 'gemini.answer':
      return 'Jawaban';
    case 'claude.analysis':
      return mode === 'deep' ? 'Proposal awal' : 'Analisis strategis';
    case 'gemini.analysis':
      return 'Analisis independen';
    case 'gemini.critique':
      return 'Kritik atas proposal Claude';
    case 'claude.response':
      return 'Tanggapan atas kritik Gemini';
    case 'claude.final':
      return 'Jawaban akhir';
  }
}
