// batch-delivery: el inicio y la finalización agrupados, con los scripts de las demás skills simulados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { finish, parseArgs, parseUrl, start, withClosesLine } from "../.apm/skills/batch-delivery/scripts/batch-delivery.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SECRET = "ghp_SecretoDePrueba0123456789";

// Un mundo en memoria: git, el forge y los scripts de las skills. Cada llamada queda anotada en `log`.
function world(overrides = {}) {
  const w = {
    forge: "github", canEdit: "yes", branch: "staging", commits: [], pushed: false, prBody: "## Issue\n\nCloses #\n",
    issueExists: false, prExists: false, linked: false, log: [], fail: null, ...overrides,
  };
  const out = (stdout = "") => ({ status: 0, stdout, stderr: "" });
  w.run = (command, args) => {
    const script = command === "git" ? null : basename(args[0]);
    const skill = command === "git" ? null : basename(dirname(dirname(args[0])));
    const key = command === "git" ? "git" : `${skill}/${script}`;
    const sub = command === "git" ? args[0] : args[1];
    w.log.push(command === "git" ? `git ${args.join(" ")}` : `${skill}/${script} ${args.slice(1).join(" ")}`.trim());
    if (w.fail && (w.fail.step === key || w.fail.step === `${key}:${sub}`)) {
      return { status: w.fail.code ?? 1, stdout: "", stderr: w.fail.stderr ?? "fallo simulado" };
    }
    if (command === "git") {
      if (args[0] === "show-ref") return { status: args[3].endsWith("/staging") ? 0 : 1, stdout: "", stderr: "" };
      if (args[0] === "symbolic-ref") return out("origin/main\n");
      if (args[0] === "rev-parse" && args[1] === "--abbrev-ref") return out(`${w.branch}\n`);
      if (args[0] === "rev-parse" && args[1] === "HEAD") return out("abc123\n");
      if (args[0] === "rev-parse" && args[1] === "@{u}") return out(w.pushed ? "abc123\n" : "def456\n");
      if (args[0] === "log" && args[1] === "-1") return out(`abc123 ${w.commits[w.commits.length - 1] ?? "x"}\n`);
      if (args[0] === "log") return out(`${w.commits.join("\n")}\n`);
      return out();
    }
    switch (key) {
      case "link-pr-to-issue/gitlab.mjs":
        if (sub === "forge") return out(`${w.forge}\n`);
        if (sub === "mr" && args[2] === "view") return out(JSON.stringify({ body: w.prBody }));
        if (sub === "mr" && args[2] === "edit") {
          w.prBody = readFileSync(args[args.indexOf("--body-file") + 1], "utf8");
          return out();
        }
        break;
      case "link-pr-to-issue/gh.sh":
        if (sub === "pr" && args[2] === "view") return out(w.prBody);
        if (sub === "pr" && args[2] === "edit") {
          w.prBody = readFileSync(args[args.indexOf("--body-file") + 1], "utf8");
          return out();
        }
        if (sub === "repo") return out(JSON.stringify({ owner: { login: "o" }, name: "r" }));
        if (sub === "api" && args.some((a) => a.startsWith("query=query"))) {
          return out(JSON.stringify({ data: { repository: { issue: { id: "I_1" }, pullRequest: { id: "P_1" } } } }));
        }
        if (sub === "api") {
          w.linked = true;
          return out("{}");
        }
        break;
      case "manage-issue/manage-issue.sh":
        w.issueExists = true;
        return out("https://github.com/o/r/issues/12\n");
      case "issue-spec/issue-spec.mjs":
        if (sub === "can-edit") return out(`${w.canEdit}\n`);
        if (sub === "top-hash") return out("a1b2c3\n");
        return out("ok\n");
      case "pull-changes/pull-changes.sh":
        return out("staging en abc123\n");
      case "manage-branch/manage-branch.sh":
        w.branch = `${args[1]}-${args[2]}-${args[3]}`;
        return out(`${w.branch}\n`);
      case "manage-empty-commit/manage-empty-commit.sh":
        w.commits.push(`chore: open #${args[1]}`);
        return out("Commit vacío\n");
      case "launch-push/launch-push.sh":
        w.pushed = true;
        return out("subida\n");
      case "manage-pr/manage-pr.sh":
        w.prExists = true;
        return out(w.prSeen ? "La pull request ya existía: https://github.com/o/r/pull/14\n" : "https://github.com/o/r/pull/14\nBase: staging\n");
      case "commit-changes/commit-changes.sh":
        w.commits.push(args[1].split("\n")[0]);
        return out("commit\n");
      default:
    }
    return { status: 1, stdout: "", stderr: `llamada no simulada: ${key} ${args.slice(1).join(" ")}` };
  };
  return w;
}

