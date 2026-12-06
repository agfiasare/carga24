-- CreateTable
CREATE TABLE "usuarios_en_plataformas" (
    "jugador_id" TEXT NOT NULL,
    "plataforma_id" TEXT NOT NULL,
    "usuario" TEXT NOT NULL,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "usuarios_en_plataformas_pkey" PRIMARY KEY ("jugador_id","plataforma_id")
);

-- AddForeignKey
ALTER TABLE "usuarios_en_plataformas" ADD CONSTRAINT "usuarios_en_plataformas_jugador_id_fkey" FOREIGN KEY ("jugador_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuarios_en_plataformas" ADD CONSTRAINT "usuarios_en_plataformas_plataforma_id_fkey" FOREIGN KEY ("plataforma_id") REFERENCES "plataformas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

