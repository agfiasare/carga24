-- Chat entre los jugadores y la agencia: una conversación por jugador, la ve todo el staff con permiso.
-- Idempotente: se puede volver a correr si falló a mitad de camino.

DO $$ BEGIN
  CREATE TYPE "AutorMensaje" AS ENUM ('jugador', 'staff');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "EstadoConversacion" AS ENUM ('abierta', 'resuelta');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "conversaciones" (
    "id" TEXT NOT NULL,
    "jugador_id" TEXT NOT NULL,
    "estado" "EstadoConversacion" NOT NULL DEFAULT 'abierta',
    "ultimo_mensaje_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leida_jugador_en" TIMESTAMP(3),
    "leida_staff_en" TIMESTAMP(3),
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "conversaciones_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "conversaciones_jugador_id_key" ON "conversaciones"("jugador_id");
CREATE INDEX IF NOT EXISTS "conversaciones_ultimo_mensaje_en_idx" ON "conversaciones"("ultimo_mensaje_en");

CREATE TABLE IF NOT EXISTS "mensajes_chat" (
    "id" TEXT NOT NULL,
    "conversacion_id" TEXT NOT NULL,
    "autor" "AutorMensaje" NOT NULL,
    "staff_id" TEXT,
    "texto" TEXT,
    "pedido_id" INTEGER,
    "adjunto_clave" TEXT,
    "adjunto_mime" TEXT,
    "adjunto_bytes" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "mensajes_chat_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "mensajes_chat_conversacion_id_creado_en_idx" ON "mensajes_chat"("conversacion_id", "creado_en");

DO $$ BEGIN
  ALTER TABLE "conversaciones" ADD CONSTRAINT "conversaciones_jugador_id_fkey" FOREIGN KEY ("jugador_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "mensajes_chat" ADD CONSTRAINT "mensajes_chat_conversacion_id_fkey" FOREIGN KEY ("conversacion_id") REFERENCES "conversaciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "mensajes_chat" ADD CONSTRAINT "mensajes_chat_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "mensajes_chat" ADD CONSTRAINT "mensajes_chat_pedido_id_fkey" FOREIGN KEY ("pedido_id") REFERENCES "pedidos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Permisos nuevos para los perfiles que atienden jugadores (el admin los puede sacar o dar a otros).
INSERT INTO "perfil_permisos" ("perfil_id", "permiso")
SELECT p."id", x.permiso
FROM "perfiles" p
CROSS JOIN (VALUES ('chat.ver'), ('chat.responder')) AS x(permiso)
WHERE p."nombre" IN ('Admin', 'Supervisor', 'Operador')
ON CONFLICT DO NOTHING;
