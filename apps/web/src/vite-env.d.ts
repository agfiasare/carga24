/// <reference types="vite/client" />

/** Versión de la app (package.json raíz) y commit del build; los pone vite.config.ts. */
declare const __VERSION_APP__: string;
declare const __COMMIT__: string;

declare module '*.module.css' {
  const clases: Record<string, string>;
  export default clases;
}
