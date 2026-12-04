# Despliegue del Portal HAZOP-SIL: Netlify / Vercel y alternativas

*Nota guardada el 4 de diciembre de 2026.*

## ¿Se puede subir a Netlify o Vercel tal como está?

No. Esas plataformas sirven para páginas estáticas y funciones cortas, y el portal es un servidor Node que necesita tres cosas que ellas no ofrecen:

| El portal necesita… | Netlify / Vercel |
|---|---|
| **Guardar archivos de forma permanente** en `data/`: HAZOP publicados, PDF, documentos SIF, usuarios, auditoría | Sus funciones no guardan nada: lo que se escribe se borra en cada ejecución |
| **Recibir PDF de hasta 60 MB** desde el panel de administrador | Aceptan unos 4,5 MB (Vercel) o 6 MB (Netlify) por envío |
| **Procesar PDF grandes**: el de FCC tiene 373 páginas | Las funciones se cortan a los 10–60 segundos |
| **Sesión de administrador** que se mantiene en el servidor | Cada petición puede ir a una instancia distinta |

Para usarlas habría que reescribir buena parte del portal: guardar archivos en Vercel Blob o Netlify Blobs, usar una base de datos y subir los PDF por partes. Es un trabajo grande y frágil.

## Opciones que sí funcionan

### 1. Recomendada: un servicio que ejecute Node con disco permanente

Ejemplos: Render, Railway, Fly.io, o un servidor de la empresa (Azure, una máquina virtual). El portal funciona sin cambios:

- Comando de arranque: `npm start`
- Un disco permanente montado y `DATA_DIR` apuntando a él
- Variables de entorno:
  - `SESSION_SECRET`: una clave larga y aleatoria
  - `COOKIE_SECURE=1`: con HTTPS
- Copiar la carpeta `data/` actual a ese disco, o volver a cargar los PDF desde el panel

### 2. Netlify o Vercel solo para consulta, sin panel de administrador

Se exportan los HAZOP y PDF ya publicados como archivos fijos. Las cargas seguirían haciéndose en el entorno actual, y cada cambio exigiría volver a exportar y desplegar. Requiere adaptar el portal para generar esa exportación.

## Antes de publicar: confidencialidad

Los HAZOP, las SRS y las verificaciones SIL son información confidencial de la refinería. En Netlify o Vercel una página queda pública para cualquiera con el enlace, salvo que se pague la protección con contraseña.

Conviene confirmar con TI o con Seguridad de la Información de Petroperú dónde está permitido alojarlo. Muchas veces la respuesta es un servidor interno o la nube corporativa, que es justamente la opción 1.

## Siguiente paso

Elegir la opción y el servicio. Luego se preparan los archivos de despliegue y la guía paso a paso:

- **Opción 1:** un `Dockerfile` y la configuración del disco
- **Opción 2:** el modo de exportación de solo consulta
