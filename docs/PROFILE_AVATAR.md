# Foto de perfil

- Las imágenes se guardan en el bucket privado Supabase Storage `avatars`, bajo `<uid>/avatar.jpg`; no se incorporan a exportaciones ni respaldos de datos financieros de NÚCLEO.
- La aplicación genera URL firmada temporal (1 hora); no expone URL pública.
- La eliminación de un usuario de Supabase Auth no elimina automáticamente objetos Storage. En eliminación administrativa de cuenta, borrar manualmente `avatars/<uid>/avatar.jpg` o implementar un proceso de limpieza autorizado.
- La migración `20261209120000_profile_avatars_storage.sql` crea/ajusta bucket y políticas. Debe aplicarse únicamente al proyecto TEST autorizado y comprobarse allí; este cambio de código no ejecuta SQL.