const base = {
  type: "refactor", title: "Batch things", issueBody: "/tmp/issue.md", prTitle: "Batch things", prBody: "/tmp/pr.md", branchDesc: "batch-things",
};
const deps = (w) => ({ run: w.run, env: { FORGE_TOKEN: SECRET } });
const opts = (extra = {}) => ({ cwd: tmpdir(), ...base, ...extra });
const scripts = (w) => w.log.filter((l) => !l.startsWith("git ")).map((l) => l.split(" ")[0]);

test("start_team_ejecuta_los_pasos_en_el_orden_del_flujo_actual", () => {
  const w = world();
  const result = start(opts(), deps(w));
  assert.equal(result.code, 0, result.stderr);
  const order = scripts(w);
  const firstOf = (s) => order.indexOf(s);
  const sequence = [
    "manage-issue/manage-issue.sh", "issue-spec/issue-spec.mjs", "pull-changes/pull-changes.sh", "manage-branch/manage-branch.sh",
    "manage-empty-commit/manage-empty-commit.sh", "launch-push/launch-push.sh", "manage-pr/manage-pr.sh", "link-pr-to-issue/gh.sh",
  ];
  const positions = sequence.map(firstOf);
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, "el orden de los scripts es el del orquestador");
  assert.ok(positions.every((p) => p >= 0));
  assert.match(result.stdout, /^Modo: team$/m);
  assert.match(result.stdout, /^Issue: 12$/m);
  assert.match(result.stdout, /^IssueURL: https:\/\/github\.com\/o\/r\/issues\/12$/m);
  assert.match(result.stdout, /^Huella: a1b2c3$/m);
  assert.match(result.stdout, /^Rama: 12-refactor-batch-things$/m);
  assert.match(result.stdout, /^PR: 14$/m);
  assert.match(result.stdout, /^PRURL: https:\/\/github\.com\/o\/r\/pull\/14$/m);
  assert.match(result.stdout, /^Ultimo: link-pr-to-issue$/m);
  assert.ok(result.stdout.split("\n").length <= 14, "salida corta");
  assert.ok(w.linked, "enlaza en Development");
  assert.match(w.prBody, /^Closes #12$/m);
});

test("start_simple_no_crea_rama_y_abre_la_pr_sin_draft", () => {
  const w = world({ branch: "staging" });
  const result = start(opts({ simple: true }), deps(w));
  assert.equal(result.code, 0, result.stderr);
  assert.ok(w.log.some((l) => l === "pull-changes/pull-changes.sh --simple"));
  assert.ok(!w.log.some((l) => l.startsWith("manage-branch/")), "sin manage-branch");
  assert.ok(w.log.some((l) => l === "manage-empty-commit/manage-empty-commit.sh 12 --simple"));
  const pr = w.log.find((l) => l.startsWith("manage-pr/"));
  assert.match(pr, /staging Batch things \/tmp\/pr\.md refactor main --simple-mode$/);
  assert.match(result.stdout, /^Modo: simple$/m);
  assert.match(result.stdout, /^Rama: staging$/m);
});

