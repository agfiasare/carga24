/// <reference types="vite/client" />

/** Versión de la app (package.json raíz) y commit del build; los pone vite.config.ts. */
declare const __VERSION_APP__: string;
declare const __COMMIT__: string;
/** "prueba" en el build del servidor de prueba; vacío en producción. */
declare const __ENTORNO__: string;

declare module '*.module.css' {
  const clases: Record<string, string>;
  export default clases;
}
