/** Marca, neste navegador, que ele é o computador que imprime sozinho nesta loja. */
const STATION_EVENT = 'pedidolocal:print-station';

function stationKey(storeId: string) {
  return `pedidolocal:print-station:${storeId}`;
}

export function readPrintStation(storeId: string): string | null {
  try {
    return window.localStorage.getItem(stationKey(storeId));
  } catch {
    return null;
  }
}

/** Devolve `false` quando o navegador não guarda dados (ex.: janela anônima restrita). */
export function rememberPrintStation(storeId: string, stationId: string | null): boolean {
  try {
    if (stationId) window.localStorage.setItem(stationKey(storeId), stationId);
    else window.localStorage.removeItem(stationKey(storeId));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(STATION_EVENT));
  return true;
}

export function subscribePrintStation(onChange: () => void) {
  window.addEventListener(STATION_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(STATION_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}
