# Registro de cambios

Qué trae cada versión de Carga24. Una sola versión para toda la app (web, API y paquete compartido), con el formato **mayor.menor.parche**:

- **parche** (0.8.1): arreglos, sin funciones nuevas.
- **menor** (0.9.0): funciones nuevas.
- **mayor** (1.0.0): cambios que rompen algo o un hito (la salida a producción será la 1.0.0).

Cada versión tiene su etiqueta en git (`v0.8.0`). Para publicar una: anotar los cambios en "Sin publicar" y correr `npm run version:parche` (o `version:menor`, `version:mayor`). Ver `deploy/README.md`, sección "Versiones".

## Sin publicar

- **Foto de perfil para todos** (jugadores y staff):
  - Cada uno sube su foto o elige un ícono de una grilla (24 íconos: animales, cohete, corona, dados…). Sin foto ni ícono elegido se muestra uno al azar, siempre el mismo para cada persona. La foto se puede quitar cuando quiera.
  - La foto se recorta cuadrada y se achica en el navegador (256 × 256, unos 30 KB) antes de subir. Solo JPG, PNG o WEBP.
  - **Jugador**: en el menú de su cuenta, **"Mi perfil"** (también ve ahí sus datos). Su foto aparece arriba a la derecha.
  - **Staff**: en **Mi cuenta → Foto de perfil**. Aparece abajo en el menú del panel (un clic lleva a Mi cuenta).
  - Se ve en la lista y la ficha de Jugadores, en la lista de Staff, y en Mensajes (bandeja y conversación). En el chat del jugador, junto a las respuestas aparece la foto o el ícono de quien contestó, pero la firma sigue diciendo **"Carga24"**.
  - El jugador ve su foto y las del staff, **nunca las de otros jugadores**.
  - **Moderación**: en la ficha de un jugador, quien puede editar jugadores tiene **"Quitar foto"**; en la ficha de alguien del staff, quien gestiona el staff. Queda en la auditoría.
  - No se muestra en la cola de pedidos, para que siga liviana.
  - `limpiar-operaciones` también borra las fotos de los jugadores que borra.
- **Chat: abre en el último mensaje**: si había fotos, al terminar de cargar empujaban la conversación y el último mensaje quedaba tapado. Ahora, si estás abajo de todo, sigue abajo.
- **Chat con la agencia** (jugadores ↔ staff):
  - **Jugador**: botón flotante en todas las pantallas de su app (web e instalada), con un globo de mensajes sin leer. Abre la conversación: pantalla completa en el celular, ventana flotante en la compu. Puede mandar texto, fotos o PDF. Desde el detalle de un pedido, **"Consultar por este pedido"** abre el chat con el pedido ya mencionado. Las respuestas le llegan en vivo y van firmadas **"Carga24"**, nunca con el nombre de quien contestó.
  - **Panel → Mensajes**: bandeja con todas las conversaciones (abiertas, resueltas o todas, con búsqueda por jugador o teléfono) y cuántos mensajes falta leer. El menú muestra cuántas conversaciones tienen mensajes sin leer. En cada conversación se ve quién del staff escribió cada mensaje, si el jugador ya lo vio ("Visto"), un link a su ficha, y los pedidos que consulta (se abren con un clic). Se puede marcar como **resuelta**; si el jugador vuelve a escribir, se reabre sola.
  - **El staff también puede empezar**: en la ficha del jugador, **"Enviar mensaje"**.
  - **Una sola conversación por jugador, transparente**: la ven todos los que tienen el permiso. Permisos nuevos: **"Ver las conversaciones"** (`chat.ver`) y **"Escribirles a los jugadores"** (`chat.responder`). Se agregan solos a los perfiles Admin, Supervisor y Operador; para otros perfiles, se dan en Perfiles.
  - Los mensajes no se editan ni se borran (quedan como registro). Hasta 2000 letras por mensaje y 15 mensajes por minuto por persona, para que no se use para spam.
  - `limpiar-operaciones` también borra el chat y sus adjuntos.
