# Arquitectura de NÚCLEO Finanzas

## Objetivo

Organizar el código por responsabilidad y facilitar su mantenimiento sin cambiar el framework, la interfaz ni las reglas financieras existentes.

## Principios

1. **Cambios conservadores:** se conservan las funciones, variables globales y contratos que ya utiliza la aplicación.
2. **JavaScript nativo:** los archivos continúan siendo scripts clásicos, no módulos ES. Así se evita una migración amplia de los puntos de entrada compartidos.
3. **Orden explícito:** `index.html` define el orden de carga. No debe alterarse sin revisar dependencias.
4. **Persistencia centralizada:** las funciones de interfaz acceden a la capa de datos mediante la interfaz que ya expone la aplicación.
5. **Datos protegidos:** no se cambia el proyecto ni el esquema de Supabase como parte de la reorganización de carpetas.

## Carpetas

| Ruta | Responsabilidad |
|---|---|
| `js/app/` | Autenticación, inicialización y ciclo principal de la aplicación. |
| `js/core/` | Estado en memoria, reglas financieras y cálculos. |
| `js/data/` | Adaptadores de almacenamiento local y Supabase. |
| `js/features/` | Simulador, recordatorios, plan mensual e informes. |
| `js/ui/` | Renderizado, acciones de interfaz y notificaciones visuales. |
| `js/shared/` | Configuración y utilidades compartidas. |

## Orden de carga

Los scripts se cargan secuencialmente en `index.html`:

1. `shared/config.js`
2. `core/state.js`
3. `shared/utils.js`
4. `data/local-storage.js`
5. `data/supabase.js`
6. `core/finance.js`
7. `core/calculations.js`
8. `features/debt-simulator.js`
9. `ui/notifications.js`
10. `ui/views.js`
11. `ui/actions.js`
12. `features/payment-reminders.js`
13. `features/monthly-plan.js`
14. `features/reports.js`
15. `app/auth.js`
16. `app/main.js`

Algunos archivos definen funciones y objetos globales que otros consumen. El orden debe conservarse mientras no se migre expresamente a módulos ES.

## Persistencia

La aplicación conserva el modelo de colecciones `debts`, `payments`, `incomes`, `expenses` y `settings`. El adaptador activo se conecta a `public.app_data` mediante la sesión autenticada del usuario y las políticas RLS configuradas en Supabase.

El adaptador local se conserva como implementación alternativa de referencia; no se inicializa automáticamente por el mero hecho de estar presente.

## Operaciones sensibles

La importación/restauración de respaldos puede reemplazar registros y eliminar filas del usuario que no estén incluidas en el archivo. No debe utilizarse para comprobar conectividad. Las pruebas de producción deben priorizar lectura y operaciones con registros de prueba claramente identificables.

## Alcance de esta reorganización

Esta etapa cambia rutas de archivos y documentación. No pretende modificar cálculos, fórmulas, interfaz, modelo de datos ni contenido financiero. La validación de sintaxis no sustituye las pruebas funcionales de autenticación y persistencia en un navegador con una sesión real.
