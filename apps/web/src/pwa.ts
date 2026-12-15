import { useSyncExternalStore } from 'react';

/**
 * PWA: registra el service worker, se pasa a la versión nueva cuando se publica una y ofrece instalar la app.
 * Todo es opcional: sin soporte del navegador, la web sigue igual.
 *
 * Versión nueva (igual en la web y en la app instalada): el service worker nuevo se activa solo. Si la pestaña
 * no se está mirando, se recarga sin avisar; si se está usando, se bloquea con una pantalla que pide
 * actualizar (no se recarga sola para no perder lo que se estaba escribiendo). Así nadie sigue usando la
 * versión vieja contra el servidor nuevo.
 */

type Escucha = () => void;
const escuchas = new Set<Escucha>();
const avisar = () => escuchas.forEach((f) => f());
const suscribir = (f: Escucha) => {
  escuchas.add(f);
  return () => escuchas.delete(f);
};

let versionNueva = false;

interface EventoInstalacion extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let pedidoInstalacion: EventoInstalacion | null = null;

/**
 * Se publicó una versión nueva y esta página quedó vieja: si no se está mirando se recarga ya; si no, bloquea
 * con la pantalla de actualizar y se recarga apenas la persona se vaya a otra pestaña o app.
 * Exportado para las pruebas.
 */
export function notificarVersionNueva(): void {
  if (versionNueva) return;
  if (document.visibilityState === 'hidden') {
    recargar();
    return;
  }
  versionNueva = true;
  avisar();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') recargar();
  });
}

/** Vuelve al estado inicial (solo para las pruebas). */
export function olvidarVersionNueva(): void {
  versionNueva = false;
  avisar();
}

/** Recarga la página (aparte para poder reemplazarla en las pruebas). */
export const navegador = { recargar: () => window.location.reload() };
const recargar = () => navegador.recargar();

export function registrarServiceWorker(): void {
  if (typeof window === 'undefined') return;

  window.addEventListener('beforeinstallprompt', (e) => {
    // Lo guardamos para mostrar nuestro propio botón "Instalar".
    e.preventDefault();
    pedidoInstalacion = e as EventoInstalacion;
    avisar();
  });
  window.addEventListener('appinstalled', () => {
    pedidoInstalacion = null;
    avisar();
  });

  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  // Si la página ya la controlaba un service worker, que cambie quiere decir que se publicó una versión nueva.
  // La primera vez (sin uno antes) no es una actualización.
  let habiaUno = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!habiaUno) {
      habiaUno = true;
      return;
    }
    notificarVersionNueva();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registro) => {
        // Uno que quedó esperando de una versión anterior (que no se activaba sola): que se active.
        registro.waiting?.postMessage('actualizar');
        // Se busca una versión nueva cada 30 minutos y al volver a la app.
        setInterval(() => void registro.update(), 30 * 60_000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void registro.update();
        });
      })
      .catch(() => undefined);
  });
}

/** Pasa a la versión nueva: el service worker nuevo ya está activo, alcanza con recargar. */
export function actualizarAhora(): void {
  recargar();
}

export function useVersionNueva(): boolean {
  return useSyncExternalStore(suscribir, () => versionNueva, () => false);
}

/** ¿Ya corre como app instalada (pantalla completa)? */
export function esAppInstalada(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** iPhone o iPad en Safari: no hay botón de instalar, se hace desde "Compartir". */
export function esIOS(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function usePuedeInstalar(): boolean {
  return useSyncExternalStore(suscribir, () => pedidoInstalacion !== null, () => false);
}

export async function instalar(): Promise<boolean> {
  if (!pedidoInstalacion) return false;
  await pedidoInstalacion.prompt();
  const { outcome } = await pedidoInstalacion.userChoice;
  pedidoInstalacion = null;
  avisar();
  return outcome === 'accepted';
}
