import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cortesRendicion } from '../caja/balance.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { fechaArgentina } from '../reportes/fechas.js';
import { abrirTurno, agente, CONTRASENA_ADMIN, crearAppDePrueba, primerIngresoStaff, type Agente } from './app-de-prueba.js';

const API = '/api/v1';

describe('Turnos, caja y rendiciones', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: Agente;
  let laura: Agente;
  let sofi: Agente;
  let plataformaId: string;
  let jugadorId: string;
  let turnoLaura: string;

  async function alta(usuario: string, perfil: string): Promise<Agente> {
    const perfilId = (await prisma.perfil.findUniqueOrThrow({ where: { nombre: perfil } })).id;
    const { body } = await admin.post(`${API}/staff`).send({ nombreUsuario: usuario, nombreVisible: usuario[0]!.toUpperCase() + usuario.slice(1), perfilId }).expect(201);
    const cliente = agente(app);
    await primerIngresoStaff(cliente, usuario, body.contrasenaTemporal, `${usuario}-clave-propia`);
    return cliente;
  }

  /** Lleva un pedido de punta a punta: tomar, verificar y acreditar o pagar. */
  async function completar(quien: Agente, tipo: 'carga' | 'retiro', monto: number): Promise<number> {
    const { body } = await quien.post(`${API}/pedidos`).send({ tipo, jugadorId, plataformaId, monto, medioPago: 'efectivo' }).expect(201);
    await quien.post(`${API}/pedidos/${body.id}/tomar`).expect(200);
    await quien.post(`${API}/pedidos/${body.id}/verificar`).send({}).expect(200);
    await quien.post(`${API}/pedidos/${body.id}/${tipo === 'carga' ? 'acreditar' : 'pagar'}`).expect(200);
    return body.id as number;
  }

  beforeAll(async () => {
    ({ app, prisma } = await crearAppDePrueba());
    admin = agente(app);
    await primerIngresoStaff(admin, 'admin', CONTRASENA_ADMIN, 'admin-nueva-segura');
    laura = await alta('laura', 'Supervisor');
    sofi = await alta('sofi', 'Operador');
    plataformaId = (await prisma.plataforma.findFirstOrThrow()).id;
    await abrirTurno(admin);
    const { body } = await admin.post(`${API}/jugadores`).send({ usuarioPlataforma: 'ana99', telefono: '11 4444 1234', nombreUsuario: 'ana' }).expect(201);
    jugadorId = body.jugador.id;
  });
  afterAll(async () => {
    await app.close();
  });

  describe('sin turno abierto', () => {
    it('se ve la cola, pero no se registran ni se toman pedidos', async () => {
      await sofi.get(`${API}/pedidos/cola`).expect(200);
      const alta = await sofi.post(`${API}/pedidos`).send({ tipo: 'carga', jugadorId, plataformaId, monto: 1_000_000, medioPago: 'efectivo' }).expect(403);
      expect(alta.body.mensaje).toBe('Iniciá tu turno para operar pedidos');
      const { body: pedido } = await admin.post(`${API}/pedidos`).send({ tipo: 'carga', jugadorId, plataformaId, monto: 500_000, medioPago: 'efectivo' }).expect(201);
      await sofi.post(`${API}/pedidos/${pedido.id}/tomar`).expect(403);
      await admin.post(`${API}/pedidos/${pedido.id}/rechazar`).send({ motivo: 'otro' }).expect(200);
    });

    it('turnos/actual dice que no hay turno y muestra la caja', async () => {
      const { body } = await sofi.get(`${API}/turnos/actual`).expect(200);
      expect(body).toEqual({ turno: null, requiereTurno: true, caja: 0, ultimoCierre: null });
    });
  });

  describe('un turno', () => {
    it('se abre una sola vez', async () => {
      const { body } = await laura.post(`${API}/turnos`).expect(201);
      expect(body.turno).toMatchObject({ usuario: { nombre: 'Laura' }, cajaAlAbrir: 0, ingresos: 0, resultado: 0 });
      turnoLaura = body.turno.id;
      await laura.post(`${API}/turnos`).expect(409);
    });

    it('suma en vivo lo que se acredita y se paga en el turno', async () => {
      await completar(laura, 'carga', 1_000_000); // recargo 5 %: paga 1.050.000
      await completar(laura, 'carga', 2_000_000); // paga 2.100.000
      await completar(laura, 'retiro', 300_000);
      // Lo que acredita otra persona cuenta en su propio turno.
      await completar(admin, 'carga', 400_000);
      const { body } = await laura.get(`${API}/turnos/actual`).expect(200);
      expect(body.turno).toMatchObject({ cantidadCargas: 2, cantidadRetiros: 1, ingresos: 3_150_000, comision: 150_000, cargasNetas: 3_000_000, premios: 300_000, resultado: 2_850_000 });
      // Todo en efectivo: lo cobrado y lo pagado en mano.
      expect(body.turno).toMatchObject({ efectivoCobrado: 3_150_000, efectivoPagado: 300_000 });
    });

    it('otra persona no ve ni cierra un turno ajeno sin permiso', async () => {
      await sofi.post(`${API}/turnos`).expect(201);
      await sofi.get(`${API}/turnos/${turnoLaura}`).expect(404);
      await sofi.post(`${API}/turnos/${turnoLaura}/cierre`).send({}).expect(404);
      await laura.post(`${API}/turnos/${turnoLaura}/cierre`).send({ ticketPlataforma: -1 }).expect(400);
    });

    it('al cerrar libera lo tomado, congela el balance y lo suma a la caja', async () => {
      const { body: tomado } = await laura.post(`${API}/pedidos`).send({ tipo: 'carga', jugadorId, plataformaId, monto: 700_000, medioPago: 'efectivo' }).expect(201);
      await laura.post(`${API}/pedidos/${tomado.id}/tomar`).expect(200);

      const antes = (await laura.get(`${API}/turnos/${turnoLaura}`).expect(200)).body;
      expect(antes).toMatchObject({ cerradoEn: null, tomados: [{ id: tomado.id, tipo: 'carga' }], cajaAntes: 0, cajaAlCerrar: 2_850_000 });

      const { body } = await laura.post(`${API}/turnos/${turnoLaura}/cierre`).send({ saldoInformado: 2_850_000, ticketPlataforma: 3_000_000, extraccionesPlataforma: 300_000, nota: 'Todo en orden' }).expect(200);
      // El ticket de la plataforma queda guardado para compararlo con el Ticket y las Extracciones del turno.
      expect(body).toMatchObject({ resultado: 2_850_000, cajaAlCerrar: 2_850_000, saldoInformado: 2_850_000, ticketPlataforma: 3_000_000, extraccionesPlataforma: 300_000, nota: 'Todo en orden', cerradoPor: { nombre: 'Laura' }, tomados: [] });
      expect(body.cerradoEn).toBeTruthy();

      const pedido = (await laura.get(`${API}/pedidos/${tomado.id}`).expect(200)).body;
      expect(pedido).toMatchObject({ estado: 'pendiente', tomadoPor: null });
      expect(pedido.eventos.at(-1)).toMatchObject({ nota: 'Liberado al cerrar el turno' });

      await laura.post(`${API}/turnos/${turnoLaura}/cierre`).send({}).expect(409);
      await laura.post(`${API}/pedidos/${tomado.id}/tomar`).expect(403);
      const actual = (await laura.get(`${API}/turnos/actual`).expect(200)).body;
      expect(actual).toMatchObject({ turno: null, caja: 2_850_000, ultimoCierre: { usuario: 'Laura' } });
    });

    it('quien tiene el permiso cierra el turno de otra persona', async () => {
      const turnoSofi = (await sofi.get(`${API}/turnos/actual`).expect(200)).body.turno.id;
      await laura.post(`${API}/turnos/${turnoSofi}/cierre`).send({}).expect(200);
      expect((await sofi.get(`${API}/turnos/actual`).expect(200)).body.turno).toBeNull();
    });
  });

  describe('caja', () => {
    it('la ve quien tiene caja.ver', async () => {
      await sofi.get(`${API}/caja`).expect(403);
      const { body } = await laura.get(`${API}/caja`).expect(200);
      expect(body.saldo).toBe(2_850_000);
      expect(body.turnosSinLiquidar.map((t: { usuario: { nombre: string } }) => t.usuario.nombre)).toEqual(['Laura', 'Sofi']);
      expect(body.turnosAbiertos.map((t: { usuario: { nombre: string }; resultado: number }) => [t.usuario.nombre, t.resultado])).toEqual([['Admin', 420_000]]);
      expect(body.movimientos[0]).toMatchObject({ tipo: 'cierre_turno', monto: 0, saldoPosterior: 2_850_000, turno: { usuario: 'Sofi' } });
      expect(body.gananciaSemana).toBe(170_000);
    });

    it('liquidar pide el permiso y no deja sacar más que el saldo', async () => {
      await laura.post(`${API}/caja/liquidaciones`).send({ monto: 100 }).expect(403);
      const demasiado = await admin.post(`${API}/caja/liquidaciones`).send({ monto: 3_000_000 }).expect(400);
      expect(demasiado.body.mensaje).toContain('No podés liquidar más que el saldo');
      const { body } = await admin.post(`${API}/caja/liquidaciones`).send({ monto: 2_000_000, nota: 'A caja de ahorro' }).expect(201);
      expect(body.saldo).toBe(850_000);
      expect(body.turnosSinLiquidar).toEqual([]);
      expect(body.movimientos[0]).toMatchObject({ tipo: 'liquidacion', monto: -2_000_000, saldoPosterior: 850_000, nota: 'A caja de ahorro', creadoPor: 'Admin' });
    });

    it('los ajustes llevan motivo y pueden ser negativos', async () => {
      await admin.post(`${API}/caja/ajustes`).send({ monto: -50_000 }).expect(400);
      await admin.post(`${API}/caja/ajustes`).send({ monto: 0, nota: 'nada' }).expect(400);
      const { body } = await admin.post(`${API}/caja/ajustes`).send({ monto: -50_000, nota: 'Pedido #12 con monto equivocado' }).expect(201);
      expect(body.saldo).toBe(800_000);
      const auditoria = await prisma.auditoria.findMany({ where: { entidad: 'caja' }, orderBy: { creadoEn: 'asc' } });
      expect(auditoria.map((a) => a.accion)).toEqual(['caja.liquidar', 'caja.ajustar']);
    });
  });

  describe('rendiciones', () => {
    it('lo que corresponde es cargas netas menos premios, y la diferencia pasa a la siguiente', async () => {
      await sofi.get(`${API}/rendiciones`).expect(403);
      // Lo de hoy entra en la próxima rendición: hasta que no pasa el corte, no hay nada para rendir.
      const antes = (await admin.get(`${API}/rendiciones`).expect(200)).body;
      expect(antes.pendiente).toMatchObject({ cargasNetas: 0, premios: 0, correspondia: 0 });
      expect(new Date(antes.pendiente.siguiente).getTime()).toBeGreaterThan(Date.now());

      // Los pedidos pasan a antes del último corte (lunes o jueves 23:59).
      const { ultimo } = cortesRendicion();
      await prisma.$executeRaw`UPDATE pedidos SET ejecutado_en = ${new Date(ultimo.getTime() - 2 * 86_400_000)} WHERE ejecutado_en IS NOT NULL`;
      const cajaAntes = (await admin.get(`${API}/caja`).expect(200)).body.saldo;
      const { body } = await admin.get(`${API}/rendiciones`).expect(200);
      expect(body.pendiente).toMatchObject({ desde: null, disponible: true, cargasNetas: 3_400_000, premios: 300_000, comision: 170_000, arrastre: 0, correspondia: 3_100_000 });
      expect(body.historial).toEqual([]);

      const rendida = (await admin.post(`${API}/rendiciones`).send({ monto: 3_000_000, nota: 'Transferencia 123' }).expect(201)).body;
      expect(rendida.historial[0]).toMatchObject({ correspondia: 3_100_000, rendido: 3_000_000, creadoPor: 'Admin' });
      expect(rendida.pendiente).toMatchObject({ cargasNetas: 0, premios: 0, arrastre: 100_000, correspondia: 100_000 });
      expect(rendida.pendiente).toMatchObject({ desde: ultimo.toISOString(), disponible: false });
      // Se le paga a Palpitos desde el banco: sale de la caja.
      expect((await admin.get(`${API}/caja`).expect(200)).body.saldo).toBe(cajaAntes - 3_000_000);
      const otra = await admin.post(`${API}/rendiciones`).send({ monto: 100_000 }).expect(409);
      expect(otra.body.mensaje).toMatch(/^Ya está rendido hasta el .+ a las 23:59\. La próxima rendición cierra el /);

      await laura.post(`${API}/rendiciones`).send({ monto: 1 }).expect(403);
    });
  });

  describe('operar sin turno (turnos.opcional)', () => {
    it('quien tiene el permiso opera sin turno y lo que acredita o paga va directo a la caja', async () => {
      const turnoAdmin = (await admin.get(`${API}/turnos/actual`).expect(200)).body.turno.id;
      await admin.post(`${API}/turnos/${turnoAdmin}/cierre`).send({}).expect(200);
      const actual = (await admin.get(`${API}/turnos/actual`).expect(200)).body;
      expect(actual).toMatchObject({ turno: null, requiereTurno: false });
      const saldoAntes = actual.caja;

      const id = await completar(admin, 'carga', 1_000_000); // paga 1.050.000
      const { body } = await admin.get(`${API}/caja`).expect(200);
      expect(body.saldo).toBe(saldoAntes + 1_050_000);
      expect(body.movimientos[0]).toMatchObject({ tipo: 'pedido_sin_turno', monto: 1_050_000, pedidoId: id, nota: `Carga #${id} sin turno`, creadoPor: 'Admin' });
      const pedido = await prisma.pedido.findUniqueOrThrow({ where: { id } });
      expect(pedido.turnoId).toBeNull();
    });
  });

  describe('arqueo', () => {
    it('calcula lo que tendría que haber en el período y guarda lo contado con la sobra o la falta', async () => {
      const hoy = fechaArgentina(new Date());
      const ayer = fechaArgentina(new Date(Date.now() - 24 * 3600_000));
      await sofi.get(`${API}/caja/arqueo?desde=${hoy}&hasta=${hoy}`).expect(403);
      await admin.get(`${API}/caja/arqueo?desde=${hoy}&hasta=${ayer}`).expect(400);
      await admin.get(`${API}/caja/arqueo?desde=hoy&hasta=${hoy}`).expect(400);

      // Impuestos del banco: siempre restan.
      await admin.post(`${API}/caja/ajustes`).send({ tipo: 'impuestos', monto: 20_000, nota: 'Ley 25.413' }).expect(400);
      await admin.post(`${API}/caja/ajustes`).send({ tipo: 'impuestos', monto: -20_000, nota: 'Ley 25.413' }).expect(201);
      expect((await prisma.auditoria.findFirstOrThrow({ where: { accion: 'caja.impuestos' } })).datos).toMatchObject({ monto: -20_000 });
      // Fondo fijo de Mercado Pago para extracciones: va aparte de la caja.
      await admin.put(`${API}/configuracion`).send({ caja: { fondoExtracciones: 1_000_000 } }).expect(200);

      // Saldo inicial + cierres de turno + sin turno ± ajustes − liquidaciones − rendiciones − impuestos = lo que tendría que haber (= el saldo de la caja).
      const { body } = await laura.get(`${API}/caja/arqueo?desde=${hoy}&hasta=${hoy}`).expect(200);
      const saldo = (await admin.get(`${API}/caja`).expect(200)).body.saldo;
      expect(body).toMatchObject({
        saldoInicial: 0,
        cierres: 3_270_000,
        sinTurno: 1_050_000,
        ajustes: -50_000,
        liquidaciones: -2_000_000,
        rendiciones: -3_000_000,
        impuestos: -20_000,
        esperado: saldo,
        cantidades: { cierres: 3, sinTurno: 1, ajustes: 1, liquidaciones: 1, rendiciones: 1, impuestos: 1 },
        // Lo de la plataforma: Ticket y Extracciones de los turnos cerrados y de lo operado sin turno.
        plataforma: { ticket: 4_400_000, extracciones: 300_000, rdoNeto: 4_100_000, ticketInformado: 3_000_000, extraccionesInformadas: 300_000 },
        diferenciaTurnos: 0,
        efectivo: { cobrado: 4_620_000, pagado: 300_000, neto: 4_320_000 },
        // Todo se pagó en efectivo: no hay nada para devolver al Mercado Pago.
        fondo: { monto: 1_000_000, sinDevolver: 0, tieneQueHaber: 1_000_000 },
        guardados: [],
      });
      expect(saldo).toBe(-750_000);
      expect(body.turnos).toHaveLength(3);
      expect(body.movimientos).toHaveLength(8);

      // Un período anterior no tiene movimientos.
      const vacio = (await admin.get(`${API}/caja/arqueo?desde=${ayer}&hasta=${ayer}`).expect(200)).body;
      expect(vacio).toMatchObject({ saldoInicial: 0, esperado: 0, turnos: [], movimientos: [] });

      // Guardar pide caja.arqueo; queda congelado con lo contado por cuenta.
      const datos = { desde: hoy, hasta: hoy, cuentas: [{ nombre: 'Banco Nación', monto: -1_000_000 }, { nombre: 'Efectivo', monto: 240_000 }], fondoContado: 995_000, nota: 'Falta un retiro sin anotar' };
      await laura.post(`${API}/caja/arqueos`).send(datos).expect(403);
      await admin.post(`${API}/caja/arqueos`).send({ ...datos, cuentas: [] }).expect(400);
      const guardado = (await admin.post(`${API}/caja/arqueos`).send(datos).expect(201)).body;
      expect(guardado.guardados[0]).toMatchObject({ esperado: -750_000, contado: -760_000, diferencia: -10_000, rendiciones: -3_000_000, impuestos: -20_000, fondo: 1_000_000, fondoContado: 995_000, cuentas: datos.cuentas, nota: datos.nota, creadoPor: 'Admin' });
      const auditoria = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'caja.arqueo' } });
      expect(auditoria.datos).toMatchObject({ esperado: -750_000, contado: -760_000, diferencia: -10_000 });
      await admin.put(`${API}/configuracion`).send({ caja: { fondoExtracciones: 0 } }).expect(200);
    });
  });

  describe('comisión de retiro y comprobante del turno', () => {
    it('cobra la comisión solo a quien no cargó, y el comprobante lista cada movimiento', async () => {
      // La comisión de retiro es de cada plataforma (pestaña Extracción).
      await admin.patch(`${API}/plataformas/${plataformaId}`).send({ comisionRetiroPb: 150, retiroDiasSinCarga: 0 }).expect(200);
      try {
        const { body: nuevo } = await admin.post(`${API}/jugadores`).send({ usuarioPlataforma: 'nuevo1', telefono: '11 6666 1234', nombreUsuario: 'nuevo' }).expect(201);
        const { body: turno } = await laura.post(`${API}/turnos`).expect(201);

        const conComision = await laura.post(`${API}/pedidos`).send({ tipo: 'retiro', jugadorId: nuevo.jugador.id, plataformaId, monto: 1_000_000, medioPago: 'efectivo' }).expect(201);
        expect(conComision.body).toMatchObject({ montoPagado: 1_000_000, monto: 985_000, ganancia: 15_000, comisionPb: 150 });
        expect(conComision.body.eventos[0].nota).toContain('Comisión de retiro 1,5 %');
        const sinComision = await laura.post(`${API}/pedidos`).send({ tipo: 'retiro', jugadorId, plataformaId, monto: 500_000, medioPago: 'efectivo' }).expect(201);
        expect(sinComision.body).toMatchObject({ montoPagado: null, monto: 500_000, ganancia: 0 });

        for (const id of [conComision.body.id, sinComision.body.id]) {
          await laura.post(`${API}/pedidos/${id}/tomar`).expect(200);
          await laura.post(`${API}/pedidos/${id}/verificar`).send({}).expect(200);
          await laura.post(`${API}/pedidos/${id}/pagar`).expect(200);
        }
        const { body } = await laura.get(`${API}/turnos/${turno.turno.id}/comprobante`).expect(200);
        expect(body).toMatchObject({ cantidadRetiros: 2, premios: 1_485_000, retirosFichas: 1_500_000, comision: 15_000, resultado: -1_485_000 });
        expect(body.pedidos.map((p: { id: number; jugador: string }) => [p.id, p.jugador])).toEqual([
          [conComision.body.id, 'nuevo'],
          [sinComision.body.id, 'ana'],
        ]);
        await sofi.get(`${API}/turnos/${turno.turno.id}/comprobante`).expect(404);
        // Se rinde en fichas: sale lo pedido, no lo transferido. Los retiros pasan al período anterior al corte.
        const { ultimo } = cortesRendicion();
        await prisma.rendicion.updateMany({ data: { hasta: new Date(ultimo.getTime() - 86_400_000) } });
        await prisma.pedido.updateMany({ where: { id: { in: [conComision.body.id, sinComision.body.id] } }, data: { ejecutadoEn: new Date(ultimo.getTime() - 3_600_000) } });
        const rendiciones = (await admin.get(`${API}/rendiciones`).expect(200)).body;
        expect(rendiciones.pendiente.premios).toBe(1_500_000);
      } finally {
        await admin.patch(`${API}/plataformas/${plataformaId}`).send({ comisionRetiroPb: 0 }).expect(200);
      }
    });
  });

  describe('días de corte de la rendición', () => {
    it('se configuran; sin días, se rinde libre hasta este momento', async () => {
      const config = (await admin.put(`${API}/configuracion`).send({ rendicion: { diasCorte: [5, 2, 2] } }).expect(200)).body;
      expect(config.rendicion).toEqual({ diasCorte: [2, 5] });
      await admin.put(`${API}/configuracion`).send({ rendicion: { diasCorte: [7] } }).expect(400);

      await admin.put(`${API}/configuracion`).send({ rendicion: { diasCorte: [] } }).expect(200);
      try {
        const { pendiente } = (await admin.get(`${API}/rendiciones`).expect(200)).body;
        expect(pendiente).toMatchObject({ disponible: true, siguiente: null, diasCorte: [] });
        expect(Date.now() - new Date(pendiente.hasta).getTime()).toBeLessThan(60_000);
        // Incluye lo de hoy (que con cortes entraba en la próxima) y la facturación del período.
        expect(pendiente.cantidadPedidos).toBeGreaterThan(0);
        expect(pendiente).toMatchObject({ retencion: 0, comisionPlataforma: 0, netoFacturar: pendiente.cargasNetas });
      } finally {
        await admin.put(`${API}/configuracion`).send({ rendicion: { diasCorte: [2, 5] } }).expect(200);
      }
    });
  });

  describe('comisión de la plataforma al rendir', () => {
    const impuestosComision = [
      { nombre: 'PyP', pb: 230 },
      { nombre: 'Ingresos Brutos', pb: 650 },
      { nombre: 'Provincia', pb: 150 },
    ];
    it('es un % del neto (las extracciones no la cambian), menos sus impuestos, y entra a la caja al rendir', async () => {
      await admin.patch(`${API}/plataformas/${plataformaId}`).send({ impuestosComision: [{ nombre: 'X', pb: 6_000 }] }).expect(400);
      await admin.patch(`${API}/plataformas/${plataformaId}`).send({ comisionPb: 250, impuestosComision }).expect(200);
      await admin.put(`${API}/configuracion`).send({ rendicion: { diasCorte: [] } }).expect(200);
      try {
        // Rendición libre: se rinde todo lo pendiente hasta ahora (lo de antes, sin comisión).
        const previa = (await admin.get(`${API}/rendiciones`).expect(200)).body.pendiente;
        await admin.post(`${API}/rendiciones`).send({ monto: previa.correspondia }).expect(201);

        // Ticket $ 100.000 → comisión $ 2.500; la extracción de $ 40.000 no la toca.
        await completar(admin, 'carga', 10_000_000);
        await completar(admin, 'retiro', 4_000_000);
        const { pendiente } = (await admin.get(`${API}/rendiciones`).expect(200)).body;
        expect(pendiente).toMatchObject({ cargasNetas: 10_000_000, premios: 4_000_000, correspondia: 6_000_000, comisionPlataforma: 250_000, totalImpuestosComision: 25_750, comisionNeta: 224_250, comisionACobrar: 224_250 });
        expect(pendiente.impuestosComision).toEqual([
          { nombre: 'PyP', monto: 5_750 },
          { nombre: 'Ingresos Brutos', monto: 16_250 },
          { nombre: 'Provincia', monto: 3_750 },
        ]);

        const cajaAntes = (await admin.get(`${API}/caja`).expect(200)).body.saldo;
        const rendida = (await admin.post(`${API}/rendiciones`).send({ monto: 6_000_000 }).expect(201)).body;
        expect(rendida.historial[0]).toMatchObject({ comisionPlataforma: 250_000, impuestosComision: 25_750, comisionCobrada: 224_250, rendido: 6_000_000 });
        // Sale la rendición y entra la comisión.
        expect((await admin.get(`${API}/caja`).expect(200)).body.saldo).toBe(cajaAntes - 6_000_000 + 224_250);
        expect(await prisma.movimientoCaja.count({ where: { tipo: 'comision_plataforma', monto: 224_250 } })).toBe(1);

        // Solo extracciones: no hay comisión y no entra nada a la caja.
        await completar(admin, 'retiro', 2_000_000);
        expect((await admin.get(`${API}/rendiciones`).expect(200)).body.pendiente).toMatchObject({ comisionPlataforma: 0, comisionACobrar: 0 });
        const movimientos = await prisma.movimientoCaja.count({ where: { tipo: 'comision_plataforma' } });
        await admin.post(`${API}/rendiciones`).send({ monto: -2_000_000 }).expect(201);
        expect(await prisma.movimientoCaja.count({ where: { tipo: 'comision_plataforma' } })).toBe(movimientos);
      } finally {
        await admin.put(`${API}/configuracion`).send({ rendicion: { diasCorte: [2, 5] } }).expect(200);
        await admin.patch(`${API}/plataformas/${plataformaId}`).send({ comisionPb: 0, impuestosComision: [] }).expect(200);
      }
    });
  });

  describe('impuestos por etapa', () => {
    it('los del banco salen de la caja con la transferencia (en efectivo no), y los de la liquidación al liquidar', async () => {
      const impuestosCarga = [
        { nombre: 'Impuesto 2,5 %', pb: 250 },
        { nombre: 'Impuesto 0,6 %', pb: 60 },
      ];
      await admin.patch(`${API}/plataformas/${plataformaId}`).send({ impuestosCarga: [{ nombre: '', pb: 10 }] }).expect(400);
      await admin.patch(`${API}/plataformas/${plataformaId}`).send({ impuestosCarga, impuestosExtraccion: [{ nombre: 'Débitos', pb: 60 }] }).expect(200);
      const tomas = await alta('tomas', 'Supervisor');
      try {
        const { body: abierto } = await tomas.post(`${API}/turnos`).expect(201);
        const turnoId = abierto.turno.id as string;
        // Carga por transferencia: impuestos sobre lo transferido.
        const { body: carga } = await tomas.post(`${API}/pedidos`).send({ tipo: 'carga', jugadorId, plataformaId, monto: 10_000_000, medioPago: 'otra_cuenta' }).expect(201);
        const transferido = carga.montoPagado as number;
        const esperados = [Math.round(transferido * 0.025), Math.round(transferido * 0.006)];
        expect(carga.impuestosOperacion).toBe(esperados[0]! + esperados[1]!);
        expect(carga.impuestosDetalle.map((i: { monto: number }) => i.monto)).toEqual(esperados);
        await tomas.post(`${API}/pedidos/${carga.id}/tomar`).expect(200);
        await tomas.post(`${API}/pedidos/${carga.id}/verificar`).send({ referenciaMovimiento: 'IMP-1' }).expect(200);
        await tomas.post(`${API}/pedidos/${carga.id}/acreditar`).expect(200);
        // En efectivo no pasa por el banco.
        const { body: enEfectivo } = await tomas.post(`${API}/pedidos`).send({ tipo: 'carga', jugadorId, plataformaId, monto: 1_000_000, medioPago: 'efectivo' }).expect(201);
        expect(enEfectivo.impuestosOperacion).toBe(0);
        await tomas.post(`${API}/pedidos/${enEfectivo.id}/rechazar`).send({ motivo: 'no_llego' }).expect(200);
        // Extracción por transferencia: los de la pestaña Extracción, sobre lo que se le transfiere.
        const cuenta = await prisma.cuentaBancaria.create({ data: { usuarioId: jugadorId, cbuCvu: '0000003100010000000099', estado: 'verificada' } });
        const { body: retiro } = await tomas.post(`${API}/pedidos`).send({ tipo: 'retiro', jugadorId, plataformaId, monto: 1_000_000, medioPago: 'cuenta_registrada', cuentaId: cuenta.id }).expect(201);
        expect(retiro).toMatchObject({ impuestosOperacion: 6_000, impuestosDetalle: [{ nombre: 'Débitos', pb: 60, monto: 6_000 }] });
        await tomas.post(`${API}/pedidos/${retiro.id}/rechazar`).send({ motivo: 'no_llego' }).expect(200);

        const antes = (await tomas.get(`${API}/turnos/${turnoId}`).expect(200)).body;
        expect(antes).toMatchObject({ impuestosCargas: carga.impuestosOperacion, impuestosExtracciones: 0 });
        expect(antes.cajaAlCerrar).toBe(antes.cajaAntes + antes.resultado - carga.impuestosOperacion);

        const saldo = (await admin.get(`${API}/caja`).expect(200)).body.saldo as number;
        const cerrado = (await tomas.post(`${API}/turnos/${turnoId}/cierre`).send({}).expect(200)).body;
        expect(cerrado).toMatchObject({ impuestosCargas: carga.impuestosOperacion, cajaAlCerrar: saldo + transferido - carga.impuestosOperacion });
        expect(cerrado.cajaAntes).toBe(saldo);
        const movimiento = await prisma.movimientoCaja.findFirstOrThrow({ where: { tipo: 'impuestos', monto: -carga.impuestosOperacion } });
        expect(movimiento).toMatchObject({ saldoPosterior: cerrado.cajaAlCerrar, nota: 'Impuestos del banco de las transferencias del turno de Tomas' });

        // Sin turno (admin): la carga y sus impuestos, en dos movimientos.
        const { body: sinTurno } = await admin.post(`${API}/pedidos`).send({ tipo: 'carga', jugadorId, plataformaId, monto: 2_000_000, medioPago: 'otra_cuenta' }).expect(201);
        await admin.post(`${API}/pedidos/${sinTurno.id}/tomar`).expect(200);
        await admin.post(`${API}/pedidos/${sinTurno.id}/verificar`).send({ referenciaMovimiento: 'IMP-2' }).expect(200);
        await admin.post(`${API}/pedidos/${sinTurno.id}/acreditar`).expect(200);
        expect(await prisma.movimientoCaja.findFirst({ where: { tipo: 'impuestos', monto: -sinTurno.impuestosOperacion, nota: `Impuestos del banco de la carga #${sinTurno.id}` } })).not.toBeNull();
        const reporte = (await admin.get(`${API}/reportes/resumen?desde=${fechaArgentina(new Date())}&hasta=${fechaArgentina(new Date())}`).expect(200)).body.totales;
        expect(reporte.impuestosCargas).toBeGreaterThanOrEqual(carga.impuestosOperacion + sinTurno.impuestosOperacion);
        expect(reporte.diferenciaCargas).toBe(reporte.descuentoCargas - reporte.impuestosCargas);

        // Liquidación con impuestos (configurables; por ahora, ninguno).
        await admin.put(`${API}/configuracion`).send({ liquidacion: { impuestos: [{ nombre: 'Débitos', pb: 60 }] } }).expect(200);
        const caja = (await admin.get(`${API}/caja`).expect(200)).body;
        expect(caja.impuestosLiquidacion).toEqual([{ nombre: 'Débitos', pb: 60 }]);
        await admin.post(`${API}/caja/liquidaciones`).send({ monto: caja.saldo }).expect(400);
        const despues = (await admin.post(`${API}/caja/liquidaciones`).send({ monto: 1_000_000 }).expect(201)).body;
        expect(despues.saldo).toBe(caja.saldo - 1_000_000 - 6_000);
        expect(despues.movimientos[0]).toMatchObject({ tipo: 'impuestos', monto: -6_000, nota: expect.stringMatching(/^Impuestos de la liquidación: Débitos \$\s60$/) });
      } finally {
        await admin.put(`${API}/configuracion`).send({ liquidacion: { impuestos: [] } }).expect(200);
        await admin.patch(`${API}/plataformas/${plataformaId}`).send({ impuestosCarga: [], impuestosExtraccion: [] }).expect(200);
      }
    });
  });
});
