import type { WhatsappMessageKind } from '@/domain/store-whatsapp/messages';

/**
 * Passo a passo no aplicativo WhatsApp Business. Os nomes em negrito são os da
 * Central de Ajuda do WhatsApp em português, conferidos em 27/12/2026:
 * saudação faq.whatsapp.com/501866148528310, ausência /2565868990219715,
 * respostas rápidas /1791149784551042, horário do perfil /665179381840568.
 * Se o WhatsApp mudar um menu, só este arquivo precisa mudar.
 */
export type GuideDevice = 'android' | 'iphone';

/** `**assim**` vira negrito na tela. */
export interface GuideStep {
  text: string;
  /** Texto no computador, quando a pessoa ainda precisa ir para o celular. */
  desktop?: string;
}

export interface WhatsappMessageInfo {
  slug: string;
  title: string;
  description: string;
  /** Quando a resposta vai e quando não vai. */
  note: string;
  example: { time: string; question: string; questionWithoutDelivery?: string };
  steps: Record<GuideDevice, GuideStep[]>;
}

const START: GuideStep[] = [
  {
    text: 'Toque em **Copiar mensagem** aqui embaixo.',
    desktop: 'Clique em **Abrir no celular** e aponte a câmera para o QR Code.',
  },
  {
    text: 'Abra o **WhatsApp Business**.',
    desktop: 'No celular, copie a mensagem e abra o **WhatsApp Business**.',
  },
];
const step = (text: string): GuideStep => ({ text });

export const WHATSAPP_MESSAGE_INFO: Record<WhatsappMessageKind, WhatsappMessageInfo> = {
  WELCOME: {
    slug: 'boas-vindas',
    title: 'Boas-vindas',
    description: 'Para quem escreve pela primeira vez',
    note: 'Só vai no primeiro contato ou depois de 14 dias sem conversa. Para o cliente frequente, use o atalho /pedido. Se a loja usa o agente de IA da Meta, o WhatsApp desliga esta mensagem.',
    example: { time: 'Sábado, 19:30', question: 'Oi, boa noite!' },
    steps: {
      android: [
        ...START,
        step('Entre em **Ferramentas** e toque em **Mensagem de saudação**.'),
        step('Ligue **Enviar mensagem de saudação**.'),
        step('Toque na mensagem, apague o texto antigo, cole o novo e toque em **OK**.'),
        step('Em **Destinatários**, escolha **Todos**.'),
        step('Toque em **Salvar**.'),
      ],
      iphone: [
        ...START,
        step('Entre em **Ferramentas** e toque em **Mensagem de saudação**.'),
        step('Ligue **Enviar mensagem de saudação**.'),
        step('Toque na mensagem, apague o texto antigo, cole o novo e toque em **Salvar**.'),
        step('Em **Destinatários**, escolha **Todos**.'),
      ],
    },
  },
  CLOSED: {
    slug: 'loja-fechada',
    title: 'Loja fechada',
    description: 'Fora do horário de atendimento',
    note: 'O WhatsApp usa o horário do perfil dele, não o daqui. Deixe os dois iguais e mude nos dois lugares em feriados.',
    example: {
      time: 'Sábado, 22:10',
      question: 'Boa noite, tão fazendo entrega?',
      questionWithoutDelivery: 'Boa noite, tão atendendo?',
    },
    steps: {
      android: [
        ...START,
        step(
          'Entre em **Ferramentas**, toque em **Perfil** e deixe o **Horário de atendimento** igual ao da loja. Sem ele, a opção do passo 6 não aparece.',
        ),
        step(
          'Volte a **Ferramentas**, toque em **Mensagem de ausência** e ligue **Enviar mensagem de ausência**.',
        ),
        step('Toque na mensagem, apague o texto antigo, cole o novo e toque em **OK**.'),
        step('Em **Horário**, escolha **Fora do horário de atendimento**.'),
        step('Em **Destinatários**, escolha **Todos**.'),
        step('Toque em **Salvar**.'),
      ],
      iphone: [
        ...START,
        step(
          'Entre em **Ferramentas**, toque em **Perfil** e deixe o **Horário de atendimento** igual ao da loja. Sem ele, a opção do passo 6 não aparece.',
        ),
        step(
          'Volte a **Ferramentas**, toque em **Mensagem de ausência** e ligue **Enviar mensagem de ausência**.',
        ),
        step('Toque na mensagem, apague o texto antigo, cole o novo e toque em **Salvar**.'),
        step('Em **Horário**, escolha **Fora do horário de atendimento**.'),
        step('Em **Destinatários**, escolha **Todos**.'),
      ],
    },
  },
  SHORTCUT: {
    slug: 'atalho-pedido',
    title: 'Atalho /pedido',
    description: 'Para o cliente que já conversa com você',
    note: 'Esta não vai sozinha: na conversa, digite / e escolha a resposta para mandar.',
    example: { time: 'Sábado, 20:15', question: 'Quero fazer um pedido' },
    steps: {
      android: [
        ...START,
        step('Entre em **Ferramentas** e toque em **Respostas rápidas**.'),
        step('Toque no botão de **mais (+)**.'),
        step('Em **Mensagem**, cole o texto.'),
        step(
          'Em **Atalho**, escreva **/pedido**. Se a barra já estiver lá, escreva só **pedido**.',
        ),
        step('Toque em **Salvar**.'),
      ],
      iphone: [
        ...START,
        step('Entre em **Ferramentas** e toque em **Respostas rápidas**.'),
        step('Toque no botão de **mais (+)**.'),
        step('Em **Insira a mensagem**, cole o texto.'),
        step(
          'Em **Atalho**, escreva **/pedido**. Se a barra já estiver lá, escreva só **pedido**.',
        ),
        step('Toque em **Salvar**.'),
      ],
    },
  },
};

export function whatsappKindFromSlug(slug: string | null): WhatsappMessageKind | null {
  const entry = Object.entries(WHATSAPP_MESSAGE_INFO).find(([, info]) => info.slug === slug);
  return (entry?.[0] as WhatsappMessageKind | undefined) ?? null;
}

/** iPad recente se apresenta como Mac; o toque é o que o separa. */
export function detectGuideDevice(userAgent: string, touchPoints = 0): GuideDevice {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return 'iphone';
  return /Macintosh/i.test(userAgent) && touchPoints > 1 ? 'iphone' : 'android';
}
