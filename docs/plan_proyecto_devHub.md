# PROJECT MANAGEMENT MCP
## Documento de arquitectura, alcance y plan de desarrollo (v2.0)

**Gestión centralizada de proyectos y tareas mediante Model Context Protocol**

| Campo | Detalle |
| :--- | :--- |
| **Versión** | 2.0 (Revisión técnica con optimizaciones MCP y estrategia Docker) |
| **Fecha** | 25 de noviembre de 2026 |
| **Stack principal** | TypeScript (Node.js) · Drizzle ORM · Zod · PostgreSQL (Docker) |
| **Transporte inicial** | STDIO (ejecución local en el host conectada a PostgreSQL en Docker) |
| **Evolución futura** | Integración Git (Fase 5) · Acceso remoto con Streamable HTTP en Docker Compose (Fase 6) |

---

## Índice

1. Visión y objetivos
2. Alcance y principios de diseño
3. Estrategia de tecnologías, base de datos y Docker
4. Modelo de dominio y relaciones (enfoque incremental)
5. Diseño de datos propuesto
6. Arquitectura del software
7. Diseño del servidor MCP optimizado para LLMs
8. Historial, trazabilidad, seguridad y fiabilidad
9. Plan de desarrollo por fases
10. Estructura de carpetas propuesta
11. Pruebas y criterios de aceptación
12. Riesgos, decisiones cerradas y decisiones pendientes
13. Definición del MVP
- Anexo A — Resumen de decisiones técnicas

---

## 1. Visión y objetivos

El proyecto consiste en desarrollar un servidor **MCP (Model Context Protocol)** que actúe como gestor centralizado de proyectos, tareas, contexto técnico y seguimiento de trabajo. La base de datos será la fuente única de verdad (*Single Source of Truth*): distintos asistentes y modelos de IA (Claude, ChatGPT, Cursor, VS Code, etc.) podrán consultar, actualizar y pasarse el relevo sobre la misma información a través de una interfaz MCP común.

La primera versión se ejecutará en local en el ordenador del usuario, priorizando rapidez de puesta en marcha, bajo consumo de tokens y estabilidad diaria antes de añadir integración con Git o despliegue remoto.

### Objetivos principales
- **Centralizar** proyectos y tareas en una única base de datos relacional fiable.
- **Permitir a múltiples IA** consultar, crear, actualizar y archivar elementos sin acoplarse a un único proveedor.
- **Facilitar el cambio entre modelos (*hand-off*)** mediante notas de relevo estructuradas y resúmenes compactos.
- **Mantener trazabilidad fiable** identificando de forma determinista qué cliente MCP ejecutó cada cambio.
- **Ahorrar contexto/tokens** evitando saturar el *system prompt* con demasiadas herramientas o respuestas JSON verbosas.
- **Desacoplar** la lógica de negocio del protocolo MCP y de la infraestructura para escalar limpiamente hacia remoto y una eventual interfaz web.

---

## 2. Alcance y principios de diseño

### Incluido en el MVP (en dos incrementos rápidos)
- **MVP 1A (Núcleo mínimo usable):** Proyectos, Tareas (con claves cortas legibles), Comentarios, Notas de relevo (*hand-off*), Historial de auditoría, búsqueda *Full-Text*, borrado lógico y restauración.
- **MVP 1B (Expansión guiada por uso):** Temas, Features, Fixes, Etiquetas, Subtareas y Dependencias entre tareas.
- **Interfaz MCP optimizada:** Núcleo reducido y consolidado de Tools (~10-12 herramientas en lugar de >25), salidas en Markdown compacto, y posterior incorporación de Resources y Prompts.
- **Infraestructura local limpia:** PostgreSQL en Docker + servidor MCP ejecutado en el host vía STDIO.
- **Fiabilidad:** Validación con Zod, control de concurrencia optimista (`version`), logging seguro a `stderr` y copias de seguridad automatizadas.

### Fuera del alcance inicial
- Integración con Git local, GitHub o GitLab (ramas, commits, Pull Requests).
- Servidor remoto expuesto a Internet o red local externa.
- Autenticación multiusuario, roles avanzados y permisos granulares.
- Interfaz web propia, notificaciones y analítica avanzada.

> **Principio fundamental:** Ningún cliente IA accede directamente a la base de datos ni ejecuta SQL arbitrario. Toda operación pasa obligatoriamente por el servidor MCP, la validación de esquemas y la capa de servicios de aplicación.

