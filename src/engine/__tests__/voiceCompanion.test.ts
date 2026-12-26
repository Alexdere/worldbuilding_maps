import { describe, expect, it } from 'vitest';
import { markdownToSpokenText, parseVoiceIntent } from '../voiceCompanion';

describe('Cross-Pane Voice Companion Engine', () => {
  it('sanitizes markdown and strips atlas-patch blocks for natural speech synthesis', () => {
    const md = [
      '## Eastern Thrace Briefing',
      'The **3rd Corps** holds the [Maritsa Line](https://example.com) near Edirne (41.67°N, 26.55°E).',
      '',
      '- Rail throughput stays `stable` at 14 trains/day.',
      '',
      '```atlas-patch',
      '[{"type":"PLACE_NODE","payload":{"name":"Test"}}]',
      '```',
    ].join('\n');

    const spoken = markdownToSpokenText(md, { patchCount: 2 });
    expect(spoken).not.toContain('```');
    expect(spoken).not.toContain('PLACE_NODE');
    expect(spoken).not.toContain('**');
    expect(spoken).not.toContain('41.67°N');
    expect(spoken).toContain('Eastern Thrace Briefing');
    expect(spoken).toContain('Maritsa Line');
    expect(spoken).toContain('2 map or system changes ready for your approval');
  });

  it('parses hands-free pane navigation and studio voice commands accurately', () => {
    expect(parseVoiceIntent('open powers')).toMatchObject({ kind: 'switch_tab', tab: 'powers' });
    expect(parseVoiceIntent('Switch to Industry studio.')).toMatchObject({ kind: 'switch_tab', tab: 'industry' });
    expect(parseVoiceIntent('go to the library tab')).toMatchObject({ kind: 'switch_tab', tab: 'library' });
    expect(parseVoiceIntent('show transport')).toMatchObject({ kind: 'switch_tab', tab: 'transport' });
    expect(parseVoiceIntent('show all layers!')).toMatchObject({ kind: 'action', action: 'show_all_layers' });
    expect(parseVoiceIntent('base layers')).toMatchObject({ kind: 'action', action: 'base_layers' });
    expect(parseVoiceIntent('next season')).toMatchObject({ kind: 'action', action: 'next_season' });
    expect(parseVoiceIntent('dark mode')).toMatchObject({ kind: 'action', action: 'dark_mode' });
    expect(parseVoiceIntent('close chat')).toMatchObject({ kind: 'action', action: 'close_chat' });
    expect(parseVoiceIntent('stop speaking')).toMatchObject({ kind: 'action', action: 'stop_speaking' });

    // Conversational prompts should NOT be intercepted as navigation intents
    expect(parseVoiceIntent('What happens if Turkey fortifies the Straits?')).toBeNull();
    expect(parseVoiceIntent('Add a forward supply depot near Edirne')).toBeNull();
  });
});
