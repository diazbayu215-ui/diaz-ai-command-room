'use client';

import { useState } from 'react';
import { Sheet } from '@/components/ui/sheet';
import { Tabs } from '@/components/ui/tabs';
import { AgentSettings } from './agent-settings';
import { CostSettings } from './cost-settings';
import { GeneralSettings } from './general-settings';
import { ModelSettings } from './model-settings';

export type SettingsTab = 'agent' | 'model' | 'cost' | 'general';

const TABS: readonly { id: SettingsTab; label: string }[] = [
  { id: 'agent', label: 'Agent' },
  { id: 'model', label: 'Model' },
  { id: 'cost', label: 'Biaya' },
  { id: 'general', label: 'Umum' },
];

export function SettingsSheet({ initialTab, onClose, onSignedOut }: { initialTab: SettingsTab; onClose: () => void; onSignedOut: () => void }) {
  const [tab, setTab] = useState(initialTab);
  return (
    <Sheet title="Pengaturan" side="right" onClose={onClose}>
      <Tabs label="Bagian pengaturan" tabs={TABS} active={tab} onChange={setTab}>
        {tab === 'agent' && <AgentSettings />}
        {tab === 'model' && <ModelSettings />}
        {tab === 'cost' && <CostSettings />}
        {tab === 'general' && <GeneralSettings onSignedOut={onSignedOut} />}
      </Tabs>
    </Sheet>
  );
}
