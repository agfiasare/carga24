import { CHAT_ADJUNTO_TAMANO_MAXIMO, type MensajeChat } from '@carga24/shared';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProveedorPortalEnVivo } from '../../../sesion/portalEnVivo';
import { ProveedorSesionJugador } from '../../../sesion/sesion';
import { apiFalsa, respuesta } from '../../../test/apiFalsa';
import { PedidoDetalle } from './PedidoDetalle';
import { WidgetChat } from './WidgetChat';

class FuenteFalsa {
  static ultima: FuenteFalsa | null = null;
  oyentes: Record<string, (() => void)[]> = {};
  constructor(public url: string) {
    FuenteFalsa.ultima = this;
  }
  addEventListener(tipo: string, fn: () => void) {
    (this.oyentes[tipo] ??= []).push(fn);
  }
  close() {}
  emitir(tipo: string) {
    for (const fn of this.oyentes[tipo] ?? []) fn();
  }
}

const jugador = { id: 'j1', nombreUsuario: 'ana', telefono: '5491144441234', usuarioPlataforma: 'ana99', debeCambiarContrasena: false };
const mensaje = (extra: Partial<MensajeChat>): MensajeChat => ({ id: 'm1', autor: 'jugador', texto: 'hola', pedidoId: null, adjunto: null, creadoEn: '2026-12-15T15:00:00Z', ...extra });
const base = {
  'GET /yo': respuesta(200, jugador),
  'GET /yo/notificaciones': respuesta(200, { noLeidas: 0, avisos: [] }),
  'POST /yo/chat/leida': respuesta(204),
};

function montar(ruta: string, elemento: React.ReactNode = <p>Inicio</p>) {
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <ProveedorSesionJugador>
        <ProveedorPortalEnVivo>
          <Routes>
            <Route path="/inicio" element={elemento} />
            <Route path="/pedidos/:id" element={elemento} />
          </Routes>
          <WidgetChat />
        </ProveedorPortalEnVivo>
      </ProveedorSesionJugador>
    </MemoryRouter>,
  );
}

beforeEach(() => vi.stubGlobal('EventSource', FuenteFalsa));
afterEach(() => vi.unstubAllGlobals());

describe('Chat del jugador', () => {
  it('el botón flotante muestra los mensajes sin leer; al abrir, se ven firmados como Carga24 y quedan leídos', async () => {
    const api = apiFalsa({
      ...base,
      'GET /yo/chat/no-leidos': respuesta(200, { noLeidos: 2 }),
      'GET /yo/chat': respuesta(200, {
        estado: 'abierta',
        noLeidos: 2,
        hayMas: false,
        mensajes: [mensaje({ texto: 'No me llegó la carga' }), mensaje({ id: 'm2', autor: 'staff', texto: 'Ya la revisamos' })],
      }),
    });
    montar('/inicio');
    const boton = await screen.findByRole('button', { name: 'Chat con Carga24, 2 mensajes sin leer' });
    await userEvent.click(boton);

    const ventana = screen.getByRole('dialog', { name: 'Chat con Carga24' });
    expect(await within(ventana).findByText('Ya la revisamos')).toBeInTheDocument();
    expect(within(ventana).getByText('No me llegó la carga')).toBeInTheDocument();
    // La respuesta del staff va firmada "Carga24" (nunca el nombre de quien escribió).
    expect(within(ventana).getAllByText('Carga24').length).toBeGreaterThan(0);
    await vi.waitFor(() => expect(api.enviado('POST /yo/chat/leida')).toHaveLength(1));

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('manda un mensaje y, cuando llega uno nuevo en vivo, lo muestra', async () => {
    let mensajes = [mensaje({})];
    const api = apiFalsa({
      ...base,
      'GET /yo/chat/no-leidos': respuesta(200, { noLeidos: 0 }),
      'GET /yo/chat': () => respuesta(200, { estado: 'abierta', noLeidos: 0, hayMas: false, mensajes }),
      'POST /yo/chat/mensajes': (cuerpo) => {
        const nuevo = mensaje({ id: 'm9', texto: (cuerpo as { texto: string }).texto });
        mensajes = [...mensajes, nuevo];
        return respuesta(201, nuevo);
      },
    });
    montar('/inicio');
    await userEvent.click(await screen.findByRole('button', { name: 'Chat con Carga24' }));
    await screen.findByText('hola');

    await userEvent.type(screen.getByLabelText('Mensaje'), '¿A qué hora abren?');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('¿A qué hora abren?')).toBeInTheDocument();
    expect(api.enviado('POST /yo/chat/mensajes')).toEqual([{ texto: '¿A qué hora abren?' }]);
    expect(screen.getByLabelText('Mensaje')).toHaveValue('');

    mensajes = [...mensajes, mensaje({ id: 'm10', autor: 'staff', texto: 'Abrimos a las 9' })];
    act(() => FuenteFalsa.ultima!.emitir('chat'));
    expect(await screen.findByText('Abrimos a las 9')).toBeInTheDocument();
  });

  it('desde el detalle de un pedido abre el chat consultando por ese pedido', async () => {
    const api = apiFalsa({
      ...base,
      'GET /yo/chat/no-leidos': respuesta(200, { noLeidos: 0 }),
      'GET /yo/chat': respuesta(200, { estado: 'abierta', noLeidos: 0, hayMas: false, mensajes: [] }),
      'GET /yo/pedidos/7': respuesta(200, {
        id: 7, tipo: 'carga', estado: 'en_proceso', canal: 'web', monto: 1_000_000, montoPagado: 1_050_000, comision: 50_000, comisionPb: 500, modoComision: 'recargo',
        motivoRechazo: null, cuenta: null, plataforma: { id: 'pl', nombre: 'P' }, comprobantes: [], promo: null, creadoEn: '2026-12-15T15:00:00Z', actualizadoEn: '2026-12-15T15:00:00Z', historial: [],
      }),
      'POST /yo/chat/mensajes': respuesta(201, mensaje({ id: 'm3', texto: '¿Cómo va?', pedidoId: 7 })),
    });
    montar('/pedidos/7', <PedidoDetalle />);
    await userEvent.click(await screen.findByRole('button', { name: 'Consultar por este pedido' }));
    expect(await screen.findByText('Consultás por el pedido #7')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Mensaje'), '¿Cómo va?');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await vi.waitFor(() => expect(api.enviado('POST /yo/chat/mensajes')).toEqual([{ texto: '¿Cómo va?', pedidoId: '7' }]));
    expect(await screen.findByRole('link', { name: 'Pedido #7' })).toBeInTheDocument();
    expect(screen.queryByText('Consultás por el pedido #7')).not.toBeInTheDocument();
  });

  it('avisa antes de subir si el archivo pesa más de 5 MB o no es foto ni PDF', async () => {
    const api = apiFalsa({
      ...base,
      'GET /yo/chat/no-leidos': respuesta(200, { noLeidos: 0 }),
      'GET /yo/chat': respuesta(200, { estado: 'abierta', noLeidos: 0, hayMas: false, mensajes: [] }),
    });
    montar('/inicio');
    await userEvent.click(await screen.findByRole('button', { name: 'Chat con Carga24' }));
    const pesado = new File([new Uint8Array(CHAT_ADJUNTO_TAMANO_MAXIMO + 1)], 'scan.pdf', { type: 'application/pdf' });
    await userEvent.upload(screen.getByLabelText('Adjuntar foto o PDF'), pesado);
    expect(screen.getByText('scan.pdf')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('El archivo pesa 5,1 MB y el máximo es 5 MB.');
    expect(api.enviado('POST /yo/chat/mensajes')).toHaveLength(0);
  });
});
