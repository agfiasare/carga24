import type { Avatar as DatosAvatar, IconoAvatar } from '@carga24/shared';
import {
  Anchor,
  Bird,
  Cat,
  Clover,
  Coffee,
  Crown,
  Dices,
  Dog,
  Fish,
  Flame,
  Gem,
  Ghost,
  Heart,
  Moon,
  Music,
  Panda,
  Rabbit,
  Rocket,
  Smile,
  Squirrel,
  Star,
  Trophy,
  Turtle,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import clases from './Avatar.module.css';

/** Ícono y color de fondo de cada opción (los colores van del 0 al 7, ver el CSS). */
export const ICONOS_AVATAR: Record<IconoAvatar, { Icono: LucideIcon; nombre: string; color: number }> = {
  gato: { Icono: Cat, nombre: 'Gato', color: 0 },
  perro: { Icono: Dog, nombre: 'Perro', color: 1 },
  conejo: { Icono: Rabbit, nombre: 'Conejo', color: 2 },
  pajaro: { Icono: Bird, nombre: 'Pájaro', color: 3 },
  pez: { Icono: Fish, nombre: 'Pez', color: 4 },
  tortuga: { Icono: Turtle, nombre: 'Tortuga', color: 5 },
  ardilla: { Icono: Squirrel, nombre: 'Ardilla', color: 6 },
  panda: { Icono: Panda, nombre: 'Panda', color: 7 },
  cohete: { Icono: Rocket, nombre: 'Cohete', color: 3 },
  corona: { Icono: Crown, nombre: 'Corona', color: 6 },
  estrella: { Icono: Star, nombre: 'Estrella', color: 1 },
  fuego: { Icono: Flame, nombre: 'Fuego', color: 0 },
  rayo: { Icono: Zap, nombre: 'Rayo', color: 2 },
  diamante: { Icono: Gem, nombre: 'Diamante', color: 4 },
  trebol: { Icono: Clover, nombre: 'Trébol', color: 5 },
  dados: { Icono: Dices, nombre: 'Dados', color: 7 },
  trofeo: { Icono: Trophy, nombre: 'Trofeo', color: 6 },
  fantasma: { Icono: Ghost, nombre: 'Fantasma', color: 3 },
  sonrisa: { Icono: Smile, nombre: 'Sonrisa', color: 1 },
  corazon: { Icono: Heart, nombre: 'Corazón', color: 0 },
  musica: { Icono: Music, nombre: 'Música', color: 7 },
  ancla: { Icono: Anchor, nombre: 'Ancla', color: 4 },
  cafe: { Icono: Coffee, nombre: 'Café', color: 2 },
  luna: { Icono: Moon, nombre: 'Luna', color: 5 },
};

/** Dónde se pide la foto: el jugador por /yo/avatares (solo ve la suya y las del staff); el panel por /avatares. */
export type AmbitoAvatar = 'jugador' | 'staff';

export function urlAvatar(ambito: AmbitoAvatar, usuarioId: string, version: string): string {
  return `/api/v1/${ambito === 'jugador' ? 'yo/' : ''}avatares/${encodeURIComponent(usuarioId)}?v=${encodeURIComponent(version)}`;
}

export interface AvatarProps {
  usuarioId: string;
  avatar: DatosAvatar | null | undefined;
  ambito: AmbitoAvatar;
  /** Lado en píxeles. */
  tamano?: number;
  /** Para lectores de pantalla; sin esto es decorativo. */
  etiqueta?: string;
  className?: string;
}

/** Foto de perfil redonda; sin foto (o si no carga), el ícono elegido sobre un color. */
export function Avatar({ usuarioId, avatar, ambito, tamano = 32, etiqueta, className }: AvatarProps) {
  const [fallo, setFallo] = useState<string | null>(null);
  const icono = ICONOS_AVATAR[avatar?.icono ?? 'sonrisa'] ?? ICONOS_AVATAR.sonrisa;
  const foto = avatar?.foto && fallo !== avatar.foto ? avatar.foto : null;
  const estilo = { width: tamano, height: tamano, fontSize: tamano };
  const accesible = etiqueta ? { role: 'img', 'aria-label': etiqueta } : { 'aria-hidden': true as const };
  return (
    <span className={`${clases.avatar} ${foto ? '' : clases[`color${icono.color}`]} ${className ?? ''}`} style={estilo} {...accesible}>
      {foto ? (
        <img src={urlAvatar(ambito, usuarioId, foto)} alt="" className={clases.foto} loading="lazy" decoding="async" onError={() => setFallo(foto)} />
      ) : (
        <icono.Icono size={Math.round(tamano * 0.56)} strokeWidth={2} aria-hidden="true" />
      )}
    </span>
  );
}
