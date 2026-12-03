# Arquitectura de NÚCLEO Finanzas

## Objetivo

Documentar la arquitectura actual de NÚCLEO Finanzas y sus contratos de persistencia, incluyendo el módulo nuevo de créditos.

## Principios

1. **Cambios conservadores:** conservar funciones, variables globales y contratos utilizados por la aplicación.
2. **JavaScript nativo:** los archivos de la aplicación se cargan como scripts clásicos; no son módulos ES.
3. **Orden explícito:** `index.html` define el orden de carga. No debe alterarse sin revisar las dependencias entre scripts.
4. **Persistencia centralizada:** la interfaz utiliza las capas de estado y datos existentes; no debe introducir escrituras paralelas.
5. **Datos protegidos:** una reorganización del frontend no autoriza cambios al proyecto, esquema o registros de Supabase.
6. **PWA conservadora:** los cambios en archivos del shell, rutas o caché deben coordinarse con `sw.js` y probarse en navegador y dispositivo instalado.

## Carpetas y responsabilidades

| Ruta | Responsabilidad |
|---|---|
| `js/app/` | Autenticación, administración e inicialización/ciclo principal de la aplicación. |
| `js/core/` | Estado en memoria, reglas financieras y cálculos. |
| `js/data/` | Adaptadores de almacenamiento local, almacenamiento offline y Supabase. |
| `js/features/` | Funciones de negocio: transferencia de datos, simulador, recordatorios, plan mensual e informes. |
| `js/ui/` | Vistas, tema visual, ventanas/formularios, navegación secundaria, paneles, acciones y notificaciones de interfaz. |
| `js/shared/` | Configuración, utilidades y versión compartida. |
| `css/` | Hoja de estilos de la aplicación. |
| `icons/` | Iconos utilizados por la aplicación y la PWA. |
| `docs/` | Documentación técnica. |

El módulo `js/features/help-center.js` organiza las guías del Centro de ayuda por pantallas y funciones reales. `js/ui/panels.js` delega `A.help` a este módulo sin modificar cálculos financieros ni persistencia.

## Entrada y orden real de carga

La aplicación no utiliza un bundler para estos scripts. `index.html` los carga secuencialmente en el siguiente orden; este orden forma parte de sus dependencias actuales:

1. `js/shared/config.js`
2. `js/core/state.js`
3. `js/shared/utils.js`
4. `js/shared/version.js`
5. `js/data/local-storage.js`
6. `js/data/offline-store.js`
7. `js/data/supabase.js`
8. `js/core/credit-engine.js`
9. `js/core/finance.js`
10. `js/core/calculations.js`
11. `js/features/debt-simulator.js`
12. `js/ui/notifications.js`
13. `js/ui/views.js`
14. `js/app/admin.js`
15. `js/ui/theme.js`
16. `js/ui/modal.js`
17. `js/ui/movement-forms.js`
18. `js/ui/actions.js`
19. `js/features/credits.js`
20. `js/ui/navigation.js`
21. `js/ui/settings.js`
22. `js/ui/panels.js`
23. `js/features/data-transfer.js`
24. `js/features/payment-reminders.js`
25. `js/features/monthly-plan.js`
26. `js/features/reports.js`
27. `js/app/auth.js`
28. `js/app/main.js`

Los scripts exponen funciones y objetos globales que otros archivos consumen. No cambiar el orden, convertirlos a `type="module"` ni dividirlos en módulos sin una migración planificada y pruebas de regresión.

Después de estos scripts, `index.html` incluye un bloque de inicialización del Service Worker. Registra `./sw.js` con alcance `./`, comprueba actualizaciones al cargar, al recuperar foco/conexión y al volver a la pestaña; también programa una comprobación periódica cada 10 minutos. Cuando cambia el controlador del Service Worker, la página se recarga una sola vez.

## Estilos

`index.html` carga una única hoja local: `css/styles.css`. La cascada y las media queries pueden contener reglas repetidas que actúan como overrides por componente, estado o tamaño de pantalla. No eliminar selectores repetidos automáticamente: antes hay que verificar especificidad, orden, media queries y resultado visual en móvil y escritorio.

## Pruebas financieras

Las pruebas nativas de Node se ejecutan con `node --test tests/*.test.cjs`. No requieren dependencias adicionales y cubren agregados, compatibilidad histórica, modalidades de amortización, asignación de pagos y recálculos en `js/core/finance.js` y `js/core/credit-engine.js`.

## Persistencia y modelo de datos

La aplicación utiliza Supabase para autenticación y persistencia remota. Los registros tradicionales se almacenan en `public.app_data` y se organizan en las colecciones:

- `debts`
- `payments`
- `incomes`
- `expenses`
- `settings`

El acceso remoto depende de la sesión autenticada y de las políticas RLS configuradas en Supabase. `js/data/supabase.js` contiene lógica sensible de sincronización y restauración; `js/data/offline-store.js` participa en el almacenamiento/flujo offline. Los cambios en estos archivos requieren una revisión independiente y pruebas específicas de sincronización. La presencia de `js/data/local-storage.js` no implica que deba activarse como persistencia alternativa.

### Créditos nuevos

El motor puro `js/core/credit-engine.js` genera cuotas en pesos enteros, calcula las cuatro modalidades y distribuye pagos sin leer o mutar estado global. `js/features/credits.js` presenta créditos por pagar y por cobrar; los nuevos contratos, cuotas, transacciones y asignaciones se almacenan en tablas separadas mediante RPC transaccionales.

