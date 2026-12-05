# Pendientes antes de producción

Lista de cosas para hacer cuando no haya nada urgente. Se va completando a medida que surgen.

## Ideas anotadas

### 1. Versiones de la app — hecho en 0.8.0
- ~~Numerar versiones, etiquetas en git, CHANGELOG y mostrar la versión~~ (ver `deploy/README.md`, "Versiones").
- Falta: publicar en producción solo desde `main` y desde versiones etiquetadas; las ramas de trabajo, solo en prueba (cuando separemos los entornos).
- Opcional: aviso de "Novedades" para el staff después de una actualización.

### 2. Apps para Android e iOS
- **Primer paso (barato):** que el portal se pueda instalar como app (PWA): ícono en la pantalla de inicio, pantalla completa y avisos.
- **Play Store:** la PWA se puede publicar como app de Android (Trusted Web Activity) sin rehacer nada.
- **App Store:** hace falta envolverla como app nativa (Capacitor).
- **Ojo con las políticas:** Google y Apple tratan como "juego con dinero real" todo lo relacionado con casinos. Piden licencia del regulador, restringen a países habilitados y revisan mucho. Antes de invertir, confirmar si el cliente tiene licencia y si la app entra en esas reglas.

### 3. Seguridad
- Correr una revisión de seguridad del código (hay una herramienta de revisión automática disponible) y buscar herramientas o skills específicas.
- Revisar: límites de intentos, encabezados de seguridad, permisos de cada ruta, subida de archivos, dependencias con vulnerabilidades y backups cifrados.

### 4. Sesiones que caduquen
- Hoy: la sesión del jugador dura 7 días y la del staff 12 horas, desde que se inicia.
- Agregar **cierre por inactividad** (por ejemplo, 30 minutos sin usar el panel), configurable desde el panel.
- Opcional: ver y cerrar las sesiones abiertas de cada persona (por ejemplo, si pierde el celular).

## Ya anotados antes
- Volver a `DOS_FACTORES=si`.
- Backups fuera del servidor (Cloudflare R2), monitoreo (UptimeRobot) y cerrar el SSH.
- Separar el entorno de prueba del de producción.
- Unir los PR a `main`.
- Textos legales: términos, privacidad y juego responsable.
- Control contra el ticket de Palpitos al cerrar el turno.
- Guardar el monto del bono de las promociones.
- Avisar comprobantes repetidos.
- Liquidación de comisiones a operadoras (definir reglas con el cliente).
- Avisos por WhatsApp (API oficial).
