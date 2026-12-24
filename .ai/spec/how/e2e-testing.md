# Testing

## Konflux CI Pipelines

### Pre-commit checks

`.tekton/integration-tests/lightspeed-agentic-console-pre-commit.yaml` defines a Tekton
Pipeline that runs as a Konflux integration test on every PR. It checks out the PR commit
and runs these checks sequentially:

1. `npm run lint` — oxlint, Stylelint and Prettier
2. `npm run type-check` — TypeScript type check
3. `npm run test-unit` — unit tests
4. `npm run i18n` — verifies locale files are up to date

The pipeline uses the Playwright base image (`mcr.microsoft.com/playwright`) for its Node.js
toolchain and runs with a 4Gi memory limit. It extracts the commit SHA from the Konflux
SNAPSHOT parameter to check out the exact PR revision.

### Real-cluster E2E

`.tekton/integration-tests/lightspeed-agentic-console-e2e.yaml` runs the Playwright suite
against a real cluster for every snapshot of the `lightspeed-agentic-console` component.
The active IntegrationTestScenario (`agentic-console-integration-tests`) is managed in
konflux-release-data; `.tekton/integration-tests/integration-test-scenarios.yaml` is a
reference copy. PR builds trigger on changes under `integration-tests/**` and to
`playwright.config.ts`, so test-only PRs also run the suite.

Task flow:

1. Extract the console image and commit from `SNAPSHOT`.
2. Claim an OpenShift 5.0 FIPS cluster (AWS, amd64) through the `generic-claim` workflow
   of `openshift/konflux-tasks`. Konflux releases the claim when the PipelineRun finishes.
3. Check out the commit, install `oc` and `operator-sdk`, run `npm ci` and
   `npx playwright test`. Global setup prepares the cluster (see below).
4. Gather cluster resources and push `gui_test_screenshots/` and `playwright.log` to
   `artifact-repository` (tag `agentic-<PipelineRun name>`), then fail if any step failed.
   Pipeline logs are exported in `finally`.

The tenant needs the `artifact-credentials-secret` (default `ols-konflux-artifacts-bot`,
containing `.dockerconfigjson` with write access to the artifact repository).

### Global setup

`integration-tests/support/global-setup.ts` prepares the cluster before browser login:

1. Requires OpenShift 5.0 or later.
2. In CI, or when `IMAGE_DIGEST_MIRROR_SET_URL` is set, applies the operator's
   ImageDigestMirrorSet and waits for every MachineConfigPool to render and roll out the
   mirrors. This changes cluster-wide node configuration, so it is skipped on local runs by
   default.
3. Reuses the installed OLS bundle, or installs `BUNDLE_IMAGE` with
   `operator-sdk run bundle --security-context-config=restricted` when no
   `lightspeed-operator.*` CSV exists. CSVs copied by OLM from cluster-wide operators are
   ignored. The CSV must contain both the classic and agentic controllers.
4. Sets `--agentic-console-image` on the classic controller in the CSV deployment spec (OLM
   reverts direct Deployment edits) and creates a placeholder `OLSConfig` and provider
   secret if none exist. The `fake_provider` keeps the app-server ready without real
   credentials.
5. Waits for the app-server and for the plugin Deployment to finish rolling out the
   requested image and register with the console.
6. In CI only, scales both controllers to zero through the CSV so reconciliation cannot
   change imported runs, and saves the original replica counts. Global teardown restores
   them.

`integration-tests/support/global-setup.test.ts` covers this logic and runs as part of
`npm run test-unit`.

## E2E Framework

Playwright with `@playwright/test`. Mirrors the setup used by the sibling
`lightspeed-console` repo.

## Module Map