---

## 3. Estrategia de tecnologías, base de datos y Docker

### 3.1 Stack tecnológico acordado

| Componente | Tecnología elegida | Justificación |
| :--- | :--- | :--- |
| **Lenguaje** | TypeScript (estricto) | Tipado estático en compilación, refactorización segura al escalar, ecosistema MCP de primer nivel y reutilización directa de tipos si en el futuro se crea una web. |
| **Runtime** | Node.js 22 LTS | Estabilidad probada, arranque rápido de código compilado y excelente manejo asíncrono para la futura fase remota. |
| **SDK MCP** | `@modelcontextprotocol/sdk` | SDK oficial con soporte completo para STDIO, Streamable HTTP, Tools, Resources y Prompts. |
| **Validación** | Zod | Integración nativa con el SDK MCP para generar automáticamente los esquemas JSON de las Tools. |
| **Base de datos** | **PostgreSQL 17** | Sustituye a MariaDB desde el día 1 para evitar migraciones futuras. Ofrece `ENUM` y `JSONB` robustos, búsqueda *Full-Text* nativa de alta calidad y soporte directo para `pgvector` si se añade búsqueda semántica. |
| **ORM / Acceso a datos** | **Drizzle ORM** | Arranque casi instantáneo (crítico en STDIO), sin binarios pesados en segundo plano, migraciones limpias y SQL transparente para consultas con filtros y dependencias. |
| **Logging** | Pino (hacia `stderr` / archivo) | Evita corromper el canal `stdout` reservado exclusivamente para los mensajes JSON-RPC de STDIO. |
| **Pruebas** | Vitest | Rápido, nativo para TypeScript y cómodo para tests unitarios, de integración y de contrato MCP. |
| **Inspección MCP** | MCP Inspector (`@modelcontextprotocol/inspector`) | Depuración interactiva de Tools, Resources y Prompts antes de conectar clientes reales. |

### 3.2 Estrategia concreta de Docker: ¿Todo junto o contenedores separados?

Regla fundamental de arquitectura: **nunca se deben meter la base de datos y la aplicación dentro del mismo contenedor**. Siempre se gestionan como servicios independientes (orquestados con `docker-compose.yml`).

Además, la forma óptima de usar Docker cambia según el tipo de transporte MCP:

#### A) En la Fase Local (MVP con transporte STDIO) — **Arquitectura híbrida recomendada**
- **Base de datos (PostgreSQL): SÍ en Docker.**
  - Se levanta una vez con `docker compose up -d db` y queda corriendo en segundo plano.
  - Expone el puerto únicamente a `127.0.0.1:5432` (inaccesible desde la red externa).
  - Usa un volumen persistente nombrado (`pgdata`) y facilita copias de seguridad reproducibles sin instalar servicios directamente en tu sistema operativo.
  - Si en el futuro quieres búsqueda semántica, basta con usar la imagen `pgvector/pgvector:pg17`.
- **Servidor MCP: SÍ en local con Node.js (fuera de Docker).**
  - **¿Por qué no meter el MCP en Docker durante STDIO?** En modo STDIO, cada cliente (Claude Desktop, Cursor, VS Code, etc.) lanza su propio subproceso al abrirse y habla con él por entrada/salida estándar. Si envolvieses el MCP en `docker run -i --rm ...`, cada cliente tendría latencia al levantar contenedores, deberías reconstruir la imagen tras cada cambio de código durante el desarrollo y podrían quedar contenedores huérfanos si un cliente se cierra de golpe.
  - Ejecutando `node dist/index.js` localmente contra `127.0.0.1:5432`, el arranque tarda milisegundos, el desarrollo es ágil y todos los clientes se conectan a la misma base de datos PostgreSQL en Docker.

```text
[Claude Desktop] ──(STDIO)──▶ [node dist/index.js] ──┐
[Cursor / IDE]   ──(STDIO)──▶ [node dist/index.js] ──┼──▶ 127.0.0.1:5432 ──▶ [Contenedor Docker: PostgreSQL]
[Otro Cliente]   ──(STDIO)──▶ [node dist/index.js] ──┘                          └── Volumen: pgdata
```

