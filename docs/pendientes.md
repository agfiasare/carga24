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
- **Revisión hecha (diciembre 2026).** Arreglado: escalada de permisos en staff y perfiles (nadie da ni toca permisos que no tiene), límites por IP en registro e ingreso, Content-Security-Policy en la web.
- Revisado y bien: permisos de cada ruta, que el jugador solo vea lo suyo (pedidos, comprobantes, cuentas, notificaciones, eventos en vivo), subida de archivos (tipo real por contenido y 10 MB), cookies (httpOnly, Secure, SameSite=Strict), defensa CSRF por origen, contraseñas con Argon2 y tiempo parejo si el usuario no existe, 2FA cifrado con AES-256-GCM, errores sin detalles internos, Excel sin fórmulas, usuarios de la demo sin contraseña válida.
- `npm audit`: quedan avisos que no aplican al servidor (cross-spawn solo afecta a Windows y viene con las herramientas de Prisma; glob dentro de exceljs no recibe datos de usuarios). Arreglarlos cambiaba medio lockfile: revisar cuando exceljs saque versión nueva.
- **Hecho:** el teléfono de un jugador que se registra solo queda "sin confirmar" y no se le vinculan los pedidos cargados con ese número hasta que el staff lo confirma desde su ficha (decisión del usuario, opción b).
- **A futuro — verificación por SMS:** al registrarse, mandar un código por SMS (o WhatsApp) al teléfono; al ingresarlo, el teléfono queda confirmado solo, sin pasar por el staff. Hace falta elegir proveedor (Twilio, un gateway local, la API de WhatsApp Business) y tiene costo por mensaje. La confirmación manual del staff queda para quien no reciba el código.
- Falta: backups cifrados fuera del servidor (ver "Ya anotados antes").

### 4. Sesiones
- Hoy: la sesión del jugador dura 7 días y la del staff 12 horas, desde que se inicia.
- **Staff — hecho:** 1 sesión por persona (configurable de 1 a 3 en Configuración → Seguridad). Si ingresa en otro dispositivo se cierra la más vieja y esa pantalla avisa por qué. El admin ve y cierra las sesiones desde la ficha de cada persona (queda en la auditoría como `staff.cerrar_sesiones`). Bloquear o resetear contraseña/2FA también las cierra con aviso. La cola en vivo se corta sola cuando la sesión se cierra.
- **Jugadores — hecho:** se permiten varias sesiones (celular y compu). En el menú de la cuenta, "Dispositivos conectados" muestra dónde está abierta y deja cerrar una o "Cerrar las demás"; esa pantalla avisa "Cerraste esta sesión desde otro de tus dispositivos". Cambiar la contraseña cierra las demás con aviso; si el panel lo bloquea o le resetea la contraseña, ve "Cerramos tu sesión por seguridad…".
- **Cierre por inactividad — hecho:** staff 30 minutos y jugadores sin límite por defecto, configurable en Configuración → Seguridad. Cuenta como uso tocar, escribir o scrollear (no los pedidos que entran solos a la cola). Un minuto antes aparece "¿Seguís ahí?".

## Ya anotados antes
- Volver a `DOS_FACTORES=si`.
- Backups fuera del servidor (Cloudflare R2), monitoreo (UptimeRobot) y cerrar el SSH.
- Separar el entorno de prueba del de producción.
- Unir los PR a `main`.
- Textos legales: términos, privacidad y juego responsable.
- ~~Control contra el ticket de Palpitos al cerrar el turno~~ (hecho: ventas de saldo y extracciones, con la diferencia).
- Arqueo por período: hecho (Caja → Arqueo). A futuro: exportarlo a Excel.
- ~~Confirmar con la agencia: "Dev. extracción", el 3 %, "Inicio" y la rendición~~ (respondido el 07/12: fondo fijo de Mercado Pago para extracciones, comisión en modo Descuento 3 % sobre lo transferido (transfiere $ 100.000 → se cargan $ 97.000), Inicio = cierre anterior después de impuestos y rendición, rendición martes y viernes con cortes; hecho). Falta: si lo contado (la "Sobra") incluye efectivo y bancos.
- ~~Confirmar con el cliente: período de facturación de la comisión de Palpitos~~ (09/12: 2,5 % del neto cargado, la paga al rendir, con impuestos PyP 2,3 %, IIBB 6,5 % y Provincia 1,5 %; hecho). Falta confirmar: si el 0,6 % es el impuesto a los débitos y créditos (se carga a mano en Caja → Impuestos del banco) y cuál es el otro impuesto del 2,5 %; qué es "PyP".
- Con varias plataformas, la rendición sigue siendo una sola (suma de todas): separarla por plataforma si hace falta.
- A futuro: registrar la devolución al Mercado Pago como movimiento (hoy se informa en el cierre y se controla en el arqueo). ~~Rendición que no sea por los cortes fijos~~ (hecho: se rinde cualquier día eligiendo las liquidaciones de turnos).
- Guardar el monto del bono de las promociones.
- Avisar comprobantes repetidos.
- Cuentas de cobro: hecho (varios alias, activar/desactivar). A futuro: guardar en cada carga a qué cuenta transfirió el jugador (para el arqueo por banco) y que el jugador elija la cuenta si hay más de una activa.
- Liquidación de comisiones a operadoras (definir reglas con el cliente).
- Impuestos por etapa: hecho (carga, extracción y rendición por plataforma; liquidación global). Falta: mostrarle al jugador por qué se le carga menos (descuento e impuestos) y confirmar con el cliente qué impuesto es cada uno (2,5 % y 0,6 %).
- Avisos por WhatsApp (API oficial).
