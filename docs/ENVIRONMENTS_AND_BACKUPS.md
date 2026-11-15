# NÚCLEO Finanzas — separación de entornos y respaldos

## 1. Selección de Supabase

Archivo: `js/shared/config.js`.

- El host de producción autorizado usa el proyecto Supabase de producción.
- Cualquier otro host (Vercel Preview, localhost y desarrollo) usa el proyecto de pruebas.
- Nunca usar claves `service_role` o `secret` en el frontend. Solo publishable keys.
- La lista `NUCLEO_PRODUCTION_HOSTS` es una lista permitida cerrada. No agregar dominios sin verificar que son dominios de producción del proyecto Vercel correcto.
- Antes de publicar, comprobar en Vercel > Project > Settings > Domains el dominio principal y todos los dominios de producción. Compararlos con la lista permitida. La URL de preview nunca debe añadirse.
- Tras cualquier cambio de dominio, verificar en consola del navegador que el host selecciona el entorno correcto y que el cliente Supabase apunta al proyecto esperado. No imprimir claves en logs.

## 2. Variables y despliegues

La selección actual es por hostname para una app estática sin paso de compilación. Esto evita depender de variables Vercel que no se inyectan automáticamente en HTML/JS estático.

- Preview de Vercel: debe usar TEST.
- localhost: debe usar TEST.
- dominio de producción confirmado: debe usar PRODUCTION.
- No fusionar la rama mientras el dominio productivo no haya sido verificado contra Vercel.
- Mantener proyectos Supabase separados. Nunca usar datos reales de producción para probar.

## 3. Política de respaldos para Supabase Free

Supabase Free no incluye copias automáticas diarias ni PITR. Se necesita exportación manual periódica y copia fuera de Supabase. Referencia oficial: https://supabase.com/docs/guides/platform/backups

Frecuencia recomendada:
- Antes de cualquier migración, cambio de permisos, cambio de PK, despliegue de persistencia o restauración.
- Después de una jornada con cambios financieros relevantes, o semanal como mínimo.
- Conservar al menos 3 copias fechadas en un almacenamiento privado distinto de Supabase y del repositorio Git.

## 4. Procedimiento de respaldo lógico completo

Requisitos: Supabase CLI actualizado, Docker si el flujo de dump lo requiere, acceso de lectura a la base y espacio privado local. Ejecutar desde un equipo de confianza; nunca pegar contraseñas, connection strings o tokens en GitHub ni en el chat.

1. Abrir Supabase Dashboard del proyecto correcto y copiar la connection string PostgreSQL desde Connect. No confundir TEST y PRODUCTION.
2. En terminal segura, configurar la conexión como variable de entorno temporal o introducirla cuando el CLI la solicite. No guardar secretos en el repositorio.
3. Consultar `supabase db dump --help` y seguir la sintaxis vigente. Crear al menos un dump de esquema y uno de datos. Para respaldo integral, incluir los esquemas gestionados que se necesiten (incluidos Auth/Storage cuando proceda) y exportar los objetos de Storage por separado; no asumir que un dump de `public` contiene usuarios Auth o archivos.
4. Guardar los archivos con fecha UTC, referencia de proyecto y tipo, por ejemplo `nucleo-prod-YYYYMMDD-schema.sql` y `nucleo-prod-YYYYMMDD-data.sql`.
5. Calcular SHA-256 de cada archivo y guardar el manifiesto en la misma carpeta privada.
6. Comprobar que los archivos no están vacíos, que el dump termina correctamente y que los conteos de tablas relevantes coinciden con los conteos del origen.
7. Copiar los archivos a un segundo destino privado cifrado. No guardar respaldos con información financiera en GitHub, carpetas públicas o enlaces compartidos.
8. Restaurar primero en un proyecto Supabase temporal de pruebas, nunca sobre producción. Verificar esquema, políticas RLS, funciones, usuarios si se exportaron, conteos y acceso de dos usuarios de prueba. Solo entonces marcar el respaldo como VERIFICADO.

Un archivo SQL generado no es un respaldo verificado hasta completar una restauración de prueba. La restauración sobre producción es una operación separada, destructiva y requiere autorización explícita.

## 5. Respaldo de datos financieros de la app

La exportación JSON desde NÚCLEO es una copia adicional de las colecciones de la aplicación, no un sustituto de un dump PostgreSQL completo. Guardarla cifrada y fuera del repositorio. Verificar fecha, propietario y que restaurar en una cuenta de prueba no modifica datos de otra cuenta.

## 6. Puerta de seguridad antes de producción

No aplicar cambios en producción hasta completar todo lo siguiente:

- Confirmar dominio de producción y que selecciona PRODUCTION.
- Confirmar que preview y localhost seleccionan TEST.
- Crear respaldo SQL completo y copia de datos de la app.
- Restaurar el respaldo en un proyecto temporal y verificarlo.
- Revisar filas con owner_id nulo, duplicados y propietario de los datos existentes.
- Aplicar migraciones en TEST y repetir pruebas de registro, login, logout, recuperación, aislamiento y restauración.
- Revisar RLS, grants (solo CRUD a authenticated), PK compuesta y función RPC.
- Obtener autorización explícita antes de cualquier DDL o migración en producción.