#### B) En la Fase Remota o Uso Centralizado HTTP (Fase 6 con Streamable HTTP) — **Docker Compose multi-contenedor**
- Cuando pases a transporte **Streamable HTTP** (ya sea en un servidor VPS/homelab o como servicio único local compartido), se despliegan **dos contenedores separados** en el mismo `docker-compose.yml`:
  1. `db`: PostgreSQL en una red interna privada de Docker (sin exponer puerto al exterior).
  2. `mcp-server`: Contenedor Node.js con el servidor MCP en modo Streamable HTTP, detrás de un proxy inverso con HTTPS (Caddy, Traefik o Nginx) y autenticación por token/OAuth.

```text
[Clientes IA Remotos] ──(HTTPS + Auth)──▶ [Reverse Proxy] ──▶ [Contenedor: mcp-server] ──(red interna)──▶ [Contenedor: PostgreSQL]
```

> **Resumen práctico:** Empieza hoy con **solo PostgreSQL en Docker** y el **MCP corriendo nativo en Node.js**; guarda el `Dockerfile` del servidor MCP para cuando actives el transporte HTTP en la Fase 6 (o si en local decides pasarte a un único servidor HTTP compartido).

### 3.3 Configuración local de PostgreSQL
- Usuario y base de datos dedicados para la aplicación (no usar el superusuario `postgres` en tiempo de ejecución).
- Credenciales gestionadas mediante archivo `.env` excluido del repositorio (`.gitignore`) y documentado en `.env.example`.
- Política de reinicio `restart: unless-stopped` en `docker-compose.yml` para que la base de datos esté siempre disponible tras reiniciar el ordenador.

---

## 4. Modelo de dominio y relaciones (enfoque incremental)

Para evitar construir una herramienta excesivamente compleja antes de validarla en el día a día, el dominio se divide en dos bloques compatibles entre sí.

### Bloque 1A — Núcleo MVP (disponible desde la primera semana)
```text
Proyecto 1 ─── N Tarea
Proyecto 1 ─── N NotaRelevo (Handoff / Contexto de sesión)
Tarea    1 ─── N Comentario
Tarea    1 ─── N Historial
```

### Bloque 1B — Expansión de gestión (tras validar el flujo diario)
```text
Proyecto 1 ─── N Tema
Tema     1 ─── N Feature
Tema     1 ─── N Fix
Feature  1 ─── N Tarea (opcional: una tarea puede existir sin Feature/Fix)
Fix      1 ─── N Tarea (opcional)
Tarea    1 ─── N Subtarea (autorrelación parent_task_id)
Tarea    N ─── M Tarea (dependencias / bloqueos sin ciclos)
Tarea    N ─── M Etiqueta
```

### Bloque 2 — Futuro Git (Fase 5)
```text
Proyecto    1 ─── N Repositorio
Repositorio 1 ─── N RamaGit
RamaGit     N ─── M Feature / Tarea
```

### 4.1 Convenciones de diseño y llaves legibles
- **Doble identificador (UUID + `short_key`):**
  - Todas las entidades usan **UUID v7** (o UUID v4) como clave primaria interna estable.
  - Los **Proyectos** tienen un prefijo corto único (`key_prefix`, por ejemplo `MCP`, `WEB`, `APP`).
  - Las **Tareas** (y posteriormente Features/Fixes) generan automáticamente una **clave corta legible** secuencial por proyecto (`short_key`, por ejemplo `MCP-1`, `MCP-14`).
  - **Motivo:** Los LLMs consumen muchos tokens con UUIDs y tienden a alucinar caracteres al copiarlos. Todas las Tools aceptarán indistintamente `short_key` o `UUID`.
- **Nombres consistentes:** `snake_case` en base de datos y nombres en inglés en código y esquema.
- **Fechas:** Siempre almacenadas en `TIMESTAMPTZ` (UTC) en PostgreSQL.
- **Integridad:** Restricciones de claves foráneas, índices en claves de búsqueda y validación en la capa de aplicación para impedir ciclos en subtareas y dependencias.

---

## 5. Diseño de datos propuesto

### 5.1 Estados y catálogos iniciales

