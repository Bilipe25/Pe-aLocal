'use strict';
// Somente a aba que iniciou o turno conhece a chave da rota. A confirmação é sempre do servidor.
const panel = document.querySelector('main');
const routeKey = sessionStorage.getItem('courier:v1:route');
const money = (value) =>
  (value / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const queueKey = routeKey + ':queue';
function queue() {
  return JSON.parse(localStorage.getItem(queueKey) || '[]');
}
function add(parent, tag, text) {
  const node = document.createElement(tag);
  node.textContent = text || '';
  parent.append(node);
  return node;
}
function render() {
  panel.replaceChildren();
  const saved =
    routeKey?.startsWith('courier:v1:') && JSON.parse(localStorage.getItem(routeKey) || 'null');
  if (!saved || Date.now() >= saved.expires) {
    if (saved) localStorage.removeItem(routeKey);
    add(panel, 'p', 'Sem rota disponível nesta aba. Conecte-se para atualizar.');
    return;
  }
  const storeId = routeKey.split(':').at(-1);
  for (const o of saved.route) {
    const box = add(panel, 'article');
    add(box, 'b', '#' + o.number);
    const queued = queue().find((w) => w.body.orderId === o.id);
    if (queued || o.pendingId || o.issue) {
      add(box, 'p', queued?.error || o.issue || 'Aguardando internet');
      if (queued)
        add(box, 'button', 'Desfazer').onclick = () => {
          localStorage.setItem(queueKey, JSON.stringify(queue().filter((i) => i.id !== queued.id)));
          render();
        };
      continue;
    }
    const enqueue = (body) => {
      if (queue().some((w) => w.body.orderId === o.id)) return;
      const item = {
        storeId,
        id: crypto.randomUUID(),
        number: o.number,
        body: { ...body, orderId: o.id, version: o.version, assignedAt: o.assignedAt },
      };
      try {
        localStorage.setItem(queueKey, JSON.stringify([...queue(), item]));
        render();
      } catch {
        add(box, 'p', 'Não foi possível guardar. Libere espaço e tente de novo.');
      }
    };
    add(box, 'h2', o.street);
    add(box, 'p', [o.customer, o.region, o.complement, o.reference].filter(Boolean).join(' · '));
    if (o.phone) add(box, 'a', 'Ligar').href = 'tel:' + o.phone.replace(/\D/g, '');
    add(box, 'p', o.items.map((i) => i.quantity + ' × ' + i.productName).join(', '));
    if (o.blocked) add(box, 'p', 'Pagamento pendente de confirmação. Não cobre novamente.');
    else {
      const pay = add(box, 'details');
      add(pay, 'summary', o.paid ? 'Já está pago. Não cobrar' : 'Receber ' + money(o.total));
      const method = add(pay, 'select');
      method.setAttribute('aria-label', 'Como o cliente pagou?');
      for (const [key, text] of Object.entries({
        CASH: 'Dinheiro',
        CARD_ON_DELIVERY: 'Cartão',
        PIX: 'Pix manual confirmado',
      }))
        add(method, 'option', text).value = key;
      method.value = o.method;
      if (o.reported) method.disabled = true;
      if (o.paid) method.remove();
      const input = add(pay, 'input');
      input.inputMode = 'decimal';
      input.setAttribute('aria-label', 'Valor recebido em dinheiro');
      input.value = ((o.changeFor || o.total) / 100).toFixed(2).replace('.', ',');
      const status = add(pay, 'p');
      const send = add(pay, 'button', o.paid ? 'Entreguei' : 'Recebi e entreguei');
      function update() {
        const cash = !o.paid && method.value === 'CASH';
        const n = /^\d{1,8}([.,]\d{1,2})?$/.test(input.value)
          ? Math.round(Number(input.value.replace(',', '.')) * 100)
          : -1;
        input.style.display = cash ? 'block' : 'none';
        send.disabled = !o.paid && (!method.value || (cash && (n < o.total || n > 2147483647)));
        status.textContent = cash
          ? send.disabled
            ? 'Confira o valor recebido'
            : 'Troco para devolver ' + money(n - o.total)
          : '';
        send.onclick = () =>
          enqueue({
            kind: 'deliver',
            method: o.paid ? null : method.value,
            tendered: cash ? n : null,
            total: o.total,
          });
      }
      input.oninput = method.onchange = update;
      update();
    }
    const issue = add(box, 'details');
    add(issue, 'summary', 'Não consegui entregar');
    const reason = add(issue, 'select');
    reason.setAttribute('aria-label', 'O que aconteceu?');
    for (const text of [
      'Ninguém atendeu',
      'Não achei o endereço',
      'O cliente não quis receber',
      'Problema no pagamento',
      'Acidente ou problema na moto',
    ])
      add(reason, 'option', text);
    const note = add(issue, 'textarea');
    note.placeholder = 'Contar mais (opcional)';
    note.maxLength = 500;
    add(issue, 'button', 'Avisar a loja').onclick = () =>
      enqueue({ kind: 'issue', reason: reason.value, note: note.value });
  }
}
render();
window.addEventListener('storage', render);
window.addEventListener('online', () => location.reload());
window.addEventListener('pageshow', render);
