# Portal HAZOP-SIL · Consulta operativa

Aplicación web para que el personal operativo consulte los estudios HAZOP-SIL de cada unidad de proceso
(nodos, causas, consecuencias, riesgo, salvaguardas, SIF y notas), con un **panel de administrador**
para cargar los PDF exportados desde PHAWorks.

- **Consulta pública** (`/`): sin usuario. Portada con todas las unidades, búsqueda global por equipo o
  instrumento (ej. `P-110`, `PSV-20201`) y visor por unidad: Nodos · Equipos · Mayor riesgo · SIF · Interlocks (HAZOP) · Leyenda.
- **Administración** (`/admin`): con usuario y contraseña. Registrar unidades (una por una o pegando la lista
  completa desde Excel), cargar el PDF, **revisar el borrador** antes de publicarlo, publicar nuevas
  revisiones, retirar unidades y consultar el **registro de cambios** (auditoría).

## Requisitos

- [Node.js](https://nodejs.org) 20 o superior (LTS recomendado).
- Un proyecto de [Supabase](https://supabase.com): base de datos PostgreSQL y Storage. Ahí se guardan las unidades, los HAZOP procesados, los PDF, los administradores, las sesiones y la bitácora.
- Visual Studio Code (opcional, para editar).

## Puesta en marcha (en VS Code)

1. Abra la carpeta `portal-hazop` en VS Code (`Archivo → Abrir carpeta`).
2. Abra una terminal (`Ctrl + ñ` o `Terminal → Nueva terminal`) y ejecute:

   ```bash
   npm install
   cp .env.example .env     # y complete los valores (ver abajo)
   npm start
   ```

   Al arrancar, el servidor crea las tablas (`supabase/schema.sql`), el bucket privado `hazop-pdfs`
   y, si todavía no hay ningún administrador, lo crea con `ADMIN_USER` y `ADMIN_PASSWORD`.

3. Abra en el navegador:
   - Consulta operativa: <http://localhost:3000>
   - Administración: <http://localhost:3000/admin>

Para desarrollo con recarga automática: `npm run dev` o `F5` (configuración incluida en `.vscode/launch.json`).

### Variables de entorno (`.env` en local, *Environment* en Render)

| Variable | Obligatoria | Uso |
|---|---|---|
| `DATABASE_URL` | Sí | Supabase → **Connect** → *Session pooler* (URI). La conexión directa es solo IPv6 y no funciona en Render |
| `SUPABASE_URL` | Sí | `https://<proyecto>.supabase.co` |
| `SUPABASE_SERVICE_KEY` | Sí | Clave **service_role** (Project Settings → API). Solo en el servidor; nunca en el navegador |
| `SESSION_SECRET` | Sí | Clave larga y aleatoria para firmar la cookie de sesión |
| `ADMIN_USER`, `ADMIN_PASSWORD` | Para el 1.er arranque | Crean el primer administrador si la tabla está vacía. Si ya existe uno, no se modifica |
| `ADMIN_NAME` | No | Nombre visible del primer administrador |
| `COOKIE_SECURE` | No | `1` con HTTPS. En Render ya se activa sola (`0` la desactiva) |
| `SUPABASE_BUCKET` | No | Nombre del bucket (por defecto `hazop-pdfs`) |
| `PORT` | No | 3000 por defecto. Render la define sola |

### Migrar los datos de la versión anterior (una sola vez)

Si tiene una carpeta `data/` de la versión anterior (archivos JSON y PDF en disco):

```bash
npm run migrar-datos
```

Sube los administradores (con su misma contraseña), las unidades, los HAZOP publicados y en borrador,
los PDF, los documentos SIF y la bitácora. Compara lo guardado con los JSON originales y se niega a
correr una segunda vez (`-- --force` reintenta y omite lo que ya existe). Después, `data/` ya no se usa.

## Flujo del administrador

1. **Importar lista de unidades** → pegue las ~50 unidades con el formato `CÓDIGO; Nombre; Área`.
2. En cada unidad, **Cargar PDF** → arrastre el PDF de PHAWorks e indique la revisión.
3. El sistema procesa el PDF y muestra nodos, causas, consecuencias, salvaguardas y advertencias.
4. **Revisar borrador** → se ve exactamente como lo verán los operadores. Verifique al menos un nodo contra el PDF.
5. **Publicar** → queda visible en la consulta. La revisión anterior se registra en el historial.

## HAZOP principal y HAZOP de paquetes

Una unidad puede tener, además de su HAZOP principal, el HAZOP de cada uno de sus paquetes (ej. FCC-RG1 y
FCC-H-002, RG1-K-001…). Al entrar a la unidad se elige el documento en una línea: botón **HAZOP principal**
(verde) o lista **HAZOP de paquetes** (azul). La búsqueda global indica de qué paquete es cada resultado.

- Se cargan con **+ Paquetes** en la fila de la unidad (uno o varios PDF). El código y el nombre salen del PDF.
- Cada paquete tiene su propio borrador, publicación e historial. El HAZOP principal no se reemplaza.
- Un PDF con el código de un paquete existente queda como nueva revisión de ese paquete.
- En la base, un paquete es una fila de `units` con `parent_id` = unidad. Las SIF se muestran con el HAZOP principal.

Desde la terminal (`--publicar` omite la revisión del borrador; después reinicie el portal):

```bash
npm run importar-paquetes -- fcc-rg1 [--publicar] "HAZOP FCC-H-002.pdf" "HAZOP RG1-K-001.pdf"
```

## Pestaña SIF

Cada unidad tiene una pestaña **SIF** con sus Funciones Instrumentadas de Seguridad, armada a partir de los
documentos que el administrador carga con el botón **Documentos SIF** (o con `npm run importar-sif`):

| Documento | Ejemplo | Qué aporta |
|---|---|---|
| SRS de las SIF (hojas “3.1 Tag de la SIF … 8.8”) | 02070-FCC-INS-REP-003 | Equipo protegido, interlock, iniciadores y votación, valor de disparo, elementos finales y estado seguro, bypass, rearme, parada manual, P&ID |
| Verificación del diseño conceptual del SIL | 02070-FCC-INS-STU-001 / STU-002 | SIL requerido y alcanzado, RRF, PFDavg (Anexo I) y elementos de las SIF de paquetes (Anexo III) |

- Las SIF se agrupan por equipo protegido. Cada una muestra cuándo actúa, qué hace, sus bypass y rearme,
  la verificación SIL y los escenarios del HAZOP publicado que la citan como salvaguarda.
- Cada dato enlaza a la página del PDF de donde se tomó; los PDF se abren en el visor del navegador.
- Los enclavamientos de la SRS sin SIL requerido (N/A o SIL “a”) se pueden mostrar con un filtro.
- Si se carga un documento con el mismo número, reemplaza al anterior (nueva revisión).

Carga desde la terminal (útil para la primera carga):

```bash
npm run importar-sif -- fcc-rg1 "SRS FCC.pdf" "Verificacion SIL FCC.pdf" "Verificacion SIL paquetes.pdf"
```

Si se mejora el lector de documentos SIF, los PDF ya cargados se vuelven a leer sin subirlos de nuevo
(luego reiniciar el servidor):

```bash
npm run reprocesar-sif            # todas las unidades
npm run reprocesar-sif -- tgl     # una unidad
```

## Pestaña Notas HAZOP

Reúne todas las notas del equipo HAZOP (columna NOTES de la hoja de trabajo) en una tabla asociada a su nodo.
Cuando una nota se repite en varias causas del mismo nodo aparece una sola vez, con la lista de causas a las que
aplica; al tocar una causa se abre en la vista del nodo. Filtros por nodo y por texto, y exportación a Excel.
Código: `public/js/notes-view.js`.

## Estructura

```
portal-hazop/
├── server.js              # Servidor Express: API pública, login, API de administración
├── parser/phaworks.js     # Lectura del PDF PHAWorks → nodos y escenarios (JSON)
├── parser/sif.js          # Lectura de SRS y Verificación SIL (PDF) → lista de SIF
├── lib/db.js              # Conexión a PostgreSQL (Supabase) y bitácora
├── lib/storage.js         # PDF en Supabase Storage (bucket privado)
├── lib/hazop-store.js     # Unidades y revisiones HAZOP en tablas (borrador → publicado → historial)
├── lib/hazop-upload.js    # Carga de un PDF HAZOP como borrador (unidad o paquete)
├── lib/sif-store.js       # Documentos SIF de cada unidad (carga, reemplazo, unión)
├── supabase/schema.sql    # Tablas (se ejecuta solo al arrancar; idempotente)
├── scripts/migrar-datos.js# Migración única de data/ (versión anterior) a Supabase
├── scripts/importar-paquetes.js # Carga de HAZOP de paquetes desde la terminal
├── scripts/importar-sif.js# Carga de documentos SIF desde la terminal
├── scripts/reprocesar-sif.js# Vuelve a leer los documentos SIF ya cargados
├── public/
│   ├── index.html         # Consulta operativa (pública)
│   ├── admin.html         # Panel de administración
│   ├── css/styles.css
│   └── js/
│       ├── viewer.js      # Visor HAZOP (compartido por la consulta y la vista previa)
│       ├── sif-view.js    # Pestaña SIF de la unidad
│       ├── notes-view.js  # Pestaña Notas HAZOP
│       ├── app.js         # Lógica de la consulta pública
│       └── admin.js       # Lógica del panel de administración
└── .env                   # Credenciales locales (NO subir a repositorios; ver .env.example)
```

### Dónde se guarda cada cosa (Supabase)

| Dato | Tabla / Storage |
|---|---|
| Administradores (hash bcrypt) | `admin_users` |
| Unidades y paquetes (`parent_id`) | `units` |
| Cada PDF HAZOP cargado (borrador, publicado, historial) | `hazop_revisions` |
| Nodos | `hazop_nodes` |
| Causas, con su desviación, notas y recomendaciones | `hazop_causes` |
| Consecuencias y riesgo (severidad, probabilidad, nivel) | `hazop_consequences` |
| Salvaguardas | `hazop_safeguards` |
| Documentos SIF y SIF extraídas | `sif_documents` |
| Bitácora | `audit_log` |
| Sesiones de administrador | `session` |
| PDF originales | Storage, bucket privado `hazop-pdfs` (`hazop/<unidad>/…`, `sif/<unidad>/…`) |

Todas las tablas tienen RLS activado y ninguna política: la API pública de Supabase no puede leerlas.
El portal entra con `DATABASE_URL` y la clave service_role. Los PDF se entregan a través del servidor,
nunca con enlaces directos al bucket.

## Compatibilidad del lector de PDF

El lector está calibrado para las hojas **HAZOP/SIL WORKSHEETS** exportadas por **PHAWorks (Primatech)**
con columnas: GUIDEWORD, DEVIATION, CAUSES, A1, CONSEQUENCES, CAT, SEVERITY, SAFEGUARDS, A2, LIKELIHOOD,
RISK, REF#/RECOMMENDATIONS, NOTES, en inglés o en español. Toma los bordes de cada columna de las líneas dibujadas
en la tabla; si el PDF no las trae, los estima por la posición de los textos. Si un PDF tiene otro formato (otro software, PDF escaneado), la carga mostrará
advertencias y el borrador no debe publicarse sin revisión.

## Despliegue en la red interna (recomendado)

- Instalar en un servidor de la intranet; ejecutar como servicio (p. ej. `pm2` o NSSM en Windows).
- Publicar detrás de IIS / nginx con **HTTPS** y definir `COOKIE_SECURE=1`.
- Variables: ver la tabla de arriba.
- Respaldos: Supabase hace copias diarias de la base en los planes de pago. En el plan gratuito, exporte periódicamente con `pg_dump` y descargue el bucket.
- La consulta es libre **dentro de la red donde se publique**: no la exponga a Internet sin la
  autorización de Seguridad de la Información, porque contiene información confidencial de proceso.

## Control documental (PSM)

La consulta es una herramienta de apoyo derivada del estudio HAZOP-SIL. No reemplaza al documento
controlado, a los procedimientos operativos ni a la matriz de riesgos corporativa. Cada escenario
indica la página de la hoja HAZOP para su verificación, y cada publicación queda registrada con
usuario, fecha y revisión.