- **Límite de tamaño de los archivos**:
  - Adjuntos del chat: hasta 5 MB. Comprobantes: hasta 10 MB, como antes.
  - Ahora lo controla también el navegador antes de subir: avisa enseguida ("El archivo pesa 7,2 MB y el máximo es 5 MB") en lugar de gastar datos en un envío que se iba a rechazar.
  - Las fotos de más de 1,5 MB (las de celular suelen pesar 3 a 8 MB) se achican antes de subir, a JPG de 2000 px de lado como máximo: se siguen leyendo bien y suben mucho más rápido.
  - El servidor web (Caddy) corta cualquier envío de más de 12 MB antes de que llegue a la API.
- **Versión nueva: la app se actualiza sola o se bloquea hasta actualizar** (web y app instalada, panel y portal del jugador). Cuando se publica una versión nueva, si la pestaña o la app está en segundo plano se recarga sola; si se está usando, aparece una pantalla que no se puede cerrar ("Se publicó una versión nueva de Carga24") con el botón **Actualizar**. F5 o una pestaña nueva siempre traen la última versión. En las páginas sin sesión no se bloquea nada: la landing se actualiza sola, y el ingreso y el registro se actualizan al pasar a otra página. Antes quedaba un cartel que se podía ignorar y se seguía usando la versión vieja.
- **Cierre de turno sin "ganancia" engañosa**: en lugar de "Ganancia del turno" (que era el descuento a jugadores) y "RDO neto", el cierre muestra:
  - el descuento a jugadores menos los impuestos del banco ("Queda del descuento" o "Lo pone la agencia");
  - la **comisión de la plataforma** (la ganancia): bruta menos sus impuestos, estimada, porque se cobra al rendir;
  - **"A rendir a la plataforma"** (Ticket − Extracciones).
  Si la plataforma no tiene comisión de rendición configurada, lo avisa.
- **Caja → "Comisión de la plataforma de la semana"**: reemplaza "Ganancia de la semana (comisión)", que sumaba el descuento a jugadores. Ahora es la comisión de la plataforma por lo operado desde el lunes, menos sus impuestos (estimada).
- **Caja → Movimientos**: el ojito de un cierre de turno despliega las cargas y retiros de ese turno (dinero, fichas, impuestos del banco), con links al turno y al comprobante.
- **`actualizar` más seguro**: el script de operación se lee entero antes de correr. Antes, si `actualizar` bajaba una versión nueva del propio `deploy/carga24.sh`, seguía leyendo el archivo nuevo desde la mitad y se podía saltear pasos (por ejemplo, reconstruir la API).
- **Limpiar lo operado sin borrar jugadores**: `./deploy/carga24.sh limpiar-operaciones dejar-jugadores` borra pedidos, turnos, caja, arqueos, rendiciones y liquidaciones, pero deja los jugadores con sus cuentas (y, como siempre, staff, plataformas con sus impuestos y comisiones, y configuración).
- **Tablas del panel más claras**: el encabezado tiene una franja de color. La fila que se abre con el ojito queda resaltada y con una barra a la izquierda que sigue en el detalle; el detalle tiene un título ("Cierres que incluye", "Liquidaciones que se rindieron") y su tabla va en un recuadro aparte. Las filas de total tienen una línea más marcada. En Rendiciones, las liquidaciones elegidas se resaltan y las que no van a rendirse quedan en gris. En el celular, el detalle entra en la pantalla y su tabla se desplaza sola.
- **Turnos → liquidación → rendición** (Caja y Rendiciones, como trabaja la agencia):
  - **Liquidar turnos** (Caja, botón nuevo): se eligen los turnos cerrados (y lo operado sin turno) y quedan agrupados en una liquidación. **No mueve plata**: solo agrupa. En Caja → Liquidaciones, el ojito de cada una muestra qué cierres incluye (con link a cada turno), cuánto sumaron a la caja y cuánto hay que rendir en fichas.
  - **Rendiciones**: se rinde **cualquier día**, eligiendo con casillas qué liquidaciones sin rendir entran (por defecto, todas). Lo que corresponde es ticket − extracciones de esas liquidaciones, más la diferencia de la rendición anterior. En el historial, el ojito muestra qué liquidaciones se rindieron. **Ya no hay días de corte** (se sacó de Configuración).
  - **Retiro del dueño** (Caja, botón nuevo; antes "Registrar liquidación"): es la plata que se lleva el dueño. Sale de la caja, con sus impuestos si se configuran (Configuración → Comisiones → Impuestos del retiro del dueño). En el arqueo es el renglón "Retiros del dueño".
  - **Columna "Comisión"** en Caja → Liquidaciones y en Rendiciones → Liquidaciones sin rendir: la comisión de la plataforma de cada liquidación, bruta (los impuestos se descuentan al rendir). Si todavía no hay liquidaciones, el aviso explica dónde se va a ver.
  - **Ganancia**: el detalle de cada liquidación muestra la comisión de la plataforma **bruta** (los impuestos sobre la comisión se descuentan al rendir). En Rendiciones → Historial, el ojito muestra la comisión, los impuestos que descontó la plataforma y la **ganancia de la agencia** (lo que entró a la caja); si lo cobrado no coincide con lo calculado, muestra la diferencia.
  - Los turnos cerrados antes de esta versión aparecen como "sin liquidar".
