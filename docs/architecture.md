# Arquitectura de NÚCLEO Finanzas

## Objetivo

Documentar la arquitectura que existe actualmente y facilitar su mantenimiento sin cambiar el framework, la interfaz, las reglas financieras ni el modelo de datos.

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

## Entrada y orden real de carga

La aplicación no utiliza un bundler para estos scripts. `index.html` los carga secuencialmente en el siguiente orden; este orden forma parte de sus dependencias actuales:

1. `js/shared/config.js`
2. `js/core/state.js`
3. `js/shared/utils.js`
4. `js/shared/version.js`
5. `js/data/local-storage.js`
6. `js/data/offline-store.js`
7. `js/data/supabase.js`
8. `js/core/finance.js`
9. `js/core/calculations.js`
10. `js/features/debt-simulator.js`
11. `js/ui/notifications.js`
12. `js/ui/views.js`
13. `js/app/admin.js`
14. `js/ui/theme.js`
15. `js/ui/modal.js`
16. `js/ui/movement-forms.js`
17. `js/ui/actions.js`
18. `js/ui/navigation.js`
19. `js/ui/settings.js`
20. `js/ui/panels.js`
21. `js/features/data-transfer.js`
22. `js/features/payment-reminders.js`
23. `js/features/monthly-plan.js`
24. `js/features/reports.js`
25. `js/app/auth.js`
26. `js/app/main.js`

Los scripts exponen funciones y objetos globales que otros archivos consumen. No cambiar el orden, convertirlos a `type="module"` ni dividirlos en módulos sin una migración planificada y pruebas de regresión.

Después de estos scripts, `index.html` incluye un bloque de inicialización del Service Worker. Registra `./sw.js` con alcance `./`, comprueba actualizaciones al cargar, al recuperar foco/conexión y al volver a la pestaña; también programa una comprobación periódica cada 10 minutos. Cuando cambia el controlador del Service Worker, la página se recarga una sola vez.

## Estilos

`index.html` carga una única hoja local: `css/styles.css`. La cascada y las media queries pueden contener reglas repetidas que actúan como overrides por componente, estado o tamaño de pantalla. No eliminar selectores repetidos automáticamente: antes hay que verificar especificidad, orden, media queries y resultado visual en móvil y escritorio.

## Pruebas financieras

Las pruebas nativas de Node se ejecutan con `node --test tests/*.test.cjs`. No requieren dependencias adicionales y cubren contratos de agregación mensual en `js/core/finance.js`.

## Persistencia y modelo de datos

La aplicación utiliza Supabase para autenticación y persistencia remota. Los datos de la aplicación se almacenan en `public.app_data` y se organizan en las colecciones:

- `debts`
- `payments`
- `incomes`
- `expenses`
- `settings`

El acceso remoto depende de la sesión autenticada y de las políticas RLS configuradas en Supabase. `js/data/supabase.js` contiene lógica sensible de sincronización y restauración; `js/data/offline-store.js` participa en el almacenamiento/flujo offline. Los cambios en estos archivos requieren una revisión independiente y pruebas específicas de sincronización. La presencia de `js/data/local-storage.js` no implica que deba activarse como persistencia alternativa.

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

Los cambios en autenticación, sincronización, restauración, esquema o políticas de base de datos no forman parte de una limpieza documental o visual y requieren un plan de validación separado.

## Alcance de la consolidación frontend

La consolidación debe priorizar documentación, eliminación de duplicaciones inequívocas y mejoras internas que no alteren contratos ni comportamiento. No debe cambiar:

- Fórmulas, reglas ni resultados financieros.
- Autenticación, autorización ni aislamiento de datos.
- Estructura de colecciones o esquema de Supabase.
- Protocolo de sincronización, cola offline o restauración.
- Comportamiento de instalación y actualización de la PWA.

La validación estática o de sintaxis no sustituye pruebas funcionales en navegador. Antes de publicar, comprobar al menos carga inicial, autenticación, navegación, operaciones de lectura/escritura, comportamiento offline/sincronización y visualización móvil/escritorio, según los archivos modificados.