| Campo | Valores recomendados | Notas |
| :--- | :--- | :--- |
| **Estado de proyecto** | `ACTIVE`, `PAUSED`, `ARCHIVED` | Permite ocultar proyectos inactivos en las consultas por defecto. |
| **Estado de tarea** | `BACKLOG`, `TODO`, `IN_PROGRESS`, `BLOCKED`, `IN_REVIEW`, `DONE`, `CANCELLED` | Al pasar a `DONE`, se rellena automáticamente `completed_at`. |
| **Prioridad** | `LOW`, `MEDIUM`, `HIGH`, `URGENT` | Usada para ordenar `get_next_tasks`. |
| **Severidad de Fix (1B)** | `MINOR`, `MODERATE`, `MAJOR`, `CRITICAL` | Específica para incidencias técnicas. |
| **Tipo de actor** | `USER`, `AI_AGENT`, `SYSTEM` | Para trazabilidad en el historial. |

### 5.2 Entidad principal: `tasks`
Campos clave:
- `id` (UUID PK), `project_id` (UUID FK), `short_key` (VARCHAR único, ej. `MCP-12`).
- `title` (VARCHAR), `description` (TEXT), `status`, `priority`.
- `handoff_note` (TEXT, nullable): nota viva para que una IA deje contexto inmediato a la siguiente IA (*qué se hizo, qué falta, qué archivo o decisión quedó pendiente*).
- `assigned_to` (VARCHAR, nullable): humano o agente asignado.
- `source` (VARCHAR): origen de creación (ej. `claude-desktop`, `cursor`, `manual`).
- `estimated_hours` (NUMERIC, nullable).
- `parent_task_id` (UUID FK nullable — Fase 1B), `feature_id` / `fix_id` (UUID FK nullable — Fase 1B).
- `due_date` (TIMESTAMPTZ, nullable), `completed_at` (TIMESTAMPTZ, nullable).
- `version` (INTEGER, default 1): control de concurrencia optimista.
- `search_vector` (`TSVECTOR` generado en PostgreSQL sobre título y descripción para búsqueda *Full-Text* rápida).
- `created_at`, `updated_at`, `deleted_at` (TIMESTAMPTZ).

### 5.3 Borrado lógico y restauración
- Ninguna operación MCP estándar realiza un `DELETE` físico.
- Al eliminar una tarea o proyecto se establece `deleted_at = NOW()`.
- Todas las consultas habituales filtran `WHERE deleted_at IS NULL`.
- **Regla de borrado de proyecto:** Al borrar lógicamente un proyecto, se marca el proyecto como eliminado y sus tareas quedan inaccesibles en listados normales (sin alterar su `deleted_at` individual, o marcando una marca de cascada controlada) para que restaurar el proyecto devuelva su estado exacto sin resucitar tareas que ya estaban borradas previamente.

### 5.4 Historial de cambios (`audit_logs` / `task_history`)
Cada operación de escritura guarda un registro **dentro de la misma transacción SQL**:

| Campo | Ejemplo | Descripción |
| :--- | :--- | :--- |
| `created_at` | `2026-11-25T10:30:00Z` | Marca temporal en UTC. |
| `entity_type` / `entity_id` | `TASK` / `MCP-12` | Elemento afectado. |
| `actor_type` | `AI_AGENT` | `USER`, `AI_AGENT` o `SYSTEM`. |
| `client_source` | `claude-desktop` | Valor determinista inyectado por variable de entorno `MCP_CLIENT_NAME`. |
| `model_name` | `claude-sonnet-4` o `unknown` | Metadato opcional reportado por el cliente o argumento. |
| `action` | `UPDATED_STATUS` | Acción normalizada (`CREATED`, `UPDATED`, `DELETED`, `RESTORED`, `COMMENTED`, `HANDOFF`). |
| `summary` | `Pasó de IN_PROGRESS a BLOCKED` | Resumen legible humano. |
| `diff_json` | `{"status": ["IN_PROGRESS", "BLOCKED"]}` | Campo `JSONB` con los valores anterior y nuevo. |

---

## 6. Arquitectura del software

```text
Clientes MCP locales (Claude Desktop / Cursor / VS Code / otros)
        │ (cada cliente pasa MCP_CLIENT_NAME por env)
        ▼
  Transporte STDIO (stdout exclusivo para JSON-RPC · logs a stderr/archivo)
        │
        ▼
┌───────────────────────────────────────────┐
│               Capa MCP                    │
│  Tools consolidadas · Resources · Prompts │
│  Validación Zod · Formateo compacto LLM   │
└─────────────────────┬─────────────────────┘
                      │
                      ▼
┌───────────────────────────────────────────┐
│           Capa de Aplicación              │
│  Servicios · Casos de uso · Transacciones │
│  Control de versión · Auditoría · Reglas  │
└─────────────────────┬─────────────────────┘
                      │
                      ▼
┌───────────────────────────────────────────┐
│          Capa de Persistencia             │
│  Repositorios Drizzle ORM · Queries FTS   │
└─────────────────────┬─────────────────────┘
                      │ (127.0.0.1:5432)
                      ▼
       [Docker Container: PostgreSQL 17]
```

