# Estado maestro — GōkuLab Academic Management System

**Corte de auditoría:** 1 de enero de 2027  
**Estado:** auditoría integral en curso; no autoriza por sí mismo un despliegue a producción.

Este documento es la referencia operativa para continuar el trabajo sin depender del historial de conversación. Debe actualizarse al cerrar cada bloque de auditoría, corrección, prueba y despliegue.

## 1. Objetivo y reglas de trabajo

Completar una revisión transversal del sistema: integridad financiera, inscripciones, alumnos, grupos, profesores, asistencia, calendario, reagendaciones, seguridad, reportes, dependencias y experiencia administrativa.

Reglas obligatorias:

- No inventar datos ni decisiones de negocio.
- Preservar cargos, abonos, descuentos, fechas y trazabilidad históricos.
- No borrar ni migrar datos financieros sin conciliación y autorización específica.
- No alterar el flujo validado de pagos múltiples de GōkuLab Experiences.
- Diferenciar siempre código corregido, CI aprobado, preview desplegado, backend desplegado y funcionalidad validada en producción.
- Consultar al propietario solo ante decisiones críticas de negocio, datos o riesgo irreversible.

## 2. Arquitectura y producción verificada

| Componente | Estado conocido |
|---|---|
| Repositorio | `jcrendon0909/Goku-Lab-Academic-Management-System` |
| Rama principal | `main` |
| Backend Render | `Goku-Lab-Academic-Management-System-backend` |
| URL canónica del backend | `https://goku-lab-academic-management-system.onrender.com` |
| Rama configurada actualmente en Render | `main` |
| Auto-deploy de Render | Activo |
| Último despliegue de backend verificado | Commit `edb99ed820631eb3bc39362b5394f18c652de0c7` |
| Frontend Cloudflare Pages | Proyecto `goku-lab-academic-management-system` |
| Dominio operativo conocido | `horarios.gokulab.mx` |
| Base MongoDB | `gestion_academica` |

Cadena de producción previamente verificada: `horarios.gokulab.mx` → Cloudflare Pages → backend Render canónico → MongoDB Atlas, base `gestion_academica`.

**Advertencia de configuración:** en `main`, el archivo `public/config.json` todavía contiene como `apiUrl` el host incorrecto `goku-lab-academic-management-system-vqxv.onrender.com`. El frontend resuelve primero `/config.json` y después la variable de entorno, por lo que el valor de ese archivo puede prevalecer sobre `VITE_API_URL`. La rama de auditoría corrige el archivo y el fallback de `src/services/api.ts` al host canónico. No cambiar producción manualmente fuera del flujo de revisión y despliegue.

## 3. Línea base funcional que debe preservarse

La versión desplegada en backend en el commit `edb99ed820631eb3bc39362b5394f18c652de0c7` contiene las mejoras de GōkuLab Experiences y su libro separado de movimientos de pago.

Reglas ya validadas por el propietario:

- Experiences registra pagos múltiples como movimientos separados.
- Los ingresos se reconocen por fecha efectiva de cobro.
- Los movimientos pueden editarse o anularse conservando historial de auditoría.
- El reporte mensual considera la fecha efectiva de los movimientos.
- No sustituir ni simplificar este flujo con el sistema de pagos regulares.
- El ZIP de auditoría aportado por el propietario contiene el sistema hasta las modificaciones del reporte de rentabilidad y Experiences; es la línea base de referencia para comparar, no una autorización para sobrescribir cambios posteriores.

## 4. Auditoría integral — PR #5

