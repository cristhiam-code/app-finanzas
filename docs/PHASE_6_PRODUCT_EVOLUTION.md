# Fase 6 — Evolución del producto

## Estado

- Rama: `feat/phase-6-product-evolution`
- Base: `fix/phase-a-financial-integrity`
- Commit base de referencia: `55e5aa0255eb7badbb39bd8b90ba0a8f9165e1ad`
- No se aplicaron migraciones remotas.
- No se desplegó a producción.
- Commit de implementación inicial: `68999e6d0c77357f3dc8efbf70ddeb471e2e7242`.
- Esta rama sigue siendo de validación (`preview`); no representa producción.

## Qué existía antes

- Perfil limitado a un nombre mostrado en metadatos de Supabase Auth.
- Sin eliminación de cuenta.
- Sin evidencia recuperable de aceptación de términos.
- Sin documentos públicos de privacidad o derechos.
- Centro de ayuda como bloque HTML extenso.
- Versión inicial fija inconsistente en `index.html`.
- Limpieza offline limitada a snapshots y cola, sin operación de borrado por usuario.

## Qué se implementó

- Perfil ampliado para nombre, apellido, teléfono y correo.
- Cambio de contraseña con reautenticación mediante la contraseña actual.
- Actualización de correo mediante el flujo de confirmación de Supabase Auth.
- Tabla propuesta `user_profiles` con RLS.
- Tabla propuesta `consent_acceptances`, RPC restringida a versiones publicadas y trigger de registro en el alta.
- Flujo de eliminación con reautenticación reciente validada en servidor, frase de confirmación y Edge Function.
- Trigger transaccional propuesto para borrar datos públicos asociados al borrar `auth.users`.
- Limpieza de snapshot y cola IndexedDB por `ownerId`.
- Documentos públicos con marcadores explícitos pendientes.
- Marco normativo con enlaces oficiales.
- Centro de ayuda con búsqueda e índice.
- Versión pública unificada por `version.json` y metadatos PWA corregidos.

## Archivos modificados

- `index.html`
- `js/app/auth.js`
- `js/app/main.js`
- `js/data/offline-store.js`
- `js/data/supabase.js`
- `js/ui/actions.js`
- `js/ui/panels.js`
- `js/ui/settings.js`
- `manifest.webmanifest`
- `sw.js`
- `version.json`
- `docs/architecture.md`
- `terms.html`
- `privacy.html`
- `data-rights.html`
- `regulatory.html`

## Cambios de base de datos propuestos

- Migración: `supabase/migrations/20261125120000_phase6_profile_consent_and_account_deletion.sql`
- Tabla `public.user_profiles`.
- Tabla `public.consent_acceptances`.
- RPC `public.record_consent_acceptance`.
- Trigger `nucleo_delete_auth_user_data` sobre `auth.users`.
- Edge Function: `supabase/functions/delete-account/index.ts`.

El trigger elimina `app_data`, contratos de crédito y datos de perfil/consentimiento antes de completar el borrado de `auth.users`. El borrado debe validar permisos y probarse en una base local aislada.

## Pruebas ejecutadas

- `node --test tests/*.test.cjs`: 14 pruebas aprobadas.
- `node --check` para los JavaScript modificados: requerido nuevamente después de corregir la sintaxis del centro de ayuda.
- Dimensiones y formatos de iconos comprobados.

## Pruebas pendientes

- Aplicar migración en entorno aislado.
- Probar RLS con dos usuarios.
- Probar actualización y eliminación de perfil.
- Probar actualización de correo con confirmación.
- Probar cambio de contraseña con reautenticación.
- Probar Edge Function sin datos reales.
- Probar eliminación remota y limpieza local.
- Probar no eliminación de usuarios u otros datos ajenos.
- Probar PWA nueva y actualización de PWA existente.
- Probar documentos y consentimientos no premarcados.

## Información jurídica pendiente del propietario

- Razón social o nombre del responsable.
- NIT.
- Domicilio y dirección física.
- Correo de privacidad o soporte.
- Canal de consultas y reclamos.
- Plazos internos y externos de atención.
- Plazos de conservación de evidencia y datos.
- Encargados y terceros verificados.
- Autorización jurídica específica de las finalidades.
- Responsable aprobado para publicar los documentos definitivos.

Los documentos actuales no están aprobados jurídicamente y no deben presentarse como tales.

## Limitaciones conocidas

- Un borrado remoto no puede borrar inmediatamente una copia offline de otro dispositivo desconectado.
- Los archivos JSON descargados por el usuario no se eliminan automáticamente.
- El cambio de correo puede requerir confirmar el nuevo correo antes de quedar activo.
- Las migraciones propuestas no fueron ejecutadas ni validadas contra un proyecto aislado.
- La Edge Function requiere que `SUPABASE_SERVICE_ROLE_KEY` esté disponible como secreto del entorno servidor.
- El consentimiento solo puede registrarse mediante el servidor después de que exista una sesión.

## Procedimiento de validación

1. Aplicar la migración en una instancia Supabase local o aislada.
2. Desplegar la Edge Function solo en ese entorno.
3. Crear dos usuarios de prueba.
4. Ejecutar pruebas RLS, perfil, consentimiento y eliminación.
5. Ejecutar `node --test tests/*.test.cjs`.
6. Revisar PWA nueva y actualización.
7. Revisar manualmente documentos y enlaces.
8. Completar datos jurídicos pendientes.
9. Obtener autorización antes de migrar o desplegar producción.


## Correcciones de auditoría aplicadas en la rama

- La Edge Function valida que el JWT tenga un `auth_time` de máximo cinco minutos; la comprobación no depende únicamente del formulario cliente.
- La RPC de consentimiento rechaza versiones distintas a las publicadas y exige que la cuenta contenga las declaraciones correspondientes.
- Un trigger `AFTER INSERT` registra el consentimiento del alta con fecha de PostgreSQL.
- El cliente ya no intenta reconstruir el consentimiento en cada inicio de sesión a partir de metadatos.
- La interfaz distingue la confirmación de eliminación remota de un fallo posterior de limpieza IndexedDB.
- `version.json` identifica esta rama como `preview`, no como `production`.

## Pendientes que no se declaran resueltos

- Los usuarios creados antes de instalar esta migración requieren un flujo explícito de nueva aceptación; no se deben marcar retroactivamente como aceptantes.
- Validar la disponibilidad de `auth_time` y `getClaims` en el runtime real de Edge Functions.
- Probar la migración completa y las relaciones de créditos en una instancia Supabase aislada.
- Probar RLS con dos usuarios, eliminación completa y fallos inducidos de IndexedDB.
- Definir finalidad y necesidad antes de recopilar identificación, fecha de nacimiento o género. Esos campos no se añaden por defecto para evitar tratamiento de datos personales sin justificación documentada.
- Resolver la consistencia del correo de perfil cuando el cambio de correo de Auth esté pendiente de confirmación.
- Completar y aprobar jurídicamente los documentos antes de publicarlos como definitivos.

Las correcciones de esta rama no han sido desplegadas ni aplicadas a ningún proyecto Supabase.
