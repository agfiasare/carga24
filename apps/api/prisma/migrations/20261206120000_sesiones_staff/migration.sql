-- Sesiones cerradas desde otro lado (ingreso en otro dispositivo o un administrador):
-- se guardan hasta que vencen para avisarle a esa pantalla por qué quedó afuera.
ALTER TABLE "sesiones" ADD COLUMN     "cerrada_en" TIMESTAMP(3),
ADD COLUMN     "motivo_cierre" TEXT;

-- Sesiones simultáneas por persona del staff (por defecto 1: ingresar en otro lado cierra la anterior).
INSERT INTO "configuracion" ("clave", "valor", "actualizado_en") VALUES ('seguridad.sesiones_staff', '1', NOW())
ON CONFLICT DO NOTHING;
