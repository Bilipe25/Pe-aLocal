import { describe, expect, it } from 'vitest';

import {
  buildPromoTextPrompt,
  finishPromoText,
  promoTextInputSchema,
  whatsappShareUrl,
  type PromoTextInput,
} from '@/domain/ai/promo-text';
import {
  buildVoicePrompt,
  cleanTranscript,
  estimateVoiceNeurons,
  VOICE_MAX_BYTES,
} from '@/domain/ai/voice';
import { aiFeatureLabel } from '@/domain/ai/feature-labels';
import { encodeWav } from '@/features/ai/wav';

const URL = 'https://pedidolocal.com.br/burger-do-ze';

function input(patch: Partial<PromoTextInput> = {}): PromoTextInput {
  return promoTextInputSchema.parse({
    kind: 'OFFER',
    channel: 'WHATSAPP',
    title: 'X-Bacon em dobro',
    benefit: 'de R$ 32,00 por R$ 24,90',
    ...patch,
  });
}

describe('textos para divulgar', () => {
  it('valida os dados e recusa promoção sem benefício', () => {
    expect(promoTextInputSchema.safeParse({ ...input(), benefit: ' ' }).success).toBe(false);
    expect(promoTextInputSchema.safeParse({ ...input(), channel: 'TIKTOK' }).success).toBe(false);
  });

  it('pede hashtags só no Instagram e cita o código do cupom', () => {
    const instagram = buildPromoTextPrompt(input({ channel: 'INSTAGRAM' }), 'Burger do Zé');
    expect(instagram.system).toContain('hashtags');
    expect(instagram.system).not.toContain('Sem hashtags');
    const whatsapp = buildPromoTextPrompt(input(), 'Burger do Zé');
    expect(whatsapp.system).toContain('Sem hashtags');
    const coupon = buildPromoTextPrompt(
      input({ kind: 'COUPON', title: 'BEMVINDO10', benefit: '10% de desconto' }),
      'Burger do Zé',
    );
    expect(coupon.system).toContain('BEMVINDO10');
    expect(coupon.user).toContain('Cupom');
  });

  it('pede uma versão diferente quando já existe texto', () => {
    const prompt = buildPromoTextPrompt(input({ previous: 'Texto antigo' }), 'Loja');
    expect(prompt.user).toContain('versão diferente');
    expect(prompt.temperature).toBeGreaterThan(buildPromoTextPrompt(input(), 'Loja').temperature);
  });

  it('remove links inventados e coloca o link certo da loja', () => {
    const text = finishPromoText(
      '**Hoje tem X-Bacon** em dobro! Acesse www.site-falso.com e peça já 🍔',
      input(),
      URL,
    );
    expect(text).not.toContain('site-falso');
    expect(text).not.toContain('**');
    expect(text.endsWith(`Peça aqui: ${URL}`)).toBe(true);
  });

  it('no Instagram deixa as hashtags por último, depois do link', () => {
    const text = finishPromoText(
      'Sexta é dia de X-Bacon!\nDe R$ 32 por R$ 24,90.\n#burger #promo #sexta',
      input({ channel: 'INSTAGRAM' }),
      URL,
    );
    const lines = text.split('\n').filter(Boolean);
    expect(lines.at(-1)).toBe('#burger #promo #sexta');
    expect(lines.at(-2)).toContain(URL);
  });

  it('garante o código do cupom quando a IA esquece', () => {
    const coupon = input({ kind: 'COUPON', title: 'BEMVINDO10', benefit: '10% de desconto' });
    expect(finishPromoText('Ganhe 10% de desconto no seu primeiro pedido!', coupon, URL)).toContain(
      'Use o cupom BEMVINDO10.',
    );
    expect(
      finishPromoText('Use bemvindo10 e ganhe 10% no primeiro pedido!', coupon, URL),
    ).not.toContain('Use o cupom BEMVINDO10.');
  });

  it('descarta resposta vazia e monta o link de compartilhar do WhatsApp', () => {
    expect(finishPromoText('ok', input(), URL)).toBe('');
    expect(whatsappShareUrl('Oi & tchau')).toBe('https://wa.me/?text=Oi%20%26%20tchau');
  });

  it('tem nome de tela para as novas funções', () => {
    expect(aiFeatureLabel('marketing.promo-text')).toBe('Textos para divulgar');
    expect(aiFeatureLabel('assistant.voice')).toBe('Ditado por voz');
  });
});

describe('ditado por voz', () => {
  it('limpa frases que o Whisper inventa no silêncio', () => {
    expect(cleanTranscript('  Legendas pela comunidade Amara.org ')).toBe('');
    expect(cleanTranscript('Obrigado por assistir!')).toBe('');
    expect(cleanTranscript('...')).toBe('');
    expect(cleanTranscript(' pausa  a batata frita ')).toBe('pausa a batata frita');
  });

  it('usa os nomes dos produtos como contexto, sem repetir', () => {
    const prompt = buildVoicePrompt(['X-Bacon', 'X-Bacon', ' Açaí 500 ml ', '']);
    expect(prompt).toContain('Produtos: X-Bacon, Açaí 500 ml.');
    expect(buildVoicePrompt([])).not.toContain('Produtos');
  });

  it('estima neurons pelo tamanho do áudio (30 s cabem no limite)', () => {
    expect(estimateVoiceNeurons(32_000 * 60)).toBe(47);
    expect(estimateVoiceNeurons(100)).toBe(1);
    expect(VOICE_MAX_BYTES).toBeGreaterThan(30 * 32_000);
  });

  it('gera WAV PCM 16 bits mono com cabeçalho correto', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 2]), 16_000);
    const view = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(40, true)).toBe(8);
    expect(wav.byteLength).toBe(52);
    expect(view.getInt16(46, true)).toBe(0x7fff);
    expect(view.getInt16(48, true)).toBe(-0x8000);
    expect(view.getInt16(50, true)).toBe(0x7fff); // valor acima de 1 é limitado
  });
});