- PR: [#5 — Auditoría integral: integridad financiera, permisos y seguridad](https://github.com/jcrendon0909/Goku-Lab-Academic-Management-System/pull/5)
- Rama: `audit/correcciones-integridad-inscripciones-2026-12-31`
- Base: `main`
- Último commit de auditoría al corte: `df2568fba890923aa3e04c8315a7abc85d6d9e25`
- Estado: abierta, en borrador; no fusionada.
- CI del commit funcional `888c0b3` aprobado (run `53151376049`, ejecución 685): build frontend, pruebas existentes, sintaxis backend, compatibilidad de dependencias y auditorías de dependencias completadas correctamente.
- Un CI previo del commit `42a6f42` detectó un error de sintaxis en el callback de ordenamiento de pagos a profesores; corregido en `654a889` y validado con CI exitoso.
- Preview Cloudflare: despliegue exitoso confirmado para `88e67d3`, URL `https://3d75f8df.goku-lab-academic-management-system.pages.dev`; el build del head `e95adfc` está en curso.
- Backend Render: no se ha desplegado la rama de auditoría.
- MongoDB: no se modificaron documentos durante esta auditoría.

### Alcance incorporado en la rama

- Edición individual y masiva de inscripciones con validación y trazabilidad.
- Altas, cambios de grupo y bajas que preservan el historial financiero.
- Reconciliación idempotente de cargos con horizonte rodante de 12 meses.
- Preservación de cargos con abonos, descuentos y marcadores históricos.
- Edición y anulación de abonos con historial.
- Historial de asignaciones de profesor por fecha efectiva.
- Restricciones de acceso de profesores a grupos, alumnos, calendario y asistencia.
- Bajas lógicas de alumnos, grupos, cursos y profesores.
- Migración de contraseñas antiguas a bcrypt al primer inicio de sesión.
- Tokens de restablecimiento almacenados como hash.
- Cancelación auditada de reagendaciones.
- Exportación CSV con protección contra fórmulas.
- Endurecimiento de consultas de búsqueda y dependencias.
- Protección del flujo de pagos múltiples de Experiences.

### Correcciones adicionales incorporadas durante esta continuación

1. Recordatorios de WhatsApp: incluir cargos parciales, calcular el saldo real después de abonos activos y descuentos, y no notificar saldos ya cubiertos.
2. Historial de asistencia: filtrar los registros que recibe un profesor por la sesión y la asignación efectiva de esa fecha, no por su relación actual con el alumno.
3. Registro de asistencia: cuando existe una sesión, el snapshot histórico de esa sesión prevalece sobre la asignación actual del grupo.
4. Finalización de inscripción: guardar la finalización, cancelar cargos futuros sin abonos y reconciliar cargos dentro de una misma transacción.
5. Registro de abonos y anticipos: agrupar en una transacción la creación del movimiento, actualización del cargo, aplicación de tarifa futura y generación de meses cubiertos.
6. Creación de reagendaciones: guardar el movimiento y las asistencias de origen/destino en una transacción.
7. Cancelación masiva de reagendaciones: cancelar todo el lote en una transacción para evitar resultados parciales; generar IDs mediante el contador atómico compartido.

Estas correcciones requieren pruebas funcionales de negocio además de CI; no se consideran validadas solo por compilar.

## 5. Hallazgos de datos del snapshot de auditoría

El snapshot exportado el 31 de diciembre de 2026 contenía:

| Colección | Documentos |
|---|---:|
| `inscripciones` | 138 |
| `pago` (colección activa usada por la aplicación) | 1,857 |
| `abonos` | 560 |
| `pagos` (colección heredada, plural) | 35 |

Hallazgos detectados en ese snapshot:

- No se encontraron pares duplicados `idAlumno + grupoId` en las 138 inscripciones.
- El índice único compuesto propuesto no colisionaba con ese snapshot.
- La colección heredada `pagos` contenía 35 documentos: 24 IDs coincidían con registros de `pago`, 11 no aparecían en la colección activa y 20 de los coincidentes tenían diferencias de monto o estatus.
- Se detectaron 12 abonos activos vinculados a cargos inactivos o cancelados.
- El sincronizador habría generado 164 cargos faltantes para 2027 según ese snapshot.
- También existen marcadores históricos de $0 y descuentos antiguos que deben preservarse.

**Importante:** estos son resultados de un snapshot anterior, no una lectura actual de Atlas. No migrar, eliminar ni corregir automáticamente esos registros. Requieren backup reciente y conciliación.

## 6. Bloqueos antes de producción

1. Obtener y verificar un backup reciente de MongoDB Atlas.
2. Completar revisión del diff de PR #5 y ampliar pruebas funcionales financieras y de permisos.
3. Validar el endpoint y la configuración corregida mediante el preview y el servicio correcto.
4. Ejecutar smoke tests con datos de prueba o entorno aislado; no probar escrituras de la rama contra datos reales de producción.
5. Definir un procedimiento de rollback para frontend y backend.
6. Conciliar los 12 abonos activos asociados a cargos inactivos/cancelados y la colección heredada `pagos` frente a `pago`, sin alterar registros hasta contar con evidencia.
7. Definir el criterio de atribución de ingresos de un grupo cuando cambia de profesor: por mes de clase, fecha de cobro o sesiones impartidas. Es una decisión de negocio pendiente.

## 7. Siguiente secuencia de trabajo

1. Terminar la auditoría estática de todos los módulos y revisar los cambios de PR #5.
2. Incorporar pruebas de regresión para integridad financiera, permisos históricos y transacciones.
3. Verificar el preview de Cloudflare y el comportamiento del frontend con la URL canónica.
4. Obtener backup reciente y confirmar restaurabilidad.
5. Fusionar a `main` solo cuando las validaciones y el backup estén completos.
6. Dejar que Render despliegue desde `main` y verificar commit, estado y logs.
7. Ejecutar smoke tests funcionales y documentar los resultados reales de producción.

## 8. Registro de despliegues y validaciones

Añadir una entrada por cada entrega con:

- fecha y hora;
- commit y rama;
- PR y resultado de revisión;
- pruebas ejecutadas y resultado;
- URL/ID del preview;
- servicio y commit desplegado;
- smoke tests realizados;
- cambios en datos (si los hubo);
- backup y rollback asociados;
- validación explícita del propietario cuando aplique.

---

**Este documento es un corte de continuidad, no un cierre de auditoría.** Mantenerlo actualizado en cada bloque para que una nueva conversación pueda continuar sin pedir al propietario que reconstruya el trabajo anterior.


## 9. Revisión de experiencia visual y tablas — en curso

Requisitos añadidos por el propietario el 1 de enero de 2027:

- Revisar todas las pantallas, especialmente contenedores con altura fija y `overflow-hidden` que recortan tablas o fuerzan scroll anidado.
- Establecer una experiencia consistente de filtros (búsqueda, selects, fechas, rangos, limpieza y estado vacío).
- Permitir ordenamiento ascendente/descendente en las columnas importantes: nombres, identificadores, fechas, importes, estatus, categorías y cantidades.

### Base compartida incorporada en la rama de auditoría

- `src/styles/table-system.css`: estilos compartidos para scroll de tablas, cabeceras sticky, interacción de filas, controles de filtro y foco accesible.
- `src/app/utils/tableSorting.ts`: ordenamiento reutilizable con tratamiento de valores nulos, texto, números y fechas.
- `src/app/components/ui/SortableTableHead.tsx`: cabecera ordenable accesible con indicador de dirección.
- `BackgroundVideo.tsx` y `Layout.tsx`: corrección inicial de scroll/altura para evitar que el contenido quede recortado dentro de contenedores de pantalla anidados.

### Pantallas ya adaptadas en este bloque

- Alumnos, profesores y cursos: contenedores de tabla adaptables y controles de filtro normalizados; mantienen ordenamiento de sus columnas.
- Consulta de inscripciones: contenedor compartido y ordenamiento en todas las columnas informativas.
- Editor de inscripciones: contenedor compartido y controles de búsqueda/filtro normalizados.
- Gastos: contenedor compartido, filtros normalizados y ordenamiento por categoría, concepto, monto, fecha, mes y año.
- Pagos a profesores: filtros normalizados y ordenamiento por profesor, tipo, número de pagos y total.
- Consulta de asistencias: contenedor compartido y ordenamiento por fecha, grupo, profesor, estado y comentario.
- GōkuLab Experiences: contenedor compartido y ordenamiento de inscripciones por alumno, monto, fecha de cobro, semanas, inicio y fin.
- Historial de pagos de Experiences: ordenamiento por fecha efectiva, importe, método y referencia.
- Administración de usuarios: ordenamiento por usuario, nombre, rol e ID de profesor.
- Reagendaciones: ordenamiento por ID, alumno, curso, origen, destino, fecha, tipo y modalidad.
- Rentabilidad de profesores: ordenamiento de la tabla principal por profesor, ingresos, costos, utilidad y margen.
- Editor de inscripciones: ordenamiento por estatus de revisión además de los campos financieros y académicos; al modificar filtros vuelve a la primera página.
- Grupos: filtros de búsqueda y día de clase incorporados al patrón visual compartido.
- Pagos a profesores: tablas de detalle expandidas también tienen desplazamiento horizontal propio para evitar recortes.
- Pagos a profesores: la columna de asistencia registrada también se puede ordenar por las horas reales reportadas.
- Historial de pagos de Experiences: la columna de referencia ordena por referencia y notas combinadas.
- Se corrigió el campo de ordenamiento de origen en reagendaciones para que coincida con el ID de grupo mostrado; el salario de profesores se ordena por la tarifa efectiva según su esquema de pago.
- Editor de inscripciones: ordenamiento desde el servidor (no solo la página cargada) por nombre, alumno, grupo, mensualidad, día de pago, fecha de inicio, modalidad, comentarios y estatus.
- Reporte global, cobranza, asistencia, pagos y pantallas de reagendación: controles de filtro con estilos compartidos.
- Páginas de pagos, reporte global, carga de curso de verano, asistencia, usuarios, calendario y reagendación: se eliminaron restricciones de altura de viewport anidadas en pantallas de contenido/carga.
- Reporte de cobranza y rentabilidad de Experiences: contenedores adaptados al estilo compartido.

### Pendiente de validación visual

- Recorrer cada ruta en preview con ventanas grandes y pequeñas.
- Comprobar que el scroll vertical pertenece a la página cuando corresponde y el horizontal queda limitado a la tabla.
- Revisar modales, acordeones, tablas anidadas y formularios inline para asegurar que no se recortan.
- Completar ordenamiento de tablas restantes, especialmente tablas de detalle y reportes que todavía no usan `SortableTableHead`.
- Verificar los filtros por consistencia de comportamiento (no solo apariencia): mismos criterios de búsqueda, valores por defecto, limpiar filtros, estados vacíos y persistencia de selección.
- Ejecutar build/CI del último commit y revisar preview Cloudflare antes de considerar validado el frontend.

No se ha desplegado el backend ni se han modificado datos de MongoDB por estos cambios de interfaz.


## 10. Continuación de auditoría — 1 de enero de 2027

### Estado técnico confirmado

- Último commit funcional de PR #5: `888c0b3d1a53caccb1a35ebafe1df1db1828bae6`.
- GitHub Actions run `53151376049` (ejecución 685): completado con éxito; todos los pasos del job `build-and-test` concluyeron correctamente.
- Cloudflare Pages: preview `3d75f8df.goku-lab-academic-management-system.pages.dev` desplegado correctamente para el commit documental `88e67d3`; el head funcional `888c0b3` y la actualización documental `e95adfc` se están reconstruyendo.
- PR #5: abierta, draft, no fusionada. Backend y MongoDB de producción sin cambios desde esta rama.

### Revisión estática adicional

Se revisaron modelos y rutas de inscripciones, pagos, abonos, autenticación, asistencia, calendario y reagendaciones. Las operaciones financieras críticas revisadas usan transacciones; la API exige JWT y las rutas financieras añaden restricción administrativa. Se corrigieron validaciones de grupo/fechas en reagendaciones, cambios de tarifa solo para inscripciones activas y campos de auditoría de asistencia derivados del JWT.

La revisión no se considera cerrada: aún falta completar el rastreo de todos los puntos de entrada que generan cargos, revisar concurrencia e idempotencia de movimientos, verificar permisos por rol en cada ruta y ampliar pruebas automatizadas específicas de finanzas. No interpretar el CI verde como validación de todos esos escenarios.

### Riesgos y decisiones que permanecen bloqueados

- No ejecutar escrituras contra Atlas de producción ni migraciones de índices/datos hasta confirmar el backup reciente y su restaurabilidad.
- No fusionar ni desplegar backend mientras falten pruebas funcionales y smoke tests en entorno aislado.
- El preview de Cloudflare no cuenta con backend de staging: Render solo tiene el backend principal, configurado en `main`. Para impedir exposición de datos, la rama deshabilita las llamadas API desde hosts `*.pages.dev`. El preview sirve para revisión visual, no para login ni pruebas funcionales.
- Los hallazgos históricos de colecciones financieras requieren conciliación; no corregirlos automáticamente.


### Hallazgos y correcciones aplicadas en esta continuación

- Reagendaciones: ahora se valida la existencia y estado activo del grupo destino antes de crear el movimiento; las fechas nueva y original se validan antes de convertirlas o resolver la asignación del profesor. Esto evita referencias a grupos inexistentes y errores internos por fechas inválidas.
- Abonos: el cambio de mensualidad desde el registro de un abono ahora exige una inscripción activa del mismo alumno y grupo. No modifica la tarifa de una inscripción histórica dada de baja o finalizada.
- Asistencia: `idProfesor` y `registradoPor` se obtienen de la identidad autenticada en el servidor, no de valores manipulables del navegador.
- Preview: las llamadas al backend quedan bloqueadas desde `*.pages.dev` para impedir que el frontend de pruebas consulte o modifique la base productiva.
- Validación: CI exitoso en el head funcional `888c0b3` (run 685). La validación automatizada incluye build, sintaxis, tests existentes y auditorías de dependencias; no sustituye pruebas de integración con MongoDB replica set ni pruebas funcionales con escenarios reales.



## 11. Estado más reciente — 1 de enero de 2027

- PR #5 continúa abierta y en borrador; no está fusionada.
- Último commit funcional: `888c0b3d1a53caccb1a35ebafe1df1db1828bae6`. CI `53151376049` (run 685) completado con éxito.
- Commit documental actual al corte: `e95adfc294791c188554a414529cfdaaa6326a59`; su CI `53151483960` está en curso.
- Cloudflare Pages está construyendo el commit `e95adfc`. El último preview exitoso conocido es `88e67d3` en `https://3d75f8df.goku-lab-academic-management-system.pages.dev`.
- El frontend en `*.pages.dev` ahora bloquea la resolución del backend. El preview es visual solamente; no debe permitir login ni lecturas/escrituras a producción.
- Render confirma que el único backend del sistema académico es `Goku-Lab-Academic-Management-System-backend`, conectado a `main`, auto-deploy activo; no hay servicio de staging.
- Correcciones funcionales en esta continuación: validación de grupo destino y fechas de reagendación; cambios de tarifa limitados a inscripciones activas; `idProfesor` y `registradoPor` de asistencia derivados del JWT; bloqueo de API desde previews.
- No se han modificado documentos de MongoDB ni desplegado backend desde la rama de auditoría.



## 12. Continuación de revisión — recordatorios de pago

- Commit funcional/documental al corte: `68ef3acfcb15438476188105ec969d5b0e90bc0c`.
- CI GitHub Actions run `53161476615` (run 697): completado con éxito; todos los pasos de `build-and-test` aprobados, incluyendo pruebas de fechas, autenticación, asignaciones históricas, sintaxis backend, build frontend y auditorías de dependencias.
- Se corrigió el texto de recordatorios de WhatsApp: ahora utiliza saltos de línea reales, no los caracteres literales `\\n`, y presenta la fecha de vencimiento exacta del cargo.
- La selección de recordatorios se basa en el rango del día civil de `fechaInicioPago`, que en el libro mensual representa la fecha efectiva de vencimiento generada para cada cargo. Esto conserva correctamente los vencimientos ajustados al último día de meses cortos; no sustituirlo por una comparación simple con `diaPago`.
- El saldo recordado descuenta los abonos activos y aplica el porcentaje de descuento guardado en el cargo. Los cargos inactivos y los que no están en estado pendiente/parcial quedan excluidos.
- Preview: último despliegue exitoso confirmado en Cloudflare para el commit `7475ddf`, URL `https://099104a0.goku-lab-academic-management-system.pages.dev`. No se ha confirmado aún un despliegue para el head `68ef3ac`.
- PR #5 permanece abierta y en borrador. No se fusionó ni se desplegó backend; MongoDB no fue modificado.



### Estado de cierre de esta iteración

- Head actual de PR #5: `31a61ccc1dca4f377e3c8f25d091a510202dacf1` (actualización documental sobre el código funcional `68ef3acfcb15438476188105ec969d5b0e90bc0c`).
- CI del head documental: run `53161691135` (run 699), aprobado.
- Cloudflare Pages: preview desplegado para el código funcional `68ef3ac` en `https://c9009e73.goku-lab-academic-management-system.pages.dev`; el head documental `31a61cc` aún no tiene un despliegue independiente confirmado.
- PR #5 continúa abierta y en borrador; Render backend y MongoDB permanecen sin cambios.


## 13. Integridad adicional de fechas, vencimientos y operaciones atómicas

- Último commit funcional al corte: `03fb7df32433faea89c64f98efe49d289d05f715`.
- CI de push y pull request: runs `53162520433` y `53162525791` (ejecuciones 725 y 726), ambos completados con éxito. Pasaron pruebas de fechas, autenticación, historial de asignaciones, sintaxis backend, build frontend y auditorías de dependencias.
- Fechas: `parseFechaHoraMexico` ahora rechaza fechas y horas locales imposibles y valida fechas ISO con offset; se añadieron pruebas de regresión.
- Vencimientos: se centralizó `fechaCalendarioConDia`, que ajusta al último día válido del mes. La edición de día en `/pagos/actualizar-dia/:id` ahora actualiza también `fechaInicioPago` y solo permite cargos pendientes, activos y sin abonos; no altera movimientos pagados, parciales o cancelados.
- Consistencia de alumno: el cambio de nombre y la propagación a inscripciones, cargos y abonos ahora se ejecutan en una transacción única.
- Profesores: la validación de grupos activos en baja/cambio de estatus ahora consulta dentro de la misma sesión transaccional.
- Entorno local: `src/services/api.ts` prioriza el backend local o `VITE_API_URL` durante desarrollo y no permite que el `config.json` productivo desvíe por defecto una sesión local a producción.
- Preview Cloudflare: despliegue exitoso confirmado para el head `a0bda98`, URL `https://27932f64.goku-lab-academic-management-system.pages.dev`; alias de rama `https://audit-correcciones-integrida.goku-lab-academic-management-system.pages.dev`. El backend sigue sin desplegarse a Render.
- PR #5 sigue abierta y en borrador. No se han modificado documentos de MongoDB ni desplegado el backend.



- Confirmación posterior: Cloudflare Pages terminó correctamente el despliegue del head documental `a0bda98` en `https://27932f64.goku-lab-academic-management-system.pages.dev`.


## 14. Auditoría de asistencia y validaciones financieras adicionales

- Head funcional/documental al corte: `e691820cdbcd44af0331c189f50d09d8e8cafca7`.
- CI del head: push run `53163681737` (run 758) y PR run `53163686203` (run 759), ambos completados con éxito. Se aprobaron pruebas de calendario, autenticación, historial de asignaciones, nuevas pruebas de validación de asistencia, sintaxis backend, build frontend y auditorías de dependencias.
- Asistencia: antes de escribir registros, el backend comprueba que el alumno tenga inscripción vigente en el grupo y fecha, o que exista una reagendación real hacia esa sesión. Rechaza alumnos ajenos, IDs de reagendación no relacionados, estados desconocidos y duplicados. La identidad de quien registra o cancela la sesión se toma de la sesión autenticada, no del payload del navegador.
- Asistencia: se separa el upsert de registros regulares y reagendados para que un mismo alumno pueda aparecer en ambas modalidades sin que un registro sobrescriba al otro. Se añadieron pruebas unitarias de validación estructural y se incorporaron al CI.
- Abonos: se valida que el cargo base encontrado corresponda al mismo alumno y grupo indicados antes de registrar un abono o anticipo; evita vincular un movimiento a un cargo de otro alumno por una combinación incorrecta de identificadores.
- Gastos: creación y edición usan lista explícita de campos permitidos. No se permite que un payload de edición altere estado activo, creador o campos de eliminación; se validan concepto, monto y fecha.
- Pagos a profesores: se validan fechas y horas/semanas no negativas tanto al crear como al editar; se rechazan importes calculados inválidos. La fórmula vigente de salario fijo mensual se conserva, sin cambiar reglas de negocio.
- Cloudflare Pages: último despliegue frontend exitoso confirmado en el commit `669bc84`, preview `https://3def81e5.goku-lab-academic-management-system.pages.dev`. Los commits posteriores de esta iteración son backend, pruebas y documentación; no equivalen a un despliegue de backend.
- PR #5 continúa abierta y en borrador. No se fusionó, no se desplegó Render y no se modificaron documentos de MongoDB.



## 15. Cierre de revisión de Experiences — historial financiero

- Último commit funcional al corte: `b26595f45c002ce5f86e8e4a5e65aec14ab39956`.
- CI push run `53164003593` (run 768) y PR run `53164008320` (run 769), ambos completados con éxito. Pasaron pruebas de calendario, autenticación, historial de asignaciones, validación de asistencia, sintaxis backend, build frontend y auditorías de dependencias.
- Eliminación de inscripción Experience: ahora consulta el documento antes de borrar y bloquea la eliminación si existen movimientos de pago, si se activó el libro de pagos o si conserva cobro/fecha histórica legacy. Solo se permite eliminar inscripciones sin historial financiero.
- Alta de inscripción Experience: inscripción y pago inicial se crean en una transacción MongoDB, evitando que quede solo uno de los dos registros si falla la operación.
- Validaciones Experience: importes, semanas pagadas, fechas y nombre del alumno se validan antes de persistir.
- Cloudflare Pages: el último preview exitoso de frontend confirmado es el commit `5d83ebc`, URL `https://db3f309c.goku-lab-academic-management-system.pages.dev`. Los cambios posteriores son de backend, pruebas y documentación; Render sigue sin desplegar.
- No se han modificado documentos de MongoDB. PR #5 sigue abierta y en borrador.



## 16. Corrección contable de descuentos y recuperación de rama principal

- Head funcional al corte: `d29bf36339d40336870f593728c9d52f5d34a36c`.
- Se corrigió `GET /pagos/lista-completa`: el importe exigible se calcula después del descuento; el importe cobrado refleja el efectivo registrado, no el precio original; el saldo se calcula contra el neto. La respuesta conserva `montoOriginal` y `descuentoAplicado` para trazabilidad.
- El porcentaje de descuento se reconstruye tanto desde el cargo como desde los abonos marcados como descuento, usando el porcentaje máximo registrado. Esto protege reportes cuando el dato agregado del cargo no esté sincronizado.
- La pantalla de pagos ahora muestra el descuento y el importe original, mientras los totales/adeudos utilizan el importe neto y el efectivo real.
- Se añadieron pruebas unitarias para descuento parcial, pago histórico, condonación total, anticipos y sobrepagos. CI push run `53164591186` (run 783) y PR run `53164593655` (run 784), ambos aprobados; incluyen también las pruebas de asistencia, sintaxis, build y auditorías de dependencias.
- Preview Cloudflare exitoso para la UI de descuentos en commit `f491a18`: `https://7223ce75.goku-lab-academic-management-system.pages.dev`.
- Nota operativa: dos archivos auxiliares se crearon por error en `main` y se eliminaron inmediatamente. Como Render tiene auto-deploy habilitado, la versión temporal que llegó a ejecutarse contenía únicamente esos archivos no referenciados por rutas ni lógica de producción. Las eliminaciones quedaron desplegadas correctamente: commit `5698d14b0710bc252867b3215c810174a3e47ccb`, deploy `dep-dcrt2ei5c62s73fdu2n0`, estado `live`. Se verificó que ambos archivos ya no existen en `main`.
- No hubo cambios funcionales de backend provenientes de la auditoría en Render ni escrituras en MongoDB. El backend productivo continúa en la rama `main`; los cambios de auditoría siguen en la rama aislada y PR #5.



## 17. Estado de seguridad de dependencias en producción

- En el build de Render de la rama `main` (deploy de reversión `5698d14`), `npm install` reportó 28 vulnerabilidades: 4 moderadas, 20 altas y 4 críticas. El log no expuso el detalle de advisories en esa salida resumida; se conserva como hallazgo de producción pendiente de la actualización controlada.
- La rama de auditoría contiene actualizaciones de dependencias y elimina dependencias no utilizadas; sus CI push/PR `53164973086` y `53164977517` aprobaron tanto `npm audit --audit-level=moderate` como `npm audit --omit=dev --audit-level=moderate`.
- No se aplicaron actualizaciones de dependencias a `main` durante esta iteración. La mitigación está en PR #5 y debe llegar a producción mediante la fusión/despliegue controlados después de la copia de seguridad acordada.



## 18. Protección de tarifa futura al registrar descuentos

- El importe neto después de descuento se usa para calcular el saldo y el abono sugerido, pero al activar el cambio de tarifa mensual futura el formulario conserva como valor inicial la tarifa original (`montoOriginal`). Así, un descuento puntual no reduce silenciosamente la mensualidad de los meses siguientes.
- La pantalla de pagos pasa ambos importes al modal: neto exigible y original de tarifa.
- CI push run `53165181376` (run 793) y PR run `53165186848` (run 794), ambos aprobados, con pruebas, sintaxis, build y auditorías de dependencias.
- Preview Cloudflare exitoso confirmado para el cambio visual en commit `67bcefb`: `https://58656e47.goku-lab-academic-management-system.pages.dev` (commit `7dfa8d2`, despliegue exitoso).



## 19. Totales globales de cobranza independientes de paginación

- Los indicadores `totalPorRecolectar` y `totalRecolectado` ahora se calculan sobre todos los registros que cumplen los filtros actuales, antes de paginar. Cambiar de página ya no altera los totales del encabezado.
- Se extrajo `calcularTotalesCobranza` y se añadieron pruebas que comprueban independencia de la página, exclusión de alumnos inactivos y selección del mes correcto.
- CI push run `53165519479` (run 804) y PR run `53165524771` (run 805), ambos aprobados, incluyendo la nueva prueba.
- Preview frontend exitoso confirmado en commit `b1cb80b`: `https://86c334ad.goku-lab-academic-management-system.pages.dev` (commit `8aa0947`, despliegue exitoso). El cambio de totales es backend y no se ha desplegado a Render.



## 20. Validación de salarios y datos de cuentas

- Profesor: creación y edición rechazan salarios por hora/mensuales no numéricos o negativos; el modelo también impone `min: 0` para evitar que otras rutas persistan importes negativos.
- Profesor/usuario: se rechazan nombres vacíos o de tipo incorrecto y, al crear cuentas, usuario/contraseña compuestos solo por espacios.
- CI push run `53166024722` (run 820) y PR run `53166028839` (run 821), ambos aprobados; incluye pruebas de calendario, autenticación, historial de asignaciones, asistencia, pagos, cobranza, sintaxis, build y auditorías de dependencias.
- Preview frontend exitoso más reciente confirmado: commit `8aa0947`, `https://86c334ad.goku-lab-academic-management-system.pages.dev`. Esta iteración de validación de salarios y cuentas es backend.
- No se desplegó este backend a Render ni se modificó MongoDB.



## 21. Conciliación de saldos históricos de alumnos — snapshot de auditoría

Fuente: exportaciones JSON del repositorio privado `auditoria-pagos`, restauradas en MongoDB temporal y verificadas (20 colecciones, 3,414 documentos; ObjectId/fechas BSON preservados; 13 índices únicos). No es una lectura en vivo de Atlas.

Se encontraron siete alumnos con `alumnos.saldoAFavor > 0`, por un total de **$11,178**:

| Alumno | Saldo registrado | Evidencia en movimientos | Resultado |
|---|---:|---|---|
| ALU005 | $1,800 | $3,400 en abonos positivos; tres cargos marcados Pagado ($10,200), dos con abonos históricos de $0 | No conciliado |
| ALU027 | $1,350 | $12,150 en abonos positivos y $12,150 asociados a nueve cargos pagados; además hay un cargo activo pendiente | No conciliado |
| ALU028 | $1,350 | Mismo patrón de ALU027: $12,150 recibidos y nueve cargos pagados; un cargo activo pendiente | No conciliado |
| ALU033 | $2,150 | $12,150 en abonos positivos; cargos pagados por importe nominal de $13,750, con descuentos históricos y movimientos corregidos | No conciliado |
| ALU062 | $2,150 | Un abono de $3,950 frente a un cargo pagado de $1,800; diferencia exacta de $2,150 | Coincidencia aritmética; confirmar aplicación histórica |
| ALU066 | $878 | $12,078 en abonos positivos frente a $11,200 en cargos activos pagados; diferencia exacta de $878. Existe un abono promocional de $938 cuyo texto refiere febrero | Coincidencia aritmética; confirmar promoción/aplicación |
| ALU076 | $1,500 | $9,000 en abonos positivos y $9,000 en cargos pagados; el registro conserva dos cargos activos pendientes | No conciliado |

Los importes de ALU062 y ALU066 coinciden aritméticamente con el excedente entre abonos positivos y cargos pagados, pero eso no prueba por sí solo que el excedente siga disponible ni que no se haya aplicado por otro mecanismo. Los otros cinco saldos no se reconstruyen de forma fiable a partir de los movimientos exportados.

**No modificar ni consumir estos saldos automáticamente.** El campo `saldoAFavor` del alumno no tiene un libro auxiliar que identifique origen, fecha, aplicación y saldo remanente. Se requiere conciliación documental antes de cualquier ajuste. No se escribieron datos en Atlas.

## 22. Conciliación de nómina y consistencia de reportes

En el snapshot hay 173 pagos docentes activos, por un total de **$277,925**:
- Por hora: 133 registros, $157,925.
- Fijo mensual: 40 registros, $120,000.

Distribución según `createdAt` (mes de captura, regla contable acordada):

| Mes de captura | Registros | Importe |
|---|---:|---:|
| Julio 2026 | 13 | $20,850 |
| Agosto 2026 | 4 | $10,200 |
| Septiembre 2026 | 4 | $12,000 |
| Octubre 2026 | 116 | $178,875 |
| Diciembre 2026 | 36 | $56,000 |
| **Total** | **173** | **$277,925** |

En 165 de los 173 registros, el mes de `fecha` (periodo de trabajo editable) difiere del mes de `createdAt`. Octubre concentra 116 capturas, la mayoría de movimientos cuyo campo `fecha` corresponde a meses anteriores. Por ello, el pico de octubre refleja la fecha de captura en el sistema y no demuestra por sí solo que todas las transferencias bancarias ocurrieran en octubre. La regla acordada para los reportes es reconocer el gasto en el mes de captura.

Se mantiene un par de pagos activos de PROF003 por $3,000 cada uno, con misma fecha, método y observación, creados con 1 minuto 44 segundos de diferencia. Es una duplicidad aparente pendiente de comprobante; no se anuló. Otros pagos del mismo profesor e importe corresponden a semanas distintas y no se deben clasificar como duplicados solo por compartir importe.

Revisión estática de `server/routes/reportes.js`:
- Ingreso regular: `Abono.fechaAbono`, una vez por movimiento.
- Experiences nuevo: `fechaPago`; los registros históricos sin `fechaPago` usan `createdAt` como respaldo, no como prueba de fecha bancaria.
- Nómina en rentabilidad por profesor, rentabilidad global y utilidad mensual: `createdAt`, conforme a la regla acordada.
- Los importes de asignaciones de profesores en Experiences distribuyen ingreso, pero no generan costo salarial adicional.

Los tres reportes aplican la misma regla de nómina. La conciliación julio/agosto de cursos regulares y Experiences ya documentada se conserva como antecedente, con la limitación de fecha histórica indicada para Experiences.

**Estado:** conciliación de reglas y código completada sobre la rama; saldos históricos y posible duplicidad de PROF003 permanecen sin ajuste, sujetos a comprobantes. Sin merge, sin despliegue de backend y sin escrituras en MongoDB Atlas.


## 23. Diferencia detectada en ingresos regulares de julio 2026

Al contrastar la conciliación anterior con los JSON del respaldo restaurado, aparece una diferencia que debe quedar abierta:

- Conciliación previa documentada: julio **$55,400**.
- Exportación actual de `abonos`, agrupada por `fechaAbono`: 28 movimientos activos positivos, **$43,400**.
- Exportación actual de `pago`: 28 cargos activos marcados Pagado con `fechaPago` en julio, importe nominal **$43,540**; los descuentos registrados suman $140, por lo que el neto coincide con **$43,400**.
- Los 28 cargos pagados de julio tienen abono positivo relacionado en el snapshot.
- Diferencia pendiente entre la conciliación previa y el respaldo actual: **$12,000**. No se encontró en las colecciones `abonos` ni `pago` del respaldo revisado.

Agosto sí coincide: `abonos` suma **$43,500** (38 movimientos, 27 positivos y 11 marcadores de $0). El reporte actual usa `Abono.fechaAbono`, por lo que sobre el snapshot exportado julio resultaría $43,400, no $55,400.

No se debe reemplazar la cifra histórica de $55,400 sin revisar el origen de la conciliación previa y el respaldo de origen. Tampoco se debe sumar una diferencia de $12,000 sin identificar el movimiento que la respalda. La cifra de Experiences de julio ($71,203) es independiente y se mantiene conciliada por `fechaPago` explícita o, para los documentos históricos sin ese campo, `createdAt` como respaldo.

**Acción pendiente:** localizar el origen documental de los $12,000 y determinar si el reporte anterior incluyó una fuente o movimientos que no están en este snapshot. No se modificó código ni datos para forzar la coincidencia.


## 24. Experiences: inscripciones marcadas con libro de pagos sin movimientos

Se identificaron **11 inscripciones** con `usaHistorialPagos: true` pero sin movimientos en `pagoexperiences` en el snapshot. El usuario confirmó que esa colección no existe en Atlas. Las 11 conservan `montoPagoHistoricoSnapshot` o el importe original `montoPago`; algunas también conservan `fechaPagoHistoricoSnapshot` o `fechaPago`.

Importe histórico sin movimiento asociado: **$33,600**, distribuido por fecha efectiva disponible o, cuando falta, por `createdAt` como último respaldo:

| Mes | Registros | Importe |
|---|---:|---:|
| Junio 2026 | 2 | $1,000 |
| Julio 2026 | 5 | $18,800 |
| Agosto 2026 | 2 | $4,800 |
| Septiembre 2026 | 1 | $8,500 |
| Diciembre 2026 | 1 | $500 |
| **Total** | **11** | **$33,600** |

El reporte anterior filtraba incondicionalmente `usaHistorialPagos: true`, aun cuando no existiera ningún movimiento en `PagoExperience`. También las vistas de inscripción y rentabilidad del curso interpretaban esos casos como $0. Esto podía omitir ingresos históricos y mostrar un saldo pendiente incorrecto.

**Corrección implementada en la rama de auditoría:**
- Si existe cualquier movimiento de `PagoExperience` para una inscripción, el libro de movimientos es la única fuente; nunca se suma de nuevo el snapshot.
- Si no existe ningún movimiento, se recupera el importe histórico desde `montoPagoHistoricoSnapshot` y, si no existe, desde `montoPago`.
- Para la fecha se prioriza `fechaPagoHistoricoSnapshot`, después `fechaPago` y finalmente `createdAt`.
- La consulta de reportes incluye inscripciones marcadas para historial, pero solo usa el fallback cuando no hay movimiento asociado.
- Las vistas de inscripción y rentabilidad recuperan el importe histórico y exponen `historialPagosIncompleto` para identificar el estado de datos.

Pruebas unitarias añadidas para el fallback, prioridad de snapshots, ausencia de doble conteo y libro existente con saldo cero. CI en ejecución al documentar este hallazgo.

La diferencia previa de **$12,000** entre la conciliación regular de julio ($55,400) y el respaldo actual ($43,400) coincide exactamente con la inscripción Experience ALU169 / CV-2026-002 de $12,000. Es probable que se haya clasificado como ingreso regular en la conciliación anterior, aunque pertenece al programa especial; se deja como explicación probable, no como hecho demostrado. Con el fallback, los ingresos Experience históricos vuelven a considerarse en el reporte sin duplicarlos si aparecen movimientos reales.

No se alteraron documentos ni se migraron movimientos en MongoDB. El cambio solo modifica el tratamiento de reportes y vistas cuando falta el libro asociado.


Resultado esperado de la corrección sobre el snapshot (sujeto a CI):
- Julio: el reporte previo habría incluido $52,403; con el fallback debe incluir $71,203.
- Agosto: el reporte previo habría incluido $30,018; con el fallback debe incluir $34,818.
- Junio: se recuperan $1,000; septiembre, $8,500; diciembre, $500.
- La recuperación total máxima de registros sin libro es $33,600, pero no se suma si aparece cualquier movimiento asociado a la inscripción.
- Al comenzar una conversión manual, la pantalla advierte que el historial está incompleto y solicita confirmación. El backend también exige `reemplazarHistorico: true`, incluso cuando el indicador ya estaba marcado, y guarda el snapshot antes de crear el primer movimiento para que un fallo de alta no borre el respaldo histórico.


## 25. Profundización de los siete saldos a favor y patrones de pagos históricos

Se revisaron nuevamente las colecciones `alumnos`, `inscripciones`, `pago` y `abonos` por alumno y periodo. Los siete saldos suman $11,178. No existe un auxiliar de créditos que demuestre origen, aplicación y remanente; por eso no se compensan automáticamente. Se identificaron coincidencias y anomalías útiles para una conciliación con comprobantes:

| Alumno | Saldo en ficha | Evidencia relevante | Conclusión |
|---|---:|---|---|
| ALU005 | $1,800 | Inscripción GRU029 finalizada. Solo existe un abono positivo de $3,400 para enero; febrero y marzo tienen abonos $0, pero cargos marcados Pagado. | Los $1,800 no se pueden reconstruir; además, dos mensualidades tienen estado histórico que no corresponde a efectivo documentado. |
| ALU027 | $1,350 | Dos inscripciones finalizadas. Abono de $2,700 en febrero y registro $0 en marzo; los dos meses aparecen pagados. Julio GRU016 permanece pendiente por $1,350. | El anticipo de febrero parece cubrir febrero y marzo; el saldo de ficha coincide con una mensualidad pendiente, no prueba que sea crédito libre. |
| ALU028 | $1,350 | Patrón prácticamente idéntico a ALU027: $2,700 en febrero, marzo con $0, julio pendiente por $1,350. | Mismo resultado: no consumir ni compensar sin revisar recibos y la lógica histórica de anticipos. |
| ALU033 | $2,150 | Un abono de $3,400 en enero, $700 reasignados de marzo a mayo, y cargos con descuentos/abonos corregidos. Diciembre aparece pendiente. | El historial contiene reasignaciones y correcciones repetidas en notas; el saldo no se puede atribuir a un excedente limpio. |
| ALU062 | $2,150 | Un solo cargo de $1,800 marcado Pagado y un abono de $3,950 asociado al mismo cargo. Diferencia exacta $2,150. | Evidencia fuerte de excedente histórico, pero se debe confirmar que no se aplicó fuera del libro. |
| ALU066 | $878 | En enero: $1,340 + $938; la nota del segundo abono dice que era febrero por adelantado con promoción. El cargo de enero era $1,400 y el siguiente grupo comienza en mayo. Diferencia entre abonos y cargo de enero: $878. | Coincidencia fuerte con el saldo de ficha; falta verificar el comprobante y la regla de la promoción de febrero. |
| ALU076 | $1,500 | Abono de $3,000 en febrero, luego pagos para marzo, abril, mayo y agosto. Junio y julio están pendientes. | El saldo podría cubrir una de las mensualidades pendientes, pero el libro no muestra una aplicación inequívoca del saldo de ficha. |

**Prioridad de conciliación documental:** ALU062 y ALU066 son los dos casos con mayor evidencia aritmética de excedente. ALU027 y ALU028 requieren revisar si los anticipos de febrero se aplicaron a marzo y cómo se relacionan con el saldo de ficha. ALU005 y ALU033 requieren reconstrucción histórica de cargos marcados Pagado con movimientos cero o reasignados. ALU076 requiere comprobar el destino del excedente de febrero.

## 26. Duplicidades de nómina: separación de activos e inactivos

La búsqueda exacta por profesor, tipo de pago, importe, fecha de periodo, método y observaciones arroja tres grupos:

- **PROF003:** dos pagos fijos mensuales activos de $3,000, fecha 27-dic-2026, transferencia, observación “ultima de julio”, creados con 1m44s de diferencia. Duplicidad activa sin comprobantes; exposición aparente $3,000.
- **PROF010:** nueve documentos idénticos de $1,600 por hora, fecha de periodo 03-feb-2026, capturados prácticamente al mismo instante. Ocho están inactivos y uno activo. El efecto financiero actual del grupo es un solo pago activo de $1,600; no sumar los inactivos.
- **PROF006:** tres documentos idénticos de $300 por hora, fecha de periodo 06-feb-2026, creados en menos de un segundo. Dos están inactivos y uno activo. El efecto actual es un solo pago activo de $300.

Los grupos PROF010 y PROF006 parecen haber sido corregidos mediante baja lógica; no se debe reactivar ni borrar ningún documento. PROF003 sigue siendo el único grupo exacto con dos pagos activos. No se modificaron registros de nómina.


## 27. Visibilidad de créditos y documentación del respaldo

- La consulta de pagos devuelve `saldoNoAplicado` por movimiento, con `abonoId`, fecha de recepción e importe.
- `PaymentRow` presenta “Crédito disponible sin aplicar” fuera de la lista mensual, por lo que no depende de que el periodo del abono esté visible. `PagosPage` utiliza el mismo componente para sus vistas control, registro y próximos. La revisión fue estática; no equivale a una prueba visual manual en navegador.
- El panel aclara que el importe ya fue reconocido como ingreso y no se suma otra vez a cobranza. No aplica automáticamente el crédito.
- El snapshot histórico `alumnos.saldoAFavor` sigue separado de `Abono.saldoNoAplicado`; no se mezclan ni consumen automáticamente.

También se corrigió el README del repositorio privado `auditoria-pagos` en su rama principal: conteos de `cursoveranos` y `cursos` estaban invertidos, y el estado de restauración aparecía como pendiente pese a la ejecución exitosa. Ahora documenta 18 `cursoveranos`, 4 `cursos`, 3,414 documentos restaurados en MongoDB desechable, preservación BSON y 13 índices únicos reconstruidos. Mantiene explícita la limitación de que no se ha cotejado `listIndexes()` del Atlas productivo.

Validación más reciente del PR #5, commit `2c21a70938ca1e892fc5f2220f51aa02819bbcd7`:
- CI de PR: **success**, incluyendo integración con MongoDB temporal, pruebas de anticipos, nómina, fallback de Experiences, sintaxis backend, build frontend y auditorías de dependencias.
- Preview de Cloudflare Pages: **Deploy successful**.
- PR #5 permanece abierta, Draft y mergeable.
- Render backend y MongoDB Atlas de producción no se modificaron.


---

## 10. Corte consolidado y verificable — 1 de enero de 2027

Este apartado prevalece sobre los cortes históricos anteriores cuando exista diferencia de estado.

### Código y CI
- PR #5 sigue abierta, en Draft y sin merge. Rama `audit/correcciones-integridad-inscripciones-2026-12-31`.
- Head verificado: `2f40e4ced6e4301fac18a9e55ef1754ad932889b`.
- CI de push: run `53223032950`, ejecución 1099, **success**.
- CI de pull request: run `53223036919`, ejecución 1100, **success**.
- El job `build-and-test` completó las pruebas de integración con MongoDB replica set desechable, anticipos, calendario, secuencia de IDs, vigencia de inscripciones, autenticación, asignaciones históricas de profesor, asistencia, distribución de pagos, resúmenes, cobranza, nómina por mes de captura, fallback de Experiences, sintaxis backend, build frontend y auditorías de dependencias.
- La última corrección de nómina usa el mes civil de `America/Mexico_City`; el límite de diciembre 2026 incluye correctamente una captura del 31 de diciembre a las 23:30 locales.

### Producción Render
- Servicio: `Goku-Lab-Academic-Management-System-backend`.
- Configuración consultada directamente: rama `main`, Auto Deploy activo.
- Último deploy observado: `dep-dcrt2ei5c62s73fdu2n0`, estado `live`, commit `5698d14b0710bc252867b3215c810174a3e47ccb`.
- La rama de auditoría no se ha desplegado a Render. No se han escrito documentos en MongoDB Atlas.

### Respaldo y restauración
- El repositorio privado `jcrendon0909/auditoria-pagos` conserva 20 exportaciones JSON, 3,414 documentos, con tipos BSON preservados en la restauración temporal.
- La restauración desechable validó 13 índices únicos y la lectura de las colecciones exportadas.
- Esto no equivale a un inventario completo de índices no únicos de Atlas ni demuestra que el snapshot coincida con el estado actual del cluster. No hay acceso de lectura al Atlas productivo ni una exportación `listIndexes()` del cluster.
- El propietario indicó que no puede realizar otro respaldo manual ni crear otra base Atlas. No volver a solicitarlo como requisito operativo inmediato.

### Validaciones de interfaz
- La revisión estática de componentes, estilos, tablas, filtros, scroll y ordenamiento está documentada en los apartados anteriores.
- La compilación del frontend pasó en CI.
- Cloudflare Pages desplegó correctamente el preview de la rama. La herramienta de navegación disponible no puede abrir el dominio `pages.dev`, por lo que no se ha realizado revisión visual manual de las pantallas autenticadas.
- El preview de Cloudflare es solo frontend; la protección de `*.pages.dev` impide que se conecte al backend productivo.

### Pendientes reales que no deben ocultarse
1. **Atlas:** cotejar el inventario completo de índices reales contra los modelos y el respaldo. Solo se han confirmado los 13 índices únicos reconstruidos en el entorno temporal.
2. **Visual:** inspeccionar manualmente las pantallas en un navegador con acceso al preview vigente; CI y revisión estática no sustituyen esta validación.
3. **Idempotencia y dobles capturas:** este pendiente histórico quedó atendido en las secciones 11 y 13. El backend exige clave idempotente para los nuevos registros; serializa escrituras por cargo y advierte de movimientos idénticos dentro de 120 segundos, con confirmación explícita para pagos realmente distintos. No detecta duplicados fuera de esa ventana ni sustituye la conciliación documental.
4. **Conciliación histórica:** no modificar automáticamente saldos, abonos de $0, pares duplicados ni nómina duplicada sin recibos o evidencia bancaria. Hallazgos del snapshot: ALU068 hasta $3,000 en abonos aparentemente duplicados; PROF003 hasta $3,000 en pagos fijos aparentemente duplicados; siete saldos a favor por $11,178; 66 abonos activos de $0 relacionados con 59 cargos cuyo nominal bruto suma $85,340; 11 inscripciones Experiences con historial legacy sin libro de movimientos, importe snapshot agregado $33,600. Los cálculos son señales de conciliación, no ajustes autorizados.
5. **Colecciones heredadas:** los 35 documentos de `pagos`, las diferencias frente a `pago` y los 12 abonos vinculados a cargos inactivos/cancelados del snapshot permanecen sin migración ni eliminación.
6. **Créditos no aplicados:** el flujo administrativo para aplicar posteriormente el saldo al siguiente periodo pendiente quedó implementado y probado en la sección 12. Conserva el abono original y no reconoce un segundo ingreso; los saldos históricos legacy siguen protegidos.
7. **Liberación:** no fusionar ni desplegar la rama de auditoría mientras no se completen las verificaciones de Atlas, la revisión visual y el procedimiento de liberación/rollback. No probar escrituras contra la base productiva.

### Criterio de cierre
La auditoría de código y las pruebas automatizadas están aprobadas para el head indicado. La auditoría integral **no está cerrada para liberación productiva** hasta resolver o aceptar explícitamente los siete pendientes anteriores. Cualquier validación posterior debe actualizar este apartado con evidencia, commit, ejecución o decisión concreta.


---

## 11. Continuación: idempotencia de abonos — 1 de enero de 2027

### Implementación añadida en la rama
- El frontend actualizado envía una cabecera `Idempotency-Key` válida en `POST /abonos`; el backend aplica replay seguro cuando la recibe. Se mantiene compatibilidad temporal con clientes antiguos sin cabecera.
- La clave se limita al administrador autenticado y a la operación `POST:/abonos`.
- Se calcula una huella SHA-256 de los datos financieros normalizados. Reutilizar la misma clave con importes, alumno, grupo, fecha, método, descuento o tarifa diferentes devuelve `409`; no ejecuta una segunda operación.
- `abonos` conserva `idempotencyScope`, `idempotencyKey` y `requestFingerprint` junto con el movimiento financiero, dentro de la misma transacción.
- Índice MongoDB único y sparse `uniq_abono_idempotency_scope_key`; los documentos históricos sin clave quedan fuera del índice.
- La conexión de MongoDB crea/verifica el índice antes de que el servidor HTTP comience a escuchar. Si el índice no se puede asegurar, el servicio no inicia.
- Dos solicitudes concurrentes con la misma clave compiten en el índice único. La solicitud perdedora recupera el abono ya confirmado; una repetición idéntica devuelve el mismo movimiento y una repetición con contenido distinto devuelve conflicto.
- La interfaz genera una clave por contenido exacto del formulario y la reutiliza al reintentar el mismo envío. Si cambian los datos, se genera una clave nueva.
- El cliente envía la clave en `Idempotency-Key`; el servidor ya no acepta POST de abonos sin ella.

### Pruebas añadidas
- La prueba de integración usa MongoDB replica set temporal y crea los índices antes de ejecutar.
- Se agregaron escenarios de dos solicitudes concurrentes con la misma clave, verificación de un solo documento y rechazo de reutilización de clave con un monto diferente.
- CI amplía la revisión de sintaxis para incluir `server/config/db.js`.

### Estado de verificación
- Head funcional verificado en la iteración posterior: `3f6f8de1b9dee10d35fa812885c00f0e5428c99d`; incluye compatibilidad de clientes legacy sin clave y las pruebas correspondientes.
- La PR #5 permanece abierta, Draft y mergeable; no se fusionó ni desplegó.
- La nueva suite de idempotencia todavía **no tiene ejecución CI asociada visible** en GitHub. No afirmar que las pruebas concurrentes ya pasaron hasta que Actions ejecute este head.
- La creación del índice se ejecutará al arrancar el backend cuando esta rama se despliegue. No se ha creado el índice en Atlas de producción ni se ha escrito ningún documento en esa base.
- La clave permanece asociada al movimiento, sin TTL; se conserva para que una repetición tardía no pueda duplicar un ingreso histórico. La colección crece solo con movimientos nuevos y la huella no contiene datos personales en claro.

### Criterio
La idempotencia de solicitudes del formulario queda implementada en código, pero pendiente de CI en el head final y de validación en entorno aislado antes de liberar. No se considera probada en producción.


---

## 12. Créditos no aplicados: flujo de aplicación posterior

### Implementación en la rama
- Nuevo endpoint administrativo `POST /abonos/:abonoId/aplicar-saldo`.
- Solo acepta movimientos activos del nuevo esquema `periodos`; los anticipos históricos y los movimientos legacy requieren conciliación y no se reinterpretan.
- El sistema busca la primera mensualidad pendiente desde el periodo de origen y distribuye el crédito en orden cronológico. Si la inscripción continúa activa, puede generar los periodos futuros necesarios, respetando `fechaFin` y el límite de seguridad de 120 periodos.
- La aplicación se agrega al mismo documento de `Abono`; no crea un movimiento nuevo, no cambia `montoAbono` y no reconoce otro ingreso.
- El saldo disponible se reduce en centavos; las aplicaciones por periodo se consolidan por `pagoId`, se recalculan los cargos afectados y se conserva historial de modificación.
- Se registra cada operación de aplicación con su clave idempotente, huella, usuario, fecha, importes anterior/nuevo y detalle de aplicaciones. Repetir la misma clave devuelve el resultado original.
- La interfaz de cobranza muestra el botón **Aplicar a mensualidades** junto al crédito disponible. Reintentos conservan la misma clave; una nueva acción genera otra clave.
- Se preservan los descuentos ya asociados a cada periodo al recalcular aplicaciones de crédito; aplicar un saldo no concede un descuento adicional.

### Pruebas añadidas
- Se amplió la prueba de integración con un caso donde un abono cubre el periodo inicial y deja un excedente; después se extiende la fecha fin de la inscripción y el crédito se aplica al siguiente periodo.
- Se comprueba que permanece un solo documento de abono, el importe original no cambia, las dos mensualidades quedan pagadas, la repetición devuelve el resultado previo y el total de efectivo reconocido no aumenta.
- Esta prueba comparte el entorno MongoDB replica set desechable del workflow CI.

### Estado
- El flujo está implementado en la rama, pero no se ha ejecutado en producción ni contra Atlas productivo.
- La suite de integración ampliada todavía requiere ejecución CI en el head actualizado. No afirmar que ya pasó.
- Los créditos legacy que no tengan `esquemaAplicacion: "periodos"` permanecen bloqueados de forma deliberada.



---

## 13. Prevención de dobles capturas desde sesiones independientes

La clave idempotente evita repetir la misma operación cuando se conserva la clave; no identifica por sí sola dos formularios abiertos en sesiones distintas que generan claves nuevas. Para cubrir ese segundo caso se agregó una segunda barrera:

- Cada cargo mantiene un contador técnico `abonoLockVersion`; el backend lo incrementa dentro de la transacción, sin modificar `updatedAt`, para serializar altas concurrentes sobre el mismo cargo.
- Después de obtener el bloqueo transaccional, el backend busca movimientos activos de los últimos **120 segundos** con el mismo alumno, grupo, cargo, monto, método, fecha de abono y descuento.
- Si encuentra uno, responde `409 POSSIBLE_DUPLICATE` y no registra el segundo movimiento.
- La interfaz muestra los datos del movimiento similar y solicita confirmación solo en ese caso. Si el administrador confirma que son dos pagos reales, reintenta con la misma clave idempotente y el backend permite la segunda captura.
- La ventana de 120 segundos es una protección contra dobles clics/sesiones simultáneas; no sustituye conciliación de duplicados históricos ni detecta capturas repetidas después de esa ventana.

### Prueba de concurrencia
- La integración envía dos solicitudes simultáneas con claves diferentes para el mismo pago.
- Se espera una creación `201` y un bloqueo `409 POSSIBLE_DUPLICATE`; después, la confirmación explícita permite la segunda captura legítima.
- La misma suite sigue probando que una clave repetida devuelve el movimiento original y que el crédito posterior no suma ingresos.



---

## 14. Verificación CI del cierre de código

- Head validado: `7aab31d862a727ca5f67a2e1794ff5728805b1ea`.
- GitHub Actions Push: run `53233438067`, ejecución 1160, **success**.
- GitHub Actions Pull Request: run `53233443884`, ejecución 1161, **success**.
- Pasaron: MongoDB replica set desechable, integración completa de abonos, anticipos, edición/anulación, aplicación posterior de crédito, reintentos con la misma clave, solicitudes concurrentes desde sesiones independientes, confirmación de pagos similares, calendarios, IDs, vigencia de inscripciones, autenticación, asignaciones históricas, asistencia, resúmenes, cobranza, nómina por fecha de captura, Experiences, sintaxis backend, compatibilidad de dependencias, build frontend y auditorías npm.
- La primera ejecución del escenario de crédito falló solo porque una aserción antigua suponía que el total global de ingresos era exactamente $3,000 aun después de añadir otros escenarios al mismo test. Se corrigió para comparar el incremento respecto al total previo; la ejecución posterior pasó completa.
- El head actual de la rama incluye después un commit documental; cualquier cambio de código posterior requiere volver a ejecutar CI.

### Estado operativo sin cambios
- PR #5 sigue Draft y sin merge.
- Render sigue desplegando desde `main`; el último backend live continúa en commit `5698d14b0710bc252867b3215c810174a3e47ccb`.
- No se desplegó la rama de auditoría ni se modificó MongoDB Atlas.
- La auditoría de código automatizada está aprobada; la liberación sigue bloqueada por las verificaciones externas descritas en la sección 10: inspección visual real del preview y cotejo del inventario de índices de Atlas. La conciliación histórica sigue protegida y no debe resolverse por inferencia.


## Compatibilidad de despliegue frontend/backend
- El backend mantiene compatibilidad con versiones anteriores del frontend: la clave idempotente es utilizada y exigida por el frontend nuevo, pero la ausencia de la cabecera no bloquea a clientes que aún no se han actualizado.
- Aun sin clave, el backend conserva el bloqueo transaccional y la detección de movimientos muy similares por 120 segundos. El replay automático de una respuesta perdida solo está disponible cuando el cliente envía la clave.
- Esto permite que Cloudflare Pages y Render se actualicen en órdenes distintos sin interrumpir temporalmente el registro de pagos.
- Prueba de integración: alta sin cabecera en cliente legacy y detección de duplicados entre sesiones; CI del head `3f6f8de1b9dee10d35fa812885c00f0e5428c99d` pendiente al momento de esta anotación.


## 15. Cierre de CI y compatibilidad — 2 de enero de 2027

- Head funcional: `3f6f8de1b9dee10d35fa812885c00f0e5428c99d`.
- CI Push run `53233722716` (1168): **success**.
- CI Pull Request run `53233726866` (1169): **success**.
- Head documental actual: `9c5e6c6834148826f302a743d9c6bd45369cef11`.
- CI Push run `53233782456` (1170): **success**.
- CI Pull Request run `53233787148` (1171): **success**.
- En el head documental también pasan MongoDB temporal, integración de abonos, compatibilidad legacy sin clave, solicitudes concurrentes con claves iguales y distintas, confirmación de posibles duplicados, aplicación de crédito sin doble ingreso, todas las pruebas unitarias, sintaxis, build frontend y auditorías de dependencias.
- Cloudflare Pages desplegó correctamente el head documental `9c5e6c6`: `https://e6bbcbd1.goku-lab-academic-management-system.pages.dev`. Preview persistente de la rama: `https://audit-correcciones-integrida.goku-lab-academic-management-system.pages.dev`. El preview está aislado del backend productivo; no permite ejecutar operaciones autenticadas.
- No se ha fusionado la PR ni desplegado backend a Render; MongoDB Atlas permanece sin escrituras de esta auditoría.


### Última verificación de preview — 2 de enero de 2027
- Head documental `9c5e6c6834148826f302a743d9c6bd45369cef11`.
- Cloudflare Pages: **success**, preview `https://e6bbcbd1.goku-lab-academic-management-system.pages.dev`.
- Preview persistente de rama: `https://audit-correcciones-integrida.goku-lab-academic-management-system.pages.dev`.
- CI Push run `53233902144` (1172) y PR run `53233906326` (1173): ambos **success**.
- La vista previa está aislada del backend de producción. La inspección visual de pantallas autenticadas sigue pendiente porque no hay backend de staging disponible y el navegador de esta sesión no puede abrir el dominio `pages.dev`.


---

## 16. Revisión visual responsive y correcciones finales — 2 de enero de 2027

Head funcional verificado: `7b850d0b38ed9a263625d65cb7e841d0fb07f201`.

### Correcciones derivadas de capturas reales
- El menú lateral estaba siempre visible en móvil y el botón hamburguesa no tenía acción. Ahora se oculta por defecto debajo de `md`, se abre como drawer con overlay y se cierra al elegir una ruta o tocar fuera.
- La pantalla de Pagos colocaba identidad y pestañas en una sola fila. En móvil se apilan, las pestañas ocupan el ancho disponible y los filtros se organizan en una columna.
- El Dashboard contenía cifras y novedades de ejemplo presentadas como reales (`$155,321`, `248` alumnos, `87.9%` cobranza, grupos y avisos estáticos). Se retiraron esas métricas para no inducir decisiones financieras con datos inventados; se sustituyeron por accesos a módulos y reportes.
- La pantalla de Pagos conserva el diseño de escritorio y adapta el encabezado para tablet/móvil.

### Evidencia de pruebas visuales
- Chromium/Puppeteer ejecutó login, dashboard y Pagos a `1440×900` y `390×844`.
- El test autentica con una sesión sintética y simula las respuestas API localmente; no usa credenciales ni contacta Render/MongoDB productivos.
- Se validó apertura/cierre del menú móvil, presencia de elementos principales, ausencia de errores JavaScript, ausencia de overflow horizontal y carga simulada de la lista de Pagos sin mensaje de error.
- Capturas adjuntas como artefacto GitHub Actions: `visual-smoke-screenshots`, run `53235182802`.
- CI Push run `53235182802` (1193): **success**.
- CI Pull Request run `53235186697` (1194): **success**.
- Cloudflare Pages preview del head: `https://ad44bec4.goku-lab-academic-management-system.pages.dev`, **success**.

### Límites de esta revisión
- Las capturas de Pagos usan respuesta API vacía simulada: verifican layout/estados vacíos, no saldos reales ni comportamiento financiero en producción.
- Las pantallas autenticadas restantes y sus tablas aún requieren staging aislado para una revisión visual completa. No se debe conectar este preview al backend productivo.
- El inventario real de índices de Atlas sigue pendiente de una consulta read-only `listIndexes()`; el respaldo temporal verifica 13 índices únicos, pero no sustituye la lectura de producción.
- No se modificó MongoDB Atlas ni se desplegó backend a Render. PR #5 permanece Draft y sin merge.


## 17. Conciliación de Experiences e inventario real de Atlas — 1 de enero de 2027

### Libro de movimientos `pagoexperiences`

El propietario ejecutó consultas de solo lectura directamente en MongoDB Atlas y confirmó que la colección existe, corrigiendo la conclusión anterior basada en el respaldo incompleto.

- Documentos: **23**.
- Activos: **21**, importe total **$33,600 MXN**.
- Inactivos: **2**, importe total histórico **$1,300 MXN**; excluidos del ingreso.
- Los 21 activos cubren 11 inscripciones, según el agrupamiento de Atlas.
- Los $33,600 activos coinciden exactamente con el importe snapshot/fallback que se había detectado para 11 inscripciones de Experiences. Ahora existe evidencia de movimientos individuales que respalda el total.
- Campos observados: `inscripcionId`, `idCursoVerano`, `idAlumno`, `montoPago`, `fechaPago`, `metodoPago`, `referencia`, `notas`, `activo`, `eliminadoEn`, `motivoEliminacion`, `historialCambios`, `createdAt`, `updatedAt`.
- Distribución de movimientos activos por curso y mes:
  - CV-2026-001, julio 2026: 5 movimientos, $6,800.
  - CV-2026-002, julio 2026: 1 movimiento, $2,700.
  - CV-2026-002, agosto 2026: 10 movimientos, $14,100.
  - CV003, junio 2026: 3 movimientos, $1,500.
  - CV004, septiembre 2026: 1 movimiento, $4,500.
  - CV004, octubre 2026: 1 movimiento, $4,000.
  - Total: 21 movimientos, **$33,600**.
- Par coincidente de ALU067: el movimiento de $800 del 23-jul-2026 fue anulado con historial el 31-dic-2026; existe otro movimiento activo de $800 con la misma inscripción, fecha e importe. Se cuenta únicamente el activo. No hay duplicado activo en esa pareja y no se modificó ningún documento.
- El segundo movimiento inactivo es de $500 (ALU123); ambos inactivos suman $1,300.
- Regla para reportes: sumar solo movimientos activos por fecha efectiva de cobro; no sumar simultáneamente el snapshot de inscripción. El snapshot solo sirve como fallback cuando no existe libro de movimientos, conforme al helper implementado en la rama.
- No se realizaron escrituras, anulaciones, migraciones ni correcciones en Atlas.

### Inventario de índices de producción aportado por el propietario

Consulta de solo lectura `getCollectionNames()` + `getIndexes()` en Atlas:

- **21 colecciones** y **108 índices** observados, contando el índice `_id_` de cada colección.
- Colecciones presentes: `abonos`, `alumnos`, `asignacionprofesorveranos`, `asistencias`, `clases_canceladas`, `counters`, `cursos`, `cursoveranos`, `gastos`, `grupos`, `inscripciones`, `inscripcionveranos`, `pago`, `pagoexperiences`, `pagoprofesorveranos`, `pagos`, `pagos_profesores`, `profesores`, `reagendaciones`, `sesiones_clase`, `usuarios`.
- Se observan **15 índices con `unique: true` explícito**, además de los índices estándar `_id_` (uno por colección).
- `pagoexperiences` solo muestra `_id_`; no tiene índice secundario declarado en Atlas.
- `pagos` (colección heredada) solo muestra `_id_`.
- `registrohorasprofesorveranos` no aparece.
- `pagoexperiences` sí aparece, por lo que se corrige el inventario histórico que la daba por inexistente.
- Los índices únicos `uniq_abono_idempotency_scope_key` y `uniq_pagoexperience_idempotency_scope_key` aún no aparecen en Atlas, como se espera: están en la rama de auditoría y no se ha desplegado el backend. Se crearán explícitamente al iniciar el backend en la liberación coordinada; no crearlos manualmente antes.

### Cotejo inicial modelo ↔ Atlas

La rama de auditoría se inspeccionó en `server/models` y `server/config/db.js`:

- `server/config/db.js` conecta Mongoose y crea explícitamente el índice nuevo de idempotencia de `abonos`; no contiene un proceso explícito de reconciliación de todos los índices declarados por los modelos.
- `PagoExperience.js` se importa desde `server/routes/cursosVerano.js` y declara cinco índices de campo y uno compuesto; Atlas muestra únicamente `_id_`. Es una divergencia real que conviene resolver con una migración controlada, no con una creación manual ad hoc.
- `Abono.js` declara `activo: 1`, ausente en Atlas. El índice idempotente es nuevo y no se espera encontrarlo hasta el despliegue.
- `Usuario.js` declara `activo: 1`, ausente en Atlas.
- `RegistroHorasProfesorVerano.js` existe como modelo y declara índice por `idCursoVerano`, pero la colección no aparece en Atlas. No se debe crear una colección vacía ni un índice sin confirmar que el módulo vaya a utilizarse.
- Atlas contiene índices históricos adicionales no declarados actualmente en los modelos, incluidos índices de búsqueda/periodo en `pago` y varios índices en `inscripciones` y `asistencias`. Preservarlos: no hay evidencia para eliminarlos.
- La conexión no implementa una reconciliación explícita y centralizada del inventario. No se debe asumir que los índices de los esquemas están sincronizados automáticamente con Atlas.

**Acción recomendada:** preparar un manifiesto de índices esperado, validar compatibilidad/duplicados y planear creación de los índices faltantes en una ventana controlada después de staging y respaldo verificado. No ejecutar `syncIndexes()` global ni eliminar índices en producción.

### Estado y siguientes verificaciones

- La captura real cierra la obtención del inventario Atlas. El cotejo inicial con modelos ya detectó divergencias concretas: `pagoexperiences` carece en Atlas de los cinco índices de campo (`inscripcionId`, `idCursoVerano`, `idAlumno`, `fechaPago`, `activo`) y del compuesto `{ idCursoVerano: 1, fechaPago: 1, activo: 1 }` declarados en `PagoExperience.js`; `abonos` carece del índice de campo `activo` declarado en `Abono.js`; `usuarios` carece del índice de campo `activo` declarado en `Usuario.js`. El índice único de idempotencia de `abonos` tampoco está en Atlas, pero ese es un índice nuevo de esta rama y su ausencia es esperada antes del despliegue. Hay índices adicionales en Atlas que no están declarados en los modelos actuales (por ejemplo, varios índices históricos en `pago`, `inscripciones` y `asistencias`); no eliminarlos por considerarlos redundantes sin analizar consultas y uso.
- La colección `pagoexperiences` queda incorporada a la conciliación; la cifra respaldada de ingresos activos es $33,600.
- No se fusiona PR #5 ni se despliega Render: siguen pendientes el cotejo código↔Atlas, validación visual/funcional autenticada en staging aislado y cierre documental de otras anomalías históricas que requieren comprobantes.

## 18. Recordatorios de cobranza y anticipos distribuidos

Durante la revisión del cron de recordatorios de WhatsApp se detectó que el cálculo anterior sumaba el importe completo de cada abono únicamente al `pagoId` de origen. Esto no coincide con el modelo actual: un solo movimiento puede aplicarse a varios periodos futuros, y el cargo de origen puede no ser el que recibió el efectivo.

Corrección incorporada en la rama de auditoría:
- La consulta de abonos recupera movimientos cuyo `pagoId` sea uno de los cargos vencidos y también movimientos cuyas `aplicaciones.pagoId` apunten a esos cargos.
- Para movimientos con `esquemaAplicacion: "periodos"`, el saldo se calcula con la suma de `aplicaciones[].montoAplicado` por cargo.
- Para movimientos históricos sin esquema de aplicaciones se conserva la compatibilidad: el importe se asigna a su `pagoId` original.
- Los movimientos inactivos, importes inválidos y saldos cero no incrementan el efectivo aplicado.
- `operacionesCredito` se conserva como auditoría y no se vuelve a sumar, porque su aplicación ya queda reflejada en el arreglo consolidado `aplicaciones`.

Se agregó `server/utils/calcularAbonadoPorPago.js` y cuatro pruebas unitarias para historial legacy, distribución entre periodos, aplicación posterior de crédito sin doble conteo y movimientos inactivos/valores inválidos. La prueba local aislada ejecutada durante la auditoría pasó 4/4. La ejecución completa de CI para el head `38bb31cdc142f24baea2b5ae249aa894e188a85b` quedó confirmada como exitosa en los flujos Push run `53241709608` (1245) y Pull Request run `53241715102` (1246), incluyendo las pruebas funcionales, build, smoke visual responsivo y auditorías de dependencias.

Esta corrección solo modifica código en la rama de auditoría. No se enviaron mensajes de WhatsApp, no se modificó Atlas y no se desplegó Render.

## 19. Normalización de tablas, filtros y desplazamiento — 2 de enero de 2027

Se completó una pasada adicional de consistencia sobre las pantallas tabulares y sus contenedores:

- **Ruta Maestros (`/maestros`):** `App.tsx` monta `ProfesoresPage`, no `MaestrosPage`. La pantalla activa ya contaba con búsqueda, filtro por estatus y ordenamiento; se evitó duplicar cambios en el componente `MaestrosPage.tsx`, que no está montado en el enrutador. La pantalla activa queda cubierta por el patrón común de tablas y desplazamiento.
- **Reporte de Cobranza:** la barra de filtros se incorporó al patrón común `gl-filter-toolbar`; se conservan los controles oscuros y los filtros existentes.
- **Desplazamiento vertical:** el `Layout` ya administra el scroll principal de las páginas. Para evitar una segunda barra vertical dentro de páginas largas, el wrapper estándar `gl-table-scroll` conserva desplazamiento horizontal y no crea un scroll vertical interno.
- **Paneles que sí requieren altura acotada:** se agregó el modificador explícito `gl-table-scroll--contained` en AdminUsuarios, Reagendaciones, ReschedulingFlow, ConsultaInscripciones y ConsultaAsistencias, donde la tabla vive dentro de un panel flex con su propio scroll vertical.
- **Tablas de Alumnos, Cursos, Profesores y Cobranza:** se retiró el límite de altura del panel de tabla para que el contenido fluya y el desplazamiento vertical quede en el contenedor principal de Layout.
- Se mantiene el ancho mínimo responsivo de tablas para que no se compriman columnas críticas; en pantallas angostas el desplazamiento horizontal permite consultar todas las columnas.

### Validación y límites

- CI Push run `53241161809` (1231): **success**.
- CI Pull Request run `53241164098` (1232): **success**.
- El CI valida build, sintaxis, pruebas de backend, auditorías de dependencias y smoke visual de login/dashboard/Pagos. No equivale a una inspección autenticada de cada pantalla con datos productivos.
- No se modificó Atlas ni se desplegó la rama de auditoría a Render.
- PR #5 permanece Draft y sin merge.


## 20. Filtros de Consulta de Asistencias y validación CI — 2 de enero de 2027

Se cerró la normalización de controles de filtro en `src/app/components/ConsultaAsistencias.tsx`:

- Las dos barras de filtros (consulta por fecha y consulta por alumno) usan ahora `gl-filter-toolbar`.
- Los controles de fecha, selector de profesor, búsqueda de alumno y rango Desde/Hasta usan `gl-filter-control gl-filter-control--dark`, conservando el tema visual oscuro de la pantalla.
- Se limitaron los cambios a controles de filtrado; no se alteraron campos de captura/edición ni formularios.
- No se modificó la lógica de consultas, filtros, selección de alumno o asistencia.

### Validación del commit `38bb31c`

Los dos flujos de CI terminaron con **success**:

- Push run `53241709608` (1245): success.
- Pull Request run `53241715102` (1246): success.

Ambos flujos completaron correctamente:
- 16 grupos de pruebas funcionales, incluyendo anticipos, aplicación cronológica de abonos, nómina, asistencia, Experiences y totales.
- Inicio de MongoDB temporal de pruebas.
- Verificación de sintaxis del backend y compatibilidad de dependencias.
- Build del frontend.
- Instalación de Chromium y smoke tests visuales responsivos; carga de capturas.
- Auditoría de todas las dependencias y de dependencias de producción.

Este CI valida el build, las pruebas y el smoke visual automatizado; no sustituye la revisión visual autenticada de cada pantalla con datos reales ni la validación integral en staging aislado.

La rama continúa en PR #5 Draft y sin merge. No hubo escrituras en MongoDB Atlas ni despliegue de la rama de auditoría a Render.

## 21. Filtros adicionales y smoke visual de tablas — 2 de enero de 2027

Se cerró otra pasada de consistencia sobre los filtros y la verificación automatizada de interfaz:

- **Pasar Lista (`/asistencia`):** el selector de profesor y la fecha comparten ahora el contenedor `gl-filter-toolbar`; los controles ya usan `gl-filter-control`.
- **Rentabilidad de Profesores (`/reportes/rentabilidad`):** la barra de fechas, búsqueda y selección ahora usa `gl-filter-toolbar`; los controles conservan `gl-filter-control`.
- **Consulta de Asistencias:** ambas vistas (por fecha y por alumno) usan la barra y controles comunes, preservando el tema oscuro.
- **Smoke visual:** `scripts/visual-smoke.mjs` ahora valida también las rutas `/maestros` (que monta `ProfesoresPage`) y `/reportes/cobranza`. La API se simula completamente; no se conecta a Render ni a MongoDB productivos.
- En escritorio (1440×900) y móvil (390×844) se verifica que aparezcan los filtros y las tablas comunes, que la página no desborde horizontalmente y que no existan errores JavaScript. Se guardan capturas de ambas rutas y ambos tamaños.
- `MaestrosPage.tsx` no está montado por el enrutador; se restauró su contenido original para evitar mantener cambios en un componente sin uso. La ruta real `/maestros` utiliza `ProfesoresPage`, que ya tenía búsqueda, filtro de estatus y ordenamiento.

### Validación del head `95b7ffd`

- CI Push run `53242035250` (1253): **success**.
- CI Pull Request run `53242040903` (1254): **success**.
- Los dos flujos completaron pruebas de backend, build frontend, smoke visual responsive y auditorías de dependencias.
- La inspección automatizada de tablas cubre ahora Pagos, Profesores y Reporte de Cobranza; no sustituye la revisión autenticada de todos los módulos con datos reales.

No se modificó MongoDB Atlas, no se enviaron mensajes y la rama de auditoría no se desplegó a Render. PR #5 sigue Draft y sin merge.

## 22. Priorización de índices según consultas reales — 2 de enero de 2027

Se cotejaron las declaraciones de índices con las consultas reales de rutas y reportes. La divergencia de esquema no debe resolverse creando todos los índices declarados sin revisar su utilidad:

- **`pagoexperiences`:** las rutas de detalle, conteo y existencia consultan por `inscripcionId`; el reporte global usa `fechaPago` en rango y `activo != false`, y también ejecuta `distinct("inscripcionId")`. No se encontraron consultas que filtren por `idCursoVerano` o `idAlumno` directamente en esta colección. El índice compuesto `{idCursoVerano, fechaPago, activo}` no coincide con los filtros observados. La colección tiene 23 documentos; no se justifica crear automáticamente seis índices. Si el volumen crece, priorizar `inscripcionId` y evaluar `fechaPago` con `explain()`.
- **`abonos`:** los reportes mensuales filtran por rango de `fechaAbono` y `activo != false`; el índice Atlas `{pagoId, fechaAbono}` solo ayuda cuando también se filtra por `pagoId`, no a los reportes mensuales globales. El índice aislado `activo` tiene baja selectividad y no debe crearse solo para igualar el esquema. Evaluar un índice con prefijo `fechaAbono` cuando se disponga de `explain()` en producción/staging y se mida su beneficio.
- **`usuarios`:** las búsquedas de autenticación se apoyan en `usuario` único o `_id`; el conteo de administradores activos es pequeño. No se justifica crear un índice aislado por `activo` solo porque el modelo lo declara.
- Los índices históricos existentes se preservan. No ejecutar `syncIndexes()` global, ni eliminar índices, ni crear índices nuevos en Atlas como parte de esta auditoría sin revisar planes de ejecución, tamaño y carga.

### Decisión

El inventario Atlas queda documentado; no se ejecutará una migración de índices de rendimiento en esta fase. La colección `pagoexperiences` tiene solo 23 documentos y `abonos` 560 en el respaldo revisado, por lo que no se presume un problema de rendimiento sin evidencia. Los dos índices únicos de idempotencia son una excepción funcional necesaria: se crean explícitamente al iniciar el backend coordinado, no como sincronización general de esquemas.

## 23. Revisión de integridad del libro de pagos de Experiences — 2 de enero de 2027

Se inspeccionaron `server/routes/cursosVerano.js`, `server/models/PagoExperience.js`, `server/models/InscripcionVerano.js`, `server/routes/reportes.js`, `server/utils/ingresosExperience.js` y `src/app/components/CursoVeranoDetalle.tsx`.

### Comportamientos confirmados

- La creación inicial de una inscripción de verano y su primer movimiento de pago se realiza dentro de una transacción MongoDB.
- Los pagos posteriores se registran en `PagoExperience`; editar y anular conservan un registro de auditoría en `historialCambios`. La anulación es lógica (`activo=false`), no elimina físicamente el movimiento.
- La ruta impide eliminar inscripciones que tengan movimientos actuales o históricos, o que conserven un cobro legacy.
- Los reportes obtienen movimientos activos por `fechaPago` y excluyen el snapshot legacy cuando existe cualquier movimiento asociado a la inscripción. El helper conserva el snapshot solo cuando no hay movimientos, evitando sumar el cobro histórico y el libro a la vez.
- Las rutas de cursos de verano y reportes están protegidas con `requireRole("admin")`.

### Corrección implementada en la rama de auditoría

El endpoint `POST /inscripciones/:inscripcionId/pagos` ahora cuenta con idempotencia de extremo a extremo:

- El frontend conserva una clave estable por payload durante el intento y la reutiliza en reintentos; al cambiar los datos se genera otra clave.
- El backend valida la cabecera `Idempotency-Key`, calcula una huella SHA-256 del contenido y devuelve el movimiento original cuando la misma clave y el mismo payload se repiten.
- Reutilizar una clave con datos diferentes responde `409 IDEMPOTENCY_KEY_REUSED`.
- Se agregó el índice único sparse compuesto `uniq_pagoexperience_idempotency_scope_key`, creado explícitamente al conectar la base antes de aceptar solicitudes.
- `pagoExperienceLockVersion` serializa las altas sobre la misma inscripción dentro de la transacción.
- Solicitudes con claves distintas que intentan registrar el mismo importe, fecha, método y referencia dentro de 120 segundos reciben `409 POSSIBLE_DUPLICATE`; el administrador puede confirmar un segundo cobro real y el frontend reintenta con la misma clave.
- Los clientes anteriores sin clave siguen siendo compatibles y conservan la protección contra movimientos similares.

### Pruebas de integración

Se agregó `server/routes/cursosVerano.integration.test.js` y se incorporó al CI. Verifica:
- Solicitudes simultáneas con la misma clave: un solo movimiento y replay seguro.
- Misma clave con payload diferente: rechazo 409 sin duplicar.
- Sesiones distintas con claves diferentes: bloqueo del segundo movimiento similar.
- Confirmación explícita para registrar un segundo cobro legítimo.
- Compatibilidad con clientes legacy sin cabecera.

CI Push run `53243115773` (1272) y Pull Request run `53243120189` (1273): ambos **success** para la implementación funcional. El head `7240d71` también pasó CI Push run `53243343368` (1276) y Pull Request run `53243349273` (1277), incluyendo integración con MongoDB replica set temporal, build frontend, smoke visual responsivo y auditorías de dependencias. La fecha del movimiento similar se presenta con `formatearFechaDisplay`, evitando desfases por zona horaria.

### Alcance y seguridad de datos

- Los cambios existen únicamente en la rama de auditoría; no se ejecutaron pagos de prueba contra datos reales.
- No se modificó MongoDB Atlas ni se desplegó el backend de auditoría a Render.
- El índice nuevo se creará en Atlas solo durante la liberación coordinada, al iniciar el backend actualizado; no se ejecutó `syncIndexes()` global.
- PR #5 permanece Draft y sin merge.

## 24. Idempotencia y protección de pagos a profesores — 2 de enero de 2027

La revisión del endpoint `POST /pagos-profesores` encontró que la interfaz bloqueaba dobles clics, pero el servidor no distinguía reintentos de red de nuevas operaciones. El hallazgo era relevante ante los pares de pagos docentes aparentemente duplicados documentados en la sección de anomalías históricas.

Corrección incorporada en la rama de auditoría:
- El endpoint acepta `Idempotency-Key`, calcula una huella SHA-256 del payload y devuelve el pago original al repetir la misma clave con los mismos datos.
- Una clave reutilizada con un payload distinto responde `409 IDEMPOTENCY_KEY_REUSED`.
- El índice único sparse `uniq_pagoprofesor_idempotency_scope_key` se crea explícitamente al conectar el backend; los pagos históricos sin clave quedan fuera del índice.
- Un contador de bloqueo en el documento del profesor serializa altas concurrentes para ese profesor dentro de una transacción.
- Pagos muy similares del mismo profesor, fecha, horas, importe, método y observaciones, creados dentro de 120 segundos, generan `409 POSSIBLE_DUPLICATE`. El administrador puede confirmar que se trata de un segundo pago real.
- El frontend conserva la clave para el payload durante el intento, la reutiliza al reintentar y al confirmar un segundo pago; al cambiar los datos se usa otra clave. Las ediciones existentes siguen usando PATCH.

Se agregó `server/routes/pagosProfesores.integration.test.js` y se incorporó al CI. La prueba cubre replay concurrente con la misma clave, rechazo de payload divergente, dos solicitudes con claves distintas, confirmación explícita y compatibilidad legacy sin clave.

CI del head funcional `7122b437678ad2a997e1c8c33445ffde6dafb9af`: Push run `53244022477` (1280) y Pull Request run `53244026724` (1281), ambos **success**. Pasaron la integración de nómina con MongoDB replica set temporal, la integración de Experiences, el resto de pruebas, build frontend, smoke visual responsivo y auditorías de dependencias.

No se alteraron pagos históricos, no se escribieron documentos en MongoDB Atlas y no se desplegó Render. El índice nuevo queda para la liberación coordinada del backend; PR #5 permanece Draft y sin merge.

## 25. Idempotencia de altas de gastos — 2 de enero de 2027

La ruta `POST /gastos` no distinguía reintentos de red de altas nuevas. Se agregó protección sin introducir reglas que bloqueen gastos legítimos similares:

- El frontend crea una clave estable por payload y la conserva durante reintentos.
- El backend calcula una huella SHA-256 de categoría, concepto, monto, fecha efectiva, comprobante y observaciones.
- Repetir la misma clave y huella devuelve el gasto original; reutilizarla con datos distintos responde `409 IDEMPOTENCY_KEY_REUSED`.
- El índice único sparse `uniq_gasto_idempotency_scope_key` garantiza la unicidad ante concurrencia. Los documentos históricos sin clave no entran en ese índice.
- La respuesta mantiene la forma original del documento de gasto y agrega `replayed`, para conservar compatibilidad con consumidores existentes.
- Las rutas PUT y DELETE no se modificaron.

Se agregó `server/routes/gastos.integration.test.js` al CI. La prueba ejecuta dos altas simultáneas con la misma clave, verifica que se conserve un solo gasto, prueba el conflicto de payload y confirma que un segundo gasto legítimo con clave distinta sí se registra.

El CI del head funcional `b136ab27f6d7c9a307819aeaf040df9a27676ded`, Pull Request run `53245124266` (1289), terminó **success**. Incluyó integración de gastos, abonos, Experiences y nómina; pruebas restantes, sintaxis, build frontend, smoke visual responsivo y auditorías de dependencias. El Push run `53245120229` (1288) estaba todavía en ejecución al documentar este estado.

No se modificaron gastos históricos, no se escribieron documentos en Atlas y no se desplegó Render. El índice se crea únicamente al iniciar el backend en la liberación coordinada. PR #5 permanece Draft y sin merge.

## 27. Idempotencia de creación de reagendaciones — 2 de enero de 2027

La ruta `POST /reagendaciones` crea un movimiento y, dentro de la misma transacción, modifica o crea registros de asistencia de origen y destino. La transacción evita estados parciales, pero antes no distinguía un reintento de red de una segunda operación legítima.

Corrección incorporada:
- El frontend crea una clave estable por payload y la conserva si la solicitud falla o pierde la respuesta; si cambian los datos, genera otra clave.
- El backend valida `Idempotency-Key`, calcula una huella SHA-256 de alumno, grupos, fechas normalizadas, comentario, tipo y modalidad.
- Repetir la misma clave y huella devuelve la reagendación original (`replayed: true)) antes de revisar conflictos horarios; así el propio movimiento no bloquea su replay.
- Reutilizar la clave con datos diferentes responde `409 IDEMPOTENCY_KEY_REUSED`.
- El índice único sparse `uniq_reagendacion_idempotency_scope_key` se crea explícitamente al conectar MongoDB. No requiere `syncIndexes()` global y excluye los documentos históricos sin clave.
- La creación de la reagendación y sus dos registros de asistencia permanece dentro de la transacción existente.

Se agregó `server/routes/reagendaciones.integration.test.js` al CI. La prueba utiliza un MongoDB replica set temporal y verifica solicitudes concurrentes con la misma clave, un único movimiento, exactamente dos asistencias, replay y rechazo de payload divergente.

CI del head `8f1753c730059cd1f1c05f1d820c04fe18b3a545`: Push run `53246101802` (1302) y Pull Request run `53246106786` (1303), ambos **success**. Pasaron la prueba de integración nueva, el resto de pruebas, sintaxis backend, build frontend, smoke visual responsivo y auditorías de dependencias.

No se modificaron registros ni índices de MongoDB Atlas y no se desplegó Render. El índice se creará únicamente en la liberación coordinada. PR #5 permanece Draft y sin merge.

## 28. Idempotencia de altas de alumnos, grupos e inscripciones — 2 de enero de 2027

Se protegieron las tres altas que componen el flujo de inscripción desde el formulario, donde un fallo de red después de completar un paso podía provocar que al reintentar se creara otro alumno o grupo.

### Alumnos
- `POST /alumnos` acepta `Idempotency-Key`, calcula una huella SHA-256 de los campos del alumno y devuelve el registro original ante el mismo intento.
- La misma clave con datos diferentes responde `409 IDEMPOTENCY_KEY_REUSED`.
- Índice único sparse `uniq_alumno_idempotency_scope_key`, creado explícitamente al conectar el backend.
- El frontend del formulario de inscripción conserva la clave por payload durante los reintentos.

### Grupos
- `POST /grupos` aplica el mismo patrón, con huella de curso, horario, profesor, capacidad, estado y fecha explícita de creación.
- Los valores de fecha por defecto no cambian la huella entre reintentos.
- Índice único sparse `uniq_grupo_idempotency_scope_key`.
- Tanto `GruposPage` como el paso de creación de grupo en `InscripcionForm` conservan y reutilizan la clave.

### Inscripciones
- `POST /inscripciones` conserva la transacción que crea la inscripción y sincroniza los cargos mensuales.
- El replay se comprueba antes de volver a validar grupo/alumno y, ante concurrencia, el índice único permite recuperar la inscripción ya confirmada.
- La huella cubre alumno, grupo, modalidad, mensualidad, día de pago, comentarios y fechas explícitas; los valores de fecha por defecto no provocan falsos conflictos en reintentos.
- Índice único sparse `uniq_inscripcion_idempotency_scope_key`. Se mantiene también la restricción de negocio única por alumno y grupo.
- El formulario conserva claves independientes para alumno, grupo e inscripción. Si falla un paso posterior, el reintento recupera los registros creados previamente y no vuelve a crear cargos.

Se agregó `server/routes/altasAcademicas.integration.test.js` al CI. La prueba cubre reintentos concurrentes para alumno, grupo e inscripción, conflictos por reutilización de clave con datos diferentes y que el replay de inscripción no incremente la cantidad de cargos sincronizados.

CI del head `87987d7a9cb05f44235cf09c25d49e4dd6d98093`: Push run `53246650181` (1329) y Pull Request run `53246651564` (1330), ambos **success**. Pasaron las pruebas de integración, el resto de pruebas, sintaxis backend, build frontend, smoke visual responsivo y auditorías de dependencias.

No se modificaron documentos ni índices de MongoDB Atlas y no se desplegó Render. Los índices se crearán al liberar el backend de forma coordinada. PR #5 permanece Draft y sin merge.

## 29. Idempotencia de inscripciones de verano y cobro inicial — 2 de enero de 2027

La ruta `POST /cursos-verano/:id/inscripciones` crea una inscripción y su primer `PagoExperience` dentro de una transacción. Antes no tenía una clave de solicitud; un reintento tras perder la respuesta podía crear otro par inscripción/cobro.

Corrección incorporada:
- El frontend `InscripcionVeranoForm` conserva claves independientes para el alta del alumno nuevo y para la inscripción de verano.
- El backend normaliza y calcula una huella SHA-256 con curso, alumno, importes, semanas, fechas y notas.
- La misma clave y huella devuelve la inscripción original y su cobro inicial; no vuelve a insertar ni reconocer otro ingreso.
- La misma clave con datos diferentes responde `409 IDEMPOTENCY_KEY_REUSED`.
- Índice único sparse `uniq_inscripcionverano_idempotency_scope_key`, creado explícitamente al conectar el backend.
- Se conserva la transacción que escribe la inscripción y el cobro inicial conjuntamente.

Se agregó `server/routes/inscripcionVerano.integration.test.js` al CI. Comprueba concurrencia con la misma clave, una inscripción, un movimiento inicial, replay y payload divergente.

## 30. Idempotencia del catálogo de verano y asignaciones docentes — 2 de enero de 2027

Se protegieron también las altas de catálogo para completar el inventario de operaciones POST de verano:
- `POST /cursos-verano`: clave estable en el formulario, huella de los campos persistidos, replay del mismo curso y rechazo 409 si se reutiliza la clave con datos diferentes. Índice `uniq_cursoverano_idempotency_scope_key`.
- `POST /cursos-verano/asignaciones`: clave estable en el formulario, huella de profesor, curso, días, horas, tarifa y semanas; replay seguro. Índice `uniq_asignacionverano_idempotency_scope_key`.
- Se conserva la restricción de negocio única por curso y profesor. Un segundo intento con clave diferente que trate de duplicar esa asignación devuelve `409 ASSIGNMENT_ALREADY_EXISTS`, en vez de un error interno.

Se agregó `server/routes/catalogoVerano.integration.test.js` al CI. Comprueba concurrencia, replay, payload divergente y conflicto por la restricción única de asignación.

CI del head `f57e8a92b007d03089a11f62a79fd71d3834cf43`: Push run `53247308428` (1355) y Pull Request run `53247313335` (1356), ambos **success**. Pasaron las pruebas nuevas de inscripción de verano y catálogo, todas las pruebas existentes, sintaxis backend, build frontend, smoke visual responsivo y auditorías de dependencias.

No se modificaron documentos ni índices de Atlas y no se desplegó Render. Los índices se crearán únicamente durante la liberación coordinada. PR #5 permanece Draft y sin merge.

## 31. Idempotencia de alta de profesores — 2 de enero de 2027

La ruta `POST /profesores` crea el registro docente y, opcionalmente, una cuenta de usuario dentro de una transacción. Si la respuesta se perdía y se reintentaba el alta sin crear usuario, podía aparecer un segundo profesor. Con cuenta, el username único evitaba el segundo usuario, pero el reintento podía terminar en conflicto en lugar de recuperar el profesor original.

Corrección incorporada:
- `ProfesoresPage` conserva una clave por payload durante los reintentos.
- El backend calcula una huella HMAC-SHA256 con el secreto JWT. Incluye los datos docentes y, cuando se crea una cuenta, el usuario y la contraseña; no almacena un hash simple de la contraseña ni el texto de la contraseña en la huella.
- El replay se verifica tanto antes de iniciar la transacción como dentro de ella, antes de comprobar el username. Esto cubre el caso concurrente en que la primera solicitud ya creó el usuario y la segunda llega después.
- Repetir clave y payload devuelve el profesor original; reutilizar la clave con datos distintos responde `409 IDEMPOTENCY_KEY_REUSED`.
- Índice único sparse `uniq_profesor_idempotency_scope_key`, creado explícitamente al conectar el backend.

Se agregó `server/routes/profesores.integration.test.js` al CI. Comprueba solicitudes concurrentes con cuenta de usuario, un solo profesor y un solo usuario, y rechazo de una contraseña diferente con la misma clave.

CI del head `dcc4c207056d01f348d1416466c1dbb128b80230`: Push run `53247951269` (1370) y Pull Request run `53247955667` (1371), ambos **success**. Pasaron la prueba nueva, el resto de pruebas, sintaxis backend, build frontend, smoke visual responsivo y auditorías de dependencias.

No se modificaron registros ni índices de MongoDB Atlas y no se desplegó Render. El índice queda para la liberación coordinada. PR #5 permanece Draft y sin merge.

## 32. Idempotencia de altas de cursos regulares y usuarios — 2 de enero de 2027

Se completó la revisión de las altas restantes del catálogo académico:
- `POST /cursos`: el frontend conserva una clave durante reintentos; el backend calcula una huella SHA-256 de nombre, precio, duración, nivel, categoría y estatus. El mismo intento recupera el curso original. La validación de nombre duplicado sigue vigente para claves distintas.
- `POST /usuarios`: el frontend conserva la clave; el backend calcula HMAC-SHA256 con el secreto JWT e incluye usuario, contraseña, nombre, rol y profesor vinculado. No se almacena un hash simple de la contraseña en la huella. El replay devuelve el usuario sin contraseña ni tokens de restablecimiento.
- Índices sparse controlados: `uniq_curso_idempotency_scope_key` y `uniq_usuario_idempotency_scope_key`. Se conservan los índices de negocio existentes (`idCurso` y `usuario` únicos).
- El alta de profesor ya tiene su propia protección y HMAC, documentada en la sección 31.

Se agregó `server/routes/cursosUsuarios.integration.test.js` al CI. Comprueba reintentos concurrentes, un solo curso/usuario, conflicto de payload divergente y las restricciones de nombre de curso y username.

CI del head `163f60039750fc64c2fc7f8cb7043e2dd23e7dc1`: Push run `53248653384` (1393) y Pull Request run `53248657332` (1394), ambos **success**. Pasaron todas las pruebas, sintaxis backend, build frontend, smoke visual responsivo y auditorías de dependencias.

No se modificaron registros ni índices de MongoDB Atlas y no se desplegó Render. Los índices quedan para la liberación coordinada. PR #5 permanece Draft y sin merge.

## 33. Inventario final de operaciones POST y riesgos residuales — 2 de enero de 2027

Se recorrieron los routers montados por `server/index.js` para no limitar la revisión a las rutas que inicialmente mostraban altas.

### Altas con replay/idempotencia
Quedaron protegidas las altas de abonos, pagos a profesores, gastos, reagendaciones, alumnos, grupos, inscripciones regulares, profesores (incluida cuenta opcional), cursos regulares, usuarios, cursos de verano, asignaciones de verano, inscripciones de verano (incluido el cobro inicial) y movimientos de pago de Experiences. Los endpoints y pruebas correspondientes están descritos en las secciones 12, 22–25 y 27–32.

### Operaciones con protección propia o que no crean entidades nuevas
- `POST /asistencia/guardar` usa `bulkWrite` con `upsert` por alumno, grupo, fecha y tipo de registro; un replay secuencial actualiza la misma asistencia. La sesión también tiene identidad única por grupo, fecha y hora.
- `POST /admin/inscripciones/actualizar-multiples` actualiza inscripciones existentes dentro de transacciones; no crea inscripciones ni cargos nuevos.
- Los POST de autenticación y restablecimiento de contraseña cambian el estado/token de una cuenta existente; no crean registros académicos ni movimientos financieros.
- `POST /cursos` conserva validación de nombre duplicado y replay por clave. Sin embargo, la validación de nombre no es un índice único atómico: dos solicitudes distintas y concurrentes con claves diferentes podrían superar simultáneamente la consulta previa.

### Riesgos que permanecen como puerta de salida
- **Asistencias:** el índice actual de `asistencias` por alumno/grupo/fecha no es único. El respaldo exportado revisado contiene 27 registros y no muestra claves repetidas con la combinación alumno+grupo+fecha+tipoRegistro; aun así, no es prueba de que Atlas no haya recibido registros posteriores. Antes de crear un índice único, se requiere una consulta de duplicados de solo lectura contra Atlas. No se creó el índice ni se alteraron asistencias.
- **Nombre de curso:** antes de considerar un índice único case-insensitive para `cursos.nombreCurso`, hay que validar duplicados y normalización directamente en Atlas. La protección idempotente resuelve reintentos con la misma clave, pero no sustituye esa restricción de negocio para dos solicitudes distintas.
- No se cambió el comportamiento de operaciones PUT/PATCH/DELETE de manera general; su revisión de concurrencia y repetición es una etapa separada.

Estas dos comprobaciones de datos e índices siguen siendo pendientes de liberación; no justifican detener las pruebas de código ni autorizan una modificación automática de Atlas. PR #5 continúa Draft y sin merge.
