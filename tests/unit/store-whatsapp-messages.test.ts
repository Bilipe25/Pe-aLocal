import { describe, expect, it } from 'vitest';

import {
  composeWhatsappMessage,
  describeWhatsappMessage,
  normalizeWhatsappText,
  originalWhatsappMessage,
  WHATSAPP_MESSAGE_KINDS,
  WHATSAPP_MESSAGE_MAX_LENGTH,
  whatsappMessageLength,
  type StoredWhatsappMessage,
} from '@/domain/store-whatsapp/messages';
import {
  detectGuideDevice,
  WHATSAPP_MESSAGE_INFO,
  whatsappKindFromSlug,
} from '@/features/store-whatsapp/guide';

const store = {
  name: 'Açaí da Praça 🍧',
  menuUrl: 'https://exemplo.test/acai',
  deliveryEnabled: true,
};

function stored(changes: Partial<StoredWhatsappMessage> = {}): StoredWhatsappMessage {
  return {
    customBefore: null,
    customAfter: null,
    activatedAt: null,
    activatedText: null,
    activatedStoreName: null,
    ...changes,
  };
}

function activated(text: string, name: string, changes: Partial<StoredWhatsappMessage> = {}) {
  return stored({
    activatedAt: new Date(),
    activatedText: text,
    activatedStoreName: name,
    ...changes,
  });
}

describe('textos para o WhatsApp', () => {
  it('monta os três textos originais com o link em uma linha só dele', () => {
    const texts = WHATSAPP_MESSAGE_KINDS.map(
      (kind) => describeWhatsappMessage(kind, null, store).text,
    );
    expect(texts).toEqual([
      'Oi! Você está falando com Açaí da Praça 🍧. O jeito mais rápido de pedir é pelo nosso cardápio:\nhttps://exemplo.test/acai\nSe precisar de ajuda, é só escrever aqui.',
      'Oi! Agora estamos fechados. Veja nossos horários e o cardápio aqui:\nhttps://exemplo.test/acai\nRespondemos assim que abrir.',
      'Peça por aqui, já com os preços e a taxa de entrega:\nhttps://exemplo.test/acai',
    ]);
    expect(texts.join('\n')).not.toMatch(/pratoca/i);
  });

  it('não fala da taxa em loja sem entrega', () => {
    const view = describeWhatsappMessage('SHORTCUT', null, { ...store, deliveryEnabled: false });
    expect(view.text).toBe('Peça por aqui, já com os preços:\nhttps://exemplo.test/acai');
    expect(view.mentionsDeliveryFee).toBe(false);
  });

  it('cabe no limite mesmo com o maior nome de loja', () => {
    const { text } = describeWhatsappMessage('WELCOME', null, {
      ...store,
      name: 'Ç'.repeat(100),
      menuUrl: `https://exemplo.test/${'a'.repeat(63)}`,
    });
    expect(whatsappMessageLength(text)).toBeLessThanOrEqual(WHATSAPP_MESSAGE_MAX_LENGTH);
  });

  it('o link entra sempre, mesmo sem texto de um dos lados', () => {
    expect(composeWhatsappMessage({ before: '', after: ' Até já! ' }, store.menuUrl)).toBe(
      'https://exemplo.test/acai\nAté já!',
    );
  });

  it('guarda só texto simples', () => {
    expect(normalizeWhatsappText(' Oi\u0000!\r\n\r\n\r\n\r\nTudo\tbem? ')).toBe(
      'Oi !\n\nTudo bem?',
    );
    expect(whatsappMessageLength('🍧a')).toBe(2);
  });

  it('avisa quando o nome ou o link muda depois de ativar', () => {
    const before = describeWhatsappMessage('WELCOME', null, store).text;
    const saved = activated(before, store.name);
    expect(describeWhatsappMessage('WELCOME', saved, store).warning).toBeNull();
    expect(describeWhatsappMessage('WELCOME', saved, { ...store, name: 'Açaí Novo' }).warning).toBe(
      'COPY_AGAIN',
    );
    expect(
      describeWhatsappMessage('WELCOME', saved, { ...store, menuUrl: 'https://novo.test/a' })
        .warning,
    ).toBe('COPY_AGAIN');
  });

  it('a troca de nome não incomoda quem não usa o nome no texto', () => {
    const text = describeWhatsappMessage('CLOSED', null, store).text;
    expect(
      describeWhatsappMessage('CLOSED', activated(text, store.name), { ...store, name: 'Outro' })
        .warning,
    ).toBeNull();
  });

  it('texto editado com o nome antigo pede edição, não só outra cópia', () => {
    const parts = { customBefore: 'Aqui é a Burger!', customAfter: '' };
    const text = composeWhatsappMessage({ before: parts.customBefore, after: '' }, store.menuUrl);
    const saved = activated(text, 'Burger', parts);
    const rename = (name: string) =>
      describeWhatsappMessage('WELCOME', saved, { ...store, name }).warning;
    expect(rename('Lanches do Zé')).toBe('OLD_NAME');
    expect(rename('Burger')).toBeNull();
  });

  it('alerta sobre a taxa em texto editado quando a entrega é desligada', () => {
    const saved = stored({ customBefore: 'Veja a Taxa de Entrega:', customAfter: '' });
    const view = (deliveryEnabled: boolean) =>
      describeWhatsappMessage('SHORTCUT', saved, { ...store, deliveryEnabled });
    expect(view(true).mentionsDeliveryFee).toBe(false);
    expect(view(false).mentionsDeliveryFee).toBe(true);
    expect(view(false).parts.before).toBe('Veja a Taxa de Entrega:');
    expect(view(false).originalParts).toEqual(
      originalWhatsappMessage('SHORTCUT', { name: store.name, deliveryEnabled: false }),
    );
  });
});

describe('passo a passo', () => {
  it('reconhece o celular da pessoa', () => {
    expect(detectGuideDevice('Mozilla/5.0 (Linux; Android 15)')).toBe('android');
    expect(detectGuideDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)')).toBe('iphone');
    expect(detectGuideDevice('Mozilla/5.0 (Macintosh)', 5)).toBe('iphone');
    expect(detectGuideDevice('Mozilla/5.0 (Windows NT 10.0)')).toBe('android');
  });

  it('cada mensagem tem o seu guia nos dois aparelhos', () => {
    for (const kind of WHATSAPP_MESSAGE_KINDS) {
      const info = WHATSAPP_MESSAGE_INFO[kind];
      expect(whatsappKindFromSlug(info.slug)).toBe(kind);
      expect(info.steps.android.length).toBeGreaterThan(4);
      expect(info.steps.iphone.length).toBeGreaterThan(4);
      expect(JSON.stringify(info)).not.toMatch(/pratoca|seudominio/i);
    }
    // A frase do guia aponta para o passo certo.
    for (const steps of Object.values(WHATSAPP_MESSAGE_INFO.CLOSED.steps)) {
      expect(steps[5]!.text).toContain('Fora do horário de atendimento');
    }
    expect(JSON.stringify(WHATSAPP_MESSAGE_INFO.SHORTCUT.steps)).toContain('/pedido');
    expect(whatsappKindFromSlug('constructor')).toBeNull();
  });
});