- **Fechas en hora de Argentina**: la fecha de los listados se mostraba con la zona horaria del navegador y la hora con la de Argentina; desde otra zona, un movimiento de las 21:50 podía aparecer con la fecha del día siguiente.
- **Comisión de retiro → "Sin cargas en los últimos (días)"**: van días enteros. Si se escribe con coma (p. ej. `1,5`), el aviso ahora explica que no lleva decimales y que el porcentaje va en "Comisión de retiro" (antes solo decía "Entre 0 y 365").
- **Botones y campos parejos**: campos, selectores, botones, filtros de período y el selector Carga/Retiro tienen el mismo alto (40 px en el panel, 46 px en el portal del jugador). Antes los botones del panel quedaban más bajos que los campos al lado (Reportes, Arqueo, impuestos). En las filas de impuestos, el botón Quitar queda a la altura del campo aunque aparezca un error.
- **Campos de porcentaje** (impuestos, comisiones, retención, tramos y comisión propia del staff): solo aceptan números y una coma decimal, con hasta dos decimales. Se puede escribir con punto o con coma (`2.5` queda `2,5`); letras, espacios y signos no entran.
- **Buscar jugador al registrar un pedido** (Cola → Registrar pedido): el buscador muestra un indicador de carga mientras busca, cada resultado muestra el nombre del jugador (usuario, o el de la plataforma) y abajo el teléfono y sus usuarios en plataformas, y si no hay coincidencias lo avisa. La búsqueda también encuentra por usuario en cualquier plataforma. Antes, los jugadores sin nombre de usuario (los que entraron por WhatsApp) aparecían solo con el teléfono.
- **Seguridad**: la API ya no manda el encabezado `X-Powered-By: Express` (aviso del escaneo de OWASP ZAP; el resto del escaneo dio 0 fallas).
- **Disco del servidor**: `actualizar` ahora borra la caché de compilación de Docker de más de una semana (había llegado a 21 GB de 26 GB usados).
- **Franja "Entorno de prueba"**: en el servidor de prueba (`MODO=interno`) la web muestra arriba un borde rayado naranja con la pestaña "Entorno de prueba", en la landing, el portal y el panel. No tapa clics ni mueve la pantalla. En producción no aparece.
- **Servidor de prueba en el mismo VPS** (`carga24.tech`): base, comprobantes, claves y staff propios. El Caddy de producción le pone el HTTPS y le pasa los pedidos por la red de Docker `carga24-entrada` (nuevo `MODO=interno` y `DOMINIO_PRUEBA`). Los buscadores no lo indexan. Ver `deploy/README.md` → "Servidor de prueba en el mismo VPS".
- **Empezar de cero antes del piloto**: `./deploy/carga24.sh limpiar-operaciones` borra lo operado en pruebas (pedidos con sus comprobantes, turnos, movimientos de caja, arqueos, rendiciones, liquidaciones, notificaciones y jugadores). Antes muestra cuánto hay, pide escribir `LIMPIAR` y hace un backup. Quedan el staff, perfiles, plataformas, cuentas de cobro, configuración, promociones, novedades y la auditoría; la numeración de pedidos vuelve a #1.
- **Portal del jugador en escritorio**: Cargar, Retirar y Cuentas van en una columna centrada (antes quedaban pegados a la izquierda).
- **Comisión a jugadores por tramos de monto** (Configuración → Comisiones → Comisión a jugadores): además del porcentaje base (desde $ 0), se pueden agregar tramos "desde $ X, tal %". El tramo sale de **lo que transfiere el jugador** y el porcentaje va **sobre todo el monto** (no por partes). Ej.: 3 % hasta $ 999,99, 2 % desde $ 1.000, 1,5 % desde $ 10.000 → transfiere $ 5.000 → 2 % → se le cargan $ 4.900. Es igual para todas las plataformas. El panel (Nuevo pedido) y la pantalla de carga del jugador muestran el porcentaje que corresponde al monto escrito, y cada pedido guarda el suyo. La comisión de retiro sigue fija. Ojo: si un tramo cobra menos que los impuestos del banco (Palpitos 3,1 %), la diferencia la pone la agencia (se ve en el ticket del turno y en Reportes).
- **Impuestos y comisiones por plataforma y por etapa** (Configuración → Plataformas → **Impuestos y comisiones**, con pestañas):
  - **Carga**: impuestos del banco sobre lo que transfiere el jugador. Se calculan al crear el pedido (en efectivo no hay) y **salen de la caja solos**: al cerrar el turno, en un movimiento "Impuestos del banco" aparte (o enseguida, si la carga es sin turno). La migración le pone a Palpitos 2,5 % y 0,6 % (los nombres se pueden cambiar). Rige para las cargas nuevas: **ya no hay que cargar esos impuestos a mano** en Caja → Ajuste manual (si no, se cuentan dos veces).
  - **Extracción**: la **comisión de retiro** (antes en Configuración → Comisiones, ahora de cada plataforma, con el mismo valor) y los impuestos del banco sobre lo que se le transfiere al jugador (por ahora ninguno).
  - **Rendición**: la comisión que paga la plataforma sobre el neto, sus impuestos y la retención (lo que antes era "Facturación").