### Responsabilidades por capa
- **`domain/`:** Entidades, tipos, enums, errores de dominio (`NotFoundError`, `VersionConflictError`, `ValidationError`, `CycleDependencyError`) sin dependencias externas.
- **`application/`:** Casos de uso, generación de `short_key`, transacciones atómicas negocio + auditoría, detección de ciclos y reglas de borrado/restauración.
- **`infrastructure/`:** Configuración de Drizzle, conexión PostgreSQL, repositorios, búsqueda *Full-Text* y logger Pino configurado estrictamente hacia `stderr`/archivo.
- **`mcp/`:** Registro de Tools, Resources y Prompts, mapeo de errores de dominio a respuestas MCP claras y formateador de salida optimizado para LLMs.

---

## 7. Diseño del servidor MCP optimizado para LLMs

### 7.1 Principio de consolidación de Tools (ahorro de contexto)
Un error frecuente es exponer más de 25-30 herramientas CRUD granulares, lo que infla el *system prompt* con miles de tokens y empeora la precisión al elegir herramienta. El MVP se concentra en un núcleo compacto de **11 Tools de alto valor**:

| Categoría | Tool | Propósito |
| :--- | :--- | :--- |
| **Proyectos** | `list_projects` | Lista proyectos activos (con filtros opcionales y conteo de tareas por estado). |
| **Proyectos** | `manage_project` | Crea, actualiza, archiva o restaura un proyecto según `action`. |
| **Contexto IA** | `get_project_context` | Devuelve un briefing completo y compacto del proyecto: estado general, última nota de relevo, tareas bloqueadas y próximos pasos. |
| **Tareas (Lectura)** | `list_tasks` | Lista y filtra tareas por proyecto, estado, prioridad, etiqueta o asignación (con paginación y límite máximo). |
| **Tareas (Lectura)** | `get_task` | Obtiene el detalle completo de una tarea (por `short_key` o `UUID`), sus comentarios, subtareas, dependencias e historial reciente. |
| **Tareas (Lectura)** | `search_tasks` | Búsqueda *Full-Text* (PostgreSQL) en títulos, descripciones y comentarios. |
| **Tareas (Escritura)** | `create_task` | Crea una tarea (asignando `short_key` automáticamente y permitiendo vincular etiquetas/padre). |
| **Tareas (Escritura)** | `update_task` | Actualiza campos, estado, prioridad, etiquetas o nota de relevo. Requiere `expected_version` para evitar pisar cambios de otra IA. |
| **Tareas (Escritura)** | `delete_or_restore_task` | Borrado lógico (`delete`) con confirmación explícita o restauración (`restore`). |
| **Colaboración / Relevo** | `add_comment` | Añade un comentario técnico a una tarea (con soporte opcional para actualizar `handoff_note`). |
| **Planificación IA** | `get_next_tasks` | Devuelve las tareas accionables prioritarias (excluyendo las bloqueadas por dependencias incompletas) y los cambios recientes. |

*En la Fase 1B se añadirán de forma controlada `manage_work_item` (para Temas, Features y Fixes) y `manage_task_dependency`.*

### 7.2 Respuestas optimizadas para lectura de IA
- En lugar de devolver JSONs largos llenos de campos `null`, timestamps redundantes y objetos anidados repetitivos, las Tools de lectura devolverán **Markdown estructurado compacto** (o JSON mínimo sin campos vacíos).
- Ejemplo de salida en `list_tasks`:
  ```text
  Proyecto: Project Management MCP (MCP) — Mostrando 2 de 14 tareas
  - [MCP-12] (IN_PROGRESS | HIGH | v3) Configurar esquema Drizzle y migraciones — Relevo: "Falta índice FTS en tasks"
  - [MCP-13] (TODO | MEDIUM | v1) Implementar logger Pino hacia stderr
  ```
- Esto reduce entre un **40 % y un 60 %** el consumo de tokens y mejora el razonamiento del modelo.

