---
name: batch-delivery
description: "Agrupa en un solo comando el inicio de una entrega (issue, rama, commit inicial, push, pull request y enlace) y su finalización (commit, push, task y estado), con los scripts de las demás skills. La usa el orquestador delivery-workflow; para una operación aislada usa la skill de esa operación."
---

### Herramienta: BATCH_DELIVERY

- **Descripción**: Úsala desde el orquestador cuando la decisión siguiente depende solo del código de salida del paso anterior. Lanza, en orden, los scripts de `manage-issue`, `issue-spec`, `pull-changes`, `manage-branch`, `manage-empty-commit`, `launch-push`, `manage-pr` y `link-pr-to-issue` (inicio), o de `commit-changes`, `launch-push` e `issue-spec` (finalización). No contiene lógica de git ni del forge: cada paso es el script de su skill y se comprueba antes de pasar al siguiente. Las skills sueltas siguen valiendo cuando la persona pide una operación aislada, como guardar un trozo o pedir revisión.
- **Comando de Terminal**: `node "<carpeta de esta skill>/scripts/batch-delivery.mjs" start|finish OPCIONES`, desde la raíz del repositorio git. La carpeta de esta skill es la que contiene este `SKILL.md`: en opencode, Cursor y Codex, `.agents/skills/batch-delivery`; en Claude Code, `${CLAUDE_SKILL_DIR}`. Requiere Node 24+ y las demás skills del paquete instaladas junto a esta.

#### Inicio: `start`

`start --type TIPO --title TITULO --issue-body FICHERO --pr-title TITULO --pr-body FICHERO --branch-desc DESCRIPCION [--base RAMA] [--simple] [--issue N]`

Hace, en este orden: `manage-issue`, `issue-spec can-edit`, `issue-spec top-hash` (solo si `can-edit` dice `yes`), `pull-changes`, `manage-branch` (no en simple mode), el commit `chore: open #N`, `launch-push`, `manage-pr` y `link-pr-to-issue`. Admite GitHub y GitLab y `Mode: team` y `Mode: simple` (`--simple`: `pull-changes --simple`, sin `manage-branch`, `manage-empty-commit --simple` y `manage-pr --simple-mode`).

- Los ficheros del cuerpo (`--issue-body`, `--pr-body`) los escribe antes el orquestador, con las plantillas del tipo y `say-it-straight`. Los títulos, el tipo y la descripción de la rama siguen las reglas de `manage-issue`, `manage-pr` y `manage-branch`; el script no los reescribe.
- Salida normal, en líneas cortas: `Modo`, `Forge`, `Issue`, `IssueURL`, `Editable` (el `can-edit`), `Huella` (vacía si `Editable: no`: la huella sale entonces de `issue-spec revision`), `Rama`, `PR`, `PRURL`, `Completados` y `Ultimo`.

#### Finalización: `finish`

`finish --issue N --message MENSAJE --file FICHERO [--file …] --task TASK-NN [--task …] --expect-top HUELLA [--state Implementada|Fallida] [--revision] [--from commit|push|tick|state]`

Hace, en este orden: `commit-changes` con los ficheros nombrados, `launch-push`, `issue-spec tick` con las tasks y, si se pasa `--state`, `issue-spec state`. El orquestador sigue decidiendo qué ficheros entran, el tipo y el mensaje del commit (con `Refs #N` en el pie), el veredicto y si se piden revisores: esas decisiones llegan como argumentos. Salida: `Issue`, `Commit`, `Rama`, `Tasks`, `Estado`, `Completados` y `Ultimo`.

#### Reglas de Invocación Críticas

- **Un fallo para la secuencia**: el script no ejecuta los pasos siguientes, conserva lo ya creado y sale con el código del script que falló. La salida empieza por `Fallo: <paso>`, sigue con lo completado y termina con `Reanudar: …`. En stderr va el diagnóstico del script que falló, sin el valor del token ni de otros secretos del `.env`.
- **Reanudar `start`**: repite el mismo comando con `--issue N` (el número está en `Reanudar:`). No se crea otra issue. La rama, el commit inicial, el push, la pull request y el enlace son idempotentes: si ya existen, el script los reutiliza y no crea otros. Tras corregir la causa del fallo, no repitas a mano los pasos completados.
- **Reanudar `finish`**: repite el mismo comando con `--from <paso>` (el que dice `Reanudar:`). El commit no se rehace si el fallo fue del push o de las casillas.
- **Código 3 de `issue-spec`** (cambió la parte de arriba), **4** (secreto) y el resto de códigos de las skills mantienen su significado: el orquestador actúa como dice su `SKILL.md` y no vuelve a lanzar la secuencia sin la decisión de la persona.
- **El `--expect-top`** de `finish` es la huella de `Huella:` de `start` o de `issue-spec status`.