- **Impuestos del retiro del dueño** (Configuración → Comisiones): una lista para toda la caja, por ahora vacía. Si se cargan, al registrar el retiro salen en un movimiento aparte y el modal muestra cuánto.
- **Planilla, cierre y comprobante del turno**: renglón "Impuestos banco" (resta del Saldo cierre) con lo que cubre el porcentaje y **lo que pone la agencia** (Palpitos: descuento 3 % contra 3,1 % del banco → la agencia pone el 0,1 %). El listado de movimientos del comprobante muestra los impuestos de cada pedido. Caja → Turnos sin liquidar suma una columna con los impuestos.
- **Reportes**: "Ganancia de la agencia" ahora también suma el descuento a jugadores menos los impuestos de las cargas (si da negativo, es lo que pone la agencia) y resta los impuestos de las extracciones. El indicador "Descuento a jugadores" dice cuánto fueron los impuestos del banco y cuánto puso la agencia.
- **Comisión de la plataforma como la explicó el cliente (09/12)**: es un porcentaje del **neto cargado** (las extracciones no la cambian). A esa comisión la plataforma le descuenta impuestos, y lo que queda es la **ganancia de la agencia**. Con Palpitos (2,5 %; PyP 2,3 %, Ingresos Brutos 6,5 %, Provincia 1,5 %): transfieren $ 100.000 → neto $ 97.000, comisión $ 2.425, impuestos $ 249,79, ganancia $ 2.175,21. La migración deja así a Palpitos: comisión 2,5 %, esos impuestos y **sin retención** (los impuestos sobre lo transferido los paga la agencia, cubiertos por el descuento del 3 %).
- **La comisión entra a la caja al rendir**: al registrar la rendición se anota cuánto pagó la plataforma (por defecto, la comisión neta calculada) y entra como movimiento "Comisión de la plataforma". El arqueo la suma.
- **Impuestos sobre la comisión configurables** en Configuración → Plataformas → Facturación (nombre y porcentaje, hasta 10).
- **Reportes**: el indicador principal es "Ganancia de la agencia" (comisión neta de las plataformas + comisión de retiros). El 3 % que se descuenta a los jugadores aparece aparte como "Descuento a jugadores", porque cubre los impuestos sobre lo transferido. El desglose por plataforma muestra cargado, extracciones, comisión, impuestos y comisión neta.
- **Demo de la caja en orden de trabajo**: `./deploy/carga24.sh demo-caja cargar` ahora recorre turnos y cierres de anteayer y ayer, impuestos del banco, arqueo de esos días (con el Mercado Pago de extracciones y una falta de $ 1.500), una liquidación por día, la rendición de esas dos liquidaciones y el retiro del dueño, y deja un turno abierto hoy. Si ya había una demo, la reemplaza (antes había que borrarla primero). `borrar` también borra el arqueo de la demo.
- **El jugador recibe todo lo cargado**: lo que retiene la plataforma (en Palpitos, el 2,5 % de la ley 27.346) ya no se le muestra como fichas de menos. Antes la app le decía al jugador y al operador que le quedaban $ 946,34 de cada $ 970 cargados; ahora, $ 970.
- **Facturación por plataforma** (Configuración → Plataformas → Facturación): cada plataforma tiene su retención (incluida en lo cargado, como Palpitos, o calculada sobre lo cargado) y la comisión que le paga a la agencia sobre el neto. Con Palpitos (2,5 % incluido, 3 %): cargados $ 10.000 → retiene $ 243,90, neto a facturar $ 9.756,10, comisión para la agencia $ 292,68. Se ve en Rendiciones (por período), en Reportes (indicador "Comisión de plataformas" y desglose "Por plataforma"), en el cierre y en el comprobante del turno. Cada pedido guarda la suya: cambiar la regla no toca lo ya hecho. El impuesto que estaba en Configuración → Comisiones pasa a cada plataforma.
- **Comisión en modo Descuento como la agencia**: el porcentaje sale de lo que transfiere el jugador y el resto se le carga. Con 3 %: transfiere $ 100.000 → se le cargan $ 97.000 y la ganancia es $ 3.000 (antes daba $ 97.087,38 y $ 2.912,62). Hay que elegir **Configuración → Comisiones: modo Descuento, 3 %**. Los pedidos ya creados no cambian.
- **Rendición a Palpitos desde la caja** (los cortes fijos se reemplazaron por las liquidaciones, ver arriba): lo rendido **ahora sale de la caja** (movimiento "Rendición a Palpitos"), así el Inicio del turno siguiente es lo que queda en el banco después de rendir. Las rendiciones anteriores no habían movido la caja.
- **Impuestos del banco**: en Caja → Ajuste manual hay una opción "Impuestos del banco" (siempre resta). Tienen su renglón en el arqueo y en los movimientos.
- **Mercado Pago de extracciones**: fondo fijo aparte de la caja con el que se pagan los retiros (Configuración → Montos y cuentas; arranca en $ 6.000.000, con 0 no se usa). El cierre y el comprobante del turno dicen cuánto hay que devolver del banco al Mercado Pago (lo pagado por transferencia). El arqueo muestra cuánto tiene que haber en el Mercado Pago (descontando lo pagado en turnos abiertos), deja anotar cuánto hay y guarda la diferencia. Lo del Mercado Pago no se suma a lo contado de la caja.
- **Arqueo**: suma también las rendiciones a Palpitos y los impuestos del banco.
- **Cuentas de cobro** (menú Cuentas de cobro): varios alias o CBU donde transfieren los jugadores, cada uno activo o no. Si Mercado Pago entra en mantenimiento se desactiva ese y se activa el de respaldo. El jugador ve solo los activos (si hay más de uno, todos, con botón Copiar en cada uno); sin ninguno activo no puede pedir cargas por la web. Lo gestiona quien tenga el permiso nuevo "Cuentas de cobro" (Admin y Supervisor). El alias que estaba en Configuración pasa solo a la lista; esa sección ahora es "Atención".
- **Teléfono confirmado por el staff**: el jugador que se registra solo ya no se lleva automáticamente los pedidos cargados con su teléfono (cualquiera podía registrarse con el número de otro). En su ficha aparece "Teléfono sin confirmar" con cuántos pedidos esperan; al confirmarlo se vinculan esos y los que se carguen después. Los jugadores que ya existían quedan confirmados. A futuro: verificación por SMS.
- **Ojito en las contraseñas** para ver lo que se escribe (ingreso, registro, cambio de contraseña).
- **Seguridad**: nadie puede dar permisos que no tiene ni tocar a alguien con más permisos (crear staff o perfiles, cambiar perfil o ajustes, resetear contraseña o 2FA, bloquear, cerrar sesiones). Antes, quien gestionaba el staff podía crear un Admin o resetearle la contraseña a uno.
- **Seguridad**: límite por IP en el registro de jugadores (10 cada 15 minutos) y en los ingresos fallidos sumando todos los usuarios (30 cada 15 minutos); el límite por usuario sigue igual. El limitador borra solo lo vencido para no llenar la memoria.
- **Seguridad**: la web manda una Content-Security-Policy (solo scripts y estilos propios, más las fuentes de Google).
- **Efectivo y transferencia por separado**: el cierre de turno y su comprobante muestran cuánto se movió en efectivo (cobrado − pagado en mano) y cuánto por transferencia; el arqueo dice cuánto se movió en efectivo en el período; Reportes tiene el desglose "Por medio de pago", un filtro "Medio" y la columna "Medio" en el Excel. Los pedidos del jugador desde la app son siempre por transferencia; el efectivo se elige al registrar un pedido en el panel ("Efectivo (paga en persona)").
- **Arqueo** (menú Caja → Arqueo): elegís un período (semana pasada, esta semana, ayer, hoy o las fechas que quieras; la semana va de lunes a domingo) y muestra lo que tendría que haber en la caja al terminar: Saldo al empezar + cierres de turno + pedidos sin turno ± ajustes − liquidaciones. Al lado, la ganancia, el Ticket, las Extracciones y el RDO neto del período para comparar con la plataforma. Se anota lo que hay en cada cuenta y en efectivo, muestra la sobra o la falta y se guarda (permiso nuevo "Guardar arqueos", el perfil Admin lo trae). También lista los turnos y los movimientos de la caja del período.
- **Cálculo como la planilla de la agencia**: el monto de una carga es el **Ticket** (lo que se carga en la plataforma, con el impuesto ley 27.346 incluido) y el porcentaje se calcula sobre el ticket. Ejemplo con 3 %: ticket $ 1.000.000 → el jugador transfiere $ 1.030.000 y la ganancia es $ 30.000. En modo descuento, de lo que transfiere se descuenta el porcentaje y el resto es el ticket.
- **Cierre de turno con los renglones de la planilla**: Inicio, Ticket, Porcentaje, Saldo Cte, Extracciones, Dev. extracción y Saldo cierre; lo contado muestra **Sobra** o **Falta**; RDO neto (Ticket − Extracciones). El comprobante imprimible usa los mismos renglones.
- **Control contra el ticket de la plataforma** al cerrar: se copian las ventas de saldo virtual y las extracciones del ticket de Palpitos y se ve la diferencia renglón por renglón. Queda guardado en el turno y en el comprobante.
- **Ojito para ver el detalle** en cada fila (jugadores, staff, perfiles, pedidos, turnos, movimientos de la caja, reportes): el nombre o el número dejan de ser enlaces. En el celular el ojito queda siempre a la vista.
- Los montos con centavos se muestran con dos decimales ($ 9.756,10).
- Reportes en el celular: los filtros ya no se salen de la pantalla.

