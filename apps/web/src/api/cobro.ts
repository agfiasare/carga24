import { api } from './cliente';

/** Cuenta donde transfieren los jugadores para cargar (alias, CBU o CVU). */
export interface CuentaCobro {
  id: string;
  alias: string;
  titular: string | null;
  banco: string | null;
  activa: boolean;
  actualizadoEn: string;
}

export interface DatosCuentaCobro {
  alias?: string;
  titular?: string | null;
  banco?: string | null;
  activa?: boolean;
}

const id = encodeURIComponent;

export const cuentasCobro = {
  listar: () => api<CuentaCobro[]>('GET', '/cuentas-cobro'),
  crear: (datos: DatosCuentaCobro & { alias: string }) => api<CuentaCobro>('POST', '/cuentas-cobro', datos),
  editar: (cuentaId: string, datos: DatosCuentaCobro) => api<CuentaCobro>('PATCH', `/cuentas-cobro/${id(cuentaId)}`, datos),
  eliminar: (cuentaId: string) => api<void>('DELETE', `/cuentas-cobro/${id(cuentaId)}`),
};
