export function useRouter() {
  return { push: () => {}, refresh: () => {} };
}
export function useSearchParams() {
  return new URLSearchParams(window.location.search);
}
