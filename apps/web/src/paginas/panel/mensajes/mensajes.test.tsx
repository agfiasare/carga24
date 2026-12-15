import { PERFILES_INICIALES, type MensajeChat } from '@carga24/shared';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversacionStaff, ItemBandeja } from '../../../api/chat';
import { ProveedorSesionStaff } from '../../../sesion/sesion';
import { apiFalsa, respuesta } from '../../../test/apiFalsa';
import { ProveedorChatStaff } from './chatEnVivo';
import { Mensajes } from './Mensajes';

class FuenteFalsa {
  static ultima: FuenteFalsa | null = null;
  oyentes: Record<string, ((e: { data: string }) => void)[]> = {};
  constructor(public url: string) {
    FuenteFalsa.ultima = this;
  }
  addEventListener(tipo: string, fn: (e: { data: string }) => void) {
    (this.oyentes[tipo] ??= []).push(fn);
  }
  close() {}
  emitir(tipo: string, data: unknown) {
    for (const fn of this.oyentes[tipo] ?? []) fn({ data: JSON.stringify(data) });
  }
}

const yo = (permisos: readonly string[]) => ({ id: 'op', nombreUsuario: 'laura', nombreVisible: 'Laura', perfil: { id: 'p', nombre: 'Operador' }, permisos });
const OPERADOR = PERFILES_INICIALES.Operador ?? [];
const ana = { id: 'j1', nombre: 'ana', nombreUsuario: 'ana', telefono: '5491144441234', usuarioPlataforma: 'ana99', estado: 'activo' as const, avatar: { icono: 'gato' as const, foto: '123' } };
const mensaje = (extra: Partial<MensajeChat>): MensajeChat => ({ id: 'm1', autor: 'jugador', texto: 'hola', pedidoId: null, adjunto: null, creadoEn: '2026-12-15T15:00:00Z', ...extra });
const item: ItemBandeja = { id: 'c1', estado: 'abierta', ultimoMensajeEn: '2026-12-15T15:00:00Z', jugador: ana, ultimoMensaje: mensaje({ texto: 'No me llegó la carga' }), noLeidos: 2 };
const conversacion = (extra: Partial<ConversacionStaff> = {}): ConversacionStaff => ({
  jugador: ana,
  conversacion: { id: 'c1', estado: 'abierta', leidaJugadorEn: null, leidaStaffEn: null },
  mensajes: [mensaje({ texto: 'No me llegó la carga', pedidoId: 7 })],
  hayMas: false,
  ...extra,
});

function montar(ruta: string) {
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <ProveedorSesionStaff>
        <ProveedorChatStaff>
          <Routes>
            <Route path="/panel/mensajes" element={<Mensajes />} />
            <Route path="/panel/mensajes/:jugadorId" element={<Mensajes />} />
          </Routes>
        </ProveedorChatStaff>
      </ProveedorSesionStaff>
    </MemoryRouter>,
  );
}

beforeEach(() => vi.stubGlobal('EventSource', FuenteFalsa));
afterEach(() => vi.unstubAllGlobals());