test("start_en_gitlab_enlaza_con_closes_y_sin_development", () => {
  const w = world({ forge: "gitlab" });
  const result = start(opts(), deps(w));
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^Forge: gitlab$/m);
  assert.ok(!w.linked, "GitLab no tiene paso Development");
  assert.ok(w.log.some((l) => l.startsWith("link-pr-to-issue/gitlab.mjs mr edit")));
  assert.ok(!w.log.some((l) => l.startsWith("link-pr-to-issue/gh.sh")));
  assert.match(w.prBody, /^Closes #12$/m);
});

test("sin_permiso_de_edicion_no_pide_la_huella", () => {
  const w = world({ canEdit: "no" });
  const result = start(opts(), deps(w));
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^Editable: no$/m);
  assert.doesNotMatch(result.stdout, /^Huella:/m);
  assert.ok(!w.log.some((l) => l.includes("top-hash")));
});

const STEPS = [
  ["manage-issue/manage-issue.sh", "manage-issue"],
  ["issue-spec/issue-spec.mjs:can-edit", "issue-spec-can-edit"],
  ["issue-spec/issue-spec.mjs:top-hash", "issue-spec-top-hash"],
  ["pull-changes/pull-changes.sh", "pull-changes"],
  ["manage-branch/manage-branch.sh", "manage-branch"],
  ["manage-empty-commit/manage-empty-commit.sh", "manage-empty-commit"],
  ["launch-push/launch-push.sh", "launch-push"],
  ["manage-pr/manage-pr.sh", "manage-pr"],
  ["link-pr-to-issue/gh.sh:pr", "link-pr-to-issue"],
];

for (const [failing, step] of STEPS) {
  test(`start_un_fallo_en_${step}_para_y_devuelve_lo_necesario_para_reanudar`, () => {
    const w = world({ fail: { step: failing, code: 7, stderr: `error de ${step} con ${SECRET}` } });
    const result = start(opts(), deps(w));
    assert.equal(result.code, 7);
    assert.match(result.stdout.split("\n")[0], new RegExp(`^Fallo: ${step}$`));
    assert.match(result.stdout, /^Reanudar: start/m);
    const order = STEPS.map(([, name]) => name);
    const completed = result.stdout.match(/^Completados: (.*)$/m)?.[1] ?? "";
    assert.deepEqual(completed.split(", ").filter(Boolean), order.slice(0, order.indexOf(step)));
    if (step !== "manage-issue") assert.match(result.stdout, /^Reanudar: start --issue 12$/m);
    assert.match(result.stderr, new RegExp(`error de ${step}`));
    assert.doesNotMatch(result.stderr + result.stdout, new RegExp(SECRET), "no muestra el token");
    // No ejecuta los posteriores.
    const later = STEPS.slice(order.indexOf(step) + 1).map(([f]) => f.split(":")[0]);
    const ran = scripts(w);
    for (const script of later) {
      if (script === failing.split(":")[0]) continue;
      assert.ok(!ran.includes(script), `no debería ejecutar ${script} tras fallar ${step}`);
    }
  });
}

test("reanudar_no_crea_otra_issue_rama_commit_inicial_ni_pull_request", () => {
  const w = world({ fail: { step: "link-pr-to-issue/gh.sh:api", code: 1, stderr: "sin red" } });
  const first = start(opts(), deps(w));
  assert.equal(first.code, 1);
  assert.match(first.stdout, /^Fallo: link-pr-to-issue$/m);
  w.fail = null;
  w.prSeen = true;
  w.log.length = 0;
  const second = start(opts({ issue: "12" }), deps(w));
  assert.equal(second.code, 0, second.stderr);
  assert.ok(!w.log.some((l) => l.startsWith("manage-issue/")), "no crea otra issue");
  assert.equal(w.commits.filter((c) => c === "chore: open #12").length, 1, "un solo commit inicial");
  assert.ok(!w.log.some((l) => l.startsWith("manage-empty-commit/")), "no repite el commit inicial");
  assert.match(second.stdout, /^Issue: 12$/m);
  assert.match(second.stdout, /^PR: 14$/m);
  assert.ok(w.linked);
});