- **Cierre por inactividad** configurable en Configuración → Seguridad (staff: 30 minutos por defecto; jugadores: sin límite). Un minuto antes aparece "¿Seguís ahí?" y, si nadie responde, la pantalla vuelve al ingreso con el aviso "Tu sesión se cerró por inactividad".
- Jugadores: **Dispositivos conectados** (en el menú de la cuenta). Muestra dónde está abierta la cuenta y permite cerrar una sesión o todas las demás. Al quedar afuera (la cerró desde otro dispositivo, cambió la contraseña o el panel lo bloqueó) la pantalla de ingreso explica por qué.
- Staff: **una sesión por persona** (configurable de 1 a 3 en Configuración → Seguridad). Si ingresa en otro dispositivo, el anterior vuelve al ingreso con el aviso "Tu sesión se cerró porque ingresaste desde otro dispositivo". En la ficha de cada persona del staff se ven sus sesiones abiertas (dispositivo, IP, desde cuándo) y se pueden cerrar una o todas; queda en la auditoría.
- Cola: cada columna tiene su propio buscador (alias, monto, usuario, teléfono, número…) y un botón para ordenar por llegada o alfabéticamente por jugador (se recuerda en el navegador).
- Datos de prueba de la caja: `./deploy/carga24.sh demo-caja cargar` (y `borrar`) recorre cierres positivo, negativo, en cero y sin movimientos, liquidación, ajuste, pedido sin turno, rendición parcial y un turno abierto.