describe('Mensajes del panel', () => {
  it('la bandeja muestra las conversaciones con lo que falta leer y el menú cuántas hay sin leer', async () => {
    apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(OPERADOR)),
      'GET /chat/sin-leer': respuesta(200, { conversaciones: 1 }),
      'GET /chat/conversaciones?estado=abierta': respuesta(200, [item]),
      'GET /chat/conversaciones?': respuesta(200, [item, { ...item, id: 'c2', estado: 'resuelta', noLeidos: 0, jugador: { ...ana, id: 'j2', nombre: 'pepe' } }]),
    });
    montar('/panel/mensajes');
    const enlace = await screen.findByRole('link', { name: /ana/ });
    expect(enlace).toHaveAttribute('href', '/panel/mensajes/j1');
    expect(within(enlace).getByLabelText('2 sin leer')).toBeInTheDocument();
    expect(within(enlace).getByText('No me llegó la carga')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Mensajes, 1 sin leer/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Todas' }));
    expect(await screen.findByRole('link', { name: /pepe/ })).toBeInTheDocument();
  });

  it('abre la conversación, la marca leída, responde y la marca resuelta', async () => {
    let mensajes = [mensaje({ texto: 'No me llegó la carga', pedidoId: 7 })];
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(OPERADOR)),
      'GET /chat/sin-leer': respuesta(200, { conversaciones: 0 }),
      'GET /chat/conversaciones?estado=abierta': respuesta(200, [item]),
      'GET /chat/jugadores/j1': () => respuesta(200, conversacion({ mensajes, conversacion: { id: 'c1', estado: 'abierta', leidaJugadorEn: null, leidaStaffEn: '2026-12-15T16:00:00Z' } })),
      'POST /chat/jugadores/j1/leida': respuesta(204),
      'POST /chat/jugadores/j1/mensajes': (cuerpo) => {
        const nuevo = mensaje({ id: 'm2', autor: 'staff', texto: (cuerpo as { texto: string }).texto, staff: { id: 'op', nombre: 'Laura' } });
        mensajes = [...mensajes, nuevo];
        return respuesta(201, nuevo);
      },
      'PUT /chat/jugadores/j1/estado': respuesta(204),
    });
    montar('/panel/mensajes/j1');

    const log = await screen.findByRole('log', { name: 'Mensajes' });
    expect(await within(log).findByText('No me llegó la carga')).toBeInTheDocument();
    // La consulta por un pedido se ve en el mensaje (con pedidos.ver, abre el detalle).
    expect(within(log).getByRole('button', { name: 'Consulta por el pedido #7' })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Mensaje'), 'Hola Ana, ya la revisamos');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await within(log).findByText('Hola Ana, ya la revisamos')).toBeInTheDocument();
    expect(within(log).getByText('Laura')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Marcar resuelta' }));
    await vi.waitFor(() => expect(api.enviado('PUT /chat/jugadores/j1/estado')).toEqual([{ estado: 'resuelta' }]));
  });

  it('marca leída una conversación con mensajes nuevos del jugador y se actualiza en vivo', async () => {
    let mensajes = [mensaje({})];
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(OPERADOR)),
      'GET /chat/sin-leer': respuesta(200, { conversaciones: 1 }),
      'GET /chat/conversaciones?estado=abierta': respuesta(200, [item]),
      'GET /chat/jugadores/j1': () => respuesta(200, conversacion({ mensajes, conversacion: { id: 'c1', estado: 'abierta', leidaJugadorEn: null, leidaStaffEn: null } })),
      'POST /chat/jugadores/j1/leida': respuesta(204),
    });
    montar('/panel/mensajes/j1');
    await screen.findByRole('log', { name: 'Mensajes' });
    await vi.waitFor(() => expect(api.enviado('POST /chat/jugadores/j1/leida').length).toBeGreaterThan(0));

    mensajes = [...mensajes, mensaje({ id: 'm5', texto: '¿Hay novedades?', creadoEn: '2026-12-15T15:05:00Z' })];
    act(() => FuenteFalsa.ultima!.emitir('chat', { conversacionId: 'c1', jugadorId: 'j1', tipo: 'mensaje' }));
    expect(await screen.findByText('¿Hay novedades?')).toBeInTheDocument();
  });

  it('sin permiso para responder se ve la conversación pero no la caja de escribir', async () => {
    apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(['chat.ver'])),
      'GET /chat/sin-leer': respuesta(200, { conversaciones: 0 }),
      'GET /chat/conversaciones?estado=abierta': respuesta(200, [item]),
      'GET /chat/jugadores/j1': respuesta(200, conversacion({ conversacion: { id: 'c1', estado: 'abierta', leidaJugadorEn: null, leidaStaffEn: '2026-12-15T16:00:00Z' } })),
    });
    montar('/panel/mensajes/j1');
    expect(await screen.findByText('No tenés permiso para responder mensajes.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Mensaje')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Marcar resuelta' })).not.toBeInTheDocument();
    // Sin pedidos.ver, la referencia al pedido es solo texto.
    expect(screen.getByText('Consulta por el pedido #7')).toBeInTheDocument();
  });
});