test("start_valida_el_resultado_antes_de_avanzar", () => {
  const w = world();
  const run = (command, args, options) => {
    const result = w.run(command, args, options);
    if (basename(args[0] ?? "") === "launch-push.sh") w.pushed = false;
    return result;
  };
  const result = start(opts(), { run, env: {} });
  assert.equal(result.code, 1);
  assert.match(result.stdout, /^Fallo: launch-push$/m);
  assert.ok(!w.log.some((l) => l.startsWith("manage-pr/")), "no abre la pull request si el push no llegó");
});

test("start_rechaza_tipo_y_argumentos_que_faltan_sin_llamar_al_forge", () => {
  const w = world();
  const result = start(opts({ type: "feta" }), deps(w));
  assert.equal(result.code, 1);
  assert.match(result.stdout, /^Fallo: manage-issue$/m);
  assert.equal(w.log.length, 0);
});

test("finish_ejecuta_commit_push_task_y_estado_en_orden", () => {
  const w = world({ branch: "12-refactor-batch-things" });
  const result = finish(
    { cwd: tmpdir(), issue: "12", message: "refactor: batch things", files: ["a.md", "b.md"], tasks: ["TASK-09"], expectTop: "a1b2c3", state: "Implementada" },
    deps(w),
  );
  assert.equal(result.code, 0, result.stderr);
  const run = scripts(w);
  assert.deepEqual(run, ["commit-changes/commit-changes.sh", "launch-push/launch-push.sh", "issue-spec/issue-spec.mjs", "issue-spec/issue-spec.mjs"]);
  assert.ok(w.log.some((l) => l === "issue-spec/issue-spec.mjs tick 12 TASK-09 --expect-top a1b2c3"));
  assert.ok(w.log.some((l) => l === "issue-spec/issue-spec.mjs state 12 Implementada --expect-top a1b2c3"));
  assert.ok(w.log.some((l) => l === "commit-changes/commit-changes.sh refactor: batch things a.md b.md"));
  assert.match(result.stdout, /^Completados: commit, push, tick, state$/m);
  assert.match(result.stdout, /^Estado: Implementada$/m);
});

test("finish_sin_estado_solo_marca_la_task_y_con_revision_la_pasa", () => {
  const w = world({ branch: "12-refactor-batch-things" });
  const result = finish({ cwd: tmpdir(), issue: "12", message: "fix: x", files: ["a.md"], tasks: ["TASK-01", "TASK-02"], expectTop: "a1b2c3", revision: true }, deps(w));
  assert.equal(result.code, 0, result.stderr);
  assert.ok(w.log.some((l) => l === "issue-spec/issue-spec.mjs tick 12 TASK-01 TASK-02 --expect-top a1b2c3 --revision"));
  assert.ok(!w.log.some((l) => l.includes(" state ")));
});

for (const [failing, step, completedBefore] of [
  ["commit-changes/commit-changes.sh", "commit", ""],
  ["launch-push/launch-push.sh", "push", "commit"],
  ["issue-spec/issue-spec.mjs:tick", "tick", "commit, push"],
  ["issue-spec/issue-spec.mjs:state", "state", "commit, push, tick"],
]) {
  test(`finish_un_fallo_en_${step}_para_y_se_reanuda_desde_ese_paso`, () => {
    const w = world({ branch: "12-refactor-x", fail: { step: failing, code: 3, stderr: `falla ${step} ${SECRET}` } });
    const options = { cwd: tmpdir(), issue: "12", message: "fix: x", files: ["a.md"], tasks: ["TASK-01"], expectTop: "a1b2c3", state: "Implementada" };
    const result = finish(options, deps(w));
    assert.equal(result.code, 3);
    assert.match(result.stdout.split("\n")[0], new RegExp(`^Fallo: ${step}$`));
    assert.equal(result.stdout.match(/^Completados: (.*)$/m)?.[1] ?? "", completedBefore);
    assert.match(result.stdout, new RegExp(`^Reanudar: finish --issue 12 --from ${step}$`, "m"));
    assert.doesNotMatch(result.stderr + result.stdout, new RegExp(SECRET));
    // Reanuda: no repite lo hecho.
    w.fail = null;
    w.log.length = 0;
    const again = finish({ ...options, from: step }, deps(w));
    assert.equal(again.code, 0, again.stderr);
    assert.ok(!w.log.some((l) => l.startsWith("commit-changes/")) || step === "commit", "no repite el commit");
  });
}