### 7.3 Resources y Prompts (Fase 3)
- **Resources (solo lectura con URI estable):**
  - `project://{project_key}/overview`: resumen ejecutivo del proyecto.
  - `project://{project_key}/handoff`: estado actual de relevo entre sesiones/modelos.
  - `task://{short_key}`: ficha completa de una tarea.
- **Prompts reutilizables:**
  - `revisar_proyecto`: audita tareas bloqueadas, vencidas o sin progreso.
  - `preparar_relevo`: guía a la IA saliente para redactar una `handoff_note` clara antes de cerrar sesión.
  - `planificar_feature`: descompone una funcionalidad en tareas estimadas con dependencias.

---

## 8. Historial, trazabilidad, seguridad y fiabilidad

### 8.1 Identificación determinista del cliente IA
El protocolo MCP no siempre informa de forma fiable qué modelo está llamando a una herramienta. Para resolverlo sin depender de que la IA diga la verdad:
- En el archivo de configuración de cada cliente local se inyecta una variable de entorno fija:
  - En Claude Desktop: `MCP_CLIENT_NAME=claude-desktop`
  - En Cursor: `MCP_CLIENT_NAME=cursor`
  - En VS Code: `MCP_CLIENT_NAME=vscode`
- El servidor registra siempre ese valor en `client_source`. Si el cliente además aporta el nombre del modelo, se guarda en `model_name` (o `unknown` si no se declara).

### 8.2 Seguridad y buenas prácticas locales
- **Cero `console.log` en producción:** Todo log se escribe exclusivamente en `stderr` o en `logs/mcp.log` con rotación para no romper STDIO.
- **Secretos fuera de Git:** Credenciales de PostgreSQL únicamente en `.env`.
- **Puerto aislado:** PostgreSQL ligado a `127.0.0.1:5432` en `docker-compose.yml`.
- **Validación estricta:** Límites de longitud, paginación máxima (ej. `limit <= 50`), prohibición de SQL libre y sin acceso a rutas arbitrarias del sistema de archivos.

### 8.3 Concurrencia optimista
Si dos IA leen la tarea `MCP-12` estando en `version: 3` y la primera la actualiza a `version: 4`, la segunda recibirá un error estructurado `VERSION_CONFLICT` indicando los cambios recientes para que vuelva a consultar `get_task` antes de aplicar su modificación.

### 8.4 Copias de seguridad sobre Docker
Se incluirá un script sencillo (`scripts/backup.sh` y `scripts/restore.sh`) que ejecute `pg_dump` directamente contra el contenedor de PostgreSQL y guarde copias comprimidas con fecha en una carpeta local sincronizable (o disco externo). Antes de dar por cerrada la Fase 4 se probará una restauración completa desde cero.

---

## 9. Plan de desarrollo por fases

### Fase 0 — Preparación del entorno (1-2 días)
- Inicializar repositorio Git, TypeScript estricto, ESLint/Prettier y Vitest.
- Crear `docker-compose.yml` con servicio `db` (PostgreSQL 17, puerto `127.0.0.1:5432`, volumen `pgdata`).
- Configurar Drizzle ORM, variables de entorno y logger Pino hacia `stderr`.
- **Entregable:** Proyecto compilando, PostgreSQL corriendo en Docker y conexión verificada.

### Fase 1A — Núcleo mínimo usable (3-4 días)
- Crear esquema y migraciones para `projects`, `tasks` (con `short_key`, `version`, `handoff_note`, `deleted_at`, índice *Full-Text*), `comments` y `audit_logs`.
- Implementar repositorios, servicios de aplicación, transacciones negocio + auditoría y datos *seed* de prueba.
- **Entregable:** Toda la lógica del núcleo funcionando y verificada con tests de integración contra PostgreSQL.

### Fase 2 — Primer servidor MCP local (3-4 días)
- Configurar servidor MCP en Node.js con transporte STDIO.
- Exponer las primeras 8-11 Tools consolidadas con validación Zod y formateo compacto en Markdown.
- Configurar `MCP_CLIENT_NAME` y probar con **MCP Inspector** y al menos dos clientes locales reales (por ejemplo, Claude Desktop y Cursor/VS Code).
- **Entregable:** Flujo real diario funcionando entre al menos dos IA distintas compartiendo la misma base de datos.

