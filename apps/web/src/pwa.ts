import { useSyncExternalStore } from 'react';

/**
 * PWA: registra el service worker, avisa cuando hay una versión nueva publicada
 * y ofrece instalar la app. Todo es opcional: sin soporte del navegador, la web sigue igual.
 */

type Escucha = () => void;
const escuchas = new Set<Escucha>();
const avisar = () => escuchas.forEach((f) => f());
const suscribir = (f: Escucha) => {
  escuchas.add(f);
  return () => escuchas.delete(f);
};

let versionNueva = false;
let esperando: ServiceWorker | null = null;
let pidioActualizar = false;

interface EventoInstalacion extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let pedidoInstalacion: EventoInstalacion | null = null;

/** Marca que hay una versión nueva esperando (lo llama el registro; exportado para las pruebas). */
export function notificarVersionNueva(trabajador: ServiceWorker | null = null): void {
  esperando = trabajador;
  versionNueva = true;
  avisar();
}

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
  // Al pasar a la versión nueva (después de tocar "Actualizar"), se recarga una sola vez.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!pidioActualizar) return;
    pidioActualizar = false;
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registro) => {
        if (registro.waiting && navigator.serviceWorker.controller) notificarVersionNueva(registro.waiting);
        registro.addEventListener('updatefound', () => {
          const nuevo = registro.installing;
          nuevo?.addEventListener('statechange', () => {
            // Solo si ya había una versión andando: la primera instalación no es una "actualización".
            if (nuevo.state === 'installed' && navigator.serviceWorker.controller) notificarVersionNueva(nuevo);
          });
        });
        // Se busca una versión nueva cada 30 minutos y al volver a la app.
        setInterval(() => void registro.update(), 30 * 60_000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void registro.update();
        });
      })
      .catch(() => undefined);
  });
}

/** Pasa a la versión nueva y recarga. */
export function actualizarAhora(): void {
  if (esperando) {
    pidioActualizar = true;
    esperando.postMessage('actualizar');
  } else {
    window.location.reload();
  }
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