test("finish_pide_la_huella_si_marca_o_cambia_el_estado", () => {
  const w = world();
  const result = finish({ cwd: tmpdir(), issue: "12", message: "fix: x", files: ["a"], tasks: ["TASK-01"] }, deps(w));
  assert.equal(result.code, 1);
  assert.match(result.stdout, /^Fallo: tick$/m);
  assert.equal(w.log.length, 0, "no toca nada sin la huella");
});

test("las_funciones_auxiliares_hacen_lo_que_dicen", () => {
  assert.deepEqual(parseUrl("x\nhttps://github.com/o/r/issues/12\n", "issue"), { url: "https://github.com/o/r/issues/12", number: "12" });
  assert.equal(parseUrl("https://gitlab.com/g/p/-/merge_requests/5\nBase: main", "pr").number, "5");
  assert.equal(parseUrl("nada", "pr"), null);
  assert.equal(withClosesLine("## Issue\n\nCloses #\n", 9), "## Issue\n\nCloses #9\n");
  assert.equal(withClosesLine("a\n\n## Issue\n\nRelated to #9\n", 9), "a\n\n## Issue\n\nCloses #9\n");
  assert.equal(withClosesLine("a\n\n## Issue\n\nCloses #9\n", 9), "a\n\n## Issue\n\nCloses #9\n");
  assert.match(withClosesLine("solo texto", 9), /## Issue\n\nCloses #9\n$/);
  const parsed = parseArgs(["finish", "--issue", "3", "--file", "a", "--file", "b", "--task", "TASK-01", "--revision"]);
  assert.deepEqual([parsed.files, parsed.tasks, parsed.revision, parsed.issue], [["a", "b"], ["TASK-01"], true, "3"]);
  assert.throws(() => parseArgs(["start", "--nope"]));
});

test("el_script_no_imprime_el_token_del_env_en_un_error", () => {
  const dir = mkdtempSync(join(tmpdir(), "batch-env-"));
  writeFileSync(join(dir, ".env"), "FORGE_TOKEN=valor-del-env-123456\n");
  const w = world({ fail: { step: "manage-issue/manage-issue.sh", stderr: "401 con valor-del-env-123456" } });
  const result = start({ ...opts(), cwd: dir }, { run: w.run, env: {} });
  assert.doesNotMatch(result.stderr, /valor-del-env-123456/);
  assert.match(result.stderr, /401 con \*\*\*/);
});

test("los_scripts_reutilizados_existen_junto_a_la_skill", () => {
  for (const [skill, file] of [
    ["manage-issue", "manage-issue.sh"], ["issue-spec", "issue-spec.mjs"], ["pull-changes", "pull-changes.sh"], ["manage-branch", "manage-branch.sh"],
    ["manage-empty-commit", "manage-empty-commit.sh"], ["launch-push", "launch-push.sh"], ["manage-pr", "manage-pr.sh"],
    ["link-pr-to-issue", "gh.sh"], ["link-pr-to-issue", "gitlab.mjs"], ["commit-changes", "commit-changes.sh"],
  ]) {
    assert.ok(readFileSync(join(root, ".apm/skills", skill, "scripts", file), "utf8").length > 0, `${skill}/${file}`);
  }
});
