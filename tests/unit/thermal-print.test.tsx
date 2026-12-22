import { waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { printThermal, thermalPageRule } from '@/features/printing/thermal-print';

const frames = () => [...document.querySelectorAll('iframe')];

async function nextPrint(text: string) {
  let frame: HTMLIFrameElement | undefined;
  await waitFor(() => {
    frame = frames().find((item) => item.contentDocument?.body.textContent === text);
    expect(frame).toBeDefined();
  });
  return frame!;
}

afterEach(() => vi.restoreAllMocks());

describe('thermalPageRule', () => {
  it('informa largura e altura, sem “auto”', () => {
    expect(thermalPageRule('80', 960)).toBe('@page { size: 80mm 258mm; margin: 0; }');
  });

  it('nunca deixa a página mais larga que alta', () => {
    expect(thermalPageRule('58', 10)).toBe('@page { size: 58mm 59mm; margin: 0; }');
  });
});

describe('printThermal', () => {
  it('imprime uma folha por vez, na ordem, e limpa os iframes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const first = printThermal([<p key="1">um</p>, <p key="2">dois</p>], '80', 'Pedido 1');
    const second = printThermal([<p key="3">três</p>], '58', 'Pedido 2');
    for (const text of ['um', 'dois', 'três']) {
      const frame = await nextPrint(text);
      expect(frames()).toHaveLength(1);
      expect(frame.hasAttribute('src')).toBe(false);
      await waitFor(() => expect(frame.contentDocument!.head.innerHTML).toContain('@page { size:'));
      frame.contentWindow!.dispatchEvent(new Event('afterprint'));
    }
    await Promise.all([first, second]);
    expect(frames()).toHaveLength(0);
  });
});