| File | Key Symbols | Responsibility |
|---|---|---|
| `playwright.config.ts` | — | Test runner configuration (browser, reporters, timeouts, auth) |
| `integration-tests/support/fixtures.ts` | `test`, `expect`, `oc`, `gatherClusterArtifacts` | Custom test fixture, cluster CLI helper, artifact collection |
| `integration-tests/support/global-setup.ts` | `globalSetup` | Bundle install/reuse, image patch, controller isolation, browser login and storageState |
| `integration-tests/support/global-teardown.ts` | `globalTeardown` | Controller restore, cluster cleanup and artifact gathering |
| `integration-tests/support/constants.ts` | `OLS_NAMESPACE`, `INTEGRATION_TEST_USER_AGENT`, `PAGE_LOAD_TIMEOUT` | Shared test constants |
| `integration-tests/tests/` | — | Test files (`*.spec.ts`) |

## Auth Flow

1. `global-setup.ts` prepares the cluster, then launches Chromium and logs in via the
   OpenShift OAuth page.
2. After login, it waits for the console to stabilize (plugin loaded, no further reloads).
3. Browser `storageState` (cookies + localStorage) is saved to
   `integration-tests/.auth/state.json`.
4. All test projects reuse this `storageState` — individual tests start already
   authenticated.

## Custom Test Fixture

`fixtures.ts` exports a custom `test` object that extends `@playwright/test` with an
auto-fixture:

- **`captureConsoleLogs`** — records browser `console.error` and `console.warn` messages,
  prints them only when a test fails.

Tests import `test` and `expect` from `../support/fixtures` instead of `@playwright/test`
directly.

## Cluster Helpers

### `oc` helper

Wraps `execFileSync('oc', ...)` with `--kubeconfig` from the `KUBECONFIG_PATH` env var.
Used by global setup/teardown for cluster operations (role bindings, resource creation,
cleanup).

### `gatherClusterArtifacts`

Collects cluster state for debugging failed test runs:

- Resource YAMLs (pods, services, deployments, etc.) from the OLS namespace
- Pod logs (current and previous) for all containers

Output is written to `gui_test_screenshots/artifacts/cluster/`.

## Environment Variables

| Variable | Purpose | Default |
|---|---|---|
| `BASE_URL` | Console URL | `http://localhost:9000` |
| `SKIP_OLS_SETUP` | Disable cluster/browser global setup/teardown entirely; do not set in CI | unset |
| `KUBECONFIG_PATH` | Path to kubeconfig file | (required) |
| `LOGIN_USERNAME` | Login username | `kubeadmin` |
| `LOGIN_PASSWORD` | Login password | (required) |
| `LOGIN_IDP` | Identity provider name | `kube:admin` |
| `BUNDLE_IMAGE` | OLM bundle installed by global setup when absent | `quay.io/openshift-lightspeed/lightspeed-operator-bundle:latest` |
| `IMAGE_DIGEST_MIRROR_SET_URL` | Operator IDMS manifest; setting it enables the IDMS step outside CI | Operator `main` at `config/manager/imagedigestmirrorset.yaml` (CI only) |
| `CONSOLE_IMAGE` | Optional plugin image override applied by global setup | Existing image locally; SNAPSHOT image in CI |
| `CI` | Enables the IDMS step and controller isolation | unset |

## Configuration

`playwright.config.ts` at the repo root:

- **Test directory:** `./integration-tests/tests`
- **Test pattern:** `**/*.spec.ts`
- **Browser:** Chromium, viewport 1440×1080
- **Parallelism:** Disabled (`fullyParallel: false`, `workers: 1`) — tests depend on shared
  cluster state
- **Reporters:** HTML (to `gui_test_screenshots/playwright-report/`) and JUnit
- **Artifacts:** Screenshots on failure, video and trace retained on failure
- **Timeouts:** 60s test, 10s expect, 10s action. Assertions right after a navigation use
  `PAGE_LOAD_TIMEOUT` (30s) for the first page render.
- **User agent:** `INTEGRATION_TEST_USER_AGENT`, which makes the console skip the guided tour

## npm Scripts

- `test-e2e` — runs `npx playwright test`
- `test-e2e-headless` — runs `npx playwright test --reporter=list`

## Conventions

- Test files use `*.spec.ts` extension.
- Selectors use `data-test` attributes for stability.
- Tests are serial by default (shared cluster state).
- Global setup owns OLM installation/reuse, image substitution, controller isolation, auth
  and plugin stabilization; individual tests focus on UI behavior.
