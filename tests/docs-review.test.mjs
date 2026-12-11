import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../.apm/skills/docs-review/scripts/docs-review.mjs";

function project({ git = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "docs-review-"));
  if (git) execFileSync("git", ["init", "-q"], { cwd: root });
  return root;
}
const put = (root, file, text = "") => {
  mkdirSync(join(root, file, ".."), { recursive: true });
  writeFileSync(join(root, file), text);
};
const detect = (root) => JSON.parse(run(["detect", "--root", root]));

const README_OK = `# Demo

App de ejemplo en una frase.

## Requisitos

Node 24.

## Arranque

### 1. Entorno de desarrollo

\`\`\`bash
npm ci
\`\`\`

### 2. Servicios locales

No aplica.

### 3. Variables de entorno

Sin variables obligatorias.

### 4. Configuración del proyecto

Sin pasos extra. Uso diario en docs/USAGE.md.

## Cuando algo falla

| Código | Qué hacer |
| --- | --- |
| — | Revisa los logs. |

## Documentación

- [AGENTS.md](AGENTS.md): reglas para agentes.

## Desarrollo con agentes

Ver AGENTS.md.
`;

const CONTRIBUTING_OK = `# Cómo contribuir a demo

## Contexto

Proyecto demo. Lee [README.md](../README.md).

## Reglas que no se rompen

Trabaja desde una issue.

## Qué cambios se aceptan

Correcciones y mejoras acotadas.

## Flujo de trabajo

1. Issue.
2. Rama.
3. Pull request.

## Comprobaciones antes de pedir revisión

\`npm test\`

## Licencia

Ver [LICENSE](../LICENSE).
`;

test("detect en un proyecto vacío marca ausentes y agents con hint", () => {
  const root = project({ git: true });
  const r = detect(root);
  assert.equal(r.files.readme.state, "ausente");
  assert.equal(r.files.license.state, "ausente");
  assert.equal(r.files.agents.state, "ausente");
  assert.equal(r.files.agents.delegated, "setup-constitution");
});

test("write crea docs/CONTRIBUTING.md si existe docs/", () => {
  const root = project();
  put(root, "README.md", "# R\n");
  put(root, "LICENSE", "lic\n");
  mkdirSync(join(root, "docs"));
  const from = join(root, "contrib.md");
  writeFileSync(from, CONTRIBUTING_OK);
  const r = JSON.parse(run(["write", "--doc", "contributing", "--from", from, "--root", root]));
  assert.equal(r.result, "creado");
  assert.equal(r.file, "docs/CONTRIBUTING.md");
  assert.ok(existsSync(join(root, "docs", "CONTRIBUTING.md")));
});

test("detect reconoce CHANGES.md como changelog", () => {
  const root = project();
  put(root, "CHANGES.md", "# Cambios\n");
  const r = detect(root);
  assert.equal(r.files.changelog.state, "existe");
  assert.equal(r.files.changelog.file, "CHANGES.md");
});

test("write crea README y conserva si ya existe", () => {
  const root = project();
  put(root, "AGENTS.md", "# Agentes\n");
  const from = join(root, "readme-fill.md");
  writeFileSync(from, README_OK);
  const created = JSON.parse(run(["write", "--doc", "readme", "--from", from, "--root", root]));
  assert.equal(created.result, "creado");
  assert.ok(existsSync(join(root, "README.md")));
  const again = JSON.parse(run(["write", "--doc", "readme", "--from", from, "--root", root]));
  assert.equal(again.result, "conservado");
});

test("write no crea CHANGELOG si existe CHANGES.md", () => {
  const root = project();
  put(root, "CHANGES.md", "# Historial\n");
  const from = join(root, "cl.md");
  writeFileSync(
    from,
    `# Historial

## Sin publicar

### Añadido

- Inicial.
`,
  );
  const r = JSON.parse(run(["write", "--doc", "changelog", "--from", from, "--root", root]));
  assert.equal(r.result, "conservado");
  assert.equal(existsSync(join(root, "CHANGELOG.md")), false);
});

test("write rechaza placeholders y comentarios HTML", () => {
  const root = project();
  const from = join(root, "bad.md");
  writeFileSync(
    from,
    `# T

## Requisitos

x

## Arranque

### 1. Entorno de desarrollo

\`\`\`bash
true
\`\`\`

### 2. Servicios locales

x

### 3. Variables de entorno

x

### 4. Configuración del proyecto

x

## Cuando algo falla

| Código | Qué hacer |
| --- | --- |
| x | x |

## Documentación

x

## Desarrollo con agentes

TODO
`,
  );
  assert.throws(() => run(["write", "--doc", "readme", "--from", from, "--root", root]), /rechazado/);
});

test("detect sugiere enlaces rotos en ficheros existentes", () => {
  const root = project();
  put(root, "README.md", "# X\n\nVer [faltante](no-existe.md).\n");
  const sug = detect(root).files.readme.suggestions;
  assert.ok(sug.some((s) => s.includes("Enlace roto")));
});

test("la skill tiene ficheros esperados y cabecera válida", () => {
  const dir = join(import.meta.dirname, "..", ".apm", "skills", "docs-review");
  for (const f of [
    "SKILL.md",
    "scripts/docs-review.mjs",
    "assets/README.template.md",
    "assets/LICENSE.template",
  ]) {
    assert.ok(existsSync(join(dir, f)), f);
  }
  const skill = readFileSync(join(dir, "SKILL.md"), "utf8").replace(/\r/g, "");
  assert.match(skill, /^---\nname: docs-review\ndescription: /);
});