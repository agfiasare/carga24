import { Eye, EyeOff } from 'lucide-react';
import { Link } from 'react-router';
import clases from './BotonVer.module.css';

type BotonVerProps = {
  /** Qué se ve, para lectores de pantalla: "Ver detalle de {que}". */
  que: string;
} & ({ a: string; onClick?: never; abierto?: never } | { a?: never; onClick: () => void; abierto?: boolean });

/**
 * El "ojito" de cada fila: abre el detalle (una página con `a`, o un modal / una fila desplegable con `onClick`).
 * Va en la última columna; el nombre o el número de la fila quedan como texto normal.
 */
export function BotonVer({ que, a, onClick, abierto }: BotonVerProps) {
  const etiqueta = `${abierto ? 'Ocultar' : 'Ver'} detalle de ${que}`;
  const icono = abierto ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />;
  if (a !== undefined) {
    return (
      <Link to={a} className={clases.ver} aria-label={etiqueta} title={etiqueta}>
        {icono}
      </Link>
    );
  }
  return (
    <button type="button" className={clases.ver} onClick={onClick} aria-label={etiqueta} title={etiqueta} {...(abierto !== undefined ? { 'aria-expanded': abierto } : {})}>
      {icono}
    </button>
  );
}

/** Encabezado de la columna del ojito (sin texto visible). */
export function ColumnaVer() {
  return (
    <th scope="col" className={clases.columna}>
      <span className="visualmente-oculto">Detalle</span>
    </th>
  );
}
