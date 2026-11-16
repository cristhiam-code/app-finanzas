# NÚCLEO Finanzas — separación de entornos y respaldos

## 1. Selección de Supabase

Archivo: `js/shared/config.js`.

- El dominio productivo permitido se dirige al proyecto Supabase de producción.
- Cualquier otro host (Vercel Preview, localhost y desarrollo) se dirige al proyecto de pruebas.
- En el frontend solo se usan publishable keys; nunca `service_role` ni secret keys.
- `NUCLEO_PRODUCTION_HOSTS` es una lista cerrada. No agregar dominios hasta verificarlos en Vercel > Project > Settings > Domains.
- Antes de fusionar, comprobar que TODOS los dominios marcados como Production estén en la lista y que ninguna URL Preview lo esté.
- Después de publicar, verificar el entorno desde el navegador y confirmar que cada host apunta al proyecto Supabase esperado. No registrar claves en consola.
- Dominio de producción verificado actualmente en Vercel: `app-finanzas-one-lilac.vercel.app`. Los aliases Preview no deben añadirse a esta lista.

## 2. Configuración de URLs de Supabase Auth

La aplicación envía los flujos de confirmación y recuperación a `window.location.origin`, por lo que cada entorno debe estar autorizado explícitamente en Supabase Auth.

En el proyecto TEST y en producción, revisar Authentication > URL Configuration:

- **Site URL de producción:** `https://app-finanzas-one-lilac.vercel.app`.
- **Redirect URL de producción:** `https://app-finanzas-one-lilac.vercel.app/**`.
- **Previews Vercel:** `https://*-drosalud.vercel.app/**` (solo en el proyecto TEST; no añadirlo al proyecto de producción salvo necesidad deliberada).
- **Desarrollo local:** añadir únicamente el origen local que se use, por ejemplo `http://localhost:5500/**`, en TEST.

La URL de retorno debe coincidir con la lista permitida. Verificar también que las plantillas de correo de confirmación y recuperación respeten el parámetro de redirección configurado. No habilitar comodines amplios como `https://**`.

Referencia oficial: https://supabase.com/docs/guides/auth/redirect-urls

## 3. Política de respaldos en Supabase Free

Supabase Free no incluye backups automáticos diarios ni PITR. Supabase recomienda exportar regularmente con Supabase CLI y guardar copias fuera de la plataforma. Referencia: https://supabase.com/docs/guides/platform/backups

Frecuencia recomendada:
- Antes de cualquier migración, cambio de permisos, PK, despliegue de persistencia o restauración.
- Semanalmente como mínimo, y después de jornadas con cambios financieros importantes.
- Mantener al menos tres versiones fechadas en almacenamiento privado cifrado, fuera de Supabase y GitHub.

## 4. Exportación lógica de PostgreSQL

Este procedimiento debe ejecutarse desde un equipo de confianza con Supabase CLI y Docker instalados. Los comandos de dump no modifican la base. Confirmar siempre el destino impreso por CLI antes de continuar.

1. Iniciar sesión con `supabase login` y revisar `supabase db dump --help` para confirmar la versión y flags vigentes.
2. Usar el project ref correcto. Producción: `cdjosmnezexndxuiaktw`. No usar el ref de pruebas.
3. Crear una carpeta local privada, fuera del repositorio:
   ```bash
   mkdir -p "$HOME/nucleo-backups"
   chmod 700 "$HOME/nucleo-backups"
   ```
4. Exportar el esquema público y los datos públicos por separado. CLI v3 documenta `--remote`, `--schema`, `--data-only` y `--file`:
   ```bash
   supabase db dump --remote=cdjosmnezexndxuiaktw --role-only --file="$HOME/nucleo-backups/nucleo-prod-YYYYMMDD-roles.sql"
   supabase db dump --remote=cdjosmnezexndxuiaktw --schema=public --file="$HOME/nucleo-backups/nucleo-prod-YYYYMMDD-schema.sql"
   supabase db dump --remote=cdjosmnezexndxuiaktw --schema=public --data-only --use-copy --file="$HOME/nucleo-backups/nucleo-prod-YYYYMMDD-data.sql"
   ```
   Sustituir YYYYMMDD por la fecha UTC real. Si CLI pide contraseña de base de datos, introducirla en el prompt seguro; no añadirla al comando, no subirla a Git.
5. El dump por defecto excluye esquemas gestionados por Supabase, incluidos `auth` y `storage`, y el dump de esquema por defecto no incluye datos ni roles. Por tanto, los dos archivos anteriores respaldan el esquema y datos de `public`, no toda la configuración de proyecto, Auth, Storage, Edge Functions ni secretos. Documentar y respaldar esos componentes por sus procedimientos específicos cuando existan. Los objetos binarios de Storage requieren exportación independiente.
6. Calcular hashes y guardar manifiesto:
   ```bash
   cd "$HOME/nucleo-backups"
   sha256sum nucleo-prod-YYYYMMDD-*.sql > nucleo-prod-YYYYMMDD-SHA256SUMS.txt
   ```
7. Verificar que ambos SQL existen, pesan más de cero bytes y que el manifiesto valida:
   ```bash
   sha256sum -c nucleo-prod-YYYYMMDD-SHA256SUMS.txt
   ```
8. Comparar los conteos de tablas críticas con consultas de solo lectura en el origen. Para NÚCLEO, comprobar al menos `public.app_data` y el número de filas por colección y owner_id.
9. Copiar los archivos a un segundo destino privado cifrado. Nunca guardarlos en GitHub, repositorios, carpetas públicas ni enlaces compartidos.
10. Restaurar primero en un proyecto Supabase temporal, no en producción. Verificar esquema, restricciones, RLS, políticas, funciones, conteos y pruebas de acceso. Solo después marcar el respaldo como VERIFICADO.

Un dump lógico de `public` no es un respaldo integral del proyecto. Un archivo SQL tampoco es un respaldo verificado hasta completar una restauración de prueba. Restaurar sobre producción es una operación separada, potencialmente destructiva, y requiere autorización explícita.

## 5. Respaldo de datos financieros de la aplicación

La exportación JSON desde NÚCLEO es una copia adicional de las colecciones de la aplicación, no sustituye un dump PostgreSQL. Guardarla cifrada fuera del repositorio. Verificar fecha, propietario, colecciones y que una restauración en una cuenta de prueba no modifica datos de otra cuenta.

## 6. Puerta de seguridad antes de producción

No aplicar cambios en producción hasta completar todos estos puntos:

- Confirmar los dominios reales de producción en Vercel y comprobar selección PRODUCTION.
- Confirmar que Preview y localhost seleccionan TEST.
- Generar exportación SQL de `public`, comprobar SHA-256 y guardar copia externa.
- Respaldar por separado cualquier componente necesario fuera de `public`.
- Restaurar el respaldo en un proyecto temporal y verificarlo.
- Revisar filas `owner_id` nulas, duplicados y que el propietario actual sea correcto.
- Aplicar migraciones primero en TEST y repetir pruebas de registro, login, logout, recuperación, aislamiento y restauración.
- Revisar RLS, grants (solo CRUD a authenticated), PK compuesta y función RPC.
- Obtener autorización explícita antes de ejecutar cualquier DDL o migración en producción.
