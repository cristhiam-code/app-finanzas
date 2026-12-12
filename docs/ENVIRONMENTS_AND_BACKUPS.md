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

## 7. Reconciliación previa a la integración de créditos

En una revisión de solo lectura del 30/11/2026 se consultó el historial de migraciones y se exportó únicamente el esquema `public` de TEST y producción. No se consultaron ni modificaron filas financieras, y no se ejecutó ninguna migración.

El esquema de TEST contiene `credit_contract_edits`, la RPC `update_credit_contract_without_payments` y funciones de exportación/restauración que incluyen el historial de ediciones. El esquema de producción contiene las tablas de créditos, reversos, eliminaciones y simulaciones, pero todavía no contiene la tabla de auditoría de ediciones ni la RPC; su exportación/restauración tampoco incluye ese historial. Por eso el código de edición de créditos no debe activarse en producción antes de una migración aprobada y verificada.

El historial remoto no coincide con los nombres locales. En TEST el historial remoto registra `20261129170228`, mientras el repositorio contiene `20261129160000_credit_edit_audit_backup_restore.sql`; además, hay varias versiones remotas sin archivo SQL local. En producción, el historial no registra estas versiones locales:

- `20261115000100`, `20261115221325`, `20261115230000`
- `20261124160000`, `20261125120000`, `20261125130000`, `20261128124822`
- `20261129014759`, `20261129014802`, `20261129024750`
- `20261129131717`, `20261129160000`

Que una versión local aparezca pendiente no demuestra que sus cambios estén ausentes: el esquema remoto ya contiene objetos de créditos cuyas versiones de migración no están en el repositorio. Antes de `supabase db push`, `migration repair` o cualquier DDL, se debe cotejar cada versión remota sin archivo con su SQL de origen y mapearla a la migración local equivalente. No renombrar ni marcar versiones como aplicadas para hacer coincidir el historial sin verificar el SQL y el esquema resultante.

La configuración del repositorio identifica `bgkdyrctlzynaqepusej` como TEST, pero la salida de Supabase CLI lo etiquetó como entorno `production` y reportó el destino como `unverified` al listar migraciones. Confirmar en el Dashboard de Supabase el proyecto, la rama y el entorno antes de cualquier operación de escritura; no confiar solo en el nombre del proyecto o en la configuración del frontend.
## Registro de migración 20261212144000 (SQL Editor)

- **Migración:** `20261212144000_remediate_snapshot_user_delete_and_legacy_restore.sql` (rama `main`, commit `e08d6bf`).
- **Aplicación:** Ejecutada manualmente por SQL Editor en base de datos (no consta en el historial automático de migraciones de Supabase).
- **Regla:** Evitar `db push` a ciegas sobre esta migración para no generar duplicados ni choques.