La migración `supabase/migrations/20261124160000_credit_module.sql` crea esas tablas con RLS, acceso de lectura por propietario y escrituras únicamente por funciones `SECURITY DEFINER` que verifican `auth.uid()`. Los pagos y sus asignaciones se escriben conjuntamente, con claves de idempotencia. La restauración nueva incluye ambos modelos de datos en una transacción. Los respaldos antiguos que no incluyen la sección `credits` conservan los créditos actuales, pero solo se restauran si las colecciones tradicionales mantienen cualquier vínculo recíproco entre una deuda histórica y su crédito; la RPC rechaza la restauración completa si el respaldo rompería ese vínculo.

Los créditos requieren conexión; no se agregaron a la cola offline. La funcionalidad tradicional offline de ingresos y gastos permanece separada. No se ejecutan migraciones remotas desde el frontend ni desde esta rama.

La restauración JSON valida estructura y registros antes de mostrar una comparación agregada. `js/data/write-lock.js` conserva el mismo Web Lock por usuario para escrituras, sincronización y restauración; la restauración sostiene el lock desde la comprobación de la cola offline hasta la respuesta de la RPC actual `restore_user_snapshot`. Antes de confirmar se inicia la descarga del snapshot actual. Un archivo antiguo sin `credits` conserva los créditos existentes conforme al contrato actual de la RPC. Los resultados se guardan localmente por cuenta con solo metadatos agregados y una clave local de alcance derivada por SHA-256; no se incluyen en el snapshot, no se sincronizan y no contienen movimientos ni datos personales.

Al cerrar sesión, `js/data/session-cleanup.js` espera las operaciones en curso, adquiere el mismo Web Lock por cuenta y usa una transacción IndexedDB para comprobar la cola y retirar únicamente el snapshot local de esa cuenta cuando no hay movimientos pendientes. Si la cola no está vacía, IndexedDB o Web Locks no están disponibles, o existe otra pestaña escribiendo, no se cierra la sesión y se conserva la información local. Si Supabase rechaza el cierre después de retirar el snapshot, este se restaura localmente. Las preferencias y el historial local no se eliminan; este flujo no borra datos de Supabase ni archivos descargados.

`Finance.month` conserva intactas las reglas históricas de movimientos existentes. Para los movimientos nuevos de crédito, el capital solo afecta entradas/salidas y flujo de caja; intereses y cargos afectan el resultado financiero y la clasificación de ingresos/gastos. Cada transacción de crédito se presenta una sola vez en el historial.

El simulador de deudas trabaja sobre copias de los saldos y no persiste cuotas ni movimientos. El simulador de acuerdos guarda propuestas únicamente en `credit_agreement_simulations`; no crea contratos ni afecta los indicadores financieros.

### Intereses y mora

Las cuotas de créditos aplican únicamente las condiciones explícitas guardadas en el contrato y el modo de cálculo seleccionado. Las deudas tradicionales conservan el valor fijo mensual de intereses que registra el usuario. El sistema marca vencimientos, pero no calcula ni registra intereses de mora, cambios de tasa, recargos o capitalización por atraso; el simulador tampoco los estima. No hay una regla funcional aprobada para ello. Antes de incorporar mora se deben definir, como mínimo, la tasa o fórmula, fecha de inicio y período de gracia, base de días, capitalización, redondeo, topes, tratamiento de pagos parciales y si se recalculan períodos pasados. Hasta entonces no se debe inferir ni añadir ningún cargo.

## Dependencias externas

- Supabase JavaScript se carga desde jsDelivr; la versión fijada actualmente se declara también en `sw.js`.
- La fuente Inter se solicita desde Google Fonts.
- No se documenta un proceso de compilación ni un gestor de paquetes como requisito de ejecución de la aplicación estática.

Antes de cambiar una URL, versión o proveedor, revisar tanto `index.html` como la lista de recursos y estrategia de caché en `sw.js`.

## Service Worker y PWA

`sw.js` administra la caché del shell de la aplicación y los recursos necesarios para la experiencia PWA. Su lista de recursos debe mantenerse coherente con los archivos que realmente existen y se cargan. Las rutas de Supabase Auth, REST, Storage y Realtime no deben almacenarse en caché como datos privados.

Los cambios en scripts, CSS, iconos o manifest pueden requerir actualizar la versión de caché del shell y comprobar actualización, instalación y apertura de la PWA. No modificar la estrategia de caché sin probar una instalación existente y una instalación nueva.

`manifest.webmanifest` define los metadatos de instalación, nombre, modo de visualización, alcance, URL de inicio e iconos.

## Operaciones sensibles

La importación/restauración de respaldos puede reemplazar registros del usuario. No debe utilizarse para comprobar conectividad. Las pruebas en producción deben priorizar lecturas y operaciones con registros de prueba claramente identificables.

Los cambios en autenticación, sincronización, restauración, esquema o políticas de base de datos no forman parte de una limpieza documental o visual y requieren un plan de validación separado. La migración de créditos debe probarse en una base local aislada antes de aplicarse en cualquier proyecto Supabase autorizado; no debe aplicarse a producción sin aprobación expresa.

## Alcance de mantenimiento

Las reglas de mantenimiento priorizan cambios acotados, compatibilidad histórica y pruebas de regresión. Las ampliaciones de reglas o esquema requieren pruebas específicas y documentación. En particular, el módulo de créditos es una funcionalidad aditiva: no reclasifica registros antiguos, no amplía la cola offline y requiere validar su migración de manera aislada antes de cualquier despliegue.

La validación estática o de sintaxis no sustituye pruebas funcionales en navegador. Antes de publicar, comprobar al menos carga inicial, autenticación, navegación, operaciones de lectura/escritura, comportamiento offline/sincronización y visualización móvil/escritorio, según los archivos modificados.
