// Nomes de tela das funções de IA (painel do super admin e relatórios).

const LABELS: Record<string, string> = {
  'insights.ask': 'Pergunte à loja',
  'insights.ask.tools': 'Pergunte à loja (consultas)',
  'insights.daily-summary': 'Resumo do dia',
  'catalog.import-text': 'Importar cardápio (texto)',
  'catalog.import-photo': 'Importar cardápio (foto)',
  'catalog.batch-descriptions': 'Descrições em lote',
  'reviews.reply': 'Resposta a avaliação',
  'marketing.promo-text': 'Textos para divulgar',
  'assistant.voice': 'Ditado por voz',
};

export function aiFeatureLabel(feature: string) {
  if (LABELS[feature]) return LABELS[feature];
  if (feature.startsWith('writing.')) return `Textos com IA (${feature.slice(8)})`;
  return feature;
}