### Fase 1B / Fase 3 — Expansión guiada por uso + Contexto avanzado (1 semana)
- Tras varios días de uso real, añadir solo las entidades que aporten valor probado: `topics`, `features`, `fixes`, `tags`, subtareas y dependencias con validación anti-ciclos.
- Añadir `Resources` y `Prompts` (incluyendo el prompt `preparar_relevo`).
- Afinar búsqueda *Full-Text* y filtros.
- **Entregable:** MVP completo optimizado para trabajo diario multi-IA.

### Fase 4 — Endurecimiento local (3-4 días)
- Completar suite de pruebas (concurrencia `VERSION_CONFLICT`, borrado/restauración, integridad de historial).
- Crear y validar scripts de backup y restore (`pg_dump` / `psql` sobre Docker).
- Documentar en `README.md` la guía exacta para conectar nuevos clientes MCP con su `MCP_CLIENT_NAME`.
- **Entregable:** Herramienta estable, respaldada y lista para uso diario sin fricción.

### Fase 5 — Integración Git (futura)
- Añadir `repositories` y `git_branches` vinculadas a proyectos/tareas.
- Comenzar en modo solo lectura (ramas, últimos commits, estado de PRs en GitHub/GitLab).
- Evitar automatismos que cambien estados de tareas sin reglas explícitas o confirmación.

### Fase 6 — Despliegue remoto en Docker Compose (última)
- Crear `Dockerfile` multi-stage para el servidor MCP.
- Añadir transporte **Streamable HTTP** junto a STDIO (misma capa de aplicación).
- Configurar `docker-compose.prod.yml` con contenedores separados (`db` + `mcp-server` + reverse proxy TLS).
- Añadir autenticación (API Keys por agente o OAuth) y valorar interfaz web ligera compartiendo tipos TypeScript.

---

## 10. Estructura de carpetas propuesta

```text
project-management-mcp/
├── src/
│   ├── domain/
│   │   ├── entities/          # Project, Task, Comment, AuditLog...
│   │   ├── enums/             # TaskStatus, Priority, ActorType...
│   │   └── errors/            # DomainError, VersionConflictError...
│   ├── application/
│   │   ├── services/          # Casos de uso y transacciones
│   │   └── dto/               # Contratos de entrada/salida
│   ├── infrastructure/
│   │   ├── database/          # Conexión PostgreSQL + Drizzle schema
│   │   ├── repositories/      # Implementación Drizzle + FTS
│   │   └── logging/           # Logger Pino -> stderr / archivo
│   ├── mcp/
│   │   ├── tools/             # Tools consolidadas + esquemas Zod
│   │   ├── resources/         # URIs project:// y task://
│   │   ├── prompts/           # Plantillas reutilizables
│   │   ├── formatters/        # Salidas Markdown compactas para LLMs
│   │   └── server.ts          # Inicialización del servidor MCP
│   └── index.ts               # Punto de entrada STDIO (y futuro HTTP)
├── drizzle/                   # Migraciones SQL generadas
├── tests/
│   ├── unit/
│   ├── integration/
│   └── mcp/
├── scripts/
│   ├── backup.sh
│   ├── restore.sh
│   └── seed.ts
├── docker-compose.yml         # PostgreSQL 17 local (+ futuro mcp-server)
├── Dockerfile                 # Para despliegue remoto (Fase 6)
├── .env.example
├── drizzle.config.ts
├── package.json
├── tsconfig.json
└── README.md
```

---

## 11. Pruebas y criterios de aceptación

| Área | Qué debe validarse |
| :--- | :--- |
| **Persistencia e índices** | Migraciones limpias desde cero en contenedor PostgreSQL nuevo; generación correcta y única de `short_key`. |
| **Borrado lógico y restauración** | Los registros borrados no aparecen en búsquedas ni listados; restaurar un proyecto recupera su estado previo sin resucitar tareas borradas antes. |
| **Concurrencia optimista** | Dos actualizaciones simultáneas sobre la misma versión provocan `VERSION_CONFLICT` en la segunda sin sobrescribir datos. |
| **Auditoría transaccional** | Ninguna modificación queda guardada sin su registro en `audit_logs`; si falla la auditoría, se revierte toda la transacción. |
| **Integridad relacional (1B)** | Se impiden ciclos en dependencias (`A -> B -> A`) y en jerarquía de subtareas. |
| **Contrato MCP y STDIO** | Cero escritura accidental a `stdout`; todas las Tools validan entradas con Zod y devuelven mensajes de error claros y accionables. |
| **Trazabilidad entre IA** | Dos clientes configurados con distinto `MCP_CLIENT_NAME` dejan registros diferenciados y pueden leer mutuamente sus notas `handoff_note`. |
| **Recuperación ante desastres** | Backup generado con `scripts/backup.sh` restaurado con éxito en un volumen Docker limpio. |

