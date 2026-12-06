-- Control del cierre de turno con el ticket de la plataforma (opcional): ventas de saldo y extracciones.
ALTER TABLE "turnos" ADD COLUMN     "extracciones_plataforma" INTEGER,
ADD COLUMN     "ticket_plataforma" INTEGER;
