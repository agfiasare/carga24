/** Versión que corre en este navegador, por ejemplo "v0.8.0 · 5b1dd5d" (ver CHANGELOG.md). */
export const VERSION_APP = __VERSION_APP__;
export const COMMIT_APP = __COMMIT__;

export function textoVersion(): string {
  return COMMIT_APP ? `v${VERSION_APP} · ${COMMIT_APP}` : `v${VERSION_APP}`;
}