---

## 12. Riesgos, decisiones cerradas y decisiones pendientes

| Tema | Estado | Decisión / Mitigación |
| :--- | :--- | :--- |
| **Lenguaje** | Cerrada | TypeScript por escalabilidad arquitectónica, tipado estricto y evolución web/remota. |
| **Base de datos** | Cerrada | PostgreSQL 17 en Docker desde el inicio (evita migración desde MariaDB y da FTS + futuro `pgvector`). |
| **ORM** | Cerrada | Drizzle ORM por arranque instantáneo en STDIO y control total sobre SQL. |
| **Arquitectura Docker** | Cerrada | Solo PostgreSQL en Docker para local/STDIO; dos contenedores separados (`db` + `mcp-server`) para remoto/HTTP. |
| **Saturación de contexto** | Mitigada | Núcleo reducido de ~11 Tools consolidadas + respuestas en Markdown compacto + `short_key`. |
| **Identidad de la IA** | Mitigada | Inyección determinista de `MCP_CLIENT_NAME` en la configuración de cada cliente local. |
| **Búsqueda semántica** | Pendiente (futuro) | Empezar con *Full-Text Search* de PostgreSQL; evaluar `pgvector` solo si el volumen de tareas supera el millar y la búsqueda léxica se queda corta. |
| **Integración Git** | Pospuesta (Fase 5) | Se incorporará solo cuando el núcleo local lleve semanas funcionando con estabilidad. |

---

## 13. Definición del MVP

El MVP se considerará completado cuando se cumplan todos los siguientes criterios:
1. PostgreSQL corre en Docker localmente con volumen persistente y credenciales dedicadas.
2. El servidor MCP arranca en local vía STDIO sin emitir logs por `stdout`.
3. Al menos dos clientes IA distintos (con su propio `MCP_CLIENT_NAME`) pueden crear, consultar, buscar, actualizar, comentar y pasarse el relevo sobre proyectos y tareas usando `short_key`.
4. Las actualizaciones verifican `version` y registran historial en la misma transacción.
5. El borrado es lógico y existe restauración comprobada.
6. La búsqueda *Full-Text* devuelve resultados relevantes sobre títulos, descripciones y comentarios.
7. Existen tests automatizados verdes, documentación de conexión para nuevos clientes y un procedimiento probado de backup/restauración.

---

## Anexo A — Resumen de decisiones técnicas

| Decisión | Elección final v2.0 |
| :--- | :--- |
| **Lenguaje** | TypeScript (modo estricto) |
| **Runtime** | Node.js 22 LTS |
| **Base de datos** | PostgreSQL 17 (en contenedor Docker) |
| **ORM** | Drizzle ORM |
| **Validación** | Zod |
| **Logging** | Pino (exclusivamente hacia `stderr` / archivo) |
| **Identificadores** | UUID interno + `short_key` legible por proyecto (`MCP-12`) |
| **Transporte inicial** | STDIO (MCP en el host conectado a PostgreSQL en Docker) |
| **Transporte futuro** | Streamable HTTP (Docker Compose con contenedores separados `db` y `mcp-server`) |
| **Borrado** | Lógico (`deleted_at`) con restauración |
| **Concurrencia** | Versionado optimista (`version`) |
| **Auditoría** | Transaccional con `MCP_CLIENT_NAME` determinista + notas `handoff_note` |
| **Git / Remoto** | Pospuestos deliberadamente a Fases 5 y 6 |

## 13. Estructura OpenCode
project-management-mcp/
├── docs/
│   └── Plan_Proyecto_Project_Management_MCP_v2.md   # El documento v2.0 que generamos
├── .opencode/
│   └── agents/
│       ├── architect.md       # Planifica y te explica cada paso (no edita código)
│       ├── db-specialist.md   # Docker, PostgreSQL y Drizzle
│       ├── mcp-dev.md         # TypeScript, Zod y servidor MCP (STDIO)
│       └── reviewer.md        # Revisa fallos, tipos y reglas MCP
├── AGENTS.md                  # Reglas globales del proyecto
└── opencode.json              # Configuración y carga automática del documento
