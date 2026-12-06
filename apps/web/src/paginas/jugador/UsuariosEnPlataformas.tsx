import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { portal } from '../../api/portal';
import { useAccion } from '../../api/useAccion';
import { useConsulta } from '../../api/useConsulta';
import { Aviso, Boton, CampoFormulario } from '../../componentes';
import clases from '../formularios.module.css';

/**
 * El usuario del jugador en cada plataforma configurada (opcional): así la operadora
 * sabe a qué usuario cargarle o de cuál retirar. Vacío = no lo tiene o no lo quiere dar.
 */
export function UsuariosEnPlataformas({
  textoGuardar = 'Guardar',
  alGuardar,
  extra,
  alHaberUnaSola,
}: {
  textoGuardar?: string;
  alGuardar?: () => void;
  extra?: ReactNode;
  /** Con una sola plataforma no hace falta preguntar (su usuario ya se pidió al registrarse). */
  alHaberUnaSola?: () => void;
}) {
  const { datos, error } = useConsulta(portal.usuariosEnPlataformas, []);
  const [valores, setValores] = useState<Record<string, string>>({});
  const [guardado, setGuardado] = useState(false);
  const guardar = useAccion(portal.guardarUsuariosEnPlataformas);

  useEffect(() => {
    if (datos) setValores(Object.fromEntries(datos.map((p) => [p.plataformaId, p.usuario ?? ''])));
    if (datos && datos.length <= 1) alHaberUnaSola?.();
  }, [datos, alHaberUnaSola]);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const r = await guardar.ejecutar(Object.entries(valores).map(([plataformaId, usuario]) => ({ plataformaId, usuario: usuario.trim() })));
    if (r) {
      setGuardado(true);
      alGuardar?.();
    }
  }

  return (
    <form className={clases.formulario} onSubmit={enviar} noValidate>
      {error ? <Aviso tipo="error">{error.message}</Aviso> : null}
      {guardar.error ? <Aviso tipo="error">{guardar.error.message}</Aviso> : null}
      {guardado && !alGuardar ? <Aviso tipo="ok">Guardado.</Aviso> : null}
      {datos?.map((p) => (
        <CampoFormulario
          key={p.plataformaId}
          etiqueta={`Tu usuario en ${p.plataforma}`}
          placeholder="Opcional"
          autoCapitalize="none"
          maxLength={60}
          value={valores[p.plataformaId] ?? ''}
          onChange={(e) => {
            setGuardado(false);
            setValores({ ...valores, [p.plataformaId]: e.target.value });
          }}
        />
      ))}
      <Boton type="submit" tamano="lg" anchoCompleto cargando={guardar.cargando} disabled={!datos}>
        {textoGuardar}
      </Boton>
      {extra}
    </form>
  );
}
