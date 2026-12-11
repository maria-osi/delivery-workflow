#!/usr/bin/env node
// Agrupa las operaciones deterministas de abrir y de terminar una entrega.
// No contiene lógica de git ni del forge: lanza, en orden, los scripts de las demás skills y comprueba
// el resultado de cada uno antes de pasar al siguiente.
//
//   batch-delivery.mjs start  --type T --title TITULO --issue-body F --pr-title TITULO --pr-body F --branch-desc D [--simple] [--base B] [--issue N]
//   batch-delivery.mjs finish --issue N --message MSG --task TASK-NN [--task …] --file F [--file …]
//                             [--state Implementada|Fallida] [--expect-top HUELLA] [--revision] [--from commit|push|tick|state]
//
// Salida normal: líneas «Clave: valor», cortas. Con un fallo, sale con 1 (o el código del script que falló),
// la primera línea es `Fallo: <paso>`, y stderr lleva el diagnóstico del script sin secretos.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = resolve(here, "..", "..");

export const START_STEPS = ["manage-issue", "issue-spec-can-edit", "issue-spec-top-hash", "pull-changes", "manage-branch", "manage-empty-commit", "launch-push", "manage-pr", "link-pr-to-issue"];
export const FINISH_STEPS = ["commit", "push", "tick", "state"];
const TYPES = ["feat", "fix", "docs", "refactor", "test", "chore", "knowledge"];

class StepError extends Error {
  constructor(step, message, code = 1) {
    super(message);
    this.step = step;
    this.code = code;
  }
}

const skillScript = (skill, file) => join(SKILLS_DIR, skill, "scripts", file);

// Valores secretos que no pueden salir en ningún mensaje: el token del .env y los que tienen forma de token.
export function redactor(cwd, env = process.env) {
  const secrets = new Set();
  for (const name of ["FORGE_TOKEN", "GITHUB_TOKEN", "GH_TOKEN"]) if (env[name]) secrets.add(env[name]);
  for (const base of [cwd, commonRoot(cwd)]) {
    const file = base && join(base, ".env");
    if (!file || !existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?[A-Z_]*(?:TOKEN|SECRET|PASSWORD|KEY)[A-Z_]*\s*=\s*(.*?)\s*$/);
      const value = match?.[1]?.replace(/^(["'])(.*)\1$/, "$2");
      if (value && value.length >= 6) secrets.add(value);
    }
  }
  const patterns = [/\bgh[pousr]_[A-Za-z0-9]{10,}\b/g, /\bgithub_pat_[A-Za-z0-9_]{10,}\b/g, /\bglpat-[A-Za-z0-9_-]{10,}\b/g];
  return (text) => {
    let out = String(text ?? "");
    for (const secret of secrets) out = out.split(secret).join("***");
    for (const pattern of patterns) out = out.replace(pattern, "***");
    return out;
  };
}

function commonRoot(cwd) {
  const out = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, encoding: "utf8" });
  if (out.status !== 0) return null;
  const common = out.stdout.trim();
  return common.endsWith("/.git") ? dirname(common) : null;
}

// Ejecuta un script y devuelve su salida; si sale con código distinto de 0, falla el paso con su diagnóstico.
export function defaultRun(command, args, { cwd, input } = {}) {
  const out = spawnSync(command, args, { cwd, encoding: "utf8", input, maxBuffer: 16 * 1024 * 1024 });
  if (out.error) return { status: 1, stdout: "", stderr: out.error.message };
  return { status: out.status ?? 1, stdout: out.stdout ?? "", stderr: out.stderr ?? "" };
}

function makeContext({ cwd, run = defaultRun, env = process.env }) {
  const clean = redactor(cwd, env);
  const sh = (step, command, args, options = {}) => {
    const out = run(command, args, { cwd, ...options });
    if (out.status !== 0) {
      const detail = clean((out.stderr || out.stdout).trim()) || `${command} salió con ${out.status}.`;
      throw new StepError(step, detail, out.status || 1);
    }
    return out.stdout;
  };
  const bash = (step, skill, file, args) => sh(step, "bash", [skillScript(skill, file), ...args]);
  const node = (step, skill, file, args) => sh(step, "node", [skillScript(skill, file), ...args]);
  const git = (step, args) => sh(step, "git", args).trim();
  return { cwd, clean, sh, bash, node, git };
}