## [0.8.0] - 2026-12-05

- La web es una **app instalable** (PWA): ícono en la pantalla de inicio, pantalla completa y aviso "Hay una versión nueva" para actualizar.
- Landing: franja "Instalá la app" al final y barra flotante que acompaña el scroll.
- Al cargar, el comprobante se ve destacado (obligatorio u opcional) y se puede agregar otra cuenta en la misma pantalla.
- Usuarios del jugador en cada plataforma: paso opcional en el registro y sección en Cuentas; el operador los ve en el pedido.
- Detalle del pedido para el operador más claro, con botones para copiar.
- **Versiones**: número de versión y commit al pie de la landing, en el menú del panel y en el menú de cuenta del jugador; `GET /api/v1/version`.

## [0.7.0] - 2026-11-28

- **Turnos**: iniciar y cerrar turno desde la barra superior del panel (con reloj). Sin turno no se operan pedidos, salvo quien tenga el permiso de turno opcional.
- **Cierre de turno** con comprobante tipo ticket, imprimible, y la tabla de movimientos al lado.
- **Caja**: saldo, liquidaciones y ajustes. **Rendiciones** en fichas con arrastre.
- Impuesto de la plataforma en el cálculo de la ganancia y comisión de retiro para quienes nunca cargaron.
- Pedidos en la ficha del jugador; rechazados en los reportes; desgloses plegables.
- Panel con estilo consola y menú lateral que se encoge a solo íconos.
- Configuración en pestañas, con los botones de guardar a la derecha.
- `DOS_FACTORES=no` para ingresar al panel sin código (solo pruebas).

## [0.6.0] - 2026-11-25

- Despliegue en el VPS: Docker Compose, Caddy con HTTPS, backups diarios, scripts del servidor y prueba de la infraestructura en CI.
- Vista de escritorio del jugador, menú de cuenta y elección de plataforma.
- Búsqueda instantánea en la cola.
- Logo como animación de carga y logo dorado metálico.
- Dominio nuevo `carga24.bet`, con el anterior redirigiendo.

## [0.5.0] - 2026-11-20

- Promociones con cupón, vigencia y lugares donde se muestran.
- Landing en React. Comprobante opcional desde cuentas ya verificadas.

## [0.4.0] - 2026-11-20

- Reportes con exportación a Excel, configuración del negocio y auditoría.

## [0.3.0] - 2026-11-20

- Portal del jugador: cuentas bancarias, avisos y novedades.

## [0.2.0] - 2026-11-20

- Pedidos de carga y retiro, cola del panel en vivo y comprobantes.

## [0.1.0] - 2026-11-20

- Base del proyecto: registro e ingreso de jugadores, ingreso del staff con 2FA, usuarios, perfiles y permisos.
