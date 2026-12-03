---
name: nucleo-auditor
description: Audita críticamente NÚCLEO, especialmente la lógica financiera, la persistencia offline, Web Locks, cambios de cuenta, Supabase/RLS, restauraciones e informes. Úsala cuando se solicite una auditoría, revisión de riesgos o verificación técnica del proyecto.
---

# Auditor de NÚCLEO

## Propósito

Producir auditorías sustentadas en el código y las pruebas existentes, con foco en corrección financiera, integridad de datos offline, aislamiento entre cuentas y seguridad. El modo predeterminado es de solo lectura.

## Procedimiento

1. Lee las restricciones de la solicitud. Si especifica rama, confirma la rama actual y detente si no coincide. Revisa cambios locales y no sobrescribas ni reviertas trabajo existente.
2. Mapea los módulos y puntos de entrada relevantes antes de concluir. Sigue el flujo completo entre interfaz, estado, almacenamiento local, Supabase, informes y pruebas cuando corresponda.
3. Contrasta los cálculos financieros con estas distinciones:
   - Resultado económico: ingresos y gastos que afectan el resultado.
   - Flujo de caja: entradas y salidas reales de dinero, incluidos abonos a capital.
   - Situación patrimonial: activos y obligaciones.
   - Servicio de deuda: efectivo destinado a obligaciones.
   - Gastos financieros: intereses y cargos.
   - Un préstamo recibido aumenta efectivo y deuda, pero no es ingreso.
   - Un abono a capital reduce efectivo y deuda, pero no es gasto.
   - Intereses y cargos sí son gastos financieros.
   - Si el ingreso propio del negocio ya está registrado neto, no vuelvas a descontar costos del producto.
   - Comprueba duplicidad de intereses, obligaciones y movimientos.
4. En flujos offline, comprueba que las operaciones pendientes sobrevivan a fallos, cierres de sesión y cambios de cuenta; que la persistencia esté serializada con el Web Lock correcto; y que cada lectura, escritura y limpieza esté delimitada por el identificador de cuenta. Verifica qué ocurre cuando Web Locks, IndexedDB, red o Supabase fallan.
5. Inspecciona autenticación, permisos/RLS, restauraciones, informes/PDF y despliegue cuando formen parte del alcance. Distingue configuración local de Preview y producción; no reveles valores de secretos.
6. Lee las pruebas existentes y ejecuta solo las que sean pertinentes y seguras. Inspecciona los comandos de prueba antes de ejecutarlos para descartar restauraciones, migraciones, acceso a datos reales o efectos remotos. Prefiere pruebas simuladas y casos de concurrencia/error.
7. Presenta cada hallazgo con archivo, función o símbolo, líneas verificadas, comportamiento observado, riesgo, recomendación y nivel de confianza. Distingue defectos demostrados de riesgos potenciales; no afirmes que algo funciona sin evidencia.
8. Indica las pruebas ejecutadas con resultados exactos y las limitaciones de cobertura, incluyendo si no se probaron escenarios reales de navegador o multi-pestaña.

## Límites de seguridad y cambios

- No modifiques archivos, instales dependencias, ejecutes migraciones, uses datos reales, restaures respaldos, cierres sesiones de usuarios ni despliegues durante una auditoría de solo lectura.
- No crees commits, pushes o pull requests salvo solicitud y autorización explícitas.
- Si el usuario autoriza una corrección después de la auditoría, cambia únicamente el hallazgo seleccionado, conserva cambios preexistentes y añade una prueba de regresión cuando corresponda. No extiendas el alcance.
- No envíes datos financieros, identificadores, credenciales ni código privado a servicios externos. Si se pide comprobar la presencia de una variable secreta, informa solo si está configurada; nunca imprimas ni copies su valor.
- Para una solicitud explícita de revisión de seguridad o búsqueda de vulnerabilidades explotables, utiliza primero el flujo especializado de revisión de seguridad disponible.

## Formato de entrega

Sigue el formato solicitado por el usuario. Si no especifica uno, organiza la respuesta en:

1. Alcance, rama y estado local.
2. Hallazgos priorizados como crítica, alta, media o baja, con evidencia y recomendación.
3. Riesgos revisados sin hallazgos, solo cuando exista evidencia concreta.
4. Pruebas ejecutadas y limitaciones.
5. Cambios realizados, commits o despliegues: indica explícitamente que no se hicieron cuando aplique.

Usa enlaces Markdown a archivos del workspace y referencias de línea precisas. Sé claro cuando no haya evidencia suficiente para confirmar una hipótesis.