const lastLine = (text) => text.trim().split(/\r?\n/).filter(Boolean).pop() ?? "";

// La URL de una issue o de una pull request y su número.
export function parseUrl(text, kind) {
  const re = kind === "issue" ? /https?:\/\/\S+\/issues\/(\d+)/g : /https?:\/\/\S+\/(?:pull|merge_requests)\/(\d+)/g;
  const all = [...text.matchAll(re)];
  const last = all.pop();
  return last ? { url: last[0].replace(/[.,;)]+$/, ""), number: last[1] } : null;
}

// Rama por defecto del remoto: la base de la pull request en simple mode.
export function defaultBranch(ctx) {
  try {
    const head = ctx.git("base", ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
    if (head) return head.replace(/^origin\//, "");
  } catch {
    // sigue
  }
  for (const name of ["main", "master"]) {
    try {
      ctx.sh("base", "git", ["show-ref", "--verify", "--quiet", `refs/remotes/origin/${name}`]);
      return name;
    } catch {
      // sigue
    }
  }
  throw new StepError("base", "No se pudo detectar la rama por defecto del remoto.");
}

export function detectBase(ctx) {
  const env = process.env.GIT_WORKFLOW_BASE;
  if (env) return env.replace(/^origin\//, "");
  try {
    ctx.sh("base", "git", ["show-ref", "--verify", "--quiet", "refs/remotes/origin/staging"]);
    return "staging";
  } catch {
    // sigue
  }
  try {
    const head = ctx.git("base", ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
    if (head) return head.replace(/^origin\//, "");
  } catch {
    // sigue
  }
  for (const name of ["main", "master"]) {
    try {
      ctx.sh("base", "git", ["show-ref", "--verify", "--quiet", `refs/remotes/origin/${name}`]);
      return name;
    } catch {
      // sigue
    }
  }
  throw new StepError("base", "No se pudo detectar la rama base. Defínela con GIT_WORKFLOW_BASE.");
}

// Cuerpo de la PR con la línea `Closes #N`, sin duplicarla ni dejar el número en otra línea.
export function withClosesLine(body, number) {
  const closes = `Closes #${number}`;
  if (new RegExp(`^\\s*Closes #${number}\\s*$`, "mi").test(body)) return body;
  const loose = /^[ \t]*(?:closes|related to|refs?)[ \t]+#\d*[ \t]*$/im;
  if (loose.test(body)) return body.replace(loose, closes);
  const base = body.replace(/\s+$/, "");
  return /^## Issue\s*$/m.test(base) ? `${base}\n\n${closes}\n` : `${base}\n\n## Issue\n\n${closes}\n`;
}

function writeTemp(content) {
  const dir = mkdtempSync(join(tmpdir(), "batch-delivery-"));
  const file = join(dir, "body.md");
  writeFileSync(file, content);
  return { file, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function linkPullRequest(ctx, forge, pr, issue) {
  const skill = "link-pr-to-issue";
  const readBody = () =>
    forge === "gitlab"
      ? JSON.parse(ctx.node("link-pr-to-issue", skill, "gitlab.mjs", ["mr", "view", pr])).body ?? ""
      : ctx.bash("link-pr-to-issue", skill, "gh.sh", ["pr", "view", pr, "--json", "body", "--jq", ".body"]);
  const body = readBody();
  const fixed = withClosesLine(body, issue);
  if (fixed !== body) {
    const tmp = writeTemp(fixed);
    try {
      if (forge === "gitlab") ctx.node("link-pr-to-issue", skill, "gitlab.mjs", ["mr", "edit", pr, "--body-file", tmp.file]);
      else ctx.bash("link-pr-to-issue", skill, "gh.sh", ["pr", "edit", pr, "--body-file", tmp.file]);
    } finally {
      tmp.cleanup();
    }
  }
  if (forge === "github") {
    const repo = JSON.parse(ctx.bash("link-pr-to-issue", skill, "gh.sh", ["repo", "view", "--json", "owner,name"]));
    const owner = repo.owner?.login ?? repo.owner;
    const ids = JSON.parse(
      ctx.bash("link-pr-to-issue", skill, "gh.sh", [
        "api", "graphql",
        "-f", "query=query($owner:String!,$name:String!,$issue:Int!,$pr:Int!) { repository(owner:$owner, name:$name) { issue(number:$issue) { id } pullRequest(number:$pr) { id } } }",
        "-f", `owner=${owner}`, "-f", `name=${repo.name}`, "-F", `issue=${issue}`, "-F", `pr=${pr}`,
      ]),
    );
    const issueId = ids.data?.repository?.issue?.id;
    const prId = ids.data?.repository?.pullRequest?.id;
    if (!issueId || !prId) throw new StepError("link-pr-to-issue", "El forge no devolvió el id de la issue o de la pull request.");
    ctx.bash("link-pr-to-issue", skill, "gh.sh", [
      "api", "graphql",
      "-f", "query=mutation($issueId:ID!,$pullRequestId:ID!) { addCloseIssueReferences(input:{issueId:$issueId, pullRequestIds:[$pullRequestId]}) { issue { number } } }",
      "-f", `issueId=${issueId}`, "-f", `pullRequestId=${prId}`,
    ]);
  }
  // Valida: el cuerpo guardado lleva la línea.
  if (!new RegExp(`^\\s*Closes #${issue}\\s*$`, "mi").test(readBody())) {
    throw new StepError("link-pr-to-issue", `El cuerpo de la pull request no lleva «Closes #${issue}» tras enlazarla.`);
  }
}

function report(lines) {
  return lines.filter(([, value]) => value !== undefined && value !== "").map(([key, value]) => `${key}: ${value}`).join("\n");
}

export function start(options, deps = {}) {
  const ctx = makeContext({ cwd: options.cwd ?? process.cwd(), ...deps });
  const simple = Boolean(options.simple);
  const done = [];
  const state = { issue: options.issue, issueUrl: undefined, huella: undefined, branch: undefined, pr: undefined, prUrl: undefined, forge: undefined, canEdit: undefined };
  const step = (name, fn) => {
    fn();
    done.push(name);
  };
  const summary = (last) =>
    report([
      ["Modo", simple ? "simple" : "team"],
      ["Forge", state.forge],
      ["Issue", state.issue],
      ["IssueURL", state.issueUrl],
      ["Editable", state.canEdit],
      ["Huella", state.huella],
      ["Rama", state.branch],
      ["PR", state.pr],
      ["PRURL", state.prUrl],
      ["Completados", done.join(", ")],
      ["Ultimo", last ?? done[done.length - 1]],
    ]);
  try {
    if (!TYPES.includes(options.type)) throw new StepError("manage-issue", `Tipo no válido: ${options.type ?? "(falta)"}.`);
    for (const [flag, value] of [["--pr-title", options.prTitle], ["--pr-body", options.prBody]]) {
      if (!value) throw new StepError("manage-pr", `Falta ${flag}.`);
    }
    if (!options.branchDesc && !simple) throw new StepError("manage-branch", "Falta --branch-desc.");

    state.forge = ctx.node("forge", "link-pr-to-issue", "gitlab.mjs", ["forge"]).trim();
    if (state.forge !== "github" && state.forge !== "gitlab") throw new StepError("forge", "No se pudo saber si el forge es GitHub o GitLab.");

    step("manage-issue", () => {
      if (state.issue) return;
      if (!options.title || !options.issueBody) throw new StepError("manage-issue", "Faltan --title y --issue-body.");
      const out = ctx.bash("manage-issue", "manage-issue", "manage-issue.sh", [options.title, options.issueBody, options.type]);
      const found = parseUrl(out, "issue");
      if (!found) throw new StepError("manage-issue", `La salida no trae la URL de la issue: ${ctx.clean(lastLine(out))}`);
      state.issue = found.number;
      state.issueUrl = found.url;
    });
    if (!/^[1-9][0-9]*$/.test(String(state.issue))) throw new StepError("manage-issue", `Número de issue no válido: ${state.issue}.`);

    step("issue-spec-can-edit", () => {
      const out = ctx.node("issue-spec-can-edit", "issue-spec", "issue-spec.mjs", ["can-edit", state.issue]).trim();
      if (out !== "yes" && out !== "no") throw new StepError("issue-spec-can-edit", `Respuesta inesperada de can-edit: ${out}`);
      state.canEdit = out;
    });

    step("issue-spec-top-hash", () => {
      // Sin permiso de edición la huella sale al publicar la revisión, que decide el orquestador.
      if (state.canEdit !== "yes") return;
      const out = ctx.node("issue-spec-top-hash", "issue-spec", "issue-spec.mjs", ["top-hash", state.issue]).trim();
      if (!/^[0-9a-f]+$/.test(out)) throw new StepError("issue-spec-top-hash", `La huella no es válida: ${out}`);
      state.huella = out;
    });

    step("pull-changes", () => ctx.bash("pull-changes", "pull-changes", "pull-changes.sh", simple ? ["--simple"] : []));

    // Rama contra la que se abre la pull request y con la que se compara el commit inicial.
    const base = options.base || (simple ? defaultBranch(ctx) : detectBase(ctx));
    if (simple) {
      if (ctx.git("manage-branch", ["rev-parse", "--abbrev-ref", "HEAD"]) !== "staging") {
        throw new StepError("pull-changes", "En simple mode el trabajo va en staging y no se pudo dejar la copia ahí.");
      }
      state.branch = "staging";
    } else {
      step("manage-branch", () => {
        const args = [state.issue, options.type, options.branchDesc];
        if (options.base) args.push(options.base);
        ctx.bash("manage-branch", "manage-branch", "manage-branch.sh", args);
        state.branch = ctx.git("manage-branch", ["rev-parse", "--abbrev-ref", "HEAD"]);
        if (!new RegExp(`^${state.issue}-${options.type}-`).test(state.branch)) {
          throw new StepError("manage-branch", `La copia está en ${state.branch}, no en la rama de la issue ${state.issue}.`);
        }
      });
    }

    step("manage-empty-commit", () => {
      const subject = `chore: open #${state.issue}`;
      const existing = ctx.git("manage-empty-commit", ["log", `origin/${base}..HEAD`, "--format=%s"]).split(/\r?\n/);
      if (!existing.includes(subject)) {
        ctx.bash("manage-empty-commit", "manage-empty-commit", "manage-empty-commit.sh", simple ? [state.issue, "--simple"] : [state.issue]);
      }
      if (!ctx.git("manage-empty-commit", ["log", `origin/${base}..HEAD`, "--format=%s"]).split(/\r?\n/).includes(subject)) {
        throw new StepError("manage-empty-commit", `No aparece el commit «${subject}» en la rama.`);
      }
    });

    step("launch-push", () => {
      ctx.bash("launch-push", "launch-push", "launch-push.sh", []);
      const head = ctx.git("launch-push", ["rev-parse", "HEAD"]);
      const upstream = ctx.git("launch-push", ["rev-parse", "@{u}"]);
      if (head !== upstream) throw new StepError("launch-push", "Tras el push, el remoto no está en el mismo commit que la rama.");
    });

    step("manage-pr", () => {
      const args = [state.branch, options.prTitle, options.prBody, options.type];
      if (options.base || simple) args.push(base);
      if (simple) args.push("--simple-mode");
      const out = ctx.bash("manage-pr", "manage-pr", "manage-pr.sh", args);
      const found = parseUrl(out, "pr");
      if (!found) throw new StepError("manage-pr", `La salida no trae la URL de la pull request: ${ctx.clean(lastLine(out))}`);
      state.pr = found.number;
      state.prUrl = found.url;
    });

    step("link-pr-to-issue", () => linkPullRequest(ctx, state.forge, state.pr, state.issue));
  } catch (error) {
    if (!(error instanceof StepError)) throw error;
    return failure("start", error, summary(done[done.length - 1]), ctx.clean, {
      ...(state.issue ? { "--issue": state.issue } : {}),
    });
  }
  return { code: 0, stdout: summary(), stderr: "" };
}

function failure(command, error, summaryText, clean, resume) {
  const resumeText = Object.entries(resume).map(([flag, value]) => `${flag} ${value}`).join(" ");
  const stdout = [`Fallo: ${error.step}`, summaryText, `Reanudar: ${command} ${resumeText}`.trim()].filter(Boolean).join("\n");
  return { code: error.code || 1, stdout, stderr: clean(error.message) };
}

export function finish(options, deps = {}) {
  const ctx = makeContext({ cwd: options.cwd ?? process.cwd(), ...deps });
  const done = [];
  const from = options.from ?? "commit";
  const startAt = FINISH_STEPS.indexOf(from);
  const state = {};
  const summary = (last) =>
    report([
      ["Issue", options.issue],
      ["Commit", state.commit],
      ["Rama", state.branch],
      ["Tasks", options.tasks.join(" ")],
      ["Estado", state.state],
      ["Completados", done.join(", ")],
      ["Ultimo", last ?? done[done.length - 1]],
    ]);
  const common = [options.issue];
  const guard = [...(options.expectTop ? ["--expect-top", options.expectTop] : []), ...(options.revision ? ["--revision"] : [])];
  try {
    if (startAt < 0) throw new StepError("finish", `--from tiene que ser uno de ${FINISH_STEPS.join(", ")}.`);
    if (!/^[1-9][0-9]*$/.test(String(options.issue ?? ""))) throw new StepError("finish", "Falta --issue con el número de la issue.");
    if (startAt === 0 && (!options.message || options.files.length === 0)) throw new StepError("commit", "Faltan --message y al menos un --file.");
    if (options.tasks.length === 0 && startAt <= 2) throw new StepError("tick", "Falta al menos un --task.");
    if ((options.tasks.length > 0 || options.state) && !options.expectTop) throw new StepError("tick", "Falta --expect-top con la huella de la issue.");
    if (options.state && !["Implementada", "Fallida", "Borrador"].includes(options.state)) throw new StepError("state", `Estado no válido: ${options.state}.`);

    const run = (name, fn) => {
      if (FINISH_STEPS.indexOf(name) < startAt) return;
      fn();
      done.push(name);
    };
    run("commit", () => {
      ctx.bash("commit", "commit-changes", "commit-changes.sh", [options.message, ...options.files]);
      state.commit = ctx.git("commit", ["log", "-1", "--format=%h %s"]);
    });
    run("push", () => {
      state.branch = ctx.git("push", ["rev-parse", "--abbrev-ref", "HEAD"]);
      ctx.bash("push", "launch-push", "launch-push.sh", []);
      if (ctx.git("push", ["rev-parse", "HEAD"]) !== ctx.git("push", ["rev-parse", "@{u}"])) {
        throw new StepError("push", "Tras el push, el remoto no está en el mismo commit que la rama.");
      }
    });
    run("tick", () => {
      ctx.node("tick", "issue-spec", "issue-spec.mjs", ["tick", ...common, ...options.tasks, ...guard]);
    });
    run("state", () => {
      if (!options.state) return;
      ctx.node("state", "issue-spec", "issue-spec.mjs", ["state", ...common, options.state, ...guard]);
      state.state = options.state;
    });
  } catch (error) {
    if (!(error instanceof StepError)) throw error;
    const next = FINISH_STEPS.includes(error.step) ? error.step : from;
    return failure("finish", error, summary(done[done.length - 1]), ctx.clean, { "--issue": options.issue ?? "N", "--from": next });
  }
  return { code: 0, stdout: summary(), stderr: "" };
}

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = { command, files: [], tasks: [] };
  const value = (i, flag) => {
    if (i + 1 >= rest.length) throw new Error(`Falta el valor de ${flag}.`);
    return rest[i + 1];
  };
  const map = {
    "--type": "type", "--title": "title", "--issue-body": "issueBody", "--pr-title": "prTitle", "--pr-body": "prBody",
    "--branch-desc": "branchDesc", "--base": "base", "--issue": "issue", "--message": "message", "--expect-top": "expectTop",
    "--state": "state", "--from": "from",
  };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--simple") options.simple = true;
    else if (arg === "--revision") options.revision = true;
    else if (arg === "--file") options.files.push(value(i++, arg));
    else if (arg === "--task") options.tasks.push(value(i++, arg));
    else if (map[arg]) options[map[arg]] = value(i++, arg);
    else throw new Error(`Argumento desconocido: ${arg}`);
  }
  return options;
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
  if (options.command !== "start" && options.command !== "finish") {
    process.stderr.write("Uso: batch-delivery.mjs start|finish [opciones]. Mira el SKILL.md de batch-delivery.\n");
    process.exit(1);
  }
  const result = options.command === "start" ? start(options) : finish(options);
  if (result.stdout) process.stdout.write(`${result.stdout}\n`);
  if (result.stderr) process.stderr.write(`${result.stderr}\n`);
  process.exit(result.code);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
