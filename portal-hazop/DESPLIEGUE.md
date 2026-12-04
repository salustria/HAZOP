# Despliegue del Portal HAZOP-SIL: Netlify / Vercel y alternativas

*Nota guardada el 4 de diciembre de 2026.*

## ¿Se puede subir a Netlify o Vercel tal como está?

No. Esas plataformas sirven para páginas estáticas y funciones cortas, y el portal es un servidor Node que necesita tres cosas que ellas no ofrecen:

| El portal necesita… | Netlify / Vercel |
|---|---|
| **Recibir PDF de hasta 50 MB** desde el panel de administrador | Aceptan unos 4,5 MB (Vercel) o 6 MB (Netlify) por envío |
| **Procesar PDF grandes**: el de FCC tiene 373 páginas | Las funciones se cortan a los 10–60 segundos |
| **Sesión de administrador** que se mantiene en el servidor | Cada petición puede ir a una instancia distinta |

El almacenamiento ya está en Supabase, pero los límites de tamaño y de tiempo seguirían impidiendo cargar los PDF desde el panel.

## Opciones que sí funcionan

### 1. Recomendada: Render (u otro servicio Node) + Supabase

Desde diciembre de 2026 el portal guarda todo en Supabase: PostgreSQL para los datos y las sesiones, y Storage (bucket privado `hazop-pdfs`) para los PDF. Ya no necesita disco permanente, así que funciona en el plan gratuito de Render aunque el servidor se reinicie.

- Comando de compilación: `npm install` · Comando de arranque: `npm start`
- Variables de entorno (Render → Environment):
  - `DATABASE_URL`: cadena del **Session pooler** de Supabase (Connect → Session pooler). La conexión directa es solo IPv6 y Render no la alcanza
  - `SUPABASE_URL` y `SUPABASE_SERVICE_KEY` (clave service_role)
  - `SESSION_SECRET`: una clave larga y aleatoria
  - `ADMIN_USER` y `ADMIN_PASSWORD` (mín. 10 caracteres), y opcionalmente `ADMIN_NAME`: crean el primer administrador si todavía no hay ninguno. Si ya existe, no se modifica
  - `COOKIE_SECURE` no hace falta en Render: se activa sola
- Las tablas y el bucket se crean solos en el primer arranque (`supabase/schema.sql`)
- Los datos de la versión anterior (`data/`) se suben una vez desde una PC con `npm run migrar-datos`
- Plan gratuito de Supabase: 500 MB de base y 1 GB de Storage, de sobra para el uso actual (unos 50 MB). El proyecto se pausa tras 7 días sin actividad; las visitas al portal cuentan como actividad

### 2. Netlify o Vercel solo para consulta, sin panel de administrador

Se exportan los HAZOP y PDF ya publicados como archivos fijos. Las cargas seguirían haciéndose en el entorno actual, y cada cambio exigiría volver a exportar y desplegar. Requiere adaptar el portal para generar esa exportación.

## Antes de publicar: confidencialidad

Los HAZOP, las SRS y las verificaciones SIL son información confidencial de la refinería. En Netlify o Vercel una página queda pública para cualquiera con el enlace, salvo que se pague la protección con contraseña.

Conviene confirmar con TI o con Seguridad de la Información de Petroperú dónde está permitido alojarlo. Muchas veces la respuesta es un servidor interno o la nube corporativa, que es justamente la opción 1.

## Siguiente paso

Elegir la opción y el servicio. Luego se preparan los archivos de despliegue y la guía paso a paso:

- **Opción 1:** un `Dockerfile` y la configuración del disco
- **Opción 2:** el modo de exportación de solo consulta
