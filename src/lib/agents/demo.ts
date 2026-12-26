import 'server-only';
import { heuristicBrief } from '@/lib/orchestrator/brief';
import { DISSENT_MARKER } from '@/lib/orchestrator/synthesis';
import type { AgentId } from '@/types/agents';
import type { ActivityPhase, StepId } from '@/types/run';
import { AGENT_NAMES, KEY_VARIABLES, providerSafeError } from './errors';
import { ProviderError, type AgentProvider, type ProviderRequest, type ProviderResult } from './provider';

/** Stands in for an agent when no API key exists. It calls no model and says so in every text. */
export class DemoAgent implements AgentProvider {
  readonly demo = true;

  constructor(
    readonly agent: AgentId,
    private readonly paceMs = 22,
  ) {}

  async run(request: ProviderRequest): Promise<ProviderResult> {
    const text = demoText(this.agent, request.step, commandOf(request));
    for (const [phase, detail] of demoActivity(request.step)) {
      request.onActivity?.(phase, detail);
      await this.pause(request.signal, 18);
    }
    request.onActivity?.('writing');
    for (const chunk of text.match(/\S+\s*/g) ?? []) {
      request.onText?.(chunk);
      await this.pause(request.signal, 1);
    }
    return { text, model: 'demo', usage: [], finish: 'complete', sources: [], searchQueries: [], notices: [] };
  }

  async check(): Promise<void> {}

  private async pause(signal: AbortSignal, beats: number): Promise<void> {
    if (this.paceMs > 0) await new Promise((resolve) => setTimeout(resolve, this.paceMs * beats));
    if (signal.aborted) throw new ProviderError(providerSafeError(this.agent, 'STOPPED'));
  }
}

function commandOf(request: ProviderRequest): string {
  const text = request.parts.map((part) => (part.type === 'text' ? part.text : '')).join('\n');
  return /<perintah_diaz>\n([\s\S]*?)\n<\/perintah_diaz>/.exec(text)?.[1]?.trim() ?? '';
}

function demoActivity(step: StepId): [ActivityPhase, string][] {
  switch (step) {
    case 'claude.analysis':
      return [['thinking', 'Simulasi: menyusun strategi']];
    case 'gemini.analysis':
      return [['thinking', 'Simulasi: memeriksa asumsi']];
    case 'gemini.critique':
      return [['thinking', 'Simulasi: menguji proposal']];
    case 'claude.final':
      return [['thinking', 'Simulasi: menyatukan hasil']];
    default:
      return [];
  }
}

function demoText(agent: AgentId, step: StepId, command: string): string {
  const name = AGENT_NAMES[agent];
  const quoted = command.length > 160 ? `${command.slice(0, 160)}…` : command;
  const label = `**[DEMO] Teks contoh, bukan jawaban ${name}.**`;
  const enable = `Isi \`${KEY_VARIABLES[agent]}\` di server supaya ${name} menjawab sungguhan.`;

  switch (step) {
    case 'brief': {
      const brief = heuristicBrief(command || 'Perintah contoh');
      return JSON.stringify({
        goal: brief.goal,
        context: brief.context,
        constraints: brief.constraints,
        expected_output: brief.expectedOutput,
        complexity: brief.complexity,
        work_items: ['[DEMO] Dengan API key, bagian ini berisi pembagian kerja hasil analisis AI'],
        claude_specialist: 'ditentukan AI saat mode live',
        gemini_specialist: 'ditentukan AI saat mode live',
        needs_search: brief.needsSearch,
        sensitive_actions: brief.sensitiveActions,
      });
    }
    case 'context':
      return '[DEMO] Ringkasan percakapan akan ditulis AI saat mode live.';
    case 'claude.answer':
    case 'gemini.answer':
      return `${label}

Perintah diterima: “${quoted}”

${enable}`;
    case 'claude.analysis':
      return `${label}

Perintah diterima: “${quoted}”

Di mode live, Claude menulis analisis strategis di sini:

- inti jawaban dan alasan utamanya
- asumsi yang dipakai dan risiko terbesar
- langkah yang disarankan

${enable}`;
    case 'gemini.analysis':
      return `${label}

Perintah diterima: “${quoted}”

Di mode live, Gemini menulis analisis independen di sini:

- fakta dan angka yang perlu dicek
- sudut pandang yang mudah terlewat
- rekomendasi dengan tingkat keyakinan

${enable}`;
    case 'gemini.critique':
      return `${label}

| Bobot | Yang dipersoalkan | Usulan |
| --- | --- | --- |
| Kritis | Klaim proposal yang keliru | Perbaikan beserta buktinya |
| Kecil | Bagian yang kurang jelas | Kalimat pengganti |`;
    case 'claude.response':
      return `${label}

1. **Diterima.** Keberatan yang benar mengubah proposal.
2. **Ditolak.** Keberatan yang lemah dijawab dengan alasan.`;
    case 'claude.final':
      return `${label}

Di mode live, kesimpulan untuk “${quoted}” ada di sini, disusun Claude dari kedua hasil.

### Fakta
- Hal yang didukung sumber atau data dari Anda.

### Asumsi
- Hal yang dianggap benar karena datanya belum ada.

### Rekomendasi
- Pilihan terbaik beserta alasannya.

### Langkah implementasi
1. Langkah pertama dan ukuran keberhasilannya.
2. Langkah berikutnya.

${DISSENT_MARKER}
${JSON.stringify([
  {
    topic: '[DEMO] Contoh perbedaan pendapat',
    claude: 'Posisi Claude dan alasannya.',
    gemini: 'Posisi Gemini dan alasannya.',
    consequence: 'Hal yang perlu Anda putuskan.',
  },
])}`;
  }
}
