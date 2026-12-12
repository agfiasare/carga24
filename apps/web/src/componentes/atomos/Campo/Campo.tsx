import { Eye, EyeOff } from 'lucide-react';
import { useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import clases from './Campo.module.css';

export interface CampoProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Ícono al inicio del campo (decorativo). */
  icono?: ReactNode;
  invalido?: boolean;
  /** Muestra un indicador de carga al final (por ejemplo, mientras busca). */
  cargando?: boolean;
  /** Para darle foco desde afuera (React 19 pasa ref como una prop más). */
  ref?: Ref<HTMLInputElement>;
}

/**
 * Campo de texto base. Para usarlo con etiqueta y mensajes, ver la molécula CampoFormulario.
 * Las contraseñas traen un ojito para verlas mientras se escriben.
 */
export function Campo({ icono, invalido = false, cargando = false, className, ref, type, ...resto }: CampoProps) {
  const [visible, setVisible] = useState(false);
  const esContrasena = type === 'password';
  return (
    <span className={[clases.contenedor, invalido ? clases.invalido : '', className ?? ''].filter(Boolean).join(' ')}>
      {icono ? (
        <span className={clases.icono} aria-hidden="true">
          {icono}
        </span>
      ) : null}
      <input ref={ref} className={clases.campo} aria-invalid={invalido || undefined} aria-busy={cargando || undefined} type={esContrasena && visible ? 'text' : type} {...resto} />
      {cargando ? <span className={clases.cargando} aria-hidden="true" data-testid="campo-cargando" /> : null}
      {esContrasena ? (
        <button
          type="button"
          className={clases.ver}
          aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          aria-pressed={visible}
          disabled={resto.disabled}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      ) : null}
    </span>
  );
}
