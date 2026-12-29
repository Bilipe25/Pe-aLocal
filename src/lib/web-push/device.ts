import { base64UrlToUint8Array } from '@/lib/web-push/base64url';

const READY_TIMEOUT_MS = 10_000;

export function isPushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** Usa o endereço que o aparelho já tem ou cria um. Chamar só depois da permissão. */
export async function subscribeDevice(publicVapidKey: string) {
  let timeout: number | undefined;
  const registration = await Promise.race([
    navigator.serviceWorker.ready,
    // Sem a parte que roda em segundo plano, a espera nunca acabaria.
    new Promise<never>((_, reject) => {
      timeout = window.setTimeout(
        () => reject(new Error('Não foi possível ativar agora. Recarregue a página.')),
        READY_TIMEOUT_MS,
      );
    }),
  ]).finally(() => window.clearTimeout(timeout));
  return (
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8Array(publicVapidKey),
    }))
  );
}
