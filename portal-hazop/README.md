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

- [Node.js](https://nodejs.org) 18 o superior (LTS recomendado).
- Visual Studio Code (opcional, para editar).

## Puesta en marcha (en VS Code)

1. Abra la carpeta `portal-hazop` en VS Code (`Archivo → Abrir carpeta`).
2. Abra una terminal (`Ctrl + ñ` o `Terminal → Nueva terminal`) y ejecute:

   ```bash
   npm install
   npm run crear-admin      # crea el usuario administrador (pide usuario, nombre y contraseña)
   npm start
   ```

3. Abra en el navegador:
   - Consulta operativa: <http://localhost:3000>
   - Administración: <http://localhost:3000/admin>

Para desarrollo con recarga automática: `npm run dev` o `F5` (configuración incluida en `.vscode/launch.json`).

## Flujo del administrador

1. **Importar lista de unidades** → pegue las ~50 unidades con el formato `CÓDIGO; Nombre; Área`.
2. En cada unidad, **Cargar PDF** → arrastre el PDF de PHAWorks e indique la revisión.
3. El sistema procesa el PDF y muestra nodos, causas, consecuencias, salvaguardas y advertencias.
4. **Revisar borrador** → se ve exactamente como lo verán los operadores. Verifique al menos un nodo contra el PDF.
5. **Publicar** → queda visible en la consulta. La revisión anterior se registra en el historial.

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
├── lib/sif-store.js       # Documentos SIF de cada unidad (carga, reemplazo, unión)
├── scripts/crear-admin.js # Alta / cambio de contraseña de administradores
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
└── data/                  # Se crea al iniciar (NO subir a repositorios)
    ├── catalog.json       # Catálogo de unidades y estado de publicación
    ├── users.json         # Administradores (contraseñas con hash bcrypt)
    ├── units/*.json       # HAZOP procesado de cada unidad (borrador / publicado)
    ├── pdf/*.pdf          # PDF originales cargados (solo el de la revisión publicada se puede descargar)
    ├── sif/<unidad>/      # Documentos SIF (PDF visibles en la consulta) e index.json con las SIF extraídas
    └── audit.log          # Registro de cambios
```

## Compatibilidad del lector de PDF

El lector está calibrado para las hojas **HAZOP/SIL WORKSHEETS** exportadas por **PHAWorks (Primatech)**
con columnas: GUIDEWORD, DEVIATION, CAUSES, A1, CONSEQUENCES, CAT, SEVERITY, SAFEGUARDS, A2, LIKELIHOOD,
RISK, REF#/RECOMMENDATIONS, NOTES. Detecta la posición de las columnas en cada página, por lo que tolera
desplazamientos. Si un PDF tiene otro formato (otro software, PDF escaneado), la carga mostrará
advertencias y el borrador no debe publicarse sin revisión.

## Despliegue en la red interna (recomendado)

- Instalar en un servidor de la intranet; ejecutar como servicio (p. ej. `pm2` o NSSM en Windows).
- Publicar detrás de IIS / nginx con **HTTPS** y definir `COOKIE_SECURE=1`.
- Variables opcionales: `PORT` (3000), `DATA_DIR` (carpeta de datos), `SESSION_SECRET`.
- Respaldar periódicamente la carpeta `data/`.
- La consulta es libre **dentro de la red donde se publique**: no la exponga a Internet sin la
  autorización de Seguridad de la Información, porque contiene información confidencial de proceso.

## Control documental (PSM)

La consulta es una herramienta de apoyo derivada del estudio HAZOP-SIL. No reemplaza al documento
controlado, a los procedimientos operativos ni a la matriz de riesgos corporativa. Cada escenario
indica la página de la hoja HAZOP para su verificación, y cada publicación queda registrada con
usuario, fecha y revisión.
