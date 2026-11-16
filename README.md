# NÚCLEO Finanzas

Aplicación web de finanzas personales construida con HTML, CSS y JavaScript nativo. No requiere React, Vue ni un proceso de compilación.

## Estructura del proyecto

- `index.html`: documento principal y orden explícito de carga.
- `css/`: estilos visuales.
- `icons/`: iconos de la aplicación.
- `js/app/`: autenticación y arranque.
- `js/core/`: estado compartido, reglas financieras y cálculos.
- `js/data/`: adaptadores de persistencia local y Supabase.
- `js/features/`: simulador de deudas, recordatorios, plan mensual e informes.
- `js/ui/`: vistas, acciones y notificaciones de interfaz.
- `js/shared/`: configuración y utilidades comunes.
- `docs/`: documentación de arquitectura.

## Tecnología y ejecución

La aplicación usa JavaScript clásico cargado mediante etiquetas `<script>` en `index.html`. No usa `import`/`export`, npm ni un paso de compilación. Para desarrollo local, abre la carpeta en Visual Studio Code y utiliza un servidor estático como Live Server.

Vercel puede publicar directamente la raíz del repositorio.

## Persistencia y seguridad

La conexión activa utiliza Supabase Auth y la tabla `public.app_data`. El navegador usa únicamente la clave publicable; nunca debe incluirse una clave `service_role` o `secret` en el frontend. El acceso a los registros debe seguir protegido por las políticas RLS de Supabase.

La restauración de una copia de seguridad puede eliminar filas del usuario que no estén incluidas en el archivo. No debe ejecutarse como prueba rutinaria ni sin verificar previamente el respaldo y el alcance de la operación.

## Proceso de cambios

1. Trabajar en una rama de revisión.
2. Mantener la compatibilidad de las funciones globales existentes.
3. Ejecutar comprobaciones de sintaxis después de modificar JavaScript.
4. Probar autenticación y operaciones de lectura/escritura con datos de prueba identificables.
5. Vercel es el destino de despliegue activo. Mantener cualquier plataforma alternativa documentada por separado y no cambiar el proveedor de producción sin una decisión explícita.

Consulta `docs/architecture.md` para conocer las responsabilidades y dependencias.